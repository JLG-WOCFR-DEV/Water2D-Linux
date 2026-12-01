import type { Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** Linear phi=0 crossing, independent of pressure and particle percentiles (user protocol, 17 October 2026). */
export function remotePhiSurface(phi: Float32Array, layout: ApicLayout, radiusMetres: number) {
  const { dims, lo, hi, originMetres: origin, dxMetres: dx } = layout;
  const heights: number[] = [];
  if (phi.length !== dims[0] * dims[1] * dims[2]) throw new RangeError('Level set does not match layout');
  if (!phi.every(Number.isFinite)) throw new RangeError('Non-finite level set');
  for (let z = Math.ceil(lo[2] - 0.5); z + 0.5 <= hi[2]; z++)
    for (let x = Math.ceil(lo[0] - 0.5); x + 0.5 <= hi[0]; x++) {
      if (Math.hypot(origin[0] + (x + 0.5) * dx, origin[2] + (z + 0.5) * dx) <= 3 * radiusMetres) continue;
      for (let y = Math.floor(hi[1] - 0.5) - 1; y >= Math.ceil(lo[1] - 0.5); y--) {
        const index = x + dims[0] * (y + dims[1] * z),
          lower = phi[index],
          upper = phi[index + dims[0]];
        if (!(lower < 0 && upper >= 0)) continue;
        // The stencil's minimum theta=0.1 stabilises pressure; it must not displace a geometric zero crossing.
        const theta = lower / (lower - upper);
        heights.push(origin[1] + (y + 0.5 + theta) * dx);
        break;
      }
    }
  if (!heights.length) throw new Error('No remote ghost-fluid surface columns');
  return {
    meanM: heights.reduce((sum, height) => sum + height, 0) / heights.length,
    minM: Math.min(...heights),
    maxM: Math.max(...heights),
    columns: heights.length,
  };
}

/** Same strict centre-in-sphere predicate as WGSL bodyAt; every selected voxel has unit volume. */
export function voxelVolumeCells(centerCells: Vec3, radiusCells: number): number {
  if (!centerCells.every(Number.isFinite) || !Number.isFinite(radiusCells) || radiusCells <= 0)
    throw new RangeError('Invalid sphere');
  const lo = centerCells.map((c) => Math.floor(c - radiusCells - 0.5));
  const hi = centerCells.map((c) => Math.ceil(c + radiusCells - 0.5));
  let volume = 0;
  for (let z = lo[2]; z <= hi[2]; z++)
    for (let y = lo[1]; y <= hi[1]; y++)
      for (let x = lo[0]; x <= hi[0]; x++) {
        if (
          Math.hypot(x + 0.5 - centerCells[0], y + 0.5 - centerCells[1], z + 0.5 - centerCells[2]) <
          radiusCells
        )
          volume++;
      }
  return volume;
}

/** Exact spherical-cap volume; depth measured up from the bottom, in the same units as radius. */
export function submergedSphereVolume(radius: number, depth: number): number {
  const h = Math.min(2 * radius, Math.max(0, depth));
  return (Math.PI * h * h * (3 * radius - h)) / 3;
}

/** CPU oracle for the fixed-order Fibonacci quadrature; never supplied as a force to the solver. */
export function pressureQuadratureReference(
  center: Vec3,
  radius: number,
  pressureAt: (point: Vec3) => number,
  count = 256,
): Vec3 {
  const force = [0, 0, 0],
    area = (4 * Math.PI * radius * radius) / count;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count,
      radial = Math.sqrt(1 - y * y),
      angle = i * Math.PI * (3 - Math.sqrt(5));
    const normal = [Math.cos(angle) * radial, y, Math.sin(angle) * radial];
    const point = normal.map((n, a) => center[a] + radius * n) as unknown as Vec3;
    const pressure = pressureAt(point);
    for (let a = 0; a < 3; a++) force[a] -= pressure * normal[a] * area;
  }
  return force as unknown as Vec3;
}

/** Diagnostic phases, not fitted to buoyancy results; includes axial and diagonal sub-cell translations. */
export const BODY_DIAGNOSTIC_PHASES: readonly Vec3[] = [
  [0, 0, 0],
  [0.25, 0, 0],
  [0.5, 0, 0],
  [0.75, 0, 0],
  [0, 0.25, 0],
  [0, 0.5, 0],
  [0, 0.75, 0],
  [0.25, 0.25, 0.25],
  [0.5, 0.5, 0.5],
  [0.75, 0.75, 0.75],
  [0.25, 0.5, 0.75],
  [0.75, 0.5, 0.25],
];
export function voxelVolumeDiagnostic() {
  return [1.47, 1.76].flatMap((radiusCells) =>
    BODY_DIAGNOSTIC_PHASES.map((centerCells) => {
      const trueVolume = (4 / 3) * Math.PI * radiusCells ** 3,
        voxelVolume = voxelVolumeCells(centerCells, radiusCells);
      return { radiusCells, centerCells, voxelVolume, trueVolume, ratio: voxelVolume / trueVolume };
    }),
  );
}
