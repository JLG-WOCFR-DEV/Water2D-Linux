export interface VolumeBounds3D {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface ParticleVolumeEstimate3D {
  readonly method: 'fixed-box-kernel-voxel-bounds-v1';
  readonly particleCount: number;
  readonly particleSpacing: number;
  readonly voxelSize: number;
  readonly grid: readonly [number, number, number];
  readonly nominalVolume: number;
  readonly occupiedVoxelCount: number;
  readonly lowerBoundVolume: number;
  readonly upperBoundVolume: number;
  readonly lowerToNominalRatio: number;
  readonly upperToNominalRatio: number;
  readonly centerOutsideBoundsCount: number;
  readonly kernelClippedByBoundsCount: number;
}

/** Independent spatial occupancy estimate from GPU particle positions.
 * Each particle covers a fixed axis-aligned box of side `particleSpacing`.
 * The box kernel and voxel lattice stay fixed across checkpoints; no volume is
 * inferred from particle count or the separately animated heightfield guide.
 * Within each voxel, max(individual overlap) is a lower bound and
 * min(1, sum(individual overlaps)) is an upper bound on box union occupancy.
 * Neither bound is an exact liquid volume/SDF. Unlike center-point occupancy,
 * neither can exceed nominal particle volume merely because a box grazes a
 * voxel center. */
export function estimateParticleVolume3D(
  positions: ArrayLike<number>, particleCount: number, bounds: VolumeBounds3D,
  voxelSize: number, particleSpacing: number,
): ParticleVolumeEstimate3D {
  if (!Number.isSafeInteger(particleCount) || particleCount < 0 || positions.length < particleCount * 4
    || !Number.isFinite(voxelSize) || voxelSize <= 0 || !Number.isFinite(particleSpacing)
    || particleSpacing <= 0 || voxelSize > particleSpacing || voxelSize < particleSpacing / 4
    || !bounds || bounds.min?.length !== 3 || bounds.max?.length !== 3) {
    throw Error('Invalid volume fixture');
  }
  const min = bounds.min, max = bounds.max;
  const size = [0, 1, 2].map(axis => max[axis] - min[axis]);
  if ([...min, ...max, ...size].some(value => !Number.isFinite(value)) || size.some(value => value <= 0)) {
    throw Error('Invalid volume bounds');
  }
  const grid = size.map(length => Math.ceil(length / voxelSize)) as [number, number, number];
  const cells = grid[0] * grid[1] * grid[2];
  if (!Number.isSafeInteger(cells) || cells > 16_777_216) throw Error('Volume grid exceeds budget');
  const lower = new Float64Array(cells), upper = new Float64Array(cells), half = particleSpacing / 2;
  let occupiedVoxelCount = 0, lowerBoundVolume = 0, upperBoundVolume = 0;
  let centerOutsideBoundsCount = 0, kernelClippedByBoundsCount = 0;
  const cellLength = (axis: number, cell: number) => Math.min(voxelSize, max[axis] - min[axis] - cell * voxelSize);
  for (let particle = 0; particle < particleCount; particle++) {
    const xyz = [positions[particle * 4], positions[particle * 4 + 1], positions[particle * 4 + 2]];
    if (xyz.some(value => !Number.isFinite(value))) throw Error(`Non-finite particle position ${particle}`);
    if (xyz.some((value, axis) => value < min[axis] || value > max[axis])) centerOutsideBoundsCount++;
    if (xyz.some((value, axis) => value - half < min[axis] || value + half > max[axis])) kernelClippedByBoundsCount++;
    const low = xyz.map((value, axis) => Math.max(0, Math.floor((value - half - min[axis]) / voxelSize)));
    const high = xyz.map((value, axis) => Math.min(grid[axis] - 1, Math.floor((value + half - min[axis]) / voxelSize)));
    for (let z = low[2]; z <= high[2]; z++) {
      const z0 = min[2] + z * voxelSize, zLength = cellLength(2, z);
      const oz = Math.max(0, Math.min(z0 + zLength, xyz[2] + half) - Math.max(z0, xyz[2] - half));
      if (oz === 0) continue;
      for (let y = low[1]; y <= high[1]; y++) {
        const y0 = min[1] + y * voxelSize, yLength = cellLength(1, y);
        const oy = Math.max(0, Math.min(y0 + yLength, xyz[1] + half) - Math.max(y0, xyz[1] - half));
        if (oy === 0) continue;
        for (let x = low[0]; x <= high[0]; x++) {
          const x0 = min[0] + x * voxelSize, xLength = cellLength(0, x);
          const ox = Math.max(0, Math.min(x0 + xLength, xyz[0] + half) - Math.max(x0, xyz[0] - half));
          if (ox === 0) continue;
          const index = (z * grid[1] + y) * grid[0] + x;
          const fraction = ox * oy * oz / (xLength * yLength * zLength);
          const cellVolume = xLength * yLength * zLength;
          const previousLower = lower[index], previousUpper = upper[index];
          if (previousLower === 0) occupiedVoxelCount++;
          if (fraction > previousLower) {
            lower[index] = fraction;
            lowerBoundVolume += (fraction - previousLower) * cellVolume;
          }
          const nextUpper = Math.min(1, previousUpper + fraction);
          upper[index] = nextUpper;
          upperBoundVolume += (nextUpper - previousUpper) * cellVolume;
        }
      }
    }
  }
  const nominalVolume = particleCount * particleSpacing ** 3;
  return { method: 'fixed-box-kernel-voxel-bounds-v1', particleCount, particleSpacing, voxelSize,
    grid, nominalVolume, occupiedVoxelCount, lowerBoundVolume, upperBoundVolume,
    lowerToNominalRatio: nominalVolume > 0 ? lowerBoundVolume / nominalVolume : 0,
    upperToNominalRatio: nominalVolume > 0 ? upperBoundVolume / nominalVolume : 0,
    centerOutsideBoundsCount, kernelClippedByBoundsCount };
}
