/** Bounded f64 finite-volume transport on the RF-23 disjoint cut-cell world.
 * The liquid fraction is advected; it is not yet a pressure or surface mask. */
import { openTankWorldCells3d } from './mpmOpenTankWorldProjection3d';
import type { OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { plicWaterVolumeInBox3d, reconstructPlicPlane3d,
  type PlicPlane3d } from './mpmPlicBox3d';

export interface OpenTankVolumeTransport3d {
  readonly volumeCubicMetres: Float64Array;
  readonly massKg: Float64Array;
  readonly liquidFraction: Float64Array;
  /** Signed from firstCell to secondCell; zero through a solid face. */
  readonly faceWaterTransferCubicMetres: Float64Array;
  readonly faceMassTransferKg: Float64Array;
  readonly volumeBeforeCubicMetres: number;
  readonly volumeAfterCubicMetres: number;
  readonly massBeforeKg: number;
  readonly massAfterKg: number;
  readonly insideTankBeforeCubicMetres: number;
  readonly insideTankAfterCubicMetres: number;
  readonly outsideTankBeforeCubicMetres: number;
  readonly outsideTankAfterCubicMetres: number;
  readonly partiallyFilledCells: number;
  readonly maximumOutgoingCourant: number;
  /** Initial-state PLIC planes; NaN for dry/full cells. Present only in
   * geometric mode and not yet usable as a pressure/surface publication. */
  readonly reconstructedInterfaceOffsetMetresByCell?: Float64Array;
}

const sum = (values: Float64Array): number => values.reduce((total, next) =>
  total + next, 0);

/** Estimate the outward liquid normal from the same cut-cell volume fractions
 * that transport carries. Only open faces contribute: a solid wall never
 * supplies a fictitious air sample. All three coordinate directions must be
 * sampled; a missing direction cannot be assumed flat at the tank rim. */
export function reconstructOpenTankPlicNormals3d(
  providedTopology: OpenTankSupportTopology3d,
  volumeCubicMetres: Float64Array): Float64Array {
  const topology = canonicalOpenTankWorld3d(providedTopology);
  const count = topology.cellVolumeCubicMetres.length;
  if (!(volumeCubicMetres instanceof Float64Array)
    || volumeCubicMetres.length !== count)
    throw new RangeError('Invalid PLIC volume state');
  const fractions = new Float64Array(count);
  for (let cell = 0; cell < count; cell++) {
    const fraction = volumeCubicMetres[cell]
      / topology.cellVolumeCubicMetres[cell];
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1)
      throw new RangeError('Invalid PLIC volume fraction');
    fractions[cell] = fraction;
  }
  const slopes = new Float64Array(3 * count);
  const weights = new Float64Array(3 * count);
  const slopeRoundoff = new Float64Array(3 * count);
  for (const face of topology.faces) {
    if (!face.open) continue;
    const slope = (fractions[face.secondCell] - fractions[face.firstCell])
      / face.centerDistanceMetres;
    const weight = face.areaSquareMetres;
    for (const cell of [face.firstCell, face.secondCell]) {
      const index = 3 * cell + face.axis;
      slopes[index] += slope * weight;
      weights[index] += weight;
      // Both fractions came from V/capacity. Below this bound a transverse
      // slope may be division roundoff, not a physical oblique interface.
      slopeRoundoff[index] += 64 * Number.EPSILON * weight
        / face.centerDistanceMetres;
    }
  }
  const normals = new Float64Array(3 * count);
  const [nx, ny] = topology.intervalDimensions;
  for (let cell = 0; cell < count; cell++) {
    if (fractions[cell] === 0 || fractions[cell] === 1) continue;
    if ([0, 1, 2].some(axis => weights[3 * cell + axis] === 0))
      throw new RangeError('PLIC normal is underdetermined by open faces');
    const coordinates = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    const scaled = [0, 1, 2].map(axis => {
      const index = 3 * cell + axis;
      const width = topology.breaks[axis][coordinates[axis] + 1]
        - topology.breaks[axis][coordinates[axis]];
      const gradient = weights[index] > 0
        ? slopes[index] / weights[index] : 0;
      const resolved = Math.abs(gradient) <= slopeRoundoff[index]
        / weights[index] ? 0 : gradient;
      normals[index] = resolved === 0 ? 0 : -resolved;
      return resolved * width;
    });
    if (!Number.isFinite(Math.hypot(...scaled))
      || Math.hypot(...scaled) <= 1e-8)
      throw new RangeError('PLIC normal is unresolved from liquid fractions');
  }
  return normals;
}

/** Rebuild topology so a forged open wall cannot become a transport route. */
export function canonicalOpenTankWorld3d(topology: OpenTankSupportTopology3d):
  OpenTankSupportTopology3d {
  if (!topology || topology.breaks?.length !== 3
    || topology.breaks.some(axis => axis.length < 2))
    throw new RangeError('Invalid transport world topology');
  const minimum = topology.breaks.map(axis => axis[0]) as [number, number, number];
  const maximum = topology.breaks.map(axis => axis[axis.length - 1]) as
    [number, number, number];
  const expected = openTankWorldCells3d(minimum, maximum, topology.walls);
  if (topology.intervalDimensions.length !== 3
    || topology.intervalDimensions.some((size, axis) =>
    size !== expected.intervalDimensions[axis])
    || topology.breaks.some((axis, index) => axis.length !== expected.breaks[index].length
      || axis.some((point, cell) => point !== expected.breaks[index][cell]))
    || topology.componentCount !== expected.componentCount
    || topology.componentByCell.length !== expected.componentByCell.length
    || topology.componentByCell.some((component, cell) =>
      component !== expected.componentByCell[cell])
    || topology.cellVolumeCubicMetres.length !== expected.cellVolumeCubicMetres.length
    || topology.cellVolumeCubicMetres.some((volume, cell) =>
      volume !== expected.cellVolumeCubicMetres[cell])
    || topology.faces.length !== expected.faces.length
    || topology.faces.some((face, index) => {
      const original = expected.faces[index];
      return face.firstCell !== original.firstCell
        || face.secondCell !== original.secondCell
        || face.axis !== original.axis || face.plane !== original.plane
        || face.open !== original.open
        || face.areaSquareMetres !== original.areaSquareMetres
        || face.centerDistanceMetres !== original.centerDistanceMetres
        || face.conductanceMetres !== original.conductanceMetres;
    })) throw new RangeError('Transport world topology differs from canonical cut cells');
  return expected;
}

/** Upwind transport of volume and its carried water mass. The face velocity
 * is a prescribed physical flux; the donor liquid fraction determines its
 * water share. An optional prescribed normal reconstructs a PLIC plane and
 * integrates each swept face prism geometrically. With PLIC, a partial donor
 * may have outflow on only one axis; multi-axis prisms overlap and require an
 * unsplit scheme. Rejects CFL and overfill; no clipping or wall crossing. */
export function advanceOpenTankWorldVolume3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly volumeCubicMetres: Float64Array;
  readonly massKg: Float64Array;
  readonly faceVelocityMetresPerSecond: Float64Array;
  readonly dtSeconds: number;
  /** Three components per cell. Required for every partial cell in PLIC mode. */
  readonly interfaceNormalByCell?: Float64Array;
  /** Reconstruct normals from the initial transported volume fractions. */
  readonly interfaceReconstruction?: 'fractions';
}): OpenTankVolumeTransport3d {
  const { topology: providedTopology, volumeCubicMetres: volume, massKg: mass,
    faceVelocityMetresPerSecond: velocity, dtSeconds,
    interfaceNormalByCell: prescribedNormals,
    interfaceReconstruction } = input;
  const topology = canonicalOpenTankWorld3d(providedTopology);
  const count = topology.cellVolumeCubicMetres.length;
  if (interfaceReconstruction !== undefined
    && interfaceReconstruction !== 'fractions'
    || interfaceReconstruction && prescribedNormals)
    throw new RangeError('Conflicting or invalid PLIC normal source');
  const normals = interfaceReconstruction === 'fractions'
    ? reconstructOpenTankPlicNormals3d(topology, volume)
    : prescribedNormals;
  if (!(volume instanceof Float64Array) || volume.length !== count
    || !(mass instanceof Float64Array) || mass.length !== count
    || !(velocity instanceof Float64Array)
    || velocity.length !== topology.faces.length
    || normals !== undefined && (!(normals instanceof Float64Array)
      || normals.length !== 3 * count
      || normals.some(value => !Number.isFinite(value)))
    || !Number.isFinite(dtSeconds) || dtSeconds <= 0)
    throw new RangeError('Invalid transport state or time step');
  for (let cell = 0; cell < count; cell++) {
    const capacity = topology.cellVolumeCubicMetres[cell];
    if (!Number.isFinite(volume[cell]) || volume[cell] < 0
      || volume[cell] > capacity || !Number.isFinite(mass[cell])
      || mass[cell] < 0 || (mass[cell] === 0) !== (volume[cell] === 0))
      throw new RangeError('Invalid liquid volume or carried mass');
  }
  const nextVolume = Float64Array.from(volume);
  const nextMass = Float64Array.from(mass);
  const cellWidths = Array.from({ length: count }, (_, cell) => {
    const [nx, ny] = topology.intervalDimensions;
    const coordinate = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    return coordinate.map((index, axis) => topology.breaks[axis][index + 1]
      - topology.breaks[axis][index]) as [number, number, number];
  });
  const planes: (PlicPlane3d | null)[] = Array.from({ length: count },
    () => null);
  const offsets = normals ? new Float64Array(count).fill(NaN) : undefined;
  if (normals) for (let cell = 0; cell < count; cell++) {
    if (volume[cell] === 0
      || volume[cell] === topology.cellVolumeCubicMetres[cell]) continue;
    const normal = [normals[3 * cell], normals[3 * cell + 1],
      normals[3 * cell + 2]] as [number, number, number];
    const plane = reconstructPlicPlane3d(cellWidths[cell], volume[cell],
      normal);
    planes[cell] = plane;
    offsets![cell] = plane.offsetMetres;
  }
  const outgoingGeometric = new Float64Array(count);
  const outgoingPlicAxis = new Int8Array(count).fill(-1);
  const faceWaterTransferCubicMetres = new Float64Array(velocity.length);
  const faceMassTransferKg = new Float64Array(velocity.length);
  topology.faces.forEach((face, index) => {
    const speed = velocity[index];
    if (!Number.isFinite(speed) || !face.open && speed !== 0)
      throw new RangeError('Nonzero transport velocity through a solid face');
    if (!face.open || speed === 0) return;
    const signedSweep = speed * face.areaSquareMetres * dtSeconds;
    const sweep = Math.abs(signedSweep);
    if (!Number.isFinite(sweep) || !(sweep > 0))
      throw new RangeError('Transport face sweep is unresolved');
    const donor = speed > 0 ? face.firstCell : face.secondCell;
    const receiver = speed > 0 ? face.secondCell : face.firstCell;
    outgoingGeometric[donor] += sweep;
    const plane = planes[donor];
    let water = sweep * volume[donor]
      / topology.cellVolumeCubicMetres[donor];
    if (plane) {
      if (outgoingPlicAxis[donor] >= 0
        && outgoingPlicAxis[donor] !== face.axis)
        throw new RangeError('PLIC multi-axis donor flux is unsupported');
      outgoingPlicAxis[donor] = face.axis;
      const widths = cellWidths[donor], thickness = sweep
        / face.areaSquareMetres;
      if (!(thickness > 0) || thickness > widths[face.axis])
        throw new RangeError('Transport step exceeds cut-cell capacity or CFL');
      const lower: [number, number, number] = [0, 0, 0];
      const upper: [number, number, number] = [...widths];
      upper[face.axis] = thickness;
      // Measure every prism from its exit face. Mirroring the positive side
      // avoids subtracting a tiny thickness from a full cell width.
      const prismNormal = [...plane.normalUnit] as [number, number, number];
      let prismOffset = plane.offsetMetres;
      if (speed > 0) {
        prismNormal[face.axis] = -prismNormal[face.axis];
        prismOffset -= plane.normalUnit[face.axis] * widths[face.axis];
      }
      const prismCapacity = widths.reduce((product, size, axis) =>
        product * (axis === face.axis ? thickness : size), 1);
      if (!Number.isFinite(prismCapacity) || !(prismCapacity > 0))
        throw new RangeError('PLIC face prism is unresolved in f64');
      water = thickness === widths[face.axis] ? volume[donor]
        : plicWaterVolumeInBox3d(prismNormal,
          prismOffset, lower, upper) / prismCapacity * sweep;
      if (water < 0 || water > sweep)
        throw new RangeError('PLIC water flux exceeds the face sweep');
    }
    const waterMass = plane ? water === volume[donor] ? mass[donor]
      : water / volume[donor] * mass[donor]
      : sweep / topology.cellVolumeCubicMetres[donor] * mass[donor];
    if (![water, waterMass, outgoingGeometric[donor]].every(Number.isFinite))
      throw new RangeError('Transport flux overflow');
    nextVolume[donor] -= water;
    nextVolume[receiver] += water;
    nextMass[donor] -= waterMass;
    nextMass[receiver] += waterMass;
    faceWaterTransferCubicMetres[index] = Math.sign(speed) * water;
    faceMassTransferKg[index] = Math.sign(speed) * waterMass;
  });
  let maximumOutgoingCourant = 0;
  for (let cell = 0; cell < count; cell++) {
    const capacity = topology.cellVolumeCubicMetres[cell];
    maximumOutgoingCourant = Math.max(maximumOutgoingCourant,
      outgoingGeometric[cell] / capacity);
    if (outgoingGeometric[cell] > capacity
      || !Number.isFinite(nextVolume[cell])
      || nextVolume[cell] < 0 || nextVolume[cell] > capacity
      || !Number.isFinite(nextMass[cell])
      || nextMass[cell] < 0
      || (nextMass[cell] === 0) !== (nextVolume[cell] === 0))
      throw new RangeError('Transport step exceeds cut-cell capacity or CFL');
  }
  const volumeBeforeCubicMetres = sum(volume);
  const volumeAfterCubicMetres = sum(nextVolume);
  const massBeforeKg = sum(mass), massAfterKg = sum(nextMass);
  if (![volumeBeforeCubicMetres, volumeAfterCubicMetres,
    massBeforeKg, massAfterKg].every(Number.isFinite))
    throw new RangeError('Transport material totals overflow');
  if (Math.abs(volumeAfterCubicMetres - volumeBeforeCubicMetres)
      > 1e-12 * Math.max(1, volumeBeforeCubicMetres)
    || Math.abs(massAfterKg - massBeforeKg)
      > 1e-12 * Math.max(1, massBeforeKg))
    throw new RangeError('Transport material balance failed');
  const inside = (cell: number): boolean => {
    const [nx, ny] = topology.intervalDimensions;
    const coordinates = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    return coordinates.every((coordinate, axis) =>
      topology.breaks[axis][coordinate] >= topology.walls.min[axis]
      && topology.breaks[axis][coordinate + 1] <= topology.walls.max[axis]);
  };
  let insideTankBeforeCubicMetres = 0, insideTankAfterCubicMetres = 0;
  let partiallyFilledCells = 0;
  for (let cell = 0; cell < count; cell++) {
    if (inside(cell)) {
      insideTankBeforeCubicMetres += volume[cell];
      insideTankAfterCubicMetres += nextVolume[cell];
    }
    if (nextVolume[cell] > 0
      && nextVolume[cell] < topology.cellVolumeCubicMetres[cell])
      partiallyFilledCells++;
  }
  return { volumeCubicMetres: nextVolume, massKg: nextMass,
    liquidFraction: Float64Array.from(nextVolume, (value, cell) =>
      value / topology.cellVolumeCubicMetres[cell]),
    faceWaterTransferCubicMetres, faceMassTransferKg,
    volumeBeforeCubicMetres, volumeAfterCubicMetres,
    massBeforeKg, massAfterKg, insideTankBeforeCubicMetres,
    insideTankAfterCubicMetres,
    outsideTankBeforeCubicMetres: volumeBeforeCubicMetres - insideTankBeforeCubicMetres,
    outsideTankAfterCubicMetres: volumeAfterCubicMetres - insideTankAfterCubicMetres,
    partiallyFilledCells, maximumOutgoingCourant,
    ...(offsets ? { reconstructedInterfaceOffsetMetresByCell: offsets }
      : {}) };
}
