import { scatterCutCellsToMacFaces2d,
  type CutCellMacTransfer2dResult } from './cutCellMacTransfer2d';
import { projectCutCellBody2d,
  type CutCellBodyProjection2dResult } from './cutCellBodyProjection2d';
import { rasterizeDiskCutCells2d } from './diskCutCells2d';
import { sweptVolumeFluxRemap2d,
  type SweptVolumeFlux2dResult } from './sweptVolumeFlux2d';

/** Fully immersed, single-disk CPU reference. All masses are per metre of
 * extrusion depth. Geometry, transport, pressure and body use one fixed dt.
 * This is not the 3D MPM backend or a moving free-surface solver.
 */
export interface DiskWaterWorld2d {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cellSize: number;
  readonly origin: readonly [number, number];
  readonly waterDensity: number;
  readonly gravity: number;
  readonly radius: number;
  readonly bodyMass: number;
  readonly timeStep: number;
}

export interface DiskWaterState2d {
  readonly bodyCenter: readonly [number, number];
  readonly bodyVelocity: readonly [number, number];
  readonly xFaceMass: Float64Array;
  readonly yFaceMass: Float64Array;
  readonly xFaceVelocity: Float64Array;
  readonly yFaceVelocity: Float64Array;
}

export interface DiskWaterStep2dResult {
  readonly state: DiskWaterState2d;
  readonly projection: CutCellBodyProjection2dResult;
  readonly xRemap: SweptVolumeFlux2dResult;
  readonly yRemap: SweptVolumeFlux2dResult;
  readonly waterMassChange: number;
  readonly maximumRawPartitionError: number;
  readonly remapMomentumResidual: readonly [number, number];
  readonly wholeStepMomentumResidual: readonly [number, number];
}

function raster(world: DiskWaterWorld2d, center: readonly [number, number]) {
  return rasterizeDiskCutCells2d({ cellWidth: world.cellWidth,
    cellHeight: world.cellHeight, cellSize: world.cellSize,
    origin: world.origin, center, radius: world.radius,
    waterDensity: world.waterDensity });
}

function inside(world: DiskWaterWorld2d, center: readonly [number, number]): boolean {
  const margin = world.radius + world.cellSize / 2;
  return center[0] - world.origin[0] > margin
    && world.origin[0] + world.cellWidth * world.cellSize - center[0] > margin
    && center[1] - world.origin[1] > margin
    && world.origin[1] + world.cellHeight * world.cellSize - center[1] > margin;
}

function requireSameMass(actual: Float64Array, expected: Float64Array): void {
  if (actual.length !== expected.length) throw new RangeError('Stale disk MAC state length');
  for (let i = 0; i < actual.length; i++) {
    if (!Number.isFinite(actual[i]) || Math.abs(actual[i] - expected[i])
      > Math.max(1e-12, 1e-10 * expected[i])) {
      throw new RangeError('Stale disk MAC face mass geometry');
    }
  }
}

export function createDiskWaterState2d(world: DiskWaterWorld2d,
  bodyCenter: readonly [number, number],
  bodyVelocity: readonly [number, number],
  waterVelocity: readonly [number, number] = [0, 0]): DiskWaterState2d {
  if (!inside(world, bodyCenter) || bodyVelocity.length !== 2
    || waterVelocity.length !== 2
    || ![...bodyVelocity, ...waterVelocity].every(Number.isFinite)) {
    throw new RangeError('Disk state must be finite and fully immersed');
  }
  const geometry = raster(world, bodyCenter);
  for (let i = 0; i < geometry.cells.cellMass.length; i++) {
    geometry.cells.cellVelocity[2 * i] = waterVelocity[0];
    geometry.cells.cellVelocity[2 * i + 1] = waterVelocity[1];
  }
  const transfer = scatterCutCellsToMacFaces2d(geometry.cells);
  return { bodyCenter: [...bodyCenter], bodyVelocity: [...bodyVelocity],
    xFaceMass: transfer.xFaceMass, yFaceMass: transfer.yFaceMass,
    xFaceVelocity: transfer.xFaceVelocity, yFaceVelocity: transfer.yFaceVelocity };
}

function momentum(transfer: CutCellMacTransfer2dResult,
  xVelocity: Float64Array, yVelocity: Float64Array,
  bodyMass: number, bodyVelocity: readonly [number, number]): readonly [number, number] {
  let px = bodyMass * bodyVelocity[0], py = bodyMass * bodyVelocity[1];
  for (let i = 0; i < xVelocity.length; i++) px += transfer.xFaceMass[i] * xVelocity[i];
  for (let i = 0; i < yVelocity.length; i++) py += transfer.yFaceMass[i] * yVelocity[i];
  return [px, py];
}

function remapAxis(world: DiskWaterWorld2d, axis: 'x' | 'y',
  oldTransfer: CutCellMacTransfer2dResult, newTransfer: CutCellMacTransfer2dResult,
  oldVelocity: Float64Array, oldCenter: readonly [number, number],
  newCenter: readonly [number, number]) {
  const nx = world.cellWidth, ny = world.cellHeight;
  const width = axis === 'x' ? nx - 1 : nx, count = width * ny;
  const oldArea = new Float64Array(count), newArea = new Float64Array(count);
  const compactVelocity = new Float64Array(count);
  const oldMass = axis === 'x' ? oldTransfer.xFaceMass : oldTransfer.yFaceMass;
  const nextMass = axis === 'x' ? newTransfer.xFaceMass : newTransfer.yFaceMass;
  const fullVelocity = new Float64Array(oldVelocity.length);
  for (let y = 0; y < ny; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const full = axis === 'x' ? y * (nx + 1) + x + 1 : (y + 1) * nx + x;
    oldArea[i] = oldMass[full] / world.waterDensity;
    newArea[i] = nextMass[full] / world.waterDensity;
    compactVelocity[i] = oldVelocity[full];
  }
  // The body cannot touch the domain boundary in this reference. Preserve
  // boundary velocities; pressure will clamp them and book the wall impulse.
  if (axis === 'x') {
    for (let y = 0; y < ny; y++) for (const x of [0, nx]) {
      const i = y * (nx + 1) + x;
      if (Math.abs(oldMass[i] - nextMass[i]) > 1e-10) {
        throw new RangeError('Disk changed a side-wall dual mass');
      }
      fullVelocity[i] = oldVelocity[i];
    }
  } else {
    for (let x = 0; x < nx; x++) {
      if (Math.abs(oldMass[x] - nextMass[x]) > 1e-10) {
        throw new RangeError('Disk changed a bottom-wall dual mass');
      }
      fullVelocity[x] = oldVelocity[x];
    }
  }
  const flux = sweptVolumeFluxRemap2d({ oldArea, newArea,
    oldVelocity: compactVelocity, width, height: ny,
    origin: world.origin, dx: world.cellSize, dt: world.timeStep,
    radius: world.radius, oldCenter, newCenter, axis });
  for (let y = 0; y < ny; y++) for (let x = 0; x < width; x++) {
    const full = axis === 'x' ? y * (nx + 1) + x + 1 : (y + 1) * nx + x;
    fullVelocity[full] = flux.velocity[y * width + x];
  }
  return { fullVelocity, flux };
}

export function advanceDiskWater2d(world: DiskWaterWorld2d,
  old: DiskWaterState2d): DiskWaterStep2dResult {
  const { bodyMass, timeStep: dt, gravity: g } = world;
  if (!(Number.isFinite(bodyMass) && bodyMass > 0)
    || !(Number.isFinite(g) && g >= 0)
    || !(Number.isFinite(dt) && dt > 0)
    || !inside(world, old.bodyCenter)
    || old.bodyVelocity.length !== 2 || !old.bodyVelocity.every(Number.isFinite)) {
    throw new RangeError('Invalid fully immersed disk step');
  }
  const nextCenter: readonly [number, number] = [
    old.bodyCenter[0] + old.bodyVelocity[0] * dt,
    old.bodyCenter[1] + old.bodyVelocity[1] * dt,
  ];
  if (!inside(world, nextCenter)) {
    throw new RangeError('Disk step crosses the bounded reference domain');
  }
  const before = raster(world, old.bodyCenter);
  const after = raster(world, nextCenter);
  const oldTransfer = scatterCutCellsToMacFaces2d(before.cells);
  const newTransfer = scatterCutCellsToMacFaces2d(after.cells);
  requireSameMass(old.xFaceMass, oldTransfer.xFaceMass);
  requireSameMass(old.yFaceMass, oldTransfer.yFaceMass);
  if (old.xFaceVelocity.length !== oldTransfer.xFaceMass.length
    || old.yFaceVelocity.length !== oldTransfer.yFaceMass.length
    || old.xFaceVelocity.some(value => !Number.isFinite(value))
    || old.yFaceVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Invalid disk MAC velocity state');
  }
  const waterMassChange = newTransfer.waterMass - oldTransfer.waterMass;
  if (Math.abs(waterMassChange) > 1e-8) {
    throw new RangeError('Moving disk changed total water mass');
  }
  const initialMomentum = momentum(oldTransfer, old.xFaceVelocity,
    old.yFaceVelocity, bodyMass, old.bodyVelocity);
  const x = remapAxis(world, 'x', oldTransfer, newTransfer,
    old.xFaceVelocity, old.bodyCenter, nextCenter);
  const y = remapAxis(world, 'y', oldTransfer, newTransfer,
    old.yFaceVelocity, old.bodyCenter, nextCenter);
  const remappedMomentum = momentum(newTransfer, x.fullVelocity,
    y.fullVelocity, bodyMass, old.bodyVelocity);
  const projection = projectCutCellBody2d({ cells: after.cells,
    cellSize: world.cellSize, timeStep: dt, waterDensity: world.waterDensity,
    gravity: g, bodyMass, bodyVelocity: old.bodyVelocity,
    xFaceVelocity: x.fullVelocity, yFaceVelocity: y.fullVelocity });
  const finalMomentum = momentum(newTransfer, projection.xFaceVelocity,
    projection.yFaceVelocity, bodyMass, projection.bodyVelocity);
  const state: DiskWaterState2d = { bodyCenter: nextCenter,
    bodyVelocity: projection.bodyVelocity,
    xFaceMass: newTransfer.xFaceMass, yFaceMass: newTransfer.yFaceMass,
    xFaceVelocity: projection.xFaceVelocity, yFaceVelocity: projection.yFaceVelocity };
  return { state, projection, xRemap: x.flux, yRemap: y.flux,
    waterMassChange,
    maximumRawPartitionError: Math.max(
      before.maximumRawPartitionError, after.maximumRawPartitionError),
    remapMomentumResidual: [
      remappedMomentum[0] - initialMomentum[0],
      remappedMomentum[1] - initialMomentum[1],
    ],
    wholeStepMomentumResidual: [
      finalMomentum[0] - initialMomentum[0]
        - projection.wallPressureImpulse[0] - projection.wallClampImpulse[0],
      finalMomentum[1] - initialMomentum[1]
        + (projection.waterMass + bodyMass) * g * dt
        - projection.wallPressureImpulse[1] - projection.wallClampImpulse[1]
        - projection.bottomGravitySupportImpulse,
    ] };
}
