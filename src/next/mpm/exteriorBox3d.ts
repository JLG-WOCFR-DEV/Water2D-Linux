import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { ParamRegistry } from '../params/registry';
import { validateSceneDoc4 } from '../scene-v2/codec';
import type { SceneDoc4 } from '../scene-v2/types';
import { packRadialGridForce3d, type GridImpulse3d, type PackedRadialGridForce3d,
  type RadialGrid3d } from './radialGridForce3d';
import { packTransfer3d, type PackedTransfer3d, type Transfer3dLimits, type TransferParticle3d } from './transfer3d';

/** Bounded free-slip exterior collider prototype; mesh and moving colliders need separate work. */
export interface ExteriorBox3d {
  readonly id: string;
  readonly min: Vec3;
  readonly max: Vec3;
}
export interface ExteriorBoxContact3d {
  readonly positionMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly impulseKgMPerSecond: Vec3;
  readonly face: 'x-min' | 'x-max' | 'y-min' | 'y-max' | 'z-min' | 'z-max' | null;
}
export interface WorldMass3d {
  readonly worldKg: number;
  readonly tankKg: number;
  readonly exteriorKg: number;
  /** Subset of exteriorKg, classified by particle center. */
  readonly aboveRimKg: number;
}
export interface PackedExteriorMpm3d {
  readonly transfer: PackedTransfer3d;
  readonly radial: PackedRadialGridForce3d;
  /** Seven vec4 lanes: box, grid/counts and closed-world bounds. */
  readonly colliderUniform: ArrayBuffer;
  readonly box: ExteriorBox3d;
}
const axes = ['x', 'y', 'z'] as const;
const finite = (value: number) => Number.isFinite(value);
const within = (point: readonly number[], minimum: readonly number[], maximum: readonly number[]) =>
  point.every((value, axis) => value >= minimum[axis] && value <= maximum[axis]);
const strictlyWithin = (point: readonly number[], minimum: readonly number[], maximum: readonly number[]) =>
  point.every((value, axis) => value > minimum[axis] && value < maximum[axis]);

/** Resolve exactly one static axis-aligned box referenced by SceneDoc4's exterior world. */
export function resolveExteriorBox3d(scene: SceneDoc4, registry: ParamRegistry,
  grid: RadialGrid3d): Result<ExteriorBox3d | null> {
  const checked = validateSceneDoc4(scene, registry);
  if (!checked.ok) return checked;
  if (scene.dimension !== 3 || !grid || !Array.isArray(grid.nodeDimensions)
    || grid.nodeDimensions.length !== 3 || !grid.nodeDimensions.every(size => Number.isSafeInteger(size) && size >= 6)
    || !Array.isArray(grid.originMetres) || grid.originMetres.length !== 3
    || !grid.originMetres.every(finite) || !finite(grid.cellSizeMetres) || grid.cellSizeMetres <= 0) {
    return refusal('invalid-input', 'Exterior box needs a padded 3D SI grid');
  }
  const ids = scene.world.exteriorColliderIds;
  if (!ids.length) return success(null);
  if (ids.length !== 1) return refusal('unsupported', 'Prototype supports exactly one exterior box');
  const collider = scene.colliders.find(item => item.id === ids[0]);
  if (!collider || collider.shape.kind !== 'box'
    || collider.transform.orientation.some((value, axis) => axis < 3 ? value !== 0 : Math.abs(value) !== 1)
    || collider.friction !== 0 || scene.trajectories.some(item => item.targetId === collider.id)) {
    return refusal('unsupported', 'Exterior collider must be one static axis-aligned free-slip box');
  }
  const halfExtent = collider.shape.halfExtentMetres;
  const min = axes.map((_, axis) => collider.transform.position[axis]
    - halfExtent[axis] * collider.transform.scale[axis]) as unknown as Vec3;
  const max = axes.map((_, axis) => collider.transform.position[axis]
    + halfExtent[axis] * collider.transform.scale[axis]) as unknown as Vec3;
  if (!min.every((value, axis) => finite(Math.fround(value)) && finite(Math.fround(max[axis]))
    && Math.fround(value) < Math.fround(max[axis])
    && value >= scene.world.bounds.min[axis] && max[axis] <= scene.world.bounds.max[axis]
    && grid.originMetres[axis] + 2 * grid.cellSizeMetres <= value
    && max[axis] <= grid.originMetres[axis] + (grid.nodeDimensions[axis] - 3) * grid.cellSizeMetres)) {
    return refusal('unsupported', 'Exterior box needs representable bounds and two grid cells of margin');
  }
  const tank = scene.tank.bounds;
  const gaps = axes.map((_, axis) => Math.max(0,
    tank.min[axis] - max[axis], min[axis] - tank.max[axis]));
  if (Math.hypot(...gaps) < 2 * grid.cellSizeMetres) {
    return refusal('unsupported', 'Exterior box needs two grid cells of clearance from the tank');
  }
  return success(Object.freeze({ id: collider.id, min: Object.freeze(min), max: Object.freeze(max) }));
}

/** One explicitly chained exterior candidate; the ordinary packers still refuse the collider. */
export function packExteriorMpm3d(scene: SceneDoc4, registry: ParamRegistry, grid: RadialGrid3d,
  dtSeconds: number, particles: readonly TransferParticle3d[],
  limits: Transfer3dLimits, impulses: readonly GridImpulse3d[] = []): Result<PackedExteriorMpm3d> {
  const resolved = resolveExteriorBox3d(scene, registry, grid);
  if (!resolved.ok) return resolved;
  if (!resolved.value) return refusal('invalid-input', 'An exterior box reference is required');
  if (scene.world.boundary !== 'closed') return refusal('unsupported', 'Exterior pilot requires a closed world');
  const box = resolved.value;
  if (Array.isArray(particles) && particles.some(particle => particle?.positionMetres
    && strictlyWithin(particle.positionMetres, box.min, box.max))) {
    return refusal('invalid-input', 'Source particle starts inside exterior solid');
  }
  const baseScene: SceneDoc4 = { ...scene,
    world: { ...scene.world, exteriorColliderIds: [] } };
  const transfer = packTransfer3d(baseScene, registry, grid, dtSeconds, particles, limits);
  if (!transfer.ok) return transfer;
  const radial = packRadialGridForce3d(baseScene, registry, grid, dtSeconds, impulses);
  if (!radial.ok) return radial;
  const colliderUniform = new ArrayBuffer(112);
  const f = new Float32Array(colliderUniform), u = new Uint32Array(colliderUniform);
  f.set([...box.min, 0], 0);
  f.set([...box.max, 0], 4);
  f.set([...grid.originMetres, grid.cellSizeMetres], 8);
  u.set([...grid.nodeDimensions, particles.length], 12);
  u.set([transfer.value.slots, 0, 0, 0], 16);
  f.set([...scene.world.bounds.min, 0], 20);
  f.set([...scene.world.bounds.max, 0], 24);
  return success({ transfer: transfer.value, radial: radial.value,
    colliderUniform, box });
}

/** A nodal normal constraint for all six faces; momentum change is a wall reaction. */
export function projectExteriorBoxNode3d(box: ExteriorBox3d, position: Vec3,
  velocity: Vec3, massKg: number, dx: number): Result<{ velocityMPerSecond: Vec3;
    impulseKgMPerSecond: Vec3 }> {
  if (!box || !position?.every(finite) || !velocity?.every(finite)
    || !finite(massKg) || massKg < 0 || !finite(dx) || dx <= 0) {
    return refusal('invalid-input', 'Invalid exterior node state');
  }
  const bounded = [...velocity];
  const reach = dx * 1.00001;
  for (let axis = 0; axis < 3; axis++) {
    const transverse = [0, 1, 2].every(other => other === axis
      || position[other] >= box.min[other] && position[other] <= box.max[other]);
    if (!transverse) continue;
    if (Math.abs(position[axis] - box.min[axis]) <= reach && bounded[axis] > 0) bounded[axis] = 0;
    if (Math.abs(position[axis] - box.max[axis]) <= reach && bounded[axis] < 0) bounded[axis] = 0;
  }
  return success({ velocityMPerSecond: bounded as unknown as Vec3,
    impulseKgMPerSecond: bounded.map((value, axis) => massKg * (value - velocity[axis])) as unknown as Vec3 });
}

/** Sweep one particle center against a solid AABB, preserving tangential motion. */
export function collideExteriorBoxParticle3d(box: ExteriorBox3d, previous: Vec3,
  proposed: Vec3, velocity: Vec3, massKg: number, dx: number): Result<ExteriorBoxContact3d> {
  if (!box || !previous?.every(finite) || !proposed?.every(finite)
    || !velocity?.every(finite) || !finite(massKg) || massKg <= 0
    || !finite(dx) || dx <= 0) return refusal('invalid-input', 'Invalid exterior particle state');
  if (strictlyWithin(previous, box.min, box.max)) {
    return refusal('invalid-input', 'Particle starts inside exterior solid');
  }
  let enter = -Infinity, leave = Infinity, entryAxis = -1, entrySign = 0;
  let simultaneousFaces = false;
  for (let axis = 0; axis < 3; axis++) {
    const delta = proposed[axis] - previous[axis];
    if (delta === 0) {
      if (previous[axis] < box.min[axis] || previous[axis] > box.max[axis]) {
        return success({ positionMetres: proposed, velocityMPerSecond: velocity,
          impulseKgMPerSecond: [0, 0, 0], face: null });
      }
      continue;
    }
    const nearTime = delta > 0 ? (box.min[axis] - previous[axis]) / delta
      : (box.max[axis] - previous[axis]) / delta;
    const farTime = delta > 0 ? (box.max[axis] - previous[axis]) / delta
      : (box.min[axis] - previous[axis]) / delta;
    if (nearTime > enter + 1e-12) {
      enter = nearTime; entryAxis = axis; entrySign = delta > 0 ? -1 : 1;
      simultaneousFaces = false;
    } else if (Math.abs(nearTime - enter) <= 1e-12) simultaneousFaces = true;
    leave = Math.min(leave, farTime);
  }
  if (entryAxis < 0 || enter < 0 || enter > 1 || leave <= 0 || enter > leave) {
    return success({ positionMetres: proposed, velocityMPerSecond: velocity,
      impulseKgMPerSecond: [0, 0, 0], face: null });
  }
  if (simultaneousFaces) return refusal('unsupported', 'Simultaneous corner contact needs a multi-normal solver');
  const position = [...proposed], boundedVelocity = [...velocity], impulse = [0, 0, 0];
  position[entryAxis] = (entrySign < 0 ? box.min[entryAxis] - dx * 1e-6
    : box.max[entryAxis] + dx * 1e-6);
  if (velocity[entryAxis] * entrySign < 0) {
    boundedVelocity[entryAxis] = 0;
    impulse[entryAxis] = -massKg * velocity[entryAxis];
  }
  return success({ positionMetres: position as unknown as Vec3,
    velocityMPerSecond: boundedVelocity as unknown as Vec3,
    impulseKgMPerSecond: impulse as unknown as Vec3,
    face: `${axes[entryAxis]}-${entrySign < 0 ? 'min' : 'max'}` as ExteriorBoxContact3d['face'] });
}

/** Free-slip normal reaction at the six faces of a closed world. */
export function projectClosedWorldNode3d(bounds: SceneDoc4['world']['bounds'], position: Vec3,
  velocity: Vec3, massKg: number, dx: number): Result<{ velocityMPerSecond: Vec3;
    impulseKgMPerSecond: Vec3 }> {
  if (!bounds?.min?.every(finite) || !bounds?.max?.every(finite)
    || !bounds.min.every((value, axis) => value < bounds.max[axis])
    || !position?.every(finite) || !velocity?.every(finite)
    || !finite(massKg) || massKg < 0 || !finite(dx) || dx <= 0) {
    return refusal('invalid-input', 'Invalid closed-world node state');
  }
  const bounded = [...velocity], reach = dx * 1.00001;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(position[axis] - bounds.min[axis]) <= reach && bounded[axis] < 0) bounded[axis] = 0;
    if (Math.abs(position[axis] - bounds.max[axis]) <= reach && bounded[axis] > 0) bounded[axis] = 0;
  }
  return success({ velocityMPerSecond: bounded as unknown as Vec3,
    impulseKgMPerSecond: bounded.map((value, axis) => massKg * (value - velocity[axis])) as unknown as Vec3 });
}

/** Sweep a particle center back into the closed world, including edge/corner exits. */
export function collideClosedWorldParticle3d(bounds: SceneDoc4['world']['bounds'], previous: Vec3,
  proposed: Vec3, velocity: Vec3, massKg: number, dx: number): Result<{
    positionMetres: Vec3; velocityMPerSecond: Vec3;
    impulseKgMPerSecond: Vec3; contacts: number }> {
  if (!bounds?.min?.every(finite) || !bounds?.max?.every(finite)
    || !bounds.min.every((value, axis) => value < bounds.max[axis])
    || !previous?.every(finite) || !proposed?.every(finite) || !velocity?.every(finite)
    || !finite(massKg) || massKg <= 0 || !finite(dx) || dx <= 0
    || !within(previous, bounds.min, bounds.max)) {
    return refusal('invalid-input', 'Invalid closed-world particle state');
  }
  const position = [...proposed], boundedVelocity = [...velocity], impulse = [0, 0, 0];
  let contacts = 0;
  for (let axis = 0; axis < 3; axis++) {
    if (position[axis] < bounds.min[axis]) {
      position[axis] = bounds.min[axis] + dx * 1e-4;
      if (boundedVelocity[axis] < 0) {
        impulse[axis] = -massKg * boundedVelocity[axis]; boundedVelocity[axis] = 0;
      }
      contacts++;
    }
    if (position[axis] > bounds.max[axis]) {
      position[axis] = bounds.max[axis] - dx * 1e-4;
      if (boundedVelocity[axis] > 0) {
        impulse[axis] = -massKg * boundedVelocity[axis]; boundedVelocity[axis] = 0;
      }
      contacts++;
    }
  }
  return success({ positionMetres: position as unknown as Vec3,
    velocityMPerSecond: boundedVelocity as unknown as Vec3,
    impulseKgMPerSecond: impulse as unknown as Vec3, contacts });
}

/** Diagnostic center classification, including water outside the tank but still inside the world. */
export function classifyWorldMass3d(scene: SceneDoc4,
  particles: readonly TransferParticle3d[]): Result<WorldMass3d> {
  if (!scene || !Array.isArray(particles)) return refusal('invalid-input', 'Invalid world mass input');
  let worldKg = 0, tankKg = 0, exteriorKg = 0, aboveRimKg = 0;
  for (const particle of particles) {
    if (!particle || !particle.positionMetres?.every(finite)
      || !finite(particle.massKg) || particle.massKg <= 0
      || !within(particle.positionMetres, scene.world.bounds.min, scene.world.bounds.max)) {
      return refusal('invalid-input', 'Particle mass or world position is invalid');
    }
    worldKg += particle.massKg;
    if (within(particle.positionMetres, scene.tank.bounds.min, scene.tank.bounds.max)) tankKg += particle.massKg;
    else exteriorKg += particle.massKg;
    if (particle.positionMetres[1] > scene.tank.bounds.max[1]) aboveRimKg += particle.massKg;
  }
  return success({ worldKg, tankKg, exteriorKg, aboveRimKg });
}
