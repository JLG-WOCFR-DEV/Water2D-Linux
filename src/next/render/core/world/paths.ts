import { refusal, success, type Result } from '../../../contracts/common';
import { validateRayPath, type Medium, type RayPath } from '../../../contracts/surface';

export const MAX_WORLD_INTERFACES = 16;
export const WORLD_PROBE_SIDE = 15;
export const WORLD_PATH_BYTES = 32 + MAX_WORLD_INTERFACES * 32;

/** A trilinear cell restricted to a ray is cubic. Split at BOTH derivative roots so a cell can expose three interfaces.
 * Four samples are at u=0,1/3,2/3,1. Tangencies/identically-zero intervals are explicitly unresolved.
 */
export function isolateCubicRoots(samples: readonly [number, number, number, number]): Result<readonly number[]> {
  if (!samples.every(Number.isFinite)) return refusal('invalid-input', 'Nonfinite cell samples');
  const [f0, f1, f2, f3] = samples, d1 = f1 - f0, d2 = f2 - 2 * f1 + f0, d3 = f3 - 3 * f2 + 3 * f1 - f0;
  const a = 4.5 * d3, b = 4.5 * (d2 - d3), c = 3 * d1 - 1.5 * d2 + d3, d = f0;
  const scale = Math.max(...samples.map(Math.abs), 1e-20), eps = scale * 1e-12, cuts = [0, 1];
  if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d)) <= eps) return refusal('unresolved', 'Ray lies on the interface');
  if (Math.abs(a) <= eps) { if (Math.abs(b) > eps) cuts.push(-c / (2 * b)); }
  else { const delta = b * b - 3 * a * c; if (delta >= 0) cuts.push((-b - Math.sqrt(delta)) / (3 * a), (-b + Math.sqrt(delta)) / (3 * a)); }
  const partition = [...new Set(cuts.filter(value => value >= 0 && value <= 1))].sort((x, y) => x - y);
  const value = (u: number) => ((a * u + b) * u + c) * u + d;
  if (partition.slice(1, -1).some(u => Math.abs(value(u)) <= eps)) return refusal('unresolved', 'Tangent or inseparable roots');
  const roots: number[] = [];
  for (let i = 0; i < partition.length - 1; i++) {
    let lo = partition[i], hi = partition[i + 1], left = value(lo); const right = value(hi);
    if (Math.abs(left) <= eps && !roots.includes(lo)) roots.push(lo);
    if (left * right < 0) {
      for (let iteration = 0; iteration < 30; iteration++) { const mid = (lo + hi) / 2, v = value(mid); if (v * left <= 0) hi = mid; else { lo = mid; left = v; } }
      roots.push((lo + hi) / 2);
    }
    if (i === partition.length - 2 && Math.abs(right) <= eps) roots.push(partition[i + 1]);
  }
  return success(roots);
}

const medium = (kind: number, material: number): Medium => kind === 0 ? { kind: 'air' } :
  { kind: kind === 1 ? 'glass' : kind === 2 ? 'fluid' : kind === 3 ? 'opaque' : 'invalid' as never, materialId: String(material) };
/** Decode actual GPU probe paths, then apply the frozen contract to each complete path. Invalid/truncated paths stay invalid. */
export function decodeWorldPaths(bytes: ArrayBuffer, count: number, separationMetres: number, budget = MAX_WORLD_INTERFACES) {
  if (!Number.isSafeInteger(count) || count < 1 || bytes.byteLength !== count * WORLD_PATH_BYTES) throw new Error('Invalid world path packet');
  const f = new Float32Array(bytes), u = new Uint32Array(bytes), samples: { pixel: readonly [number, number]; status: number; reflections: number; reason: number; path: RayPath; validation: Result<void> }[] = [];
  for (let record = 0; record < count; record++) {
    const at = record * WORLD_PATH_BYTES / 4, hits = u[at + 4], code = u[at + 5], interfaces = [];
    if (hits > MAX_WORLD_INTERFACES) throw new Error('Corrupt interface count');
    for (let hit = 0; hit < hits; hit++) {
      const k = at + 8 + hit * 8;
      interfaces.push({ tMetres: f[k], outwardNormal: [f[k + 1], f[k + 2], f[k + 3]] as const, before: medium(u[k + 4], u[k + 5]), after: medium(u[k + 6], u[k + 7]) });
    }
    const path: RayPath = { initialMedium: medium(f[at], f[at + 1]), endMetres: f[at + 2], endKind: f[at + 3] === 1 ? 'opaque' : 'range-end', interfaces };
    const status = code & 15, validation = status ? refusal(status === 1 ? 'overflow' : 'unresolved', 'GPU path explicitly incomplete') : validateRayPath(path, budget, separationMetres);
    samples.push({ pixel: [u[at + 6], u[at + 7]], status, reflections: (code >>> 4) & 255, reason: code >>> 16, path, validation });
  }
  return samples;
}
