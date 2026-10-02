/** Frozen deterministic M2 fixtures. This file imports only the independent f64
 * oracle; it neither steps a solver nor imports product reconstruction helpers.
 * Upload analytic A/B nodes as f32 and compare at non-nodal world queries.
 */
import { ORACLE_PROFILE, analyticField, reconstructField, sampleField, integrateSource,
  cameraTransmission, composeLinear, gatherNodes, compareVectors } from './oracle.mjs';

export const SIGMA = Object.freeze([0.12, 0.035, 0.008]);
export const BASE_GRID = Object.freeze({ originX: 0, originY: 0, nx: 13, ny: 13, spacing: 5.5,
  supportRadius: 26, supportThreshold: 1e-4, liquidThreshold: 0.05, solidEpsilon: 1e-4 });
const query = (x = 3.19, y = 49.3) => ({ x, y });
const transmission = (integral) => SIGMA.map((sigma) => Math.exp(-sigma * integral));
const constant = (c, solids = []) => analyticField(BASE_GRID, () => [0.8 * c, 0.8], solids);

function ratioIntegral(x, y) {
  const aa = 0.12 + 0.0007 * x, bb = 0.8 + 0.001 * x, da = 0.002, db = 0.003;
  return da / db * y + (aa - da * bb / db) / db * Math.log((bb + db * y) / bb);
}

function pockets(reverse = false, solids = []) {
  return analyticField(BASE_GRID, (_x, y) => {
    const upper = y >= 5.5 && y <= 16.5, lower = y >= 33 && y <= 44;
    const b = upper || lower ? 0.8 : 0;
    const c = upper ? (reverse ? 0.8 : 0.15) : (reverse ? 0.15 : 0.8);
    return [b * c, b];
  }, solids);
}

/** Every fixture includes its declared interpretation, tolerances and geometry.
 * Camera queries use a positive slab; coverage is a separate blend-only datum.
 * Cases with an opaque source still report the pre-hit integral and liquidLength.
 */
export function analyticCases() {
  const thinWall = { kind: 'aabb', minX: 2.6, minY: 0, maxX: 3.15, maxY: 66 };
  const crossWall = { kind: 'aabb', minX: 0, minY: 25.3, maxX: 66, maxY: 25.85 };
  const pocketLength = 11 + 2 * 5.5 * (1 - BASE_GRID.liquidThreshold / 0.8);
  const opaque = (name, solids, point) => ({ name, field: constant(0.6, solids), query: point,
    tolerance: 1e-3, expected: { sourceBlocked: true, sourceTransmission: [0, 0, 0] },
    description: 'Analytic opaque first-hit; interior residual is not asserted black.' });
  return [
    { name: 'zero-neutral', field: constant(0), query: query(), tolerance: 1e-4,
      expected: { sourceIntegral: 0, sourceTransmission: [1, 1, 1], cameraTransmission: [1, 1, 1] },
      description: 'Exact T=1 at c=0; renderer native off/on equality requires separate capture.' },
    { name: 'constant-nonnodal', field: constant(0.37), query: query(), tolerance: 1e-4,
      expected: { sourceIntegral: 0.37 * 49.3, sourceTransmission: transmission(0.37 * 49.3),
        cameraTransmission: transmission(0.37 * 22) }, description: 'Closed-form Beer, x and y both non-nodal.' },
    { name: 'constant-slab-double', field: constant(0.37), query: query(), slabDepth: 44, tolerance: 1e-4,
      expected: { sourceIntegral: 0.37 * 49.3, cameraTransmission: transmission(0.37 * 44) },
      description: 'Doubling the absent-axis slab changes camera Beer only.' },
    { name: 'affine-concentration', field: analyticField(BASE_GRID, (_x, y) => [0.8 * (0.1 + 0.01 * y), 0.8]),
      query: query(), tolerance: 1e-3, expected: { sourceIntegral: 0.1 * 49.3 + 0.005 * 49.3 ** 2 },
      description: 'Linear c has a polynomial exact integral; c(hit)*length is a discriminating red.' },
    { name: 'affine-ab-ratio', field: analyticField(BASE_GRID, (x, y) =>
      [0.12 + 0.0007 * x + 0.002 * y, 0.8 + 0.001 * x + 0.003 * y]),
      query: query(), tolerance: 1e-3, expected: { sourceIntegral: ratioIntegral(3.19, 49.3) },
      description: 'Affine A and B give a logarithmic analytic ratio integral.' },
    { name: 'void', field: analyticField(BASE_GRID, () => [0, 0]), query: query(), tolerance: 1e-4,
      expected: { sourceIntegral: 0, sourceTransmission: [1, 1, 1], cameraStatus: 'unsupported' },
      description: 'Absence of support remains explicit even if air source transmission is one.' },
    { name: 'ratio-through-void', field: analyticField(BASE_GRID, (x) => x === 0 ? [0, 0] : [0.7, 1]),
      query: query(1.1), tolerance: 1e-3, expected: { sourceIntegral: 0.7 * 49.3, cameraConcentration: 0.7 },
      description: 'Interpolating c nodally assigns zero to empty corners and yields the wrong ratio.' },
    ...[false, true].map((reverse) => ({ name: reverse ? 'two-pockets-reversed' : 'two-pockets',
      field: pockets(reverse), query: query(13.19, 60.3), tolerance: 1e-3,
      expected: { sourceIntegral: pocketLength * (0.15 + 0.8), liquidLength: 2 * pocketLength },
      description: 'Both disconnected liquid intervals contribute; reversing their concentrations preserves I.' })),
    opaque('opaque-before', [{ kind: 'aabb', minX: 0, minY: 2.2, maxX: 66, maxY: 2.75 }], query(13.19)),
    { name: 'opaque-between-pockets', field: pockets(false, [crossWall]), query: query(13.19, 60.3),
      tolerance: 1e-3, expected: { sourceBlocked: true, sourceTransmission: [0, 0, 0],
        sourceIntegral: pocketLength * 0.15 }, description: 'A subcell opaque between air-separated pockets blocks the lower direct term.' },
    { name: 'opaque-after-sample', field: constant(0.6, [{ kind: 'aabb', minX: 0, minY: 55.1, maxX: 66, maxY: 55.65 }]),
      query: query(13.19), tolerance: 1e-3, expected: { sourceBlocked: false, sourceIntegral: 0.6 * 49.3 },
      description: 'A blocker downstream of the query has no source hit.' },
    { name: 'thin-vertical-cloison', field: analyticField(BASE_GRID, (x) => [x < 2.6 ? 0 : 1, 1], [thinWall]),
      query: query(2.1), tolerance: 1e-3, expected: { cameraConcentration: 0, sourceIntegral: 0 },
      description: 'Δ/10 wall removes opposite-side corners from both A and B, without renormalizing B.' },
    { name: 'circle-corner-visibility', field: constant(0.6, [{ kind: 'circle', x: 5.5, y: 24.7, radius: 2.6 }]),
      query: query(8.19, 49.3), tolerance: 1e-3, expected: { sourceBlocked: false },
      description: 'Nonnodal source misses disk by 0.09u but corner visibility changes across tangent lines.' },
    { name: 'opaque-camera', field: constant(0.6, [crossWall]), query: query(13.19, 25.6), tolerance: 1e-3,
      expected: { cameraStatus: 'opaque', sourceBlocked: true }, description: 'No colored camera layer is composited over an opaque pixel.' },
    { name: 'low-b-support', field: analyticField(BASE_GRID, () => [0.7e-4, 1e-4]), query: query(), tolerance: 1e-4,
      expected: { cameraStatus: 'supported', sourceIntegral: 0, cameraTransmission: [1, 1, 1] },
      description: 'Supported concentration at Bsupport does not make the independent Bliquid geometry liquid.' },
    { name: 'liquid-threshold-inclusive', field: analyticField(BASE_GRID, () => [0.7 * 0.05, 0.05]),
      query: query(), tolerance: 1e-4, expected: { sourceIntegral: 0.7 * 49.3, cameraConcentration: 0.7 },
      description: 'Equality to the declared liquid threshold is liquid.' },
  ];
}

export function permuteSource(source) {
  const n = source.x.length, order = Array.from({ length: n }, (_, i) => n - i - 1);
  return Object.fromEntries(['x', 'y', 'c', 'alive'].map((key) => [key, order.map((i) => source[key][i])]));
}

/** All indices are examined; dead slots include poison data intentionally. */
export function carrierCases() {
  const dense = (count) => {
    const source = { x: [], y: [], c: [], alive: [] };
    for (let i = 0; i < count; i++) {
      source.x.push(33 + (i % 11 - 5) * 0.035);
      source.y.push(33 + (Math.floor(i / 11) % 11 - 5) * 0.035);
      source.c.push(i >= 64 ? 0.85 : 0.05); source.alive.push(1);
    }
    source.x.push(NaN); source.y.push(Infinity); source.c.push(NaN); source.alive.push(0);
    return source;
  };
  const twoSpots = { x: [], y: [], c: [], alive: [] };
  for (let i = 0; i < 160; i++) {
    const left = i < 80;
    twoSpots.x.push((left ? 19.25 : 52.25) + (i % 8 - 3.5) * 0.2);
    twoSpots.y.push(33 + (Math.floor(i / 8) % 10 - 4.5) * 0.2);
    twoSpots.c.push(left ? 0.12 : 0.88); twoSpots.alive.push(1);
  }
  const separator = { kind: 'aabb', minX: 35.5, minY: 0, maxX: 36.05, maxY: 66 };
  return [
    ...[128, 3200, 12000].map((n) => ({ name: `dense-all-${n}`, source: dense(n), grid: BASE_GRID, solids: [],
      points: [[33, 33], [30.25, 35.75], [8.25, 33]],
      description: `${n} living carriers in one private h-cell; final 64+ indices hold different c; one dead poisoned slot.` })),
    { name: 'two-spots-carriers', source: twoSpots, grid: BASE_GRID, solids: [],
      points: [[19.25, 33], [35.75, 33], [52.25, 33]], description: 'Two compact colored clouds plus their overlap.' },
    { name: 'two-spots-solid-clipping', source: twoSpots, grid: BASE_GRID, solids: [separator],
      points: [[33, 33], [38.5, 33], [35.75, 33]], description: 'All-carrier gather visibility with a Δ/10 vertical wall.' },
  ];
}

export function fixtureReference(fixture, options = {}) {
  const { field, query: point } = fixture;
  const source = integrateSource(field, point.x, point.y, { sigma: SIGMA, ...options });
  const camera = cameraTransmission(field, point.x, point.y, { sigma: SIGMA, slabDepth: fixture.slabDepth ?? 22 });
  const expected = fixture.expected ?? {}, checks = {};
  for (const [name, wanted] of Object.entries(expected)) {
    const actual = ({ sourceIntegral: source.integral, sourceTransmission: source.transmission,
      cameraTransmission: camera.transmission, cameraConcentration: camera.sample.c,
      cameraStatus: camera.status, sourceBlocked: source.blocked, liquidLength: source.liquidLength })[name];
    checks[name] = typeof wanted === 'number'
      ? compareVectors([actual], [wanted], fixture.tolerance)
      : Array.isArray(wanted) ? (actual ? compareVectors(actual, wanted, fixture.tolerance) : { pass: false })
        : { pass: actual === wanted, actual, expected: wanted };
  }
  return { name: fixture.name, description: fixture.description, query: point,
    source, camera, expectedChecks: checks, pass: source.status === 'complete' && Object.values(checks).every((c) => c.pass) };
}

/** Reference CPU report for root's bounded Portly job. It is not a GPU proof. */
export function oracleReport() {
  const analytic = analyticCases().map((fixture) => {
    const nominal = fixtureReference(fixture, { maxEvaluations: 100000, absoluteTolerance: 1e-9 });
    const doubled = fixtureReference(fixture, { maxEvaluations: 200000, absoluteTolerance: 5e-10 });
    const convergence = nominal.source.transmission && doubled.source.transmission
      ? compareVectors(nominal.source.transmission, doubled.source.transmission, 1e-8) : { pass: false };
    return { ...nominal, doubled: { source: doubled.source }, convergence,
      pass: nominal.pass && doubled.pass && convergence.pass };
  });
  const carriers = carrierCases().map((fixture) => {
    const gathered = gatherNodes(fixture.source, fixture.points, { solids: fixture.solids });
    const reordered = gatherNodes(permuteSource(fixture.source), fixture.points, { solids: fixture.solids });
    const values = (result) => result.samples.flatMap((s) => [s.a, s.b]);
    const permutation = compareVectors(values(gathered), values(reordered), 1e-8);
    return { name: fixture.name, aliveCount: gathered.aliveCount, samples: gathered.samples, permutation,
      pass: permutation.pass };
  });
  return { profile: ORACLE_PROFILE, units: { length: 'solver u', sigma: 'u^-1', concentration: '[0,1]' },
    proofKind: 'independent binary64 software reference, no GPU execution', analytic, carriers,
    redDiscriminants: redDiscriminants(),
    pass: analytic.every((c) => c.pass) && carriers.every((c) => c.pass) };
}

/** Deliberately wrong formulas on the same fixture; numeric failures are retained.
 * Product indexing/after-gamma faults must additionally be exercised by GPU root.
 */
export function redDiscriminants() {
  const cases = analyticCases(), find = (name) => cases.find((c) => c.name === name);
  const affine = find('affine-concentration'), ratio = find('ratio-through-void'), opaque = find('opaque-between-pockets');
  const actualAffine = fixtureReference(affine), hitC = actualAffine.camera.sample.c;
  const surfDepthHit = transmission(hitC * affine.query.y);
  const ratioWrong = sampleField(ratio.field, ratio.query.x, ratio.query.y, { interpolateRatio: true });
  const ratioRight = cameraTransmission(ratio.field, ratio.query.x, ratio.query.y, { sigma: SIGMA });
  const omit = { ...opaque.field, solids: [] };
  const omitted = integrateSource(omit, opaque.query.x, opaque.query.y, { sigma: SIGMA });
  const correctOpaque = fixtureReference(opaque);
  const dense = carrierCases()[0], truncated = Object.fromEntries(['x', 'y', 'c', 'alive'].map((key) => [key, dense.source[key].slice(0, 64)]));
  const full = gatherNodes(dense.source, [[33, 33]]).samples[0], partial = gatherNodes(truncated, [[33, 33]]).samples[0];
  const fullT = transmission(full.a / full.b * 22), partialT = transmission(partial.a / partial.b * 22);
  const camera = cameraTransmission(affine.field, affine.query.x, affine.query.y, { sigma: SIGMA });
  const source = integrateSource(affine.field, affine.query.x, affine.query.y, { sigma: SIGMA });
  const terms = { ambient: [0.2, 0.3, 0.4], direct: [0.6, 0.5, 0.4], reflection: [0.3, 0.2, 0.1] };
  const reflectedCorrect = composeLinear(terms, camera, source);
  const reflectedWrong = reflectedCorrect.map((v, i) => v - terms.reflection[i] * (1 - camera.transmission[i]));
  const result = [
    { name: 'surfDepth-times-hit-c', comparison: compareVectors(surfDepthHit, actualAffine.source.transmission, 1e-3) },
    { name: 'interpolate-nodal-ratio-through-void', comparison: compareVectors(transmission(ratioWrong.c * 22), ratioRight.transmission, 1e-3) },
    { name: 'opaque-solid-omitted', comparison: compareVectors(omitted.transmission, correctOpaque.source.transmission, 1e-3) },
    { name: '64-candidate-truncation', comparison: compareVectors(partialT, fullT, 1e-3) },
    { name: 'reflection-attenuated-by-camera', comparison: compareVectors(reflectedWrong, reflectedCorrect, 1e-3) },
  ];
  return result.map((r) => ({ ...r, discriminates: !r.comparison.pass }));
}

/** Same frozen world snapshot: zoom/DPR are metadata only for oracle math. */
export function viewInvarianceCases(fixture = analyticCases().find((f) => f.name === 'affine-ab-ratio')) {
  const reference = fixtureReference(fixture);
  return [{ zoom: 0.75, dpr: 1 }, { zoom: 1, dpr: 2 }, { zoom: 1.7, dpr: 3 }].map((view) => ({
    ...view, query: fixture.query, sourceTransmission: reference.source.transmission,
    cameraTransmission: reference.camera.transmission,
    description: 'GPU runner must map the same world query through each declared screen transform.' }));
}

/** Translate a fixture into the owner's padded world grid. Original A/B nodes,
 * query-to-source distance and solid shapes are unchanged. Larger dimensions
 * receive zero padding; the query remains inside the original node rectangle,
 * so that padding cannot enter its interpolation or vertical source integral.
 * A changed spacing is intentionally refused rather than resampling the oracle.
 */
export function rebaseFixture(fixture, targetGrid) {
  const field = fixture.field, spacing = targetGrid.spacing ?? field.spacing;
  const nx = targetGrid.nx ?? field.nx, ny = targetGrid.ny ?? field.ny;
  if (spacing !== field.spacing || !Number.isInteger(nx) || !Number.isInteger(ny)
    || nx < field.nx || ny < field.ny) throw new Error('Rebase must preserve spacing and original node rectangle');
  const originX = targetGrid.originX ?? field.originX, originY = targetGrid.originY ?? field.originY;
  const dx = originX - field.originX, dy = originY - field.originY;
  const a = new Float64Array(nx * ny), b = new Float64Array(nx * ny);
  for (let row = 0; row < field.ny; row++) for (let col = 0; col < field.nx; col++) {
    a[row * nx + col] = field.a[row * field.nx + col];
    b[row * nx + col] = field.b[row * field.nx + col];
  }
  const solids = (field.solids ?? []).map((s) => s.kind === 'circle'
    ? { ...s, x: s.x + dx, y: s.y + dy }
    : { ...s, minX: s.minX + dx, maxX: s.maxX + dx, minY: s.minY + dy, maxY: s.maxY + dy });
  return { ...fixture, field: { ...field, originX, originY, nx, ny, spacing, a, b, solids },
    query: { x: fixture.query.x + dx, y: fixture.query.y + dy },
    placement: { translationX: dx, translationY: dy, originalNx: field.nx, originalNy: field.ny,
      paddedNx: nx, paddedNy: ny, padding: 'zero', sourceTopY: originY } };
}

export { reconstructField };
