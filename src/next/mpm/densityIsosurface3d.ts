import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { ExteriorVolumeGrid3d } from './exteriorVolumeField3d';

type Point = readonly [number, number, number];
const corners: readonly Point[] = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
// The same face diagonal is used on both sides of every neighboring cube.
const tetrahedra = [
  [0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7],
  [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7],
] as const;
const maxTetraEvaluations = 8_000_000;
const maxTriangles = 100_000;

export interface DensityIsosurface3d {
  readonly isoDensity: number;
  readonly targetVolumeCubicMetres: number;
  /** Volume enclosed by the piecewise-linear interpolant, not an occupancy count. */
  readonly enclosedVolumeCubicMetres: number;
  readonly meshVolumeCubicMetres: number;
  readonly triangleCount: number;
  readonly edgeCount: number;
  /** Outward-oriented world-space triangle soup, nine f32 values per triangle. */
  readonly triangles: Float32Array<ArrayBuffer>;
}

const lerp = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const tetraVolume = (a: Point, b: Point, c: Point, d: Point): number => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
  return Math.abs(ux * (vy * wz - vz * wy) - uy * (vx * wz - vz * wx)
    + uz * (vx * wy - vy * wx)) / 6;
};

function cutTetra(points: readonly Point[], values: readonly number[], iso: number): {
  volume: number; triangles: readonly (readonly [Point, Point, Point])[];
  inside: readonly Point[]; outside: readonly Point[];
} {
  const insideIds = [0, 1, 2, 3].filter(index => values[index] > iso);
  const outsideIds = [0, 1, 2, 3].filter(index => values[index] <= iso);
  const inside = insideIds.map(index => points[index]);
  const outside = outsideIds.map(index => points[index]);
  if (inside.length === 0) return { volume: 0, triangles: [], inside, outside };
  if (inside.length === 4) return { volume: tetraVolume(...points as [Point, Point, Point, Point]),
    triangles: [], inside, outside };
  const edge = (i: number, j: number): Point =>
    lerp(points[i], points[j], (values[i] - iso) / (values[i] - values[j]));
  if (inside.length === 1) {
    const a = insideIds[0];
    const [p, q, r] = outsideIds.map(j => edge(a, j));
    return { volume: tetraVolume(points[a], p, q, r), triangles: [[p, q, r]], inside, outside };
  }
  if (inside.length === 3) {
    const a = outsideIds[0];
    const [p, q, r] = insideIds.map(j => edge(a, j));
    return { volume: tetraVolume(...points as [Point, Point, Point, Point])
      - tetraVolume(points[a], p, q, r), triangles: [[p, q, r]], inside, outside };
  }
  const [a, b] = insideIds, [c, d] = outsideIds;
  const p = edge(a, c), q = edge(a, d), r = edge(b, c), s = edge(b, d);
  return { volume: tetraVolume(points[a], points[b], p, q)
    + tetraVolume(points[b], p, q, s) + tetraVolume(points[b], p, r, s),
  triangles: [[p, q, s], [p, s, r]], inside, outside };
}

/** Bounded CPU reconstruction diagnostic over the GPU field's voxel centres.
 * It calibrates against the CURRENT material volume; it cannot repair drift in
 * the solver or establish temporal continuity, contact quality, or a signed distance. */
export function extractDensityIsosurface3d(grid: ExteriorVolumeGrid3d,
  density: Float32Array, targetVolumeCubicMetres: number): Result<DensityIsosurface3d> {
  if (!grid || !Array.isArray(grid.dimensions) || grid.dimensions.length !== 3
    || grid.dimensions.some(size => !Number.isSafeInteger(size) || size < 3 || size > 64)
    || !Array.isArray(grid.originMetres) || grid.originMetres.length !== 3
    || grid.originMetres.some(value => !Number.isFinite(value))
    || !Number.isFinite(grid.voxelSizeMetres) || grid.voxelSizeMetres <= 0
    || !Number.isFinite(grid.voxelSizeMetres ** 3) || grid.voxelSizeMetres ** 3 <= 0
    || grid.originMetres.some(value => !Number.isFinite(Math.fround(value + 0.5 * grid.voxelSizeMetres))
      || !(Math.fround(value + 1.5 * grid.voxelSizeMetres)
        > Math.fround(value + 0.5 * grid.voxelSizeMetres)))
    || !Number.isFinite(targetVolumeCubicMetres) || targetVolumeCubicMetres <= 0
    || density?.length !== grid.dimensions[0] * grid.dimensions[1] * grid.dimensions[2]
    || density.some(value => !Number.isFinite(value) || value < 0)) {
    return refusal('invalid-input', 'Isosurface needs a finite nonnegative 3D density and positive target volume');
  }
  const [nx, ny, nz] = grid.dimensions;
  const cubes = (nx - 1) * (ny - 1) * (nz - 1);
  if (cubes * 6 * 33 > maxTetraEvaluations) {
    return refusal('budget', 'Isosurface calibration exceeds bounded tetrahedron work');
  }
  let maximum = 0;
  for (const value of density) maximum = Math.max(maximum, value);
  if (!(maximum > 0)) return refusal('unresolved', 'Density field has no liquid support');
  const offset = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const sampleCube = (x: number, y: number, z: number): number[] => corners.map(([dx, dy, dz]) =>
    density[offset(x + dx, y + dy, z + dz)]);
  const voxelVolume = grid.voxelSizeMetres ** 3;
  const volumeAt = (iso: number): number => {
    let total = 0;
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const values = sampleCube(x, y, z);
        if (Math.max(...values) <= iso) continue;
        if (Math.min(...values) > iso) { total += voxelVolume; continue; }
        for (const ids of tetrahedra) {
          total += cutTetra(ids.map(id => corners[id]), ids.map(id => values[id]), iso).volume
            * voxelVolume;
        }
      }
    return total;
  };
  const available = volumeAt(0);
  if (targetVolumeCubicMetres > available * (1 + 1e-8)) {
    return refusal('unresolved', 'Physical target volume exceeds finite density support');
  }
  let low = 0, high = maximum, iso = 0, volume = available;
  for (let iteration = 0; iteration < 32; iteration++) {
    iso = (low + high) / 2;
    volume = volumeAt(iso);
    if (Math.abs(volume - targetVolumeCubicMetres) <= 1e-6 * targetVolumeCubicMetres) break;
    if (volume > targetVolumeCubicMetres) low = iso; else high = iso;
  }
  if (Math.abs(volume - targetVolumeCubicMetres) > 1e-5 * targetVolumeCubicMetres) {
    return refusal('unresolved', 'Piecewise-linear density cannot match the physical volume');
  }
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      if ((x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1)
        && density[offset(x, y, z)] >= iso) {
        return refusal('unresolved', 'Isosurface reaches the finite field boundary');
      }
    }
  const triangles: number[] = [];
  const origin = grid.originMetres as Vec3, h = grid.voxelSizeMetres;
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++)
    for (let x = 0; x < nx - 1; x++) {
      const values = sampleCube(x, y, z);
      if (Math.max(...values) <= iso || Math.min(...values) > iso) continue;
      for (const ids of tetrahedra) {
        const cut = cutTetra(ids.map(id => corners[id]), ids.map(id => values[id]), iso);
        if (!cut.triangles.length) continue;
        const mean = (points: readonly Point[]): Point => [0, 1, 2].map(axis =>
          points.reduce((sum, point) => sum + point[axis], 0) / points.length) as unknown as Point;
        const a = mean(cut.inside), b = mean(cut.outside);
        const outward: Point = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        for (const triangle of cut.triangles) {
          const [p, q, r] = triangle;
          const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
          const vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
          const facing = (uy * vz - uz * vy) * outward[0]
            + (uz * vx - ux * vz) * outward[1] + (ux * vy - uy * vx) * outward[2];
          if (Math.abs(facing) <= 1e-15) continue;
          for (const point of facing > 0 ? [p, q, r] : [p, r, q]) {
            triangles.push(origin[0] + (x + point[0] + 0.5) * h,
              origin[1] + (y + point[1] + 0.5) * h,
              origin[2] + (z + point[2] + 0.5) * h);
          }
          if (triangles.length / 9 > maxTriangles) {
            return refusal('budget', 'Isosurface exceeds bounded triangle output');
          }
        }
      }
    }
  const mesh = new Float32Array(triangles);
  let signedMeshVolume = 0;
  for (let index = 0; index < mesh.length; index += 9) {
    const ax = mesh[index] - origin[0], ay = mesh[index + 1] - origin[1], az = mesh[index + 2] - origin[2];
    const bx = mesh[index + 3] - origin[0], by = mesh[index + 4] - origin[1], bz = mesh[index + 5] - origin[2];
    const cx = mesh[index + 6] - origin[0], cy = mesh[index + 7] - origin[1], cz = mesh[index + 8] - origin[2];
    signedMeshVolume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx)
      + az * (bx * cy - by * cx)) / 6;
  }
  if (!mesh.length || Math.abs(signedMeshVolume - volume) > 1e-3 * targetVolumeCubicMetres) {
    return refusal('unresolved', 'Extracted mesh does not close around the calibrated volume');
  }
  const bits = new Uint32Array(mesh.buffer);
  const vertexKey = (offset: number) => `${bits[offset]}:${bits[offset + 1]}:${bits[offset + 2]}`;
  const edges = new Map<string, { count: number; orientation: number }>();
  for (let index = 0; index < bits.length; index += 9) {
    const vertices = [vertexKey(index), vertexKey(index + 3), vertexKey(index + 6)];
    for (let side = 0; side < 3; side++) {
      const a = vertices[side], b = vertices[(side + 1) % 3];
      if (a === b) return refusal('unresolved', 'Isosurface contains a collapsed mesh edge');
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const record = edges.get(key) ?? { count: 0, orientation: 0 };
      record.count++; record.orientation += a < b ? 1 : -1;
      edges.set(key, record);
    }
  }
  if ([...edges.values()].some(edge => edge.count !== 2 || edge.orientation !== 0)) {
    return refusal('unresolved', 'Isosurface has an open, duplicated or misoriented edge');
  }
  return success({ isoDensity: iso, targetVolumeCubicMetres,
    enclosedVolumeCubicMetres: volume, meshVolumeCubicMetres: signedMeshVolume,
    triangleCount: mesh.length / 9, edgeCount: edges.size, triangles: mesh });
}
