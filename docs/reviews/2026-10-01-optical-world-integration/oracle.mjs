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
    const receiver = boxDistance(origin, direction, settings.receiver);
    const tMax = Math.min(receiver, ray.tMax - distance);
    const q = traceCpu(field, grid, { origin, direction, tMax });
    if (q.status !== 'complete') return { status: 'unresolved', events };
    let boundary = q.boundaries[0];
    if (source) {
      const local = sample(field, grid, origin),
        gradient = scalarGradient(field, grid, origin),
        slope = Math.abs(dot(gradient, direction));
      const step = Math.min(...grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1)));
      const magnitude = field.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const scalarError = 1024 * Number.EPSILON * magnitude * (1 + Math.max(...origin.map(Math.abs)) / step);
      if (!(slope > scalarError / step))
        return { status: 'unresolved', events, reason: 'oracle grazing source' };
      const uncertainty =
        (4 * (Math.abs(local.value) + scalarError)) / slope +
        128 * Number.EPSILON * Math.max(1, ...origin.map(Math.abs));
      if (!(uncertainty < step * 0.01))
        return { status: 'unresolved', events, reason: 'oracle source uncertainty' };
      const prefixOrigin = at(origin, direction, -uncertainty),
        prefix = traceCpu(field, grid, { origin: prefixOrigin, direction, tMax: 2 * uncertainty });
      const isolated = prefix.boundaries[0];
      const compatible = (b) =>
        b.kind === 'airWater' &&
        b.mediumAfter === source.after &&
        b.outwardNormal &&
        dot(b.outwardNormal, source.outwardNormal) > 0.999999;
      const capA = sample(field, grid, prefixOrigin).value,
        capB = sample(field, grid, at(origin, direction, uncertainty)).value;
      const opposite =
        source.after === 'water'
          ? capA < -scalarError && capB > scalarError
          : capA > scalarError && capB < -scalarError;
      if (
        prefix.status !== 'complete' ||
        prefix.boundaries.length !== 1 ||
        !isolated ||
        !compatible(isolated) ||
        !opposite
      )
        return { status: 'unresolved', events, reason: 'oracle source not uniquely isolated' };
      const candidates = q.boundaries.filter((b) => b.t <= uncertainty);
      if (candidates.length > 1 || candidates.some((b) => !compatible(b)))
        return { status: 'unresolved', events, reason: 'oracle competing source roots' };
      // Only the single identity-certified source event may be omitted. The
      // prefix proof excludes a second interface; all later roots remain.
      boundary = candidates.length ? q.boundaries[1] : q.boundaries[0];
    }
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
