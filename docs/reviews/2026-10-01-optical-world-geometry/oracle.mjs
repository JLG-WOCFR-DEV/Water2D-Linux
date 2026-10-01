// CPU double oracle: exhaustive cell/slab enumeration and Cardano roots.
// This file does not import the GPU DDA, its polynomial restriction or root algorithm.
export const normalization = (() => {
  let sum = 0;
  for (let z = -2; z <= 2; z++)
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        const q = Math.max(1 - (16 ** 2 * (x * x + y * y + z * z)) / 28 ** 2, 0);
        sum += q ** 3;
      }
  return sum;
})();
const inside = (p, b) => p.every((v, i) => v > b.min[i] && v < b.max[i]);
export function slab(ro, rd, b) {
  let lo = -Infinity,
    hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (rd[i] === 0) {
      if (ro[i] < b.min[i] || ro[i] > b.max[i]) return null;
    } else {
      const a = (b.min[i] - ro[i]) / rd[i],
        c = (b.max[i] - ro[i]) / rd[i];
      lo = Math.max(lo, Math.min(a, c));
      hi = Math.min(hi, Math.max(a, c));
    }
  }
  return lo <= hi ? [lo, hi] : null;
}
function blocked(p, x, b) {
  if (!b) return false;
  if (inside(p, b) || inside(x, b)) return true;
  const v = x.map((a, i) => a - p[i]),
    s = slab(p, v, b);
  if (!s) return false;
  const a = Math.max(0, s[0]),
    c = Math.min(1, s[1]);
  return (
    a < c &&
    inside(
      p.map((q, i) => q + (v[i] * (a + c)) / 2),
      b,
    )
  );
}
export function buildCpu(grid, positions, alive) {
  const n = grid.nodes,
    field = new Float64Array(n ** 3),
    step = grid.min.map((v, i) => (grid.max[i] - v) / (n - 1));
  const particles = Array.from({ length: alive.length }, (_, i) => [
    positions[i * 4],
    positions[i * 4 + 1],
    positions[i * 4 + 2],
  ]);
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const p = [x, y, z].map((v, i) => grid.min[i] + step[i] * v);
        let sum = 0;
        for (let j = 0; j < alive.length; j++)
          if (alive[j]) {
            const q = particles[j];
            if (!blocked(q, p, grid.solid)) {
              const dx = p[0] - q[0],
                dy = p[1] - q[1],
                dz = p[2] - q[2],
                v = dx * dx + dy * dy + dz * dz;
              sum += Math.max(1 - v / 28 ** 2, 0) ** 3;
            }
          }
        field[x + n * (y + n * z)] = sum / normalization - 0.5;
      }
  return field;
}
function trilinear(field, n, c, u) {
  let result = 0;
  for (let k = 0; k < 8; k++) {
    const x = k & 1,
      y = (k >> 1) & 1,
      z = k >> 2;
    result +=
      field[c[0] + x + n * (c[1] + y + n * (c[2] + z))] *
      (x ? u[0] : 1 - u[0]) *
      (y ? u[1] : 1 - u[1]) *
      (z ? u[2] : 1 - u[2]);
  }
  return result;
}
export function sample(field, grid, p) {
  if (p.some((a, i) => a < grid.min[i] || a > grid.max[i])) return { value: -0.5, normal: null };
  const step = grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1)),
    w = p.map((v, i) => (v - grid.min[i]) / step[i]),
    c = w.map((a) => Math.min(grid.nodes - 2, Math.max(0, Math.floor(a)))),
    u = w.map((a, i) => a - c[i]);
  const value = trilinear(field, grid.nodes, c, u),
    g = [0, 1, 2].map((i) => {
      const a = [...u],
        b = [...u];
      a[i] = 0;
      b[i] = 1;
      return (trilinear(field, grid.nodes, c, b) - trilinear(field, grid.nodes, c, a)) / step[i];
    }),
    len = Math.hypot(...g);
  return { value, normal: len < 1e-8 ? null : g.map((v) => -v / len) };
}
export function polynomialRoots(c) {
  const epsilon = Math.max(...c.map(Math.abs)) * Number.EPSILON * 64;
  while (c.length > 1 && Math.abs(c.at(-1)) < epsilon) c = c.slice(0, -1);
  if (c.length === 1) return [];
  if (c.length === 2) return [-c[0] / c[1]];
  if (c.length === 3) {
    const [d, b, a] = c,
      disc = b * b - 4 * a * d;
    const error = Number.EPSILON * 64 * Math.max(Math.abs(b * b), Math.abs(4 * a * d), Number.MIN_VALUE);
    if (disc < -error) return [];
    if (Math.abs(disc) <= error) return [-b / (2 * a)];
    const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(disc));
    return [q / a, d / q].sort((a, b) => a - b);
  }
  const [d, c1, b1, a] = c,
    b = b1 / a,
    cc = c1 / a,
    dd = d / a,
    p = cc - (b * b) / 3,
    q = (2 * b ** 3) / 27 - (b * cc) / 3 + dd,
    disc = (q * q) / 4 + p ** 3 / 27;
  const discError =
    Number.EPSILON * 64 * Math.max(Math.abs((q * q) / 4), Math.abs(p ** 3 / 27), Number.MIN_VALUE);
  if (disc > discError) {
    const s = Math.sqrt(disc);
    return [Math.cbrt(-q / 2 + s) + Math.cbrt(-q / 2 - s) - b / 3];
  }
  if (Math.abs(disc) <= discError) {
    const u = Math.cbrt(-q / 2);
    return [2 * u - b / 3, -u - b / 3].sort((a, b) => a - b);
  }
  const r = 2 * Math.sqrt(-p / 3),
    theta = Math.acos(Math.max(-1, Math.min(1, ((3 * q) / (2 * p)) * Math.sqrt(-3 / p)))) / 3;
  return [0, 1, 2].map((i) => r * Math.cos(theta - (2 * Math.PI * i) / 3) - b / 3).sort((a, b) => a - b);
}
export function traceCpu(field, grid, ray) {
  const ro = ray.origin,
    rd = ray.direction,
    point = (t) => ro.map((v, i) => v + rd[i] * t);
  let end = ray.tMax,
    solidT = null;
  if (grid.solid) {
    if (inside(ro, grid.solid)) return {status:'complete',boundaries:[],intervals:[],waterLength:0,originMedium:'solid'};
    const s = slab(ro, rd, grid.solid);
    if (s && s[0] >= 0 && s[0] <= end && s[0] < s[1] && inside(point((s[0] + s[1]) / 2), grid.solid)) {
      solidT = s[0];
      end = solidT;
    }
  }
  const n = grid.nodes,
    step = grid.min.map((v, i) => (grid.max[i] - v) / (n - 1)),
    roots = [];
  let unresolved = false;
  // Enumerate candidate cells using per-axis projected ray coordinate ranges.
  const global = slab(ro, rd, grid),
    a = Math.max(0, global?.[0] ?? end),
    b = Math.min(end, global?.[1] ?? 0);
  if (a < b) {
    const range = [0, 1, 2].map((i) => {
      const x = (point(a)[i] - grid.min[i]) / step[i],
        y = (point(b)[i] - grid.min[i]) / step[i];
      return [Math.max(0, Math.floor(Math.min(x, y)) - 1), Math.min(n - 2, Math.floor(Math.max(x, y)))];
    });
    for (let z = range[2][0]; z <= range[2][1]; z++)
      for (let y = range[1][0]; y <= range[1][1]; y++)
        for (let x = range[0][0]; x <= range[0][1]; x++) {
          const c = [x, y, z],
            box = {
              min: c.map((v, i) => grid.min[i] + v * step[i]),
              max: c.map((v, i) => grid.min[i] + (v + 1) * step[i]),
            },
            s = slab(ro, rd, box);
          if (!s) continue;
          const t0 = Math.max(a, s[0]),
            t1 = Math.min(b, s[1]);
          if (t1 - t0 <= 1e-10) continue;
          const values = [0, 1 / 3, 2 / 3, 1].map((q) => {
            const p = point(t0 + (t1 - t0) * q),
              u = p.map((v, i) => (v - box.min[i]) / step[i]);
            return trilinear(field, n, c, u);
          });
          const [f0, f1, f2, f3] = values,
            c3 = 4.5 * (f3 - 3 * f2 + 3 * f1 - f0),
            c2 = 4.5 * (f2 - 2 * f1 + f0) - c3,
            c1 = 3 * (f1 - f0) - c2 / 3 - c3 / 9,
            coef = [f0, c1, c2, c3];
          if (coef.every((v) => Math.abs(v) < 1e-10)) {
            unresolved = true;
            continue;
          }
          for (const r of polynomialRoots(coef)) {
            if (r >= -1e-8 && r <= 1 + 1e-8)
              roots.push({ t: t0 + Math.max(0, Math.min(1, r)) * (t1 - t0), cell: x + n * (y + n * z) });
          }
        }
  }
  roots.sort((a, b) => a.t - b.t);
  const unique = roots
      .filter(
        (v, i) =>
          !i ||
          (v.t !== roots[i - 1].t &&
            !(v.cell !== roots[i - 1].cell && Math.abs(v.t - roots[i - 1].t) <= 1e-10)),
      )
      .map((r) => r.t),
    boundaries = [],
    intervals = [];
  let waterLength = 0,
    previous = 0;
  for (let i = 0; i <= unique.length; i++) {
    const t = i < unique.length ? unique[i] : end;
    if (t > previous && sample(field, grid, point((previous + t) / 2)).value > 0) {
      waterLength += t - previous;
      if (intervals.length && Math.abs(intervals.at(-1)[1] - previous) < 1e-8) intervals.at(-1)[1] = t;
      else intervals.push([previous, t]);
    }
    if (i < unique.length) {
      const next = unique[i + 1] ?? end,
        before = sample(field, grid, point((previous + t) / 2)).value > 0 ? 'water' : 'air',
        after =
          sample(field, grid, point(next > t ? (next + t) / 2 : t + Math.max(...step) * 2e-5)).value > 0
            ? 'water'
            : 'air';
      if (
        !(t === 0 && after === 'air') &&
        !(solidT !== null && Math.abs(t - solidT) < Math.max(...step) * 1e-5)
      )
        boundaries.push({
          t,
          kind: before === after ? 'tangent' : 'airWater',
          mediumBefore: t === 0 ? 'air' : before,
          mediumAfter: after,
          outwardNormal: sample(field, grid, point(t)).normal,
        });
    }
    previous = t;
  }
  if (solidT !== null) {
    const last = unique.filter((v) => v < end - Math.max(...step) * 1e-5).at(-1) ?? 0;
    boundaries.push({
      t: solidT,
      kind: 'solid',
      mediumBefore: sample(field, grid, point((last + end) / 2)).value > 0 ? 'water' : 'air',
      mediumAfter: 'solid',
      outwardNormal: null,
    });
  }
  const f = sample(field, grid, ro).value;
  return {
    status: unresolved ? 'unresolved' : 'complete',
    boundaries,
    intervals,
    waterLength,
    originMedium: f === 0 ? 'boundary' : f > 0 ? 'water' : 'air',
  };
}
export function compareTrace(gpu, cpu, step) {
  const errors = [];
  if (gpu.status !== cpu.status) errors.push(`status ${gpu.status}/${cpu.status}`);
  if (gpu.boundaries.length !== cpu.boundaries.length)
    errors.push(`events ${gpu.boundaries.length}/${cpu.boundaries.length}`);
  if (gpu.status === 'complete') {
    if (gpu.waterIntervals.length !== cpu.intervals?.length) errors.push('interval count');
    else
      for (let k = 0; k < gpu.waterIntervals.length; k++)
        for (let j = 0; j < 2; j++)
          if (Math.abs(gpu.waterIntervals[k][j] - cpu.intervals[k][j]) > 5e-4 * Math.max(1, step))
            errors.push('interval endpoint');
    if (
      Math.abs(gpu.waterIntervals.reduce((s, a) => s + a[1] - a[0], 0) - gpu.waterLength) >
      5e-4 * Math.max(1, step)
    )
      errors.push('interval sum');
  }
  if (gpu.originMedium !== cpu.originMedium) errors.push(`origin ${gpu.originMedium}/${cpu.originMedium}`);
  if (gpu.status === 'complete' && Math.abs(gpu.waterLength - cpu.waterLength) > 5e-4 * Math.max(1, step))
    errors.push(`length ${gpu.waterLength}/${cpu.waterLength}`);
  for (let i = 0; i < Math.min(gpu.boundaries.length, cpu.boundaries.length); i++) {
    const a = gpu.boundaries[i],
      b = cpu.boundaries[i];
    if (Math.abs(a.t - b.t) > 1e-4 * Math.max(1, step)) errors.push(`t[${i}] ${a.t}/${b.t}`);
    if (a.kind !== b.kind || a.mediumBefore !== b.mediumBefore || a.mediumAfter !== b.mediumAfter)
      errors.push(`medium[${i}]`);
    if (
      a.outwardNormal &&
      b.outwardNormal &&
      a.outwardNormal.reduce((s, v, j) => s + v * b.outwardNormal[j], 0) < 0.999
    )
      errors.push(`normal[${i}]`);
  }
  return errors;
}
