/** Bounded moving PLIC slab across one open face of the disjoint tank world.
 * Both free surfaces are axis-aligned; the water remains adjacent to the
 * shared face. This connects finite-sweep transport to rebuilt geometry,
 * without assuming a normal for a general deformed interface. */
import type { OpenTankSupportTopology3d } from
  './mpmOpenTankSupportTopology3d';
import { advanceOpenTankWorldVolume3d, canonicalOpenTankWorld3d,
  type OpenTankVolumeTransport3d } from './mpmOpenTankVolumeTransport3d';
import { buildPlicRectCellBoundary3d,
  type PlicRectCellBoundary3d,
  type PlicRectLiquidCell3d } from './mpmPlicRectCellPatches3d';

export interface OpenTankPlicSlabStep3d {
  readonly transport: OpenTankVolumeTransport3d;
  readonly beforeBoundary: PlicRectCellBoundary3d;
  readonly afterBoundary: PlicRectCellBoundary3d;
  /** Local boundary indices correspond to these world cells. */
  readonly beforeCellIds: readonly number[];
  readonly afterCellIds: readonly number[];
  readonly signedFaceWaterTransferCubicMetres: number;
}

/** Advance a two-cell liquid slab through a single open world face. The first
 * cell's water lies next to its maximum face and the second cell's water next
 * to its minimum face. A dry receiver acquires the corresponding front
 * interface. Rejects depletion, overfill, walls and other occupied cells. */
export function advanceOpenTankPlicSlabStep3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly faceIndex: number;
  readonly volumeCubicMetres: Float64Array;
  readonly densityKgPerCubicMetre: number;
  /** Positive from topology face.firstCell to face.secondCell. */
  readonly velocityMetresPerSecond: number;
  readonly dtSeconds: number;
}): OpenTankPlicSlabStep3d {
  const topology = canonicalOpenTankWorld3d(input.topology);
  const { faceIndex, volumeCubicMetres: volumes,
    densityKgPerCubicMetre: density, velocityMetresPerSecond: speed,
    dtSeconds } = input;
  if (!Number.isSafeInteger(faceIndex) || faceIndex < 0
    || faceIndex >= topology.faces.length
    || !(volumes instanceof Float64Array)
    || volumes.length !== topology.cellVolumeCubicMetres.length
    || !Number.isFinite(density) || !(density > 0)
    || !Number.isFinite(speed) || speed === 0
    || !Number.isFinite(dtSeconds) || !(dtSeconds > 0))
    throw new RangeError('Invalid moving PLIC slab state');
  const face = topology.faces[faceIndex];
  if (!face.open)
    throw new RangeError('PLIC slab cannot cross a solid face');
  const first = face.firstCell, second = face.secondCell;
  if (volumes.some((value, cell) => !Number.isFinite(value)
    || value < 0 || value >= topology.cellVolumeCubicMetres[cell]
    || cell !== first && cell !== second && value !== 0))
    throw new RangeError('PLIC slab requires two unsaturated adjacent cells');
  const donor = speed > 0 ? first : second;
  const receiver = speed > 0 ? second : first;
  if (!(volumes[donor] > 0))
    throw new RangeError('PLIC slab donor is dry');
  const sweep = Math.abs(speed) * face.areaSquareMetres * dtSeconds;
  if (!Number.isFinite(sweep) || !(sweep > 0)
    || !(sweep < volumes[donor])
    || !(volumes[receiver] + sweep
      < topology.cellVolumeCubicMetres[receiver]))
    throw new RangeError('PLIC slab sweep depletes or overfills a cell');
  const [nx, ny] = topology.intervalDimensions;
  const cellGeometry = (cell: number, volume: number):
    PlicRectLiquidCell3d => {
    const coordinate = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    const min = coordinate.map((index, axis) =>
      topology.breaks[axis][index]) as [number, number, number];
    const max = coordinate.map((index, axis) =>
      topology.breaks[axis][index + 1]) as [number, number, number];
    const normal = [0, 0, 0] as [number, number, number];
    normal[face.axis] = cell === first ? -1 : 1;
    return { minMetres: min, maxMetres: max,
      waterVolumeCubicMetres: volume, outwardNormal: normal };
  };
  const beforeCellIds = [first, second].filter(cell => volumes[cell] > 0);
  const beforeBoundary = buildPlicRectCellBoundary3d(
    beforeCellIds.map(cell => cellGeometry(cell, volumes[cell])));
  const normals = new Float64Array(3 * volumes.length);
  for (const cell of beforeCellIds)
    normals[3 * cell + face.axis] = cell === first ? -1 : 1;
  const faceVelocity = new Float64Array(topology.faces.length);
  faceVelocity[faceIndex] = speed;
  const transport = advanceOpenTankWorldVolume3d({ topology,
    volumeCubicMetres: volumes,
    massKg: Float64Array.from(volumes, volume => density * volume),
    faceVelocityMetresPerSecond: faceVelocity,
    interfaceNormalByCell: normals, dtSeconds });
  const signedSweep = Math.sign(speed) * sweep;
  const actual = transport.faceWaterTransferCubicMetres[faceIndex];
  if (!Number.isFinite(actual)
    || Math.abs(actual - signedSweep)
      > 1e-10 * Math.abs(signedSweep))
    throw new RangeError('PLIC slab sweep is not fully water-filled');
  const donorLoss = volumes[donor] - transport.volumeCubicMetres[donor];
  const receiverGain = transport.volumeCubicMetres[receiver]
    - volumes[receiver];
  const massBefore = Float64Array.from(volumes,
    volume => density * volume);
  const donorMassLoss = massBefore[donor] - transport.massKg[donor];
  const receiverMassGain = transport.massKg[receiver]
    - massBefore[receiver];
  const expectedMass = density * sweep;
  if (!Number.isFinite(expectedMass) || !(expectedMass > 0)
    || [donorLoss, receiverGain].some(change =>
      !Number.isFinite(change) || !(change > 0)
      || Math.abs(change - sweep) > 1e-10 * sweep)
    || [donorMassLoss, receiverMassGain].some(change =>
      !Number.isFinite(change) || !(change > 0)
      || Math.abs(change - expectedMass) > 1e-10 * expectedMass))
    throw new RangeError('PLIC slab transfer does not resolve in cell state');
  const afterCellIds = [first, second].filter(cell =>
    transport.volumeCubicMetres[cell] > 0);
  const afterBoundary = buildPlicRectCellBoundary3d(
    afterCellIds.map(cell =>
      cellGeometry(cell, transport.volumeCubicMetres[cell])));
  const expectedTravel = speed * dtSeconds;
  const facetCoordinate = (boundary: PlicRectCellBoundary3d,
    ids: readonly number[], cell: number): number => {
    const local = ids.indexOf(cell);
    if (local < 0)
      throw new RangeError('PLIC slab facet cell is missing');
    const normal = cell === first ? -1 : 1;
    const facets = boundary.patches.filter(patch =>
      patch.firstCell === local && patch.secondCell === null
      && patch.normalUnit[face.axis] === normal);
    if (facets.length !== 1)
      throw new RangeError('PLIC slab free facet is unresolved');
    return facets[0].centroidMetres[face.axis];
  };
  if (!Number.isFinite(expectedTravel) || expectedTravel === 0)
    throw new RangeError('PLIC slab displacement is unresolved');
  for (const cell of [first, second]) {
    const previous = volumes[cell] > 0
      ? facetCoordinate(beforeBoundary, beforeCellIds, cell)
      : face.plane;
    const next = facetCoordinate(afterBoundary, afterCellIds, cell);
    const displacement = next - previous;
    if (!Number.isFinite(displacement)
      || Math.abs(displacement - expectedTravel)
        > 1e-10 * Math.abs(expectedTravel))
      throw new RangeError('PLIC slab geometry does not resolve motion');
  }
  const worldFaceArea = afterBoundary.patches.filter(patch =>
    patch.firstCell !== null && patch.secondCell !== null)
    .reduce((sum, patch) => sum + patch.areaSquareMetres, 0);
  if (afterCellIds.length !== 2
    || afterBoundary.internalWaterPatchCount !== 1
    || Math.abs(worldFaceArea - face.areaSquareMetres)
      > 1e-10 * face.areaSquareMetres)
    throw new RangeError('PLIC slab lost its shared water face');
  return { transport, beforeBoundary, afterBoundary,
    beforeCellIds, afterCellIds,
    signedFaceWaterTransferCubicMetres: actual };
}
