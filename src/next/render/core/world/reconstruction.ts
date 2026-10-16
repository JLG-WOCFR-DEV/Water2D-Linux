import type { Aabb, Vec3 } from '../../../contracts/common';

export interface WorldParticleSnapshot {
  /** Owned SI positions x,y,z,w, in fixed particle order. No legacy-world snapshot is silently reinterpreted. */
  readonly positions: ArrayLike<number>;
  readonly count: number;
  readonly particleVolumeMetres3: number;
  readonly simulationDxMetres: number;
  readonly simulationOriginMetres: Vec3;
  readonly simulationDims: readonly [number, number, number];
}
export interface WorldGrid {
  readonly dims: readonly [number, number, number];
  /** Domain of the declared trilinear interpolant, from first to last node centre. */
  readonly bounds: Aabb;
  readonly dxMetres: number;
  readonly values: Float32Array<ArrayBuffer>;
  readonly bandMetres: number;
  readonly quantizationError: number;
  readonly lipschitzUpper: number;
}
const indexOf = (x: number, y: number, z: number, dims: readonly number[]) => (z * dims[1] + y) * dims[0] + x;
/** Same cardinal quadratic B-spline as APIC; h is the simulation cell size, not the finer sampling interval. */
export function quadraticSpline(value: number): number {
  const x = Math.abs(value);
  return x < 0.5 ? 0.75 - x * x : x < 1.5 ? 0.5 * (1.5 - x) ** 2 : 0;
}

/** CPU reference over a frozen snapshot: sample at half the simulation dx, splat in fixed particle order. */
export function reconstructWorldDensity(snapshot: WorldParticleSnapshot) {
  const h = snapshot.simulationDxMetres, dxMetres = h / 2;
  const dims = snapshot.simulationDims.map(value => value * 2) as [number, number, number];
  const cells = dims[0] * dims[1] * dims[2];
  if (!Number.isFinite(h) || h <= 0 || !Number.isFinite(snapshot.particleVolumeMetres3) || snapshot.particleVolumeMetres3 <= 0
    || !Number.isSafeInteger(snapshot.count) || snapshot.count < 1 || snapshot.positions.length < snapshot.count * 4
    || !snapshot.simulationOriginMetres.every(Number.isFinite) || dims.some(value => !Number.isSafeInteger(value) || value < 4)
    || !Number.isSafeInteger(cells) || cells > 2_000_000) throw new Error('Invalid or over-budget SI world snapshot');
  const bounds: Aabb = { min: snapshot.simulationOriginMetres.map(value => value + 0.5 * dxMetres) as unknown as Vec3,
    max: snapshot.simulationOriginMetres.map((value, axis) => value + (dims[axis] - 0.5) * dxMetres) as unknown as Vec3 };
  const density = new Float64Array(cells), scale = snapshot.particleVolumeMetres3 / h ** 3;
  for (let particle = 0; particle < snapshot.count; particle++) {
    const p = [0, 1, 2].map(axis => snapshot.positions[particle * 4 + axis]);
    // The supplied guard region must contain the entire kernel: otherwise mass would be silently clipped.
    if (p.some((value, axis) => !Number.isFinite(value) || value - 1.5 * h < snapshot.simulationOriginMetres[axis]
      || value + 1.5 * h > snapshot.simulationOriginMetres[axis] + dims[axis] * dxMetres)) throw new Error('Particle kernel leaves the snapshot domain');
    const first = p.map((value, axis) => Math.max(0, Math.ceil((value - 1.5 * h - bounds.min[axis]) / dxMetres)));
    const last = p.map((value, axis) => Math.min(dims[axis] - 1, Math.floor((value + 1.5 * h - bounds.min[axis]) / dxMetres)));
    for (let z = first[2]; z <= last[2]; z++) {
      const wz = quadraticSpline((bounds.min[2] + z * dxMetres - p[2]) / h);
      for (let y = first[1]; y <= last[1]; y++) {
        const wy = quadraticSpline((bounds.min[1] + y * dxMetres - p[1]) / h) * wz;
        for (let x = first[0]; x <= last[0]; x++) density[indexOf(x, y, z, dims)] += scale * wy * quadraticSpline((bounds.min[0] + x * dxMetres - p[0]) / h);
      }
    }
  }
  return { dims, bounds, dxMetres, density };
}

/** Godunov update in 3D: solve sum(max(u-a_i,0)^2)=h², sorted neighbours (Zhao §2.1, equations 2.5–2.6).
 * Primary preprint read 16 October 2026: https://graphics.stanford.edu/courses/cs468-03-fall/Papers/zhao_fastsweep1.pdf
 */
export function eikonalUpdate(a: number, b: number, c: number, h: number): number {
  if (a > b) [a, b] = [b, a]; if (b > c) [b, c] = [c, b]; if (a > b) [a, b] = [b, a];
  let u = a + h;
  if (u > b) u = (a + b + Math.sqrt(Math.max(0, 2 * h * h - (a - b) ** 2))) / 2;
  if (u > c) u = (a + b + c + Math.sqrt(Math.max(0, 3 * h * h - (a - b) ** 2 - (a - c) ** 2 - (b - c) ** 2))) / 3;
  return u;
}

/** Narrow-band numerical signed distance of the density reconstruction, not a certificate of the continuous fluid. */
export function redistanceWorldDensity(grid: ReturnType<typeof reconstructWorldDensity>): WorldGrid {
  const { dims, bounds, dxMetres: h, density } = grid, [nx, ny, nz] = dims, count = nx * ny * nz;
  if (density.length !== count || density.some(value => !Number.isFinite(value) || value < 0) || !(h > 0)) throw new Error('Invalid density grid');
  // Half the reconstructed rest density is a visual reconstruction choice, not a new liquid property.
  const potential = density.map(value => 0.5 - value), bandMetres = 6 * h, distance = new Float64Array(count).fill(bandMetres), fixed = new Uint8Array(count);
  const strides = [1, nx, nx * ny];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = indexOf(x, y, z, dims), coordinates = [x, y, z], value = potential[i];
    if (value === 0) { distance[i] = 0; fixed[i] = 1; continue; }
    let inverseSquared = 0;
    for (let axis = 0; axis < 3; axis++) {
      let nearest = Infinity;
      for (const sign of [-1, 1]) if (coordinates[axis] + sign >= 0 && coordinates[axis] + sign < dims[axis]) {
        const other = potential[i + sign * strides[axis]];
        if (value * other <= 0) nearest = Math.min(nearest, h * Math.abs(value) / (Math.abs(value) + Math.abs(other)));
      }
      if (nearest < Infinity) inverseSquared += 1 / nearest ** 2;
    }
    if (inverseSquared > 0) { distance[i] = 1 / Math.sqrt(inverseSquared); fixed[i] = 1; }
  }
  // Two cycles of all 2³ causal orderings; bounded, deterministic, frozen interpolated boundary nodes.
  for (let cycle = 0; cycle < 2; cycle++) for (let ordering = 0; ordering < 8; ordering++) {
    for (let kz = 0; kz < nz; kz++) for (let ky = 0; ky < ny; ky++) for (let kx = 0; kx < nx; kx++) {
      const x = ordering & 1 ? nx - 1 - kx : kx, y = ordering & 2 ? ny - 1 - ky : ky, z = ordering & 4 ? nz - 1 - kz : kz;
      const i = indexOf(x, y, z, dims);
      if (fixed[i]) continue;
      const a = Math.min(x ? distance[i - 1] : bandMetres, x < nx - 1 ? distance[i + 1] : bandMetres);
      const b = Math.min(y ? distance[i - nx] : bandMetres, y < ny - 1 ? distance[i + nx] : bandMetres);
      const c = Math.min(z ? distance[i - nx * ny] : bandMetres, z < nz - 1 ? distance[i + nx * ny] : bandMetres);
      distance[i] = Math.min(distance[i], eikonalUpdate(a, b, c, h));
    }
  }
  const values = new Float32Array(count); let quantizationError = 0;
  for (let i = 0; i < count; i++) { const signed = Math.min(distance[i], bandMetres) * (potential[i] < 0 ? -1 : 1); values[i] = signed; quantizationError = Math.max(quantizationError, Math.abs(values[i] - signed)); }
  // Every partial derivative of a trilinear cell is a convex combination of its parallel edge slopes.
  const gradientBounds = [0, 0, 0];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = indexOf(x, y, z, dims), coordinates = [x, y, z];
    for (let axis = 0; axis < 3; axis++) if (coordinates[axis] + 1 < dims[axis]) gradientBounds[axis] = Math.max(gradientBounds[axis], Math.abs(values[i + strides[axis]] - values[i]) / h);
  }
  return { dims, bounds, dxMetres: h, values, bandMetres, quantizationError, lipschitzUpper: Math.max(1, Math.hypot(...gradientBounds)) };
}

/** Declared trilinear reconstruction; outside support stays unknown. */
export function sampleWorldField(grid: WorldGrid, point: Vec3): number | null {
  if (point.some((value, axis) => !Number.isFinite(value) || value < grid.bounds.min[axis] || value > grid.bounds.max[axis])) return null;
  const coordinate = point.map((value, axis) => (value - grid.bounds.min[axis]) / grid.dxMetres), base = coordinate.map((value, axis) => Math.min(grid.dims[axis] - 2, Math.floor(value)));
  const fraction = coordinate.map((value, axis) => value - base[axis]); let value = 0;
  for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) value += grid.values[indexOf(base[0] + x, base[1] + y, base[2] + z, grid.dims)]
    * (x ? fraction[0] : 1 - fraction[0]) * (y ? fraction[1] : 1 - fraction[1]) * (z ? fraction[2] : 1 - fraction[2]);
  return value;
}
