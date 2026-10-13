/** Common-voxel RF-31 probes for a material MPM snapshot. These fields share
 * coordinates but do not yet implement blur/redistance or an exact SDF. */
import type { MpmReferenceNodeMass } from './mpmReference';
import { buildParticleEllipsoids3d, type ParticleMaterial3d } from './particleDeformationVolume3d';

export interface Rf31CommonGrid3d {
  readonly dimensions: readonly [number, number, number];
  readonly min: readonly [number, number, number];
  readonly voxelSize: number;
}

function validateGrid(grid: Rf31CommonGrid3d): number {
  const cells = grid.dimensions.reduce((product, value) => product * value, 1);
  if (grid.dimensions.some(value => !Number.isSafeInteger(value) || value < 1)
    || grid.min.some(value => !Number.isFinite(value))
    || !Number.isFinite(grid.voxelSize) || grid.voxelSize <= 0
    || !Number.isSafeInteger(cells) || cells > 2_000_000) {
    throw new RangeError('Invalid RF-31 common grid');
  }
  return cells;
}

/** Potential = 0.5ρ₀ − interpolated MPM nodal mass/dx³; negative is liquid.
 * The threshold is fixed across frames and is not calibrated to a target
 * volume. Only a single transfer channel is admitted for this first probe. */
export function sampleMpmNodeMassPotential3d(grid: Rf31CommonGrid3d,
nodes: MpmReferenceNodeMass, restDensity: number): Float64Array<ArrayBuffer> {
  const cells = validateGrid(grid);
  if (nodes.dimensions.length !== 3 || nodes.dimensions.some(value => !Number.isSafeInteger(value)
    || value < 2) || nodes.origin.length !== 3 || nodes.origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(nodes.dx) || nodes.dx <= 0 || nodes.channels !== 1
    || nodes.mass.length !== nodes.dimensions.reduce((product, value) => product * value, 1)
    || !Number.isFinite(restDensity) || restDensity <= 0) {
    throw new RangeError('Invalid MPM mass lattice for RF-31');
  }
  const field = new Float64Array(cells), [nx, ny, nz] = grid.dimensions;
  let cell = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, cell++) {
    const position = [x, y, z].map((value, axis) => grid.min[axis]
      + (value + 0.5) * grid.voxelSize);
    const base = position.map((value, axis) => Math.floor((value - nodes.origin[axis]) / nodes.dx));
    const fraction = position.map((value, axis) => (value - nodes.origin[axis]) / nodes.dx - base[axis]);
    let mass = 0;
    for (let dz = 0; dz <= 1; dz++) for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
      const ix = base[0] + dx, iy = base[1] + dy, iz = base[2] + dz;
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nodes.dimensions[0]
        || iy >= nodes.dimensions[1] || iz >= nodes.dimensions[2]) continue;
      const weight = (dx ? fraction[0] : 1 - fraction[0])
        * (dy ? fraction[1] : 1 - fraction[1])
        * (dz ? fraction[2] : 1 - fraction[2]);
      mass += weight * nodes.mass[(iz * nodes.dimensions[1] + iy) * nodes.dimensions[0] + ix];
    }
    field[cell] = 0.5 * restDensity - mass / nodes.dx ** 3;
  }
  return field;
}

/** Union of material ellipsoid implicit functions on the same voxel lattice.
 * The sign describes coverage; outside values are not Euclidean distances. */
export function sampleMaterialEllipsoidPotential3d(grid: Rf31CommonGrid3d,
particles: readonly ParticleMaterial3d[]): Float64Array<ArrayBuffer> {
  const cells = validateGrid(grid), [nx, ny] = grid.dimensions;
  const field = new Float64Array(cells); field.fill(1);
  const { ellipsoids } = buildParticleEllipsoids3d(particles);
  for (const ellipsoid of ellipsoids) {
    const low = ellipsoid.p.map((value, axis) => Math.max(0,
      Math.floor((value - ellipsoid.extent[axis] - grid.min[axis]) / grid.voxelSize)));
    const high = ellipsoid.p.map((value, axis) => Math.min(grid.dimensions[axis] - 1,
      Math.ceil((value + ellipsoid.extent[axis] - grid.min[axis]) / grid.voxelSize)));
    for (let z = low[2]; z <= high[2]; z++) {
      const rz = grid.min[2] + (z + 0.5) * grid.voxelSize - ellipsoid.p[2];
      for (let y = low[1]; y <= high[1]; y++) {
        const ry = grid.min[1] + (y + 0.5) * grid.voxelSize - ellipsoid.p[1];
        for (let x = low[0]; x <= high[0]; x++) {
          const rx = grid.min[0] + (x + 0.5) * grid.voxelSize - ellipsoid.p[0];
          const inverse = ellipsoid.inverse;
          const ux = inverse[0] * rx + inverse[1] * ry + inverse[2] * rz;
          const uy = inverse[3] * rx + inverse[4] * ry + inverse[5] * rz;
          const uz = inverse[6] * rx + inverse[7] * ry + inverse[8] * rz;
          const potential = (ux * ux + uy * uy + uz * uz) / ellipsoid.radius ** 2 - 1;
          const index = (z * ny + y) * nx + x;
          field[index] = Math.min(field[index], potential);
        }
      }
    }
  }
  return field;
}

export interface Rf31MaterialCoverage3d {
  /** Half-coverage iso potential; negative means >50% of subcell centers covered. */
  readonly potential: Float64Array<ArrayBuffer>;
  readonly integratedVolume: number;
  readonly halfCoverageVolume: number;
  readonly partiallyCoveredCells: number;
  readonly samplesPerAxis: 2 | 3;
}

/** Research-only voxel integration of the ellipsoid union. A bit mask retains
 * subcell occupancy across overlapping particles, so overlap is counted once.
 * This is antialiasing evidence, not a signed-distance field or GPU algorithm. */
export function sampleMaterialEllipsoidCoverage3d(grid: Rf31CommonGrid3d,
particles: readonly ParticleMaterial3d[], samplesPerAxis: 2 | 3): Rf31MaterialCoverage3d {
  const cells = validateGrid(grid), [nx, ny] = grid.dimensions;
  if (samplesPerAxis !== 2 && samplesPerAxis !== 3) {
    throw new RangeError('RF-31 coverage needs 2 or 3 subcell samples per axis');
  }
  const { ellipsoids } = buildParticleEllipsoids3d(particles);
  const mask = new Uint32Array(cells);
  const offsets = Array.from({ length: samplesPerAxis }, (_, sub) =>
    (sub + 0.5) / samplesPerAxis);
  for (const ellipsoid of ellipsoids) {
    for (let axis = 0; axis < 3; axis++) {
      const lower = ellipsoid.p[axis] - ellipsoid.extent[axis];
      const upper = ellipsoid.p[axis] + ellipsoid.extent[axis];
      if (lower < grid.min[axis] || upper > grid.min[axis]
        + grid.dimensions[axis] * grid.voxelSize) {
        throw new RangeError('RF-31 material coverage clips a particle');
      }
    }
    const low = ellipsoid.p.map((value, axis) => Math.max(0,
      Math.floor((value - ellipsoid.extent[axis] - grid.min[axis]) / grid.voxelSize)));
    const high = ellipsoid.p.map((value, axis) => Math.min(grid.dimensions[axis] - 1,
      Math.ceil((value + ellipsoid.extent[axis] - grid.min[axis]) / grid.voxelSize)));
    const inverse = ellipsoid.inverse, r2 = ellipsoid.radius ** 2;
    for (let z = low[2]; z <= high[2]; z++) for (let y = low[1]; y <= high[1]; y++) {
      for (let x = low[0]; x <= high[0]; x++) {
        const index = (z * ny + y) * nx + x;
        let bits = mask[index];
        for (let sz = 0; sz < samplesPerAxis; sz++) {
          const dz = grid.min[2] + (z + offsets[sz]) * grid.voxelSize - ellipsoid.p[2];
          for (let sy = 0; sy < samplesPerAxis; sy++) {
            const dy = grid.min[1] + (y + offsets[sy]) * grid.voxelSize - ellipsoid.p[1];
            for (let sx = 0; sx < samplesPerAxis; sx++) {
              const bit = 1 << ((sz * samplesPerAxis + sy) * samplesPerAxis + sx);
              if (bits & bit) continue;
              const dx = grid.min[0] + (x + offsets[sx]) * grid.voxelSize - ellipsoid.p[0];
              const ux = inverse[0] * dx + inverse[1] * dy + inverse[2] * dz;
              const uy = inverse[3] * dx + inverse[4] * dy + inverse[5] * dz;
              const uz = inverse[6] * dx + inverse[7] * dy + inverse[8] * dz;
              if (ux * ux + uy * uy + uz * uz <= r2) bits |= bit;
            }
          }
        }
        mask[index] = bits;
      }
    }
  }
  const potential = new Float64Array(cells), subsamples = samplesPerAxis ** 3;
  let coveredSubsamples = 0, halfCoverageCells = 0, partiallyCoveredCells = 0;
  for (let index = 0; index < cells; index++) {
    let bits = mask[index], count = 0;
    while (bits) { bits &= bits - 1; count++; }
    coveredSubsamples += count;
    if (count > 0 && count < subsamples) partiallyCoveredCells++;
    if (count * 2 > subsamples) halfCoverageCells++;
    potential[index] = 0.5 - count / subsamples;
  }
  return { potential, integratedVolume: coveredSubsamples / subsamples * grid.voxelSize ** 3,
    halfCoverageVolume: halfCoverageCells * grid.voxelSize ** 3,
    partiallyCoveredCells, samplesPerAxis };
}
