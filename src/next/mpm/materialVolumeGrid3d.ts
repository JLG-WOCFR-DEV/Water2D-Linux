import { exteriorVolumeKernel3d,
  type ExteriorVolumeGrid3d } from './exteriorVolumeField3d';

export interface MaterialVolumeParticle3d {
  readonly positionMetres: readonly [number, number, number];
  readonly massKg: number;
  readonly restVolumeCubicMetres: number;
  readonly deformationDeterminant: number;
}

export interface MaterialVolumeGrid3d {
  /** Same voxel layout and radial kernel as RF-31's exterior GPU field. */
  readonly grid: ExteriorVolumeGrid3d;
  /** Material volume, without capping overlapping particles at one voxel. */
  readonly volumeCubicMetres: Float64Array;
  /** CPU f64 sampling of the former continuous-only GPU formula, for comparison. */
  readonly continuousKernelSampledVolumeCubicMetres: Float64Array;
  readonly continuousKernelSampledWorldVolumeCubicMetres: number;
  readonly massKg: Float64Array;
  readonly fillRatio: Float64Array;
  /** Kernel support only; not a certified occupied-water or pressure mask. */
  readonly kernelSupportVoxel: Uint8Array;
  readonly totalMaterialVolumeCubicMetres: number;
  readonly worldMaterialVolumeCubicMetres: number;
  readonly escapedWorldVolumeCubicMetres: number;
  readonly insideTankVolumeCubicMetres: number;
  readonly outsideTankWorldVolumeCubicMetres: number;
  /** Exclusive outside categories: above rim, below floor, then lateral. */
  readonly aboveRimWorldVolumeCubicMetres: number;
  readonly belowFloorWorldVolumeCubicMetres: number;
  readonly lateralWorldVolumeCubicMetres: number;
  readonly totalMassKg: number;
  readonly worldMassKg: number;
  readonly escapedWorldMassKg: number;
  readonly insideTankMassKg: number;
  readonly outsideTankWorldMassKg: number;
  readonly aboveRimWorldMassKg: number;
  readonly belowFloorWorldMassKg: number;
  readonly lateralWorldMassKg: number;
  /** Excess material in voxels with fill ratio > 1; never silently clipped. */
  readonly overfilledVolumeCubicMetres: number;
  readonly maximumFillRatio: number;
  /** Difference between continuous unit integral and the discrete full lattice. */
  readonly maximumKernelQuadratureError: number;
}

const maxCells = 64 ** 3;
const maxParticleSamplePairs = 4_000_000;
const minNormal = 2 ** -1022;
const overlap = (low: number, high: number, otherLow: number,
  otherHigh: number) => Math.max(0, Math.min(high, otherHigh)
    - Math.max(low, otherLow));

/** Conservative CPU diagnostic of V0·J material volume. The former RF-31 GPU
 * formula used continuous normalization only; the separately returned raw
 * sampling shows its sub-voxel phase error. Each particle is normalized on
 * the complete discrete lattice, including samples outside the finite world.
 * Tank overlap is a voxel proxy, not proof of wall collision or escape. */
export function depositMaterialVolumeGrid3d(input: {
  readonly grid: ExteriorVolumeGrid3d;
  readonly tank: { readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number] };
  readonly particles: readonly MaterialVolumeParticle3d[];
}): MaterialVolumeGrid3d {
  const { grid, tank, particles } = input;
  const dimensions = grid?.dimensions;
  const origin = grid?.originMetres;
  const h = grid?.voxelSizeMetres;
  const radius = grid?.supportRadiusMetres;
  if (!dimensions || dimensions.length !== 3
    || dimensions.some(size => !Number.isSafeInteger(size)
      || size < 2 || size > 64)
    || !origin || origin.length !== 3
    || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(h) || h <= 0
    || !Number.isFinite(radius) || radius < h
    || radius / h > 32
    || !tank || tank.min?.length !== 3 || tank.max?.length !== 3
    || !particles || particles.length < 1 || particles.length > 256)
    throw new RangeError('Invalid bounded material-volume grid');
  const end = dimensions.map((size, axis) => origin[axis] + size * h);
  if ([0, 1, 2].some(axis => !Number.isFinite(end[axis])
    || !Number.isFinite(tank.min[axis])
    || !Number.isFinite(tank.max[axis])
    || tank.min[axis] < origin[axis]
    || tank.max[axis] > end[axis]
    || !(tank.min[axis] < tank.max[axis])))
    throw new RangeError('Tank must lie inside the finite volume world');
  // Reject grids whose absolute coordinates collapse or stretch cells in f64.
  for (let axis = 0; axis < 3; axis++)
    for (let cell = 0; cell < dimensions[axis]; cell++) {
      const low = origin[axis] + cell * h;
      const high = origin[axis] + (cell + 1) * h;
      if (!Number.isFinite(low) || !Number.isFinite(high)
        || Math.abs((high - low) / h - 1) > 1e-9)
        throw new RangeError('Material-volume cell geometry is unresolved');
    }
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(count) || count > maxCells)
    throw new RangeError('Material-volume grid exceeds voxel budget');
  const volumeCubicMetres = new Float64Array(count);
  const continuousKernelSampledVolumeCubicMetres = new Float64Array(count);
  const massKg = new Float64Array(count);
  const voxelVolume = h ** 3;
  if (!Number.isFinite(voxelVolume) || voxelVolume <= 0)
    throw new RangeError('Material-volume voxel capacity is unresolved');
  let totalMaterialVolumeCubicMetres = 0, totalMassKg = 0;
  let maximumKernelQuadratureError = 0, samplePairs = 0;
  for (const particle of particles) {
    const position = particle?.positionMetres;
    const currentVolume = particle?.restVolumeCubicMetres
      * particle?.deformationDeterminant;
    if (!position || position.length !== 3
      || position.some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.massKg) || particle.massKg <= 0
      || particle.massKg < minNormal
      || !Number.isFinite(particle.restVolumeCubicMetres)
      || particle.restVolumeCubicMetres <= 0
      || !Number.isFinite(particle.deformationDeterminant)
      || particle.deformationDeterminant <= 0
      || !Number.isFinite(currentVolume) || currentVolume < minNormal)
      throw new RangeError('Invalid material-volume particle');
    totalMaterialVolumeCubicMetres += currentVolume;
    totalMassKg += particle.massKg;
    if ([0, 1, 2].some(axis => position[axis] + radius <= origin[axis]
      || position[axis] - radius >= end[axis])) continue;
    const local = position.map((value, axis) => value - origin[axis]);
    const low = local.map(value => Math.ceil((value - radius) / h - 0.5));
    const high = local.map(value => Math.floor((value + radius) / h - 0.5));
    const pairs = low.reduce((product, value, axis) => product
      * (high[axis] - value + 1), 1);
    samplePairs += pairs;
    if (!Number.isSafeInteger(pairs) || pairs < 1
      || samplePairs > maxParticleSamplePairs)
      throw new RangeError('Material-volume sample budget exceeded');
    let fullLatticeIntegral = 0;
    for (let z = low[2]; z <= high[2]; z++)
      for (let y = low[1]; y <= high[1]; y++)
        for (let x = low[0]; x <= high[0]; x++) {
          const squared = ((x + 0.5) * h - local[0]) ** 2
            + ((y + 0.5) * h - local[1]) ** 2
            + ((z + 0.5) * h - local[2]) ** 2;
          const weight = exteriorVolumeKernel3d(squared, radius)
            * voxelVolume;
          if (!(weight > 0)) continue;
          fullLatticeIntegral += weight;
        }
    if (fullLatticeIntegral < minNormal
      || !Number.isFinite(fullLatticeIntegral))
      throw new RangeError('Unresolved material-volume kernel support');
    maximumKernelQuadratureError = Math.max(
      maximumKernelQuadratureError, Math.abs(fullLatticeIntegral - 1));
    const volumeScale = currentVolume / fullLatticeIntegral;
    const massScale = particle.massKg / fullLatticeIntegral;
    if (!Number.isFinite(volumeScale) || !Number.isFinite(massScale))
      throw new RangeError('Unresolved material-volume normalization');
    // A second pass avoids retaining up to four million sample objects.
    for (let z = Math.max(0, low[2]); z <= Math.min(dimensions[2] - 1, high[2]); z++)
      for (let y = Math.max(0, low[1]); y <= Math.min(dimensions[1] - 1, high[1]); y++)
        for (let x = Math.max(0, low[0]); x <= Math.min(dimensions[0] - 1, high[0]); x++) {
          const squared = ((x + 0.5) * h - local[0]) ** 2
            + ((y + 0.5) * h - local[1]) ** 2
            + ((z + 0.5) * h - local[2]) ** 2;
          const weight = exteriorVolumeKernel3d(squared, radius)
            * voxelVolume;
          if (!(weight > 0)) continue;
          const volumeContribution = volumeScale * weight;
          const massContribution = massScale * weight;
          const rawContribution = currentVolume * weight;
          if (volumeContribution < minNormal
            || massContribution < minNormal
            || rawContribution < minNormal
            || !Number.isFinite(volumeContribution)
            || !Number.isFinite(massContribution)
            || !Number.isFinite(rawContribution))
            throw new RangeError('Material-volume sample is unresolved');
          const index = (z * dimensions[1] + y) * dimensions[0] + x;
          volumeCubicMetres[index] += volumeContribution;
          massKg[index] += massContribution;
          continuousKernelSampledVolumeCubicMetres[index] += rawContribution;
        }
  }
  if (![totalMaterialVolumeCubicMetres, totalMassKg].every(
    value => Number.isFinite(value) && value > 0)
    || volumeCubicMetres.some(value => !Number.isFinite(value))
    || massKg.some(value => !Number.isFinite(value))
    || continuousKernelSampledVolumeCubicMetres.some(value => !Number.isFinite(value)))
    throw new RangeError('Material-volume accumulation overflow');
  const fillRatio = Float64Array.from(volumeCubicMetres,
    value => value / voxelVolume);
  if (fillRatio.some(value => !Number.isFinite(value)))
    throw new RangeError('Material-volume fill ratio is unresolved');
  const kernelSupportVoxel = Uint8Array.from(volumeCubicMetres,
    value => value > 0 ? 1 : 0);
  let worldMaterialVolumeCubicMetres = 0, worldMassKg = 0;
  let continuousKernelSampledWorldVolumeCubicMetres = 0;
  let insideTankVolumeCubicMetres = 0, insideTankMassKg = 0;
  let aboveRimWorldVolumeCubicMetres = 0, belowFloorWorldVolumeCubicMetres = 0;
  let lateralWorldVolumeCubicMetres = 0;
  let aboveRimWorldMassKg = 0, belowFloorWorldMassKg = 0;
  let lateralWorldMassKg = 0;
  let overfilledVolumeCubicMetres = 0, maximumFillRatio = 0;
  for (let index = 0; index < count; index++) {
    const volume = volumeCubicMetres[index], mass = massKg[index];
    worldMaterialVolumeCubicMetres += volume;
    continuousKernelSampledWorldVolumeCubicMetres += continuousKernelSampledVolumeCubicMetres[index];
    worldMassKg += mass;
    overfilledVolumeCubicMetres += Math.max(0, volume - voxelVolume);
    maximumFillRatio = Math.max(maximumFillRatio, fillRatio[index]);
    if (volume === 0 && mass === 0) continue;
    const x = index % dimensions[0];
    const y = Math.floor(index / dimensions[0]) % dimensions[1];
    const z = Math.floor(index / (dimensions[0] * dimensions[1]));
    const horizontal = [x, z].reduce((product, cell, index) => {
      const axis = index === 0 ? 0 : 2;
      return product * overlap(origin[axis] + cell * h,
        origin[axis] + (cell + 1) * h,
        tank.min[axis], tank.max[axis]) / h;
    }, 1);
    const yLow = origin[1] + y * h, yHigh = yLow + h;
    const between = overlap(yLow, yHigh, tank.min[1], tank.max[1]) / h;
    const above = overlap(yLow, yHigh, tank.max[1], yHigh) / h;
    const below = overlap(yLow, yHigh, yLow, tank.min[1]) / h;
    const inside = between * horizontal;
    const lateral = between * (1 - horizontal);
    if (![horizontal, between, above, below, inside, lateral].every(
      fraction => Number.isFinite(fraction)
        && fraction >= -1e-12 && fraction <= 1 + 1e-12))
      throw new RangeError('Material-volume tank overlap is unresolved');
    insideTankVolumeCubicMetres += volume * inside;
    insideTankMassKg += mass * inside;
    aboveRimWorldVolumeCubicMetres += volume * above;
    aboveRimWorldMassKg += mass * above;
    belowFloorWorldVolumeCubicMetres += volume * below;
    belowFloorWorldMassKg += mass * below;
    lateralWorldVolumeCubicMetres += volume * lateral;
    lateralWorldMassKg += mass * lateral;
  }
  const escapedWorldVolumeCubicMetres = totalMaterialVolumeCubicMetres
    - worldMaterialVolumeCubicMetres;
  const escapedWorldMassKg = totalMassKg - worldMassKg;
  if (![continuousKernelSampledWorldVolumeCubicMetres,
    worldMaterialVolumeCubicMetres, worldMassKg,
    insideTankVolumeCubicMetres, insideTankMassKg,
    aboveRimWorldVolumeCubicMetres, aboveRimWorldMassKg,
    belowFloorWorldVolumeCubicMetres, belowFloorWorldMassKg,
    lateralWorldVolumeCubicMetres, lateralWorldMassKg,
    overfilledVolumeCubicMetres, maximumFillRatio].every(Number.isFinite)
    || escapedWorldVolumeCubicMetres < -1e-10
      * totalMaterialVolumeCubicMetres
    || escapedWorldMassKg < -1e-10 * totalMassKg
    || Math.abs(worldMaterialVolumeCubicMetres
      - insideTankVolumeCubicMetres - aboveRimWorldVolumeCubicMetres
      - belowFloorWorldVolumeCubicMetres
      - lateralWorldVolumeCubicMetres)
      > 1e-10 * totalMaterialVolumeCubicMetres
    || Math.abs(worldMassKg - insideTankMassKg - aboveRimWorldMassKg
      - belowFloorWorldMassKg - lateralWorldMassKg)
      > 1e-10 * totalMassKg)
    throw new RangeError('Material-volume world balance failed');
  return { grid, volumeCubicMetres, continuousKernelSampledVolumeCubicMetres,
    continuousKernelSampledWorldVolumeCubicMetres, massKg, fillRatio,
    kernelSupportVoxel,
    totalMaterialVolumeCubicMetres, worldMaterialVolumeCubicMetres,
    escapedWorldVolumeCubicMetres,
    insideTankVolumeCubicMetres,
    outsideTankWorldVolumeCubicMetres: worldMaterialVolumeCubicMetres
      - insideTankVolumeCubicMetres,
    aboveRimWorldVolumeCubicMetres, belowFloorWorldVolumeCubicMetres,
    lateralWorldVolumeCubicMetres,
    totalMassKg, worldMassKg, escapedWorldMassKg, insideTankMassKg,
    outsideTankWorldMassKg: worldMassKg - insideTankMassKg,
    aboveRimWorldMassKg, belowFloorWorldMassKg, lateralWorldMassKg,
    overfilledVolumeCubicMetres, maximumFillRatio,
    maximumKernelQuadratureError };
}
