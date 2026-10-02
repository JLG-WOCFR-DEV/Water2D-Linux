// Independent analytic references: angles, unfolded parallel layer, scalar Beer.
export function layerOracle(angleDegrees, thickness = 32, ior = 4 / 3, sigma = [0.01, 0.0048, 0.0022]) {
  const incident = (angleDegrees * Math.PI) / 180;
  const transmitted = Math.asin(Math.sin(incident) / ior);
  const length = thickness / Math.cos(transmitted);
  const fresnel = (theta, ratio) => {
    const f0 = ((ratio - 1) / (ratio + 1)) ** 2;
    return f0 + (1 - f0) * (1 - Math.cos(theta)) ** 5;
  };
  const fEnter = fresnel(incident, ior),
    fExitBase = fresnel(transmitted, ior);
  const kExit = Math.cos(incident) ** 2;
  const t = Math.max(0, Math.min(1, kExit / 0.08));
  const fExit = fExitBase + (1 - fExitBase) * (1 - t * t * (3 - 2 * t));
  const energy = (1 - fEnter) * (1 - fExit);
  return {
    length,
    lateralWater: thickness * Math.tan(transmitted),
    energy,
    radiance: sigma.map((s) => energy * Math.exp(-s * length)),
  };
}
export function compareLayer(path, angle, sigma = [0.01, 0.0048, 0.0022]) {
  const expected = layerOracle(angle, 32, 4 / 3, sigma),
    errors = [];
  if (path.status !== 'complete') return { ok: false, errors: ['status ' + path.status], expected };
  if (path.events.length !== 2) errors.push('two layer boundaries');
  if (Math.abs(path.waterLength - expected.length) > 0.002) errors.push('waterLength');
  if (Math.abs(path.energyTransmission - expected.energy) > 2e-5) errors.push('energy');
  if (Math.abs(path.iorFactor - 1) > 2e-5) errors.push('radiance eta factors');
  path.radiance.forEach((v, i) => {
    if (Math.abs(v - expected.radiance[i]) > Math.max(1e-5, 2e-4 * Math.abs(expected.radiance[i])))
      errors.push('radiance' + i);
  });
  const radians = (angle * Math.PI) / 180;
  const endY = -64 + 32 * Math.tan(radians) + expected.lateralWater + 104 * Math.tan(radians);
  if (Math.hypot(path.terminalPoint[0] + 120, path.terminalPoint[1] - endY, path.terminalPoint[2]) > 0.004)
    errors.push('terminal point');
  return {
    ok: !errors.length,
    errors,
    expected: { ...expected, terminalPoint: [-120, endY, 0], unrefractedWater: 32 / Math.cos(radians) },
  };
}
export function tirLayerOracle(angle = 50) {
  const a = (angle * Math.PI) / 180,
    length = 200 / Math.sin(a),
    unfolded = Math.cos(a) * length;
  const u = (((unfolded + 16) % 64) + 64) % 64;
  return { length, terminalPoint: [u <= 32 ? u - 16 : 48 - u, 120, 0] };
}

import { traceCpu, sample } from '../2026-10-01-optical-world-geometry/oracle.mjs';
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = (v) => v.map((x) => x / Math.hypot(...v));
const at = (p, d, t) => p.map((v, i) => v + d[i] * t);
function boxDistance(p, d, b) {
  let t = Infinity;
  for (let i = 0; i < 3; i++) if (d[i]) t = Math.min(t, ((d[i] > 0 ? b.max[i] : b.min[i]) - p[i]) / d[i]);
  return t;
}
function scalarGradient(field, grid, p) {
  const h = grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1));
  return h.map((step, i) => {
    const cell = Math.max(0, Math.min(grid.nodes - 2, Math.floor((p[i] - grid.min[i]) / step)));
    const a = [...p],
      b = [...p];
    a[i] = grid.min[i] + cell * step;
    b[i] = a[i] + step;
    return (sample(field, grid, b).value - sample(field, grid, a).value) / step;
  });
}
// Independent interval bound from the twelve edge slopes of every intersected
// cell. A trilinear gradient component is a convex combination of four edges.
function prefixSlopeMinimum(field, grid, a, b, direction, after) {
  const n = grid.nodes,
    h = grid.min.map((v, i) => (grid.max[i] - v) / (n - 1)),
    lo = a.map((v, i) => Math.min(v, b[i])),
    hi = a.map((v, i) => Math.max(v, b[i]));
  if (lo.some((v, i) => v < grid.min[i]) || hi.some((v, i) => v > grid.max[i])) return -Infinity;
  const first = lo.map((v, i) => Math.max(0, Math.floor((v - grid.min[i]) / h[i]))),
    last = hi.map((v, i) => Math.min(n - 2, Math.floor((v - grid.min[i]) / h[i]))),
    sign = after === 'water' ? 1 : -1;
  let minimum = Infinity;
  for (let z = first[2]; z <= last[2]; z++)
    for (let y = first[1]; y <= last[1]; y++)
      for (let x = first[0]; x <= last[0]; x++) {
        let bound = 0;
        for (let axis = 0; axis < 3; axis++) {
          const other = [0, 1, 2].filter((i) => i !== axis),
            slopes = [];
          for (let j = 0; j < 4; j++) {
            const c = [x, y, z];
            c[other[0]] += j & 1;
            c[other[1]] += (j >> 1) & 1;
            const index = c[0] + n * (c[1] + n * c[2]),
              stride = n ** axis;
            slopes.push((sign * direction[axis] * (field[index + stride] - field[index])) / h[axis]);
          }
          bound += Math.min(...slopes);
        }
        minimum = Math.min(minimum, bound);
      }
  return minimum;
}
export function isolateOracleSource(field, grid, origin, direction, source) {
  const local = sample(field, grid, origin),
    gradient = scalarGradient(field, grid, origin),
    slope = Math.abs(dot(gradient, direction)),
    step = Math.min(...grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1))),
    magnitude = field.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
    scalarError = 1024 * Number.EPSILON * magnitude * (1 + Math.max(...origin.map(Math.abs)) / step);
  if (!(slope > scalarError / step)) return null;
  // traceCpu/Cardano R31-a classifies whole-cell coefficients below 1e-10
  // as degenerate. Keep the certified seed beyond that oracle's resolution;
  // this is a compatibility margin, not a changed comparison tolerance.
  const scalarMargin = Math.max(scalarError, 16 * 1e-10),
    uncertainty =
      (4 * (Math.abs(local.value) + scalarMargin)) / slope +
      128 * Number.EPSILON * Math.max(1, ...origin.map(Math.abs));
  if (!(uncertainty > 0 && uncertainty < step * 0.01)) return null;
  const a = at(origin, direction, -uncertainty),
    b = at(origin, direction, uncertainty),
    sign = source.after === 'water' ? 1 : -1,
    minimum = prefixSlopeMinimum(field, grid, a, b, direction, source.after);
  if (
    !(minimum > scalarError / step) ||
    !(sign * sample(field, grid, a).value < -scalarError) ||
    !(sign * sample(field, grid, b).value > scalarMargin)
  )
    return null;
  // The strictly monotone interval has exactly one root. Bisect its scalar
  // samples directly: Cardano's whole-cell coefficient floor is unsuitable for
  // a double-precision prefix whose total field amplitude is below 1e-10.
  let left = -uncertainty,
    right = uncertainty;
  for (let i = 0; i < 64; i++) {
    const middle = (left + right) / 2;
    if (middle === left || middle === right) break;
    if (sign * sample(field, grid, at(origin, direction, middle)).value > 0) right = middle;
    else left = middle;
  }
  const root = (left + right) / 2,
    outward = sample(field, grid, at(origin, direction, root)).normal;
  if (!outward || dot(outward, source.outwardNormal) <= 0.999999) return null;
  const water = source.after === 'water' ? uncertainty - Math.max(0, root) : Math.max(0, root);
  return { seed: b, advance: uncertainty, water };
}
/** Independent double CPU transport: cell-slab/Cardano geometry and angle-law Snell. */
export function transportOracle(field, grid, ray, settings) {
  let origin = [...ray.origin],
    direction = norm(ray.direction),
    waterLength = 0,
    energy = 1,
    iorFactor = 1,
    distance = 0,
    source = null;
  const events = [];
  for (let count = 0; count <= 8; count++) {
    if (source) {
      const prefix = isolateOracleSource(field, grid, origin, direction, source);
      if (
        !prefix ||
        prefix.advance >= Math.min(boxDistance(origin, direction, settings.receiver), ray.tMax - distance)
      )
        return { status: 'unresolved', events, reason: 'oracle source not uniquely isolated' };
      waterLength += prefix.water;
      distance += prefix.advance;
      origin = prefix.seed;
    }
    const receiver = boxDistance(origin, direction, settings.receiver);
    const tMax = Math.min(receiver, ray.tMax - distance);
    const q = traceCpu(field, grid, { origin, direction, tMax });
    if (q.status !== 'complete') return { status: 'unresolved', events };
    const boundary = q.boundaries[0];
    const end = boundary?.t ?? tMax;
    waterLength += q.intervals.reduce((s, [a, b]) => s + Math.max(0, Math.min(end, b) - a), 0);
    distance += end;
    if (!boundary) {
      const p = at(origin, direction, end),
        parity = (Math.floor(p[0] / 32) + Math.floor(p[1] / 32) + Math.floor(p[2] / 32)) & 1,
        k = settings.receiver.checker && !parity ? 0.3 : 1;
      return {
        status: receiver <= tMax ? 'complete' : 'pathLimit',
        events,
        waterLength,
        energy,
        iorFactor,
        terminalPoint: p,
        radiance: settings.receiver.radiance.map(
          (v, i) => v * k * energy * iorFactor * Math.exp(-settings.sigmaA[i] * waterLength),
        ),
      };
    }
    if (boundary.kind !== 'airWater' || !boundary.outwardNormal) return { status: 'unresolved', events };
    let n = boundary.outwardNormal;
    if (dot(n, direction) > 0) n = n.map((v) => -v);
    const before = boundary.mediumBefore;
    const ni = before === 'water' ? settings.nWater : settings.nAir,
      nt = boundary.mediumAfter === 'water' ? settings.nWater : settings.nAir;
    const cos = Math.max(0, Math.min(1, -dot(n, direction))),
      theta = Math.acos(cos),
      sine = (ni / nt) * Math.sin(theta),
      tir = sine >= 1;
    let outgoing, fresnel;
    if (tir) {
      outgoing = direction.map((v, i) => v + 2 * cos * n[i]);
      fresnel = 1;
    } else {
      const tangent = direction.map((v, i) => v + cos * n[i]),
        tangentLength = Math.hypot(...tangent),
        thetaOut = Math.asin(sine);
      outgoing = tangent.map(
        (v, i) =>
          (tangentLength > 0 ? (v / tangentLength) * Math.sin(thetaOut) : 0) - n[i] * Math.cos(thetaOut),
      );
      const f0 = ((ni - nt) / (ni + nt)) ** 2;
      fresnel = f0 + (1 - f0) * (1 - cos) ** 5;
      if (before === 'water') {
        const k = 1 - sine * sine,
          u = Math.max(0, Math.min(1, k / 0.08));
        fresnel += (1 - fresnel) * (1 - u * u * (3 - 2 * u));
      }
      energy *= 1 - fresnel;
      iorFactor *= (ni / nt) ** 2;
    }
    const p = at(origin, direction, boundary.t);
    events.push({
      point: p,
      outwardNormal: boundary.outwardNormal,
      before,
      after: tir ? before : boundary.mediumAfter,
      direction: outgoing,
      fresnel,
      tir,
    });
    source = events.at(-1);
    origin = p;
    direction = norm(outgoing);
  }
  return { status: 'pathLimit', events };
}
export function compareTransport(path, cpu, step) {
  const errors = [];
  if (path.status !== cpu.status) errors.push('status ' + path.status + '/' + cpu.status);
  if (path.status === 'complete' && cpu.status === 'complete') {
    if (path.events.length !== cpu.events.length) errors.push('events');
    if (Math.abs(path.waterLength - cpu.waterLength) > 5e-4 * Math.max(1, step)) errors.push('water length');
    if (Math.hypot(...path.terminalPoint.map((v, i) => v - cpu.terminalPoint[i])) > 5e-3 * Math.max(1, step))
      errors.push('receiver first point');
    if (Math.abs(path.iorFactor - cpu.iorFactor) > 2e-5) errors.push('eta factors');
    path.radiance.forEach((v, i) => {
      if (Math.abs(v - cpu.radiance[i]) > Math.max(1e-5, 2e-4 * Math.abs(cpu.radiance[i])))
        errors.push('radiance' + i);
    });
    path.events.forEach((e, i) => {
      const c = cpu.events[i];
      if (!c) return;
      if (e.mediumBefore !== c.before || e.mediumAfter !== c.after || e.optics.tir !== c.tir)
        errors.push('media' + i);
      if (Math.hypot(...e.hit.point.map((v, j) => v - c.point[j])) > 1e-3 * Math.max(1, step))
        errors.push('hit' + i);
      if (Math.hypot(...e.optics.direction.map((v, j) => v - c.direction[j])) > 2e-5)
        errors.push('direction' + i);
    });
  }
  return { ok: !errors.length, errors };
}
