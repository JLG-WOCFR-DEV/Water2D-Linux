/** Bounded static f64 remap of particle V0·J and mass to physical cut cells.
 * Positive subcell quadrature is screened by straight-segment visibility to
 * the particle. This is a material-volume diagnostic, not liquid occupancy. */
import { exteriorVolumeKernel3d } from '../../src/next/mpm/exteriorVolumeField3d';
import type { MaterialVolumeParticle3d } from '../../src/next/mpm/materialVolumeGrid3d';
import type { TankWallBox3d } from './mpmSharedFreeSpace3d';
import type { OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { canonicalOpenTankWorld3d } from './mpmOpenTankVolumeTransport3d';

type Vec3 = readonly [number, number, number];
const maxSamplePairs = 4_000_000;
const minNormal = 2 ** -1022;

const solidSheets = (walls: TankWallBox3d) => [
  { axis: 0, plane: walls.min[0] },
  { axis: 0, plane: walls.max[0] },
  { axis: 1, plane: walls.min[1] },
  { axis: 2, plane: walls.min[2] },
  { axis: 2, plane: walls.max[2] },
] as const;

const onSolidSheet = (point: Vec3, walls: TankWallBox3d): boolean =>
  solidSheets(walls).some(sheet => point[sheet.axis] === sheet.plane
    && [0, 1, 2].every(axis => axis === sheet.axis
      || point[axis] >= walls.min[axis] && point[axis] <= walls.max[axis]));

/** Segment test against the five zero-thickness solid rectangles. Crossing
 * exactly at a rim edge is conservatively blocked; the open top has no sheet.
 * A global connected-component test would leak through a side wall. */
export function openTankSegmentVisible3d(from: Vec3, to: Vec3,
  walls: TankWallBox3d): boolean {
  if (!from || !to || from.length !== 3 || to.length !== 3
    || from.some(value => !Number.isFinite(value))
    || to.some(value => !Number.isFinite(value))
    || !walls?.openTop || walls.min?.length !== 3 || walls.max?.length !== 3
    || [0, 1, 2].some(axis => !Number.isFinite(walls.min[axis])
      || !Number.isFinite(walls.max[axis])
      || !(walls.min[axis] < walls.max[axis])))
    throw new RangeError('Invalid tank visibility geometry');
  if (onSolidSheet(from, walls) || onSolidSheet(to, walls))
    throw new RangeError('Visibility endpoint lies on a solid sheet');
  const delta = from.map((value, axis) => to[axis] - value);
  if (delta.some(value => !Number.isFinite(value)))
    throw new RangeError('Visibility segment is unresolved');
  for (const sheet of solidSheets(walls)) {
    const travel = delta[sheet.axis];
    if (travel === 0) continue;
    const t = (sheet.plane - from[sheet.axis]) / travel;
    if (!Number.isFinite(t))
      throw new RangeError('Visibility crossing is unresolved');
    if (!(t > 0 && t < 1)) continue;
    const crossing = from.map((value, axis) => value + t * delta[axis]);
    if (crossing.some(value => !Number.isFinite(value)))
      throw new RangeError('Visibility crossing is unresolved');
    if ([0, 1, 2].every(axis => axis === sheet.axis
      || crossing[axis] >= walls.min[axis]
        && crossing[axis] <= walls.max[axis]))
      return false;
  }
  return true;
}

export interface WallAwareMaterialVolume3d {
  readonly volumeCubicMetres: Float64Array;
  readonly massKg: Float64Array;
  readonly liquidFractionCandidate: Float64Array;
  /** Raw dimensionless quadrature before wall normalization, per particle. */
  readonly visibleKernelIntegralByParticle: Float64Array;
  readonly normalizedWeightByParticleCell: Float64Array;
  readonly totalMaterialVolumeCubicMetres: number;
  readonly totalMassKg: number;
  readonly insideTankVolumeCubicMetres: number;
  readonly outsideTankVolumeCubicMetres: number;
  readonly overfilledVolumeCubicMetres: number;
  readonly maximumFillRatio: number;
  readonly evaluatedSamplePairs: number;
}

/** Each particle is required to have its full support inside the finite
 * world. Otherwise normalizing only visible world cells would reimport water
 * that actually escaped. The same weights carry volume and mass. */
export function remapWallAwareMaterialVolume3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly particles: readonly MaterialVolumeParticle3d[];
  readonly supportRadiusMetres: number;
  readonly samplesPerAxis: 2 | 4 | 8 | 16;
}): WallAwareMaterialVolume3d {
  const { particles, supportRadiusMetres: radius,
    samplesPerAxis: samples } = input;
  const topology = canonicalOpenTankWorld3d(input.topology);
  const count = topology.cellVolumeCubicMetres.length;
  if (!Array.isArray(particles) || particles.length < 1
    || !Number.isFinite(radius) || radius <= 0
    || ![2, 4, 8, 16].includes(samples)
    || particles.length * count * samples ** 3 > maxSamplePairs)
    throw new RangeError('Wall-aware remap exceeds bounded input or sample budget');
  const volumeCubicMetres = new Float64Array(count);
  const massKg = new Float64Array(count);
  const visibleKernelIntegralByParticle = new Float64Array(particles.length);
  const normalizedWeightByParticleCell = new Float64Array(particles.length * count);
  const [nx, ny] = topology.intervalDimensions;
  const bounds = Array.from({ length: count }, (_, cell) => {
    const indices = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    return { low: indices.map((index, axis) => topology.breaks[axis][index]) as
      [number, number, number],
    high: indices.map((index, axis) => topology.breaks[axis][index + 1]) as
      [number, number, number] };
  });
  let totalMaterialVolumeCubicMetres = 0, totalMassKg = 0;
  let evaluatedSamplePairs = 0;
  for (let particleIndex = 0; particleIndex < particles.length; particleIndex++) {
    const particle = particles[particleIndex];
    const point: Vec3 | undefined = particle?.positionMetres;
    const currentVolume = particle?.restVolumeCubicMetres
      * particle?.deformationDeterminant;
    if (!point || point.length !== 3
      || point.some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.massKg) || particle.massKg < minNormal
      || !Number.isFinite(particle.restVolumeCubicMetres)
      || particle.restVolumeCubicMetres < minNormal
      || !Number.isFinite(particle.deformationDeterminant)
      || particle.deformationDeterminant <= 0
      || !Number.isFinite(currentVolume) || currentVolume < minNormal
      || [0, 1, 2].some(axis => !(point[axis] - radius > topology.breaks[axis][0])
        || !(point[axis] + radius
          < topology.breaks[axis][topology.breaks[axis].length - 1]))
      || onSolidSheet(point, topology.walls))
      throw new RangeError('Particle or complete world support is invalid');
    totalMaterialVolumeCubicMetres += currentVolume;
    totalMassKg += particle.massKg;
    const raw = new Float64Array(count);
    let integral = 0;
    for (let cell = 0; cell < count; cell++) {
      const { low, high } = bounds[cell];
      const nearestSquared = low.reduce((sum, value, axis) => {
        const distance = Math.max(value - point[axis],
          point[axis] - high[axis], 0);
        return sum + distance ** 2;
      }, 0);
      if (nearestSquared >= radius ** 2) continue;
      const step = low.map((value, axis) =>
        (high[axis] - value) / samples);
      const sampleVolume = topology.cellVolumeCubicMetres[cell] / samples ** 3;
      if (step.some((value, axis) => !Number.isFinite(value) || value <= 0
        || !(low[axis] + value / 2 > low[axis])
        || !(high[axis] - value / 2 < high[axis]))
        || !Number.isFinite(sampleVolume) || sampleVolume <= 0)
        throw new RangeError('Cut-cell quadrature is unresolved');
      for (let z = 0; z < samples; z++) for (let y = 0; y < samples; y++)
        for (let x = 0; x < samples; x++) {
          const indices = [x, y, z];
          const sample: Vec3 = [0, 1, 2].map(axis =>
            low[axis] + (indices[axis] + 0.5) * step[axis]) as
            [number, number, number];
          evaluatedSamplePairs++;
          const distanceSquared = sample.reduce((sum, value, axis) =>
            sum + (value - point[axis]) ** 2, 0);
          if (distanceSquared >= radius ** 2
            || !openTankSegmentVisible3d(point, sample, topology.walls)) continue;
          raw[cell] += exteriorVolumeKernel3d(distanceSquared, radius)
            * sampleVolume;
        }
      if (!Number.isFinite(raw[cell]) || raw[cell] < 0)
        throw new RangeError('Cut-cell kernel quadrature overflow');
      integral += raw[cell];
    }
    if (!Number.isFinite(integral) || integral <= 1e-12)
      throw new RangeError('Visible particle kernel is unresolved');
    visibleKernelIntegralByParticle[particleIndex] = integral;
    for (let cell = 0; cell < count; cell++) {
      const weight = raw[cell] / integral;
      const volumeContribution = currentVolume * weight;
      const massContribution = particle.massKg * weight;
      if (!Number.isFinite(weight) || weight < 0
        || raw[cell] > 0 && weight === 0
        || weight > 0 && (volumeContribution < minNormal
          || massContribution < minNormal
          || !Number.isFinite(volumeContribution)
          || !Number.isFinite(massContribution)))
        throw new RangeError('Wall-aware material contribution is unresolved');
      normalizedWeightByParticleCell[particleIndex * count + cell] = weight;
      volumeCubicMetres[cell] += volumeContribution;
      massKg[cell] += massContribution;
    }
  }
  const volumeSum = volumeCubicMetres.reduce((sum, value) => sum + value, 0);
  const massSum = massKg.reduce((sum, value) => sum + value, 0);
  if (![totalMaterialVolumeCubicMetres, totalMassKg,
    volumeSum, massSum].every(Number.isFinite)
    || Math.abs(volumeSum - totalMaterialVolumeCubicMetres)
      > 1e-12 * totalMaterialVolumeCubicMetres
    || Math.abs(massSum - totalMassKg) > 1e-12 * totalMassKg)
    throw new RangeError('Wall-aware material balance failed');
  let insideTankVolumeCubicMetres = 0, overfilledVolumeCubicMetres = 0;
  let maximumFillRatio = 0;
  const liquidFractionCandidate = Float64Array.from(volumeCubicMetres,
    (value, cell) => value / topology.cellVolumeCubicMetres[cell]);
  for (let cell = 0; cell < count; cell++) {
    const ratio = liquidFractionCandidate[cell];
    if (!Number.isFinite(ratio)
      || (volumeCubicMetres[cell] === 0) !== (massKg[cell] === 0))
      throw new RangeError('Wall-aware cell fraction is unresolved');
    maximumFillRatio = Math.max(maximumFillRatio, ratio);
    overfilledVolumeCubicMetres += Math.max(0,
      volumeCubicMetres[cell] - topology.cellVolumeCubicMetres[cell]);
    if ([0, 1, 2].every(axis => bounds[cell].low[axis]
      >= topology.walls.min[axis]
      && bounds[cell].high[axis] <= topology.walls.max[axis]))
      insideTankVolumeCubicMetres += volumeCubicMetres[cell];
  }
  return { volumeCubicMetres, massKg, liquidFractionCandidate,
    visibleKernelIntegralByParticle, normalizedWeightByParticleCell,
    totalMaterialVolumeCubicMetres, totalMassKg,
    insideTankVolumeCubicMetres,
    outsideTankVolumeCubicMetres: volumeSum - insideTankVolumeCubicMetres,
    overfilledVolumeCubicMetres, maximumFillRatio,
    evaluatedSamplePairs };
}
