import { plicWaterVolumeInBox3d, reconstructPlicPlane3d } from './plicBox3d';

type Vec3 = readonly [number, number, number];
const map3 = (vector: Vec3, fn: (value: number, axis: 0 | 1 | 2) => number): Vec3 =>
  [fn(vector[0], 0), fn(vector[1], 1), fn(vector[2], 2)];
export interface PlicTranslationTransfer3d {
  readonly from: number;
  readonly to: number;
  readonly volumeCubicMetres: number;
  readonly massKg: number;
}
export interface PlicTranslationResult3d {
  readonly volumeCubicMetres: Float64Array;
  readonly massKg: Float64Array;
  readonly transfers: readonly PlicTranslationTransfer3d[];
  readonly totalVolumeBeforeCubicMetres: number;
  readonly totalVolumeAfterCubicMetres: number;
  readonly totalMassBeforeKg: number;
  readonly totalMassAfterKg: number;
}

/** Uniform-velocity free-space reference: translate each PLIC polyhedron and
 * intersect it with destination cells, including diagonal neighbours. */
export function translatePlicFreeSpaceGrid3d(input: {
  readonly originMetres: Vec3;
  readonly cellSizeMetres: Vec3;
  readonly dimensions: readonly [number, number, number];
  readonly volumeCubicMetres: Float64Array;
  readonly massKg: Float64Array;
  /** Three components per source cell; ignored for exactly dry/full cells. */
  readonly interfaceNormalByCell: Float64Array;
  readonly velocityMPerSecond: Vec3;
  readonly dtSeconds: number;
}): PlicTranslationResult3d {
  const { originMetres: origin, cellSizeMetres: size, dimensions: dims,
    volumeCubicMetres: volume, massKg: mass,
    interfaceNormalByCell: normals, velocityMPerSecond: velocity,
    dtSeconds } = input;
  const count = dims?.reduce((product, value) => product * value, 1);
  if (!Array.isArray(origin) || origin.length !== 3
    || !Array.isArray(size) || size.length !== 3
    || !Array.isArray(dims) || dims.length !== 3
    || dims.some(value => !Number.isSafeInteger(value) || value < 1 || value > 16)
    || !Number.isSafeInteger(count) || count > 4096
    || !(volume instanceof Float64Array) || volume.length !== count
    || !(mass instanceof Float64Array) || mass.length !== count
    || !(normals instanceof Float64Array) || normals.length !== 3 * count
    || !Array.isArray(velocity) || velocity.length !== 3
    || !Number.isFinite(dtSeconds) || dtSeconds <= 0
    || size.some((width, axis) => !Number.isFinite(width) || width <= 0
      || !Number.isFinite(origin[axis])
      || !(origin[axis] + dims[axis] * width > origin[axis]))
    || velocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid bounded PLIC translation grid');
  const capacity = size[0] * size[1] * size[2];
  const shift = map3(velocity, value => value * dtSeconds);
  if (!Number.isFinite(capacity) || capacity <= 0
    || shift.some((value, axis) => !Number.isFinite(value)
      || Math.abs(value) >= size[axis]))
    throw new RangeError('PLIC translation exceeds one cell or f64 support');
  const nextVolume = new Float64Array(count), nextMass = new Float64Array(count);
  const transfers: PlicTranslationTransfer3d[] = [];
  const flatten = (x: number, y: number, z: number) => (z * dims[1] + y) * dims[0] + x;
  const coordinates = (index: number): Vec3 => [index % dims[0],
    Math.floor(index / dims[0]) % dims[1], Math.floor(index / (dims[0] * dims[1]))];
  for (let from = 0; from < count; from++) {
    const water = volume[from], carriedMass = mass[from];
    if (!Number.isFinite(water) || water < 0 || water > capacity
      || !Number.isFinite(carriedMass) || carriedMass < 0
      || (water === 0) !== (carriedMass === 0))
      throw new RangeError('Invalid PLIC liquid volume or mass');
    if (water === 0) continue;
    const at = coordinates(from);
    const sourceMin = map3(at, (cell, axis) => origin[axis] + cell * size[axis]);
    const movedMin = map3(sourceMin, (value, axis) => value + shift[axis]);
    const movedMax = map3(movedMin, (value, axis) => value + size[axis]);
    if (shift.some((value, axis) => value !== 0
      && (movedMin[axis] === sourceMin[axis]
        || movedMax[axis] === sourceMin[axis] + size[axis])))
      throw new RangeError('PLIC translation is below world-coordinate resolution');
    const normal = [normals[3 * from], normals[3 * from + 1],
      normals[3 * from + 2]] as Vec3;
    const plane = water === capacity ? null : reconstructPlicPlane3d(size, water, normal);
    let distributed = 0;
    const ranges = [0, 1, 2].map(axis => shift[axis] > 0
      ? [at[axis], at[axis] + 1] : shift[axis] < 0
        ? [at[axis] - 1, at[axis]] : [at[axis]]);
    for (const z of ranges[2]) for (const y of ranges[1]) for (const x of ranges[0]) {
      const target: Vec3 = [x, y, z];
      if (target.some((cell, axis) => cell < 0 || cell >= dims[axis])) continue;
      const lower = map3(target, (cell, axis) => Math.max(0,
        origin[axis] + cell * size[axis] - movedMin[axis]));
      const upper = map3(target, (cell, axis) => Math.min(size[axis],
        origin[axis] + (cell + 1) * size[axis] - movedMin[axis]));
      if (lower.some((value, axis) => !(upper[axis] > value))) continue;
      const intersection = lower.reduce((product, value, axis) =>
        product * (upper[axis] - value), 1);
      const movedWater = plane ? plicWaterVolumeInBox3d(plane.normalUnit,
        plane.offsetMetres, lower, upper) : intersection;
      if (!Number.isFinite(movedWater) || movedWater < 0
        || movedWater > intersection * (1 + 1e-12))
        throw new RangeError('Unresolved PLIC destination intersection');
      if (movedWater === 0) continue;
      const to = flatten(x, y, z), movedMass = carriedMass * movedWater / water;
      if (!Number.isFinite(movedMass) || !(movedMass > 0)
        || nextVolume[to] + movedWater === nextVolume[to]
        || nextMass[to] + movedMass === nextMass[to])
        throw new RangeError('PLIC transfer is below destination resolution');
      distributed += movedWater;
      nextVolume[to] += movedWater;
      nextMass[to] += movedMass;
      transfers.push({ from, to, volumeCubicMetres: movedWater, massKg: movedMass });
    }
    if (Math.abs(distributed - water) > 1e-9 * capacity)
      throw new RangeError('PLIC translation leaves the admitted world');
  }
  const totalVolumeBeforeCubicMetres = volume.reduce((sum, value) => sum + value, 0);
  const totalVolumeAfterCubicMetres = nextVolume.reduce((sum, value) => sum + value, 0);
  const totalMassBeforeKg = mass.reduce((sum, value) => sum + value, 0);
  const totalMassAfterKg = nextMass.reduce((sum, value) => sum + value, 0);
  if (nextVolume.some(value => !Number.isFinite(value)
    || value > capacity)
    || nextMass.some(value => !Number.isFinite(value))
    || Math.abs(totalVolumeAfterCubicMetres - totalVolumeBeforeCubicMetres)
      > 1e-9 * Math.max(capacity, totalVolumeBeforeCubicMetres)
    || Math.abs(totalMassAfterKg - totalMassBeforeKg)
      > 1e-9 * Math.max(1, totalMassBeforeKg))
    throw new RangeError('PLIC translation fails conservative admission');
  return { volumeCubicMetres: nextVolume, massKg: nextMass,
    transfers, totalVolumeBeforeCubicMetres,
    totalVolumeAfterCubicMetres, totalMassBeforeKg, totalMassAfterKg };
}
