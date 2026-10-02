/**
 * Independent M2 reference. All arithmetic is JS binary64. No production import,
 * GPU index, prefix, shader or source-column preintegration is used here.
 * World lengths are solver units u; absorption is u^-1. The reference proxy is
 * a declaration about B, not a proof of a continuous physical water surface.
 */
export const ORACLE_PROFILE = Object.freeze({
  supportRadius: 26, nodeSpacing: 5.5, supportThreshold: 1e-4,
  liquidThreshold: 0.05, slabDepth: 22, solidEpsilon: 1e-4,
  constantTransmissionTolerance: 1e-4, interpolatedTransmissionTolerance: 1e-3,
});

const finite = (v, label) => {
  if (!Number.isFinite(v)) throw new Error(`Non-finite ${label}`);
  return v;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const components = (sigma) => Array.isArray(sigma) || ArrayBuffer.isView(sigma)
  ? Array.from(sigma) : [sigma, sigma, sigma];

/** Supported primitives: circle {x,y,radius}, aabb {minX,minY,maxX,maxY}. */
function bounds(solid, epsilon) {
  if (solid.kind === 'circle') {
    if (!(solid.radius > 0)) throw new Error('Invalid circle radius');
    return { ...solid, radius: solid.radius + epsilon };
  }
  if (solid.kind === 'aabb') {
    if (!(solid.maxX > solid.minX && solid.maxY > solid.minY)) throw new Error('Invalid AABB');
    return { ...solid, minX: solid.minX - epsilon, minY: solid.minY - epsilon,
      maxX: solid.maxX + epsilon, maxY: solid.maxY + epsilon };
  }
  throw new Error(`Unsupported oracle primitive ${solid.kind}`);
}

export function insideSolid(x, y, solids = [], epsilon = ORACLE_PROFILE.solidEpsilon) {
  return solids.some((input) => {
    const s = bounds(input, epsilon);
    return s.kind === 'circle' ? (x - s.x) ** 2 + (y - s.y) ** 2 <= s.radius ** 2
      : x >= s.minX && x <= s.maxX && y >= s.minY && y <= s.maxY;
  });
}

/** Closed analytic intersection, including tangency and boundary starts. */
export function segmentSolidHit(x0, y0, x1, y1, solids = [], epsilon = ORACLE_PROFILE.solidEpsilon) {
  const dx = x1 - x0, dy = y1 - y0;
  let first = null;
  for (let index = 0; index < solids.length; index++) {
    const s = bounds(solids[index], epsilon);
    let enter = 0, leave = 1;
    if (s.kind === 'circle') {
      const ox = x0 - s.x, oy = y0 - s.y;
      const aa = dx * dx + dy * dy;
      const cc = ox * ox + oy * oy - s.radius * s.radius;
      if (aa === 0) { if (cc > 0) continue; }
      else {
        const bb = 2 * (ox * dx + oy * dy);
        const discriminant = bb * bb - 4 * aa * cc;
        if (discriminant < 0) continue;
        const root = Math.sqrt(discriminant);
        enter = Math.max(0, (-bb - root) / (2 * aa));
        leave = Math.min(1, (-bb + root) / (2 * aa));
      }
    } else {
      let missed = false;
      for (const [origin, direction, lower, upper] of [
        [x0, dx, s.minX, s.maxX], [y0, dy, s.minY, s.maxY],
      ]) {
        if (direction === 0) { if (origin < lower || origin > upper) missed = true; }
        else {
          const t0 = (lower - origin) / direction, t1 = (upper - origin) / direction;
          enter = Math.max(enter, Math.min(t0, t1));
          leave = Math.min(leave, Math.max(t0, t1));
        }
      }
      if (missed) continue;
    }
    if (enter <= leave && enter <= 1 && leave >= 0 && (!first || enter < first.t))
      first = { t: enter, solidIndex: index, x: x0 + enter * dx, y: y0 + enter * dy };
  }
  return first;
}

function validateSource(source) {
  const n = source.x.length;
  if (source.y.length !== n || source.c.length !== n || source.alive.length !== n)
    throw new Error('Raw source arrays differ in length');
  let aliveCount = 0;
  for (let i = 0; i < n; i++) if (source.alive[i]) {
    finite(source.x[i], 'source x'); finite(source.y[i], 'source y');
    if (!(source.c[i] >= 0 && source.c[i] <= 1)) throw new Error('Concentration outside [0,1]');
    aliveCount++;
  }
  return aliveCount;
}

/** Exhaustive all-carrier sums at arbitrary nodes; useful without storing G*N. */
export function gatherNodes(source, points, { solids = [], supportRadius = 26,
  solidEpsilon = ORACLE_PROFILE.solidEpsilon } = {}) {
  const aliveCount = validateSource(source), radius2 = supportRadius ** 2;
  return { aliveCount, samples: points.map(([x, y]) => {
    finite(x, 'node x'); finite(y, 'node y');
    let a = 0, b = 0, candidates = 0, accepted = 0;
    if (!insideSolid(x, y, solids, solidEpsilon)) {
      for (let i = 0; i < source.x.length; i++) if (source.alive[i]) {
        const r2 = (x - source.x[i]) ** 2 + (y - source.y[i]) ** 2;
        if (r2 >= radius2) continue;
        candidates++;
        if (segmentSolidHit(x, y, source.x[i], source.y[i], solids, solidEpsilon)) continue;
        const w = (1 - r2 / radius2) ** 3;
        a += w * source.c[i]; b += w; accepted++;
      }
    }
    return { x, y, a, b, candidates, accepted };
  }) };
}

function validateGrid(grid) {
  if (!(Number.isInteger(grid.nx) && grid.nx >= 2 && Number.isInteger(grid.ny) && grid.ny >= 2
    && grid.spacing > 0)) throw new Error('Invalid oracle grid');
  finite(grid.originX, 'originX'); finite(grid.originY, 'originY');
}

export function reconstructField(source, grid, solids = []) {
  validateGrid(grid);
  const maxX = grid.originX + (grid.nx - 1) * grid.spacing;
  const maxY = grid.originY + (grid.ny - 1) * grid.spacing;
  validateSource(source);
  for (let i = 0; i < source.x.length; i++) if (source.alive[i] &&
    (source.x[i] < grid.originX || source.x[i] > maxX || source.y[i] < grid.originY || source.y[i] > maxY))
    throw new Error(`Live carrier ${i} outside oracle domain`);
  const points = Array.from({ length: grid.nx * grid.ny }, (_, i) => [
    grid.originX + i % grid.nx * grid.spacing,
    grid.originY + Math.floor(i / grid.nx) * grid.spacing,
  ]);
  const gathered = gatherNodes(source, points, { solids, supportRadius: grid.supportRadius ?? 26,
    solidEpsilon: grid.solidEpsilon ?? ORACLE_PROFILE.solidEpsilon });
  return { ...grid, solids, aliveCount: gathered.aliveCount,
    a: Float64Array.from(gathered.samples, (s) => s.a),
    b: Float64Array.from(gathered.samples, (s) => s.b) };
}

/** Analytic fixtures avoid folding reconstruction error into Beer validation. */
export function analyticField(grid, evaluateNode, solids = []) {
  validateGrid(grid);
  const a = new Float64Array(grid.nx * grid.ny), b = new Float64Array(a.length);
  for (let row = 0; row < grid.ny; row++) for (let col = 0; col < grid.nx; col++) {
    const [aa, bb] = evaluateNode(grid.originX + col * grid.spacing, grid.originY + row * grid.spacing);
    if (!(aa >= 0 && bb >= 0 && aa <= bb)) throw new Error('Invalid analytic A/B');
    const i = row * grid.nx + col; a[i] = aa; b[i] = bb;
  }
  return { ...grid, a, b, solids };
}

export function sampleField(field, x, y, { omitSolids = false, interpolateRatio = false } = {}) {
  const solids = omitSolids ? [] : (field.solids ?? []), epsilon = field.solidEpsilon ?? ORACLE_PROFILE.solidEpsilon;
  if (insideSolid(x, y, solids, epsilon)) return { status: 'opaque', a: 0, b: 0, c: null, liquid: false };
  const u = (x - field.originX) / field.spacing, v = (y - field.originY) / field.spacing;
  if (u < 0 || v < 0 || u > field.nx - 1 || v > field.ny - 1)
    return { status: 'outside', a: 0, b: 0, c: null, liquid: false };
  const col = Math.min(Math.floor(u), field.nx - 2), row = Math.min(Math.floor(v), field.ny - 2);
  const fx = u - col, fy = v - row;
  let ratio = 0, retainedBase = 0;
  const cornersA = [], cornersB = [];
  for (const [cx, cy, weight] of [[col, row, (1 - fx) * (1 - fy)],
    [col + 1, row, fx * (1 - fy)], [col, row + 1, (1 - fx) * fy], [col + 1, row + 1, fx * fy]]) {
    const px = field.originX + cx * field.spacing, py = field.originY + cy * field.spacing;
    if (weight === 0 || segmentSolidHit(x, y, px, py, solids, epsilon)) {
      cornersA.push(0); cornersB.push(0); continue;
    }
    const index = cy * field.nx + cx;
    cornersA.push(field.a[index]); cornersB.push(field.b[index]); retainedBase += weight;
    if (field.b[index] >= (field.supportThreshold ?? ORACLE_PROFILE.supportThreshold))
      ratio += weight * field.a[index] / field.b[index];
  }
  // Stable bilinear evaluation preserves constant A/B exactly where all four
  // corners are visible. Algebraically these are the same nonnegative weights.
  const bilinear = (values) => {
    const upper = values[0] + (values[1] - values[0]) * fx;
    const lower = values[2] + (values[3] - values[2]) * fx;
    return upper + (lower - upper) * fy;
  };
  const a = bilinear(cornersA), b = bilinear(cornersB);
  const supported = b >= (field.supportThreshold ?? ORACLE_PROFILE.supportThreshold);
  return { status: supported ? 'supported' : 'unsupported', a, b,
    c: supported ? (interpolateRatio ? ratio : a / b) : null,
    liquid: b >= (field.liquidThreshold ?? ORACLE_PROFILE.liquidThreshold), retainedBase };
}

/** Additional cuts where visibility from a cell corner to vertical P can change. */
function visibilityCuts(field, x, start, end) {
  const cuts = [start, end], epsilon = field.solidEpsilon ?? ORACLE_PROFILE.solidEpsilon;
  const add = (y) => { if (Number.isFinite(y) && y > start && y < end) cuts.push(y); };
  const col = clamp(Math.floor((x - field.originX) / field.spacing), 0, field.nx - 2);
  const solids = (field.solids ?? []).map((s) => bounds(s, epsilon));
  for (let row = 0; row < field.ny; row++) {
    const qy = field.originY + row * field.spacing; add(qy);
    for (const qx of [field.originX + col * field.spacing, field.originX + (col + 1) * field.spacing])
      for (const s of solids) {
        if (s.kind === 'aabb') {
          for (const vx of [s.minX, s.maxX]) for (const vy of [s.minY, s.maxY])
            if (vx !== qx) add(qy + (vy - qy) * (x - qx) / (vx - qx));
        } else {
          const distance = Math.hypot(s.x - qx, s.y - qy);
          if (distance > s.radius) {
            const center = Math.atan2(s.y - qy, s.x - qx), half = Math.asin(s.radius / distance);
            for (const angle of [center - half, center + half])
              if (Math.abs(Math.cos(angle)) > 1e-14) add(qy + (x - qx) * Math.tan(angle));
          }
        }
      }
  }
  for (const s of solids) if (s.kind === 'aabb') {
    if (x >= s.minX && x <= s.maxX) { add(s.minY); add(s.maxY); }
  } else if (Math.abs(x - s.x) <= s.radius) {
    const h = Math.sqrt(s.radius ** 2 - (x - s.x) ** 2); add(s.y - h); add(s.y + h);
  }
  return cuts.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1] > 1e-10);
}

/** Adaptive Simpson, separately implemented from cell midpoint GPU quadrature. */
function quadrature(fn, lower, upper, tolerance, budget) {
  const evaluate = (x) => { if (++budget.used > budget.maximum) throw new Error('oracle-budget'); return fn(x); };
  const middle = (lower + upper) / 2, fa = evaluate(lower), fm = evaluate(middle), fb = evaluate(upper);
  const initial = (upper - lower) * (fa + 4 * fm + fb) / 6;
  function refine(a, b, f0, f1, f2, previous, allowed, depth) {
    const m = (a + b) / 2, leftMid = (a + m) / 2, rightMid = (m + b) / 2;
    const fl = evaluate(leftMid), fr = evaluate(rightMid);
    const left = (m - a) * (f0 + 4 * fl + f1) / 6, right = (b - m) * (f1 + 4 * fr + f2) / 6;
    const residual = left + right - previous;
    if (Math.abs(residual) <= 15 * allowed) return { value: left + right + residual / 15, error: Math.abs(residual) / 15 };
    if (depth >= 24) throw new Error('oracle-depth');
    const l = refine(a, m, f0, fl, f1, left, allowed / 2, depth + 1);
    const r = refine(m, b, f1, fr, f2, right, allowed / 2, depth + 1);
    return { value: l.value + r.value, error: l.error + r.error };
  }
  return refine(lower, upper, fa, fm, fb, initial, tolerance, 0);
}

export function integrateSource(field, x, y, { topY = field.originY, sigma = [0.12, 0.035, 0.008],
  absoluteTolerance = 1e-9, maxEvaluations = 200000 } = {}) {
  if (!(x >= field.originX && x <= field.originX + (field.nx - 1) * field.spacing &&
    y >= topY && topY >= field.originY && y <= field.originY + (field.ny - 1) * field.spacing))
    throw new Error('Source interval outside world domain');
  if (!(absoluteTolerance > 0 && Number.isInteger(maxEvaluations) && maxEvaluations > 0))
    throw new Error('Invalid oracle quadrature budget');
  const hit = segmentSolidHit(x, topY, x, y, field.solids ?? [], field.solidEpsilon ?? ORACLE_PROFILE.solidEpsilon);
  const end = hit ? hit.y : y, cuts = visibilityCuts(field, x, topY, end);
  const threshold = field.liquidThreshold ?? ORACLE_PROFILE.liquidThreshold;
  const budget = { used: 0, maximum: maxEvaluations };
  let integral = 0, liquidLength = 0, errorBound = 0, intervals = 0;
  try {
    for (let index = 0; index + 1 < cuts.length; index++) {
      const start = cuts[index], stop = cuts[index + 1], length = stop - start;
      if (length <= 1e-12) continue;
      // Inside a visibility partition bilinear A/B is affine along this ray.
      // Recover its endpoints from interior values, avoiding opaque boundaries.
      const first = sampleField(field, x, start + length / 3), second = sampleField(field, x, start + 2 * length / 3);
      const a0 = 2 * first.a - second.a, a1 = 2 * second.a - first.a;
      const b0 = 2 * first.b - second.b, b1 = 2 * second.b - first.b;
      let lo = 0, hi = 1;
      if (b0 < threshold && b1 < threshold) continue;
      if (b0 < threshold) lo = (threshold - b0) / (b1 - b0);
      if (b1 < threshold) hi = (threshold - b0) / (b1 - b0);
      if (!(hi > lo)) continue;
      const result = quadrature((t) => (a0 + (a1 - a0) * t) / (b0 + (b1 - b0) * t), lo, hi,
        absoluteTolerance / Math.max(1, cuts.length) / length, budget);
      integral += length * result.value; errorBound += length * result.error;
      liquidLength += length * (hi - lo); intervals++;
    }
  } catch (error) {
    if (!String(error.message).startsWith('oracle-')) throw error;
    return { status: 'unresolved', reason: error.message, integral: null, transmission: null,
      blocked: Boolean(hit), firstOpaque: hit, evaluations: budget.used, maxEvaluations };
  }
  const beerTransmission = components(sigma).map((s) => Math.exp(-s * integral));
  return { status: 'complete', integral, liquidLength, errorBound, intervals,
    blocked: Boolean(hit), firstOpaque: hit, beerTransmission,
    transmission: hit ? [0, 0, 0] : beerTransmission,
    evaluations: budget.used, maxEvaluations, absoluteTolerance };
}

export function cameraTransmission(field, x, y, { sigma = [0.12, 0.035, 0.008], slabDepth = 22 } = {}) {
  const sample = sampleField(field, x, y);
  if (sample.status === 'opaque') return { status: 'opaque', integral: null, transmission: null, sample };
  if (!sample.liquid || sample.c === null) return { status: sample.status, integral: 0, transmission: [1, 1, 1], sample };
  if (!(slabDepth > 0)) throw new Error('Invalid slab depth');
  const integral = sample.c * slabDepth;
  return { status: 'complete', integral, transmission: components(sigma).map((s) => Math.exp(-s * integral)), sample };
}

/** Screen coverage blends radiance; it never scales the optical slab depth. */
export function composeLinear({ ambient, direct, reflection = [0, 0, 0], background = [0, 0, 0], coverage = 1 }, camera, source) {
  if (!(coverage >= 0 && coverage <= 1)) throw new Error('Invalid screen coverage');
  if (!camera.transmission || !source.transmission) throw new Error('Cannot compose unresolved/opaque oracle sample');
  return ambient.map((la, i) => coverage * ((la + direct[i] * source.transmission[i]) * camera.transmission[i] + reflection[i])
    + (1 - coverage) * background[i]);
}

/** Compact summary: no archived G*N intermediates or megabyte JSON arrays. */
export function compareVectors(actual, expected, tolerance) {
  if (actual.length !== expected.length) return { pass: false, reason: 'length', maximumError: null };
  let maximumError = 0, worstIndex = -1;
  for (let i = 0; i < actual.length; i++) {
    const error = Math.abs(actual[i] - expected[i]);
    if (!Number.isFinite(error)) return { pass: false, reason: 'non-finite', worstIndex: i, maximumError: null };
    if (error > maximumError) { maximumError = error; worstIndex = i; }
  }
  return { pass: maximumError <= tolerance, maximumError, worstIndex, tolerance, count: actual.length };
}
