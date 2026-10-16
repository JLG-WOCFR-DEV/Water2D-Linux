import type { Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** Vertical zero crossing used by the ghost-fluid solver; no pressure or particle percentile enters this measurement. */
export function remoteGhostSurface(phi: Float32Array, layout: ApicLayout, radiusMetres: number) {
  const { dims, lo, hi, originMetres: origin, dxMetres: dx } = layout;
  const heights: number[] = [];
  if (phi.length !== dims[0] * dims[1] * dims[2]) throw new RangeError('Level set does not match layout');
  for (let z = Math.ceil(lo[2] - 0.5); z + 0.5 <= hi[2]; z++) for (let x = Math.ceil(lo[0] - 0.5); x + 0.5 <= hi[0]; x++) {
    if (Math.hypot(origin[0] + (x + 0.5) * dx, origin[2] + (z + 0.5) * dx) <= 3 * radiusMetres) continue;
    for (let y = Math.floor(hi[1] - 0.5) - 1; y >= Math.ceil(lo[1] - 0.5); y--) {
      const index = x + dims[0] * (y + dims[1] * z), lower = phi[index], upper = phi[index + dims[0]];
      if (!(lower < 0 && upper >= 0)) continue;
      // Same clamp as ghostTheta: this is the solver's pressure-zero interface, including its minimum face fraction.
      const theta = Math.min(1, Math.max(0.1, lower / (lower - upper)));
      heights.push(origin[1] + (y + 0.5 + theta) * dx); break;
    }
  }
  if (!heights.length) throw new Error('No remote ghost-fluid surface columns');
  return { meanM: heights.reduce((sum, height) => sum + height, 0) / heights.length,
    minM: Math.min(...heights), maxM: Math.max(...heights), columns: heights.length };
}

/** Same strict centre-in-sphere predicate as WGSL bodyAt; every selected voxel has unit volume. */
export function voxelVolumeCells(centerCells: Vec3, radiusCells: number): number {
  if (!centerCells.every(Number.isFinite) || !Number.isFinite(radiusCells) || radiusCells <= 0) throw new RangeError('Invalid sphere');
  const lo = centerCells.map(c => Math.floor(c - radiusCells - 0.5));
  const hi = centerCells.map(c => Math.ceil(c + radiusCells - 0.5));
  let volume = 0;
  for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
    if (Math.hypot(x + 0.5 - centerCells[0], y + 0.5 - centerCells[1], z + 0.5 - centerCells[2]) < radiusCells) volume++;
  }
  return volume;
}

/** Exact spherical-cap volume; depth measured up from the bottom, in the same units as radius. */
export function submergedSphereVolume(radius: number, depth: number): number {
  const h = Math.min(2 * radius, Math.max(0, depth));
  return Math.PI * h * h * (3 * radius - h) / 3;
}

/** Exact area of a disk intersected with an axis-aligned rectangle (same length units). */
export function diskRectangleArea(radius: number, min: readonly [number, number], max: readonly [number, number]): number {
  if (!Number.isFinite(radius) || radius < 0 || ![...min, ...max].every(Number.isFinite)
    || min[0] > max[0] || min[1] > max[1]) throw new RangeError('Invalid disk rectangle');
  if (radius === 0) return 0;
  // Integral from (0,0) to (x,y). Reflection keeps the primitive valid in every quadrant.
  const primitive = (x: number, y: number) => {
    const a = Math.min(radius, Math.abs(x)), b = Math.min(radius, Math.abs(y));
    const split = Math.sqrt(Math.max(0, radius * radius - b * b));
    let area = a * b;
    if (a > split) {
      const circularIntegral = (u: number) => 0.5 * (u * Math.sqrt(Math.max(0, radius * radius - u * u))
        + radius * radius * Math.asin(Math.min(1, u / radius)));
      area = b * split + circularIntegral(a) - circularIntegral(split);
    }
    return Math.sign(x) * Math.sign(y) * area;
  };
  const area = primitive(max[0], max[1]) - primitive(min[0], max[1])
    - primitive(max[0], min[1]) + primitive(min[0], min[1]);
  return Math.min((max[0] - min[0]) * (max[1] - min[1]), Math.max(0, area));
}

/** Fluid fraction of one unit MAC face: exact sphere/plane disk area, not corner sampling. */
export function sphereFaceOpenFraction(center: Vec3, radius: number, axis: 0 | 1 | 2, faceCenter: Vec3): number {
  if (!center.every(Number.isFinite) || !faceCenter.every(Number.isFinite) || !Number.isFinite(radius)
    || radius <= 0 || ![0, 1, 2].includes(axis)) throw new RangeError('Invalid sphere face');
  const distance = faceCenter[axis] - center[axis];
  if (Math.abs(distance) >= radius) return 1;
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const x = faceCenter[u] - center[u], y = faceCenter[v] - center[v];
  const diskRadius = Math.sqrt(radius * radius - distance * distance);
  return Math.min(1, Math.max(0, 1 - diskRectangleArea(diskRadius, [x - 0.5, y - 0.5], [x + 0.5, y + 0.5])));
}

/** CPU oracle for the fixed-order Fibonacci quadrature; never supplied as a force to the solver. */
export function pressureQuadratureReference(center: Vec3, radius: number, pressureAt: (point: Vec3) => number, count = 256): Vec3 {
  const force = [0, 0, 0], area = 4 * Math.PI * radius * radius / count;
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * (i + 0.5) / count, radial = Math.sqrt(1 - y * y), angle = i * Math.PI * (3 - Math.sqrt(5));
    const normal = [Math.cos(angle) * radial, y, Math.sin(angle) * radial];
    const point = normal.map((n, a) => center[a] + radius * n) as unknown as Vec3;
    const pressure = pressureAt(point);
    for (let a = 0; a < 3; a++) force[a] -= pressure * normal[a] * area;
  }
  return force as unknown as Vec3;
}

/** Diagnostic phases, not fitted to buoyancy results; includes axial and diagonal sub-cell translations. */
export const BODY_DIAGNOSTIC_PHASES: readonly Vec3[] = [
  [0, 0, 0], [0.25, 0, 0], [0.5, 0, 0], [0.75, 0, 0], [0, 0.25, 0], [0, 0.5, 0], [0, 0.75, 0],
  [0.25, 0.25, 0.25], [0.5, 0.5, 0.5], [0.75, 0.75, 0.75], [0.25, 0.5, 0.75], [0.75, 0.5, 0.25],
];
export function voxelVolumeDiagnostic() {
  return [1.47, 1.76].flatMap(radiusCells => BODY_DIAGNOSTIC_PHASES.map(centerCells => {
    const trueVolume = 4 / 3 * Math.PI * radiusCells ** 3, voxelVolume = voxelVolumeCells(centerCells, radiusCells);
    return { radiusCells, centerCells, voxelVolume, trueVolume, ratio: voxelVolume / trueVolume };
  }));
}
