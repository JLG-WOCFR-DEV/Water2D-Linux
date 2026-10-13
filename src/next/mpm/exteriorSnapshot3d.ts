import { refusal, success, validRevision, type Revision, type Result, type Vec3, type Vec4 } from '../contracts/common';
import type { BodyState, EmitterState } from '../contracts/scene';
import type { SnapshotChannel } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import { validateSnapshotV2, type SimSnapshotV2 } from '../scene-v2/backend';
import type { SceneDoc4 } from '../scene-v2/types';
import { packExteriorMpm3d, resolveExteriorBox3d, type PackedExteriorMpm3d } from './exteriorBox3d';
import type { RadialGrid3d } from './radialGridForce3d';
import { mpm3dStabilityBound } from './stability3d';
import { TRANSFER_3D_MAX_PARTICLES, type Transfer3dLimits, type TransferParticle3d } from './transfer3d';

export const EXTERIOR_MPM_SNAPSHOT_SCHEMA = 'water2d.mpm3d.exterior.v1';
export const EXTERIOR_MPM_SNAPSHOT_BYTES_PER_SLOT = 172;
const stride = 36;
const additionalChannels = ['j'] as const;

export interface ExteriorParticleIdentity3d {
  readonly id: number;
  readonly material: number;
  readonly dye: number;
  readonly colorLinear: Vec4;
}
export interface ExteriorMpmCheckpointState3d {
  readonly grid: RadialGrid3d;
  readonly limits: Transfer3dLimits;
  readonly debtSeconds: number;
  readonly rngState: readonly number[];
  readonly nextParticleId: number;
}
export interface ExteriorMpmSnapshotInput3d {
  readonly scene: SceneDoc4;
  readonly revision: Revision;
  readonly capacity: number;
  readonly completedSeconds: number;
  readonly tick: number;
  readonly packed: Float32Array;
  readonly identities: readonly ExteriorParticleIdentity3d[];
  readonly state: ExteriorMpmCheckpointState3d;
  readonly bodyStates: readonly BodyState[];
  readonly emitterStates: readonly EmitterState[];
}
export interface ExteriorMpmRestored3d {
  readonly packed: Float32Array;
  readonly particles: readonly TransferParticle3d[];
  readonly identities: readonly ExteriorParticleIdentity3d[];
  readonly state: ExteriorMpmCheckpointState3d;
  readonly seedPacket: PackedExteriorMpm3d;
}

const finite = (number: number) => Number.isFinite(number);
const u32 = (number: number) => Number.isSafeInteger(number) && number >= 0 && number <= 0xffffffff;
const positiveU32 = (number: number) => u32(number) && number > 0;
const vec3 = (value: unknown): value is readonly [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(finite);
const validState = (state: ExteriorMpmCheckpointState3d): boolean => {
  if (!state || !state.grid || !state.limits || !Array.isArray(state.grid.nodeDimensions)
    || state.grid.nodeDimensions.length !== 3 || state.grid.nodeDimensions.some(value =>
      !Number.isSafeInteger(value) || value < 6 || value > 64)
    || !vec3(state.grid.originMetres) || !state.grid.originMetres.every(value => finite(Math.fround(value)))
    || !finite(Math.fround(state.grid.cellSizeMetres))
    || Math.fround(state.grid.cellSizeMetres) <= 0 || !finite(state.debtSeconds) || state.debtSeconds < 0
    || !Array.isArray(state.rngState) || !state.rngState.length || !state.rngState.every(u32)
    || !positiveU32(state.nextParticleId)) return false;
  const l = state.limits;
  return Array.isArray(l.jBounds) && l.jBounds.length === 2
    && [l.bulkModulusPa, l.jBounds[0], l.jBounds[1], l.massMaxKg,
      l.restVolumeMaxM3, l.speedMaxMPerSecond, l.affineMaxPerSecond]
      .every(value => finite(Math.fround(value)))
    && l.bulkModulusPa >= 0 && l.jBounds[0] > 0 && l.jBounds[1] > l.jBounds[0]
    && l.massMaxKg > 0 && l.restVolumeMaxM3 > 0 && l.speedMaxMPerSecond >= 0
    && l.affineMaxPerSecond >= 0 && Number.isSafeInteger(l.nodeOccupancyMax)
    && l.nodeOccupancyMax > 0 && l.nodeOccupancyMax <= TRANSFER_3D_MAX_PARTICLES;
};
const validIdentity = (identity: ExteriorParticleIdentity3d, materialCount: number): boolean =>
  !!identity && positiveU32(identity.id) && Number.isSafeInteger(identity.material)
  && identity.material >= 0 && identity.material < materialCount
  && finite(identity.dye) && identity.dye >= 0 && identity.dye <= 1
  && Array.isArray(identity.colorLinear) && identity.colorLinear.length === 4
  && identity.colorLinear.every(value => finite(value) && value >= 0 && value <= 1);
const validSolverDomain = (scene: SceneDoc4, state: ExteriorMpmCheckpointState3d): boolean => {
  if (!validState(state) || !scene?.world?.bounds || !vec3(scene.world.bounds.min)
    || !vec3(scene.world.bounds.max)) return false;
  const { nodeDimensions: dimensions, originMetres: origin, cellSizeMetres: dx } = state.grid;
  return dimensions.reduce((slots, size) => slots * size, 2) <= 131072
    && origin.every((start, axis) => start <= scene.world.bounds.min[axis]
      && start + (dimensions[axis] - 1) * dx >= scene.world.bounds.max[axis]);
};
const validPackedParticle = (packed: Float32Array, offset: number,
  scene: SceneDoc4, state: ExteriorMpmCheckpointState3d): boolean => {
  const p = packed, l = state.limits, grid = state.grid;
  if (!Array.from(p.subarray(offset, offset + stride)).every(finite)
    || p[offset + 3] !== 0 || p[offset + 7] !== 0 || p[offset + 11] !== 1
    || [15, 19, 23, 27, 31, 35].some(pad => p[offset + pad] !== 0)
    || !(p[offset + 8] > 0 && p[offset + 8] <= l.massMaxKg)
    || !(p[offset + 9] > 0 && p[offset + 9] <= l.restVolumeMaxM3)
    || !(p[offset + 10] >= l.jBounds[0] && p[offset + 10] <= l.jBounds[1])) return false;
  for (let axis = 0; axis < 3; axis++) {
    const position = p[offset + axis], velocity = p[offset + 4 + axis];
    const relative = Math.fround(Math.fround(position - Math.fround(grid.originMetres[axis]))
      / Math.fround(grid.cellSizeMetres));
    const base = Math.floor(relative - 0.5);
    if (position < scene.world.bounds.min[axis] || position > scene.world.bounds.max[axis]
      || base < 0 || base + 2 >= grid.nodeDimensions[axis]
      || Math.abs(velocity) > l.speedMaxMPerSecond) return false;
  }
  if (Array.from(p.subarray(offset + 12, offset + 24)).some(value => Math.abs(value) > l.affineMaxPerSecond)) return false;
  const f0 = [p[offset + 24], p[offset + 25], p[offset + 26]];
  const f1 = [p[offset + 28], p[offset + 29], p[offset + 30]];
  const f2 = [p[offset + 32], p[offset + 33], p[offset + 34]];
  const determinant = f0[0] * (f1[1] * f2[2] - f1[2] * f2[1])
    - f0[1] * (f1[0] * f2[2] - f1[2] * f2[0])
    + f0[2] * (f1[0] * f2[1] - f1[1] * f2[0]);
  return Math.abs(determinant / p[offset + 10] - 1) <= 1e-4;
};
const particlesFromPacked = (packed: Float32Array): TransferParticle3d[] =>
  Array.from({ length: packed.length / stride }, (_, index) => {
    const offset = index * stride;
    return { positionMetres: Array.from(packed.subarray(offset, offset + 3)) as unknown as Vec3,
      velocityMPerSecond: Array.from(packed.subarray(offset + 4, offset + 7)) as unknown as Vec3,
      massKg: packed[offset + 8], restVolumeM3: packed[offset + 9], J: packed[offset + 10],
      affine: [12, 16, 20].flatMap(row => Array.from(packed.subarray(offset + row, offset + row + 3))),
      deformation: [24, 28, 32].flatMap(row => Array.from(packed.subarray(offset + row, offset + row + 3))) };
  });
const admitsExactGpuSeed = (packed: Float32Array, scene: SceneDoc4,
  state: ExteriorMpmCheckpointState3d, registry: ParamRegistry): Result<PackedExteriorMpm3d> => {
  const particles = particlesFromPacked(packed);
  const bound = mpm3dStabilityBound(scene, state.grid, particles, state.limits);
  if (!bound.ok) return bound;
  const dt = Math.fround(Math.min(0.001, 0.5 * bound.value.stabilityDtSeconds));
  if (!(dt > 0)) return refusal('unsupported', 'Exterior checkpoint cannot represent a safe GPU timestep');
  const packet = packExteriorMpm3d(scene, registry, state.grid, dt, particles, state.limits);
  if (!packet.ok) return packet;
  if (!packet.value.transfer.particles.every((value, index) => Object.is(value, packed[index]))) {
    return refusal('invalid-input', 'Exterior checkpoint changes the packed GPU seed');
  }
  return success(packet.value);
};
const channel = (format: 'f32' | 'u32', components: number, values: Float32Array | Uint32Array): SnapshotChannel =>
  ({ format, components, strideBytes: components * 4, bytes: values.buffer as ArrayBuffer });
const admission = (capacity: number) => ({ kind: 'mpm' as const, dimension: 3 as const,
  maxChannelBytes: capacity * EXTERIOR_MPM_SNAPSHOT_BYTES_PER_SLOT,
  backendSchema: EXTERIOR_MPM_SNAPSHOT_SCHEMA, backendVersion: 1,
  requiredBackendKeys: ['grid', 'limits', 'debtSeconds', 'rngState', 'nextParticleId'],
  additionalChannels });

/** Full-capacity owned checkpoint for the current fixed-slot exterior pilot. */
export function snapshotExteriorMpm3d(input: ExteriorMpmSnapshotInput3d,
  registry: ParamRegistry): Result<SimSnapshotV2> {
  const count = input?.packed?.length / stride;
  if (!input || !(input.packed instanceof Float32Array)
    || !(input.packed.buffer instanceof ArrayBuffer)
    || input.scene?.dimension !== 3 || !validRevision(input.revision)
    || !Number.isSafeInteger(input.capacity) || input.capacity < 1
    || input.capacity > TRANSFER_3D_MAX_PARTICLES || !Number.isSafeInteger(count)
    || count < 1 || count > input.capacity || input.identities?.length !== count
    || !Number.isFinite(input.completedSeconds) || input.completedSeconds < 0
    || !Number.isSafeInteger(input.tick) || input.tick < 0
    || !validSolverDomain(input.scene, input.state)) {
    return refusal('invalid-input', 'Incomplete exterior MPM checkpoint input');
  }
  const resolved = resolveExteriorBox3d(input.scene, registry, input.state.grid);
  if (!resolved.ok) return resolved;
  if (!resolved.value) return refusal('invalid-input', 'Exterior MPM checkpoint needs a supported exterior box');
  const box = resolved.value;
  const packed = new Float32Array(input.packed);
  const seen = new Set<number>();
  for (let index = 0; index < count; index++) {
    const identity = input.identities[index], offset = index * stride;
    if (!validIdentity(identity, input.scene.fluidMaterials.length)
      || seen.has(identity.id) || identity.id >= input.state.nextParticleId
      || !validPackedParticle(packed, offset, input.scene, input.state)
      || [0, 1, 2].every(axis => packed[offset + axis] > box.min[axis]
        && packed[offset + axis] < box.max[axis])) {
      return refusal('invalid-input', `Invalid exterior MPM particle or identity at slot ${index}`);
    }
    seen.add(identity.id);
  }
  const seed = admitsExactGpuSeed(packed, input.scene, input.state, registry);
  if (!seed.ok) return seed;
  const cap = input.capacity;
  const position = new Float32Array(cap * 4), velocity = new Float32Array(cap * 4);
  const alive = new Uint32Array(cap), id = new Uint32Array(cap), material = new Uint32Array(cap);
  const mass = new Float32Array(cap), restVolume = new Float32Array(cap), dye = new Float32Array(cap);
  const color = new Float32Array(cap * 4), affine = new Float32Array(cap * 12);
  const deformation = new Float32Array(cap * 12), j = new Float32Array(cap);
  for (let index = 0; index < count; index++) {
    const source = index * stride, matrix = index * 12, identity = input.identities[index];
    position.set(packed.subarray(source, source + 4), index * 4);
    velocity.set(packed.subarray(source + 4, source + 8), index * 4);
    alive[index] = 1; id[index] = identity.id; material[index] = identity.material;
    mass[index] = packed[source + 8]; restVolume[index] = packed[source + 9];
    j[index] = packed[source + 10]; dye[index] = identity.dye;
    color.set(identity.colorLinear, index * 4);
    affine.set(packed.subarray(source + 12, source + 24), matrix);
    deformation.set(packed.subarray(source + 24, source + 36), matrix);
  }
  const channels = { position: channel('f32', 4, position), velocity: channel('f32', 4, velocity),
    alive: channel('u32', 1, alive), id: channel('u32', 1, id),
    material: channel('u32', 1, material), mass: channel('f32', 1, mass),
    restVolume: channel('f32', 1, restVolume), dye: channel('f32', 1, dye),
    color: channel('f32', 4, color), affine: channel('f32', 12, affine),
    deformation: channel('f32', 12, deformation), j: channel('f32', 1, j) };
  let state: ExteriorMpmCheckpointState3d, scene: SceneDoc4;
  let bodyStates: readonly BodyState[], emitterStates: readonly EmitterState[];
  try {
    state = structuredClone(input.state); scene = structuredClone(input.scene);
    bodyStates = structuredClone(input.bodyStates); emitterStates = structuredClone(input.emitterStates);
  } catch { return refusal('invalid-input', 'Exterior MPM checkpoint contains non-cloneable state'); }
  const snapshot: SimSnapshotV2 = {
    schema: 'water2d.sim-snapshot', version: 2, contractVersion: 2,
    backendKind: 'mpm', dimension: 3, units: 'si', revision: { ...input.revision },
    capacity: cap, liveCount: count, completedSeconds: input.completedSeconds,
    tick: input.tick, scene, channels,
    backendState: { schema: EXTERIOR_MPM_SNAPSHOT_SCHEMA, version: 1,
      values: { grid: { nodeDimensions: [...state.grid.nodeDimensions],
        originMetres: [...state.grid.originMetres], cellSizeMetres: state.grid.cellSizeMetres },
      limits: { bulkModulusPa: state.limits.bulkModulusPa,
        jBounds: [...state.limits.jBounds], nodeOccupancyMax: state.limits.nodeOccupancyMax,
        massMaxKg: state.limits.massMaxKg, restVolumeMaxM3: state.limits.restVolumeMaxM3,
        speedMaxMPerSecond: state.limits.speedMaxMPerSecond,
        affineMaxPerSecond: state.limits.affineMaxPerSecond },
        debtSeconds: state.debtSeconds, rngState: state.rngState,
        nextParticleId: state.nextParticleId } },
    bodyStates, emitterStates,
  };
  const checked = validateSnapshotV2(snapshot, admission(cap), registry);
  return checked.ok ? success(snapshot) : checked;
}

/** Validate every channel and recover the exact f32 pilot packet plus explicit identities. */
export function restoreExteriorMpm3d(snapshot: SimSnapshotV2,
  registry: ParamRegistry): Result<ExteriorMpmRestored3d> {
  if (!snapshot || !Number.isSafeInteger(snapshot.capacity) || snapshot.capacity < 1
    || snapshot.capacity > TRANSFER_3D_MAX_PARTICLES
    || !Number.isSafeInteger(snapshot.liveCount) || snapshot.liveCount < 1) {
    return refusal('budget', 'Exterior MPM snapshot capacity is outside pilot bounds');
  }
  const checked = validateSnapshotV2(snapshot, admission(snapshot.capacity), registry);
  if (!checked.ok) return checked;
  const jChannel = snapshot.channels.j;
  if (jChannel.format !== 'f32' || jChannel.components !== 1 || jChannel.strideBytes !== 4) {
    return refusal('invalid-input', 'Exterior MPM J channel has incompatible format');
  }
  const values = snapshot.backendState.values;
  const state: ExteriorMpmCheckpointState3d = {
    grid: values.grid as unknown as RadialGrid3d,
    limits: values.limits as unknown as Transfer3dLimits,
    debtSeconds: values.debtSeconds as number,
    rngState: values.rngState as readonly number[],
    nextParticleId: values.nextParticleId as number,
  };
  if (!validSolverDomain(snapshot.scene, state)) return refusal('invalid-input', 'Exterior MPM solver state is incomplete');
  const resolved = resolveExteriorBox3d(snapshot.scene, registry, state.grid);
  if (!resolved.ok) return resolved;
  if (!resolved.value) return refusal('invalid-input', 'Exterior MPM checkpoint needs a supported exterior box');
  const box = resolved.value;
  const position = new Float32Array(snapshot.channels.position.bytes);
  const velocity = new Float32Array(snapshot.channels.velocity.bytes);
  const mass = new Float32Array(snapshot.channels.mass.bytes);
  const volume = new Float32Array(snapshot.channels.restVolume.bytes);
  const j = new Float32Array(jChannel.bytes);
  const affine = new Float32Array(snapshot.channels.affine.bytes);
  const deformation = new Float32Array(snapshot.channels.deformation.bytes);
  const ids = new Uint32Array(snapshot.channels.id.bytes);
  const materials = new Uint32Array(snapshot.channels.material.bytes);
  const dyes = new Float32Array(snapshot.channels.dye.bytes);
  const colors = new Float32Array(snapshot.channels.color.bytes);
  const packed = new Float32Array(snapshot.liveCount * stride);
  const identities: ExteriorParticleIdentity3d[] = [];
  for (let index = 0; index < snapshot.liveCount; index++) {
    if (!new Uint32Array(snapshot.channels.alive.bytes)[index]) {
      return refusal('unsupported', 'Exterior pilot requires a dense live prefix');
    }
    const target = index * stride, matrix = index * 12;
    packed.set(position.subarray(index * 4, index * 4 + 4), target);
    packed.set(velocity.subarray(index * 4, index * 4 + 4), target + 4);
    packed.set([mass[index], volume[index], j[index], 1], target + 8);
    packed.set(affine.subarray(matrix, matrix + 12), target + 12);
    packed.set(deformation.subarray(matrix, matrix + 12), target + 24);
    const identity: ExteriorParticleIdentity3d = { id: ids[index], material: materials[index],
      dye: dyes[index], colorLinear: Array.from(colors.subarray(index * 4, index * 4 + 4)) as unknown as Vec4 };
    if (!validIdentity(identity, snapshot.scene.fluidMaterials.length)
      || identity.id >= state.nextParticleId
      || !validPackedParticle(packed, target, snapshot.scene, state)
      || [0, 1, 2].every(axis => packed[target + axis] > box.min[axis]
        && packed[target + axis] < box.max[axis])) {
      return refusal('invalid-input', `Exterior MPM identity or J mismatch at slot ${index}`);
    }
    identities.push(identity);
  }
  const seed = admitsExactGpuSeed(packed, snapshot.scene, state, registry);
  if (!seed.ok) return seed;
  return success({ packed, particles: particlesFromPacked(packed), identities,
    state: structuredClone(state), seedPacket: seed.value });
}
