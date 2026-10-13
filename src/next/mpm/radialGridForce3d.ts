import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import { validateSceneDoc4 } from '../scene-v2/codec';
import type { SceneDoc4 } from '../scene-v2/types';

/** Bounded SI grid-force prototype. The backend must own publication and resource lifetime. */
export interface RadialGrid3d {
  readonly nodeDimensions: readonly [number, number, number];
  readonly originMetres: Vec3;
  readonly cellSizeMetres: number;
}
export interface PackedRadialGridForce3d {
  readonly uniform: ArrayBuffer;
  readonly fields: Float32Array;
  readonly impulses: Float32Array;
  readonly slots: number;
}
export type GridImpulse3d = Extract<SimCommand, { kind: 'impulse' }>;
export const RADIAL_GRID_3D_LIMITS = Object.freeze({ maxFields: 8, maxImpulses: 4,
  maxSlots: 131072, maxDtSeconds: 0.05 });

/** Admit runtime command data before a frame accrues time or touches the GPU. */
export function validateGridImpulses3d(impulses: readonly GridImpulse3d[]): Result<void> {
  if (!Array.isArray(impulses)) {
    return refusal('invalid-input', 'Impulse commands must be an array');
  }
  if (impulses.length > RADIAL_GRID_3D_LIMITS.maxImpulses) {
    return refusal('budget', 'Too many impulse commands for the bounded GPU pass');
  }
  const finiteF32 = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && Number.isFinite(Math.fround(value));
  for (let index = 0; index < impulses.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(impulses, index)) {
      return refusal('invalid-input', 'Impulse command array has a missing entry');
    }
    const command = impulses[index];
    if (!command || command.kind !== 'impulse'
      || !Array.isArray(command.centerMetres) || command.centerMetres.length !== 3
      || !Array.from(command.centerMetres).every(finiteF32)
      || !finiteF32(command.radiusMetres) || !(Math.fround(command.radiusMetres) > 0)
      || !Array.isArray(command.deltaVelocityMPerSecond)
      || command.deltaVelocityMPerSecond.length !== 3
      || !Array.from(command.deltaVelocityMPerSecond).every(value =>
        finiteF32(value) && Math.abs(value) < 100000)) {
      return refusal('invalid-input', 'Impulse command is not representable on the GPU');
    }
  }
  return success(undefined);
}

/** V2 scene validation prevents passing a field/world silently projected to v1. */
export function packRadialGridForce3d(scene: SceneDoc4, registry: ParamRegistry,
  grid: RadialGrid3d, dtSeconds: number,
  impulses: readonly GridImpulse3d[] = []): Result<PackedRadialGridForce3d> {
  const checked = validateSceneDoc4(scene, registry);
  if (!checked.ok) return checked;
  if (checked.value.world.exteriorColliderIds.length) {
    return refusal('unsupported', 'Exterior colliders are not yet implemented by the GPU radial-grid pass');
  }
  if (checked.value.dimension !== 3 || !grid || !Array.isArray(grid.nodeDimensions)
    || grid.nodeDimensions.length !== 3 || grid.nodeDimensions.some(size => !Number.isSafeInteger(size) || size < 4 || size > 64)
    || !Array.isArray(grid.originMetres) || grid.originMetres.length !== 3 || !grid.originMetres.every(Number.isFinite)
    || !Number.isFinite(grid.cellSizeMetres) || grid.cellSizeMetres <= 0
    || !Number.isFinite(dtSeconds) || dtSeconds <= 0 || dtSeconds > RADIAL_GRID_3D_LIMITS.maxDtSeconds) {
    return refusal('invalid-input', 'Expected bounded 3D SI grid and simulated timestep');
  }
  const slots = grid.nodeDimensions.reduce((product, size) => product * size, 2);
  if (slots > RADIAL_GRID_3D_LIMITS.maxSlots || checked.value.gravityFields.length > RADIAL_GRID_3D_LIMITS.maxFields) {
    return refusal('budget', 'Grid slots or radial fields exceed prototype budget');
  }
  const admittedImpulses = validateGridImpulses3d(impulses);
  if (!admittedImpulses.ok) return admittedImpulses;
  const world = checked.value.world.bounds, tank = checked.value.tank.bounds;
  const finiteF32 = (value: number): boolean => Number.isFinite(Math.fround(value));
  const representableBounds = (bounds: typeof world): boolean => bounds.min.every((minimum, axis) =>
    finiteF32(minimum) && finiteF32(bounds.max[axis]) && Math.fround(minimum) < Math.fround(bounds.max[axis]));
  if (!representableBounds(world) || !representableBounds(tank)
    || !grid.originMetres.every(finiteF32) || !(Math.fround(grid.cellSizeMetres) > 0)
    || !(Math.fround(dtSeconds) > 0)
    || checked.value.gravityMPerSecond2.some(value => !finiteF32(value))
    || checked.value.gravityFields.some(field => !field.centerMetres.every(finiteF32)
      || !(Math.fround(field.rangeMetres) > 0) || !(Math.fround(field.softeningMetres) > 0))) {
    return refusal('unsupported', 'Scene or grid loses required bounds/scale in f32');
  }
  if (grid.originMetres.some((value, axis) => value > world.min[axis]
    || value + (grid.nodeDimensions[axis] - 1) * grid.cellSizeMetres < world.max[axis])) {
    return refusal('unsupported', 'Grid must contain the complete exterior world');
  }
  // Eight 16-byte uniform lanes match radialGridForce3d.wgsl exactly.
  const uniform = new ArrayBuffer(128), f = new Float32Array(uniform), u = new Uint32Array(uniform);
  f.set([...world.min, 0], 0); f.set([...world.max, 0], 4);
  f.set([...checked.value.tank.bounds.min, 0], 8);
  f.set([...checked.value.tank.bounds.max, 0], 12);
  f.set([...grid.originMetres, grid.cellSizeMetres], 16);
  u.set([...grid.nodeDimensions, 0], 20);
  f.set([dtSeconds, ...checked.value.gravityMPerSecond2], 24);
  u.set([slots, checked.value.gravityFields.length,
    checked.value.world.tankTopBoundary === 'open' ? 1 : 0, impulses.length], 28);
  const fields = new Float32Array(Math.max(1, checked.value.gravityFields.length) * 12);
  checked.value.gravityFields.forEach((field, index) => {
    const offset = index * 12;
    fields.set([...field.centerMetres, field.rangeMetres], offset);
    fields.set([field.softeningMetres, field.maxAccelerationMPerSecond2,
      field.kind === 'attractor' ? -1 : 1, 0], offset + 4);
    fields.set([Number(field.affectFluid), Number(field.affectBodies),
      Number(field.affectOutsideTank), Number(field.enabled)], offset + 8);
  });
  const packedImpulses = new Float32Array(RADIAL_GRID_3D_LIMITS.maxImpulses * 8);
  impulses.forEach((command, index) => {
    packedImpulses.set([...command.centerMetres, command.radiusMetres], index * 8);
    packedImpulses.set([...command.deltaVelocityMPerSecond, 0], index * 8 + 4);
  });
  return success({ uniform, fields, impulses: packedImpulses, slots });
}
