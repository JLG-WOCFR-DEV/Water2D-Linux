import { finiteVec, refusal, success, validRevision, type Dimension, type Result } from './common';
import type { SimSnapshot } from './simulation';

export interface SnapshotAdmission {
  readonly kind: 'mpm' | 'pbf';
  readonly dimension: Dimension;
  readonly maxChannelBytes: number;
  readonly backendSchema: string;
  readonly backendVersion: number;
  readonly requiredBackendKeys: readonly string[];
  readonly additionalChannels: readonly string[];
}
export const PARTICLE_CHANNELS = Object.freeze({
  position: ['f32', 4],
  velocity: ['f32', 4],
  alive: ['u32', 1],
  id: ['u32', 1],
  material: ['u32', 1],
  mass: ['f32', 1],
  restVolume: ['f32', 1],
  dye: ['f32', 1],
  color: ['f32', 4],
} as const);
function validJson(value: unknown, active = new Set<object>(), depth = 0): boolean {
  if (depth > 32) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || active.has(value)) return false;
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return false;
  active.add(value);
  const children = Array.isArray(value) ? Array.from(value) : Object.values(value);
  const valid = children.every((child) => validJson(child, active, depth + 1));
  active.delete(value);
  return valid;
}

/** Admission of an owned, full-capacity checkpoint; backend-specific schemas remain mandatory. */
export function validateSnapshot(snapshot: SimSnapshot, admission: SnapshotAdmission): Result<void> {
  if (
    !snapshot ||
    !Number.isSafeInteger(admission.maxChannelBytes) ||
    admission.maxChannelBytes < 0 ||
    snapshot.schema !== 'water2d.sim-snapshot' ||
    snapshot.version !== 1 ||
    snapshot.contractVersion !== 1 ||
    snapshot.units !== 'si' ||
    snapshot.backendKind !== admission.kind ||
    snapshot.dimension !== admission.dimension ||
    !validRevision(snapshot.revision) ||
    !Number.isSafeInteger(snapshot.capacity) ||
    snapshot.capacity < 0 ||
    !Number.isSafeInteger(snapshot.liveCount) ||
    snapshot.liveCount < 0 ||
    snapshot.liveCount > snapshot.capacity ||
    !Number.isFinite(snapshot.completedSeconds) ||
    snapshot.completedSeconds < 0 ||
    !Number.isSafeInteger(snapshot.tick) ||
    snapshot.tick < 0
  )
    return refusal('invalid-input', 'Checkpoint identity, units, counts or time mismatch');
  if (
    !snapshot.scene ||
    snapshot.scene.schema !== 'water2d.scene' ||
    snapshot.scene.version !== 3 ||
    snapshot.scene.contractVersion !== 1 ||
    snapshot.scene.units !== 'si' ||
    snapshot.scene.dimension !== snapshot.dimension ||
    (snapshot.dimension === 2
      ? !Number.isFinite(snapshot.scene.extrusionDepthMetres) ||
        (snapshot.scene.extrusionDepthMetres ?? 0) <= 0
      : snapshot.scene.extrusionDepthMetres !== null) ||
    !Array.isArray(snapshot.scene.bodies) ||
    !Array.isArray(snapshot.scene.emitters) ||
    !Array.isArray(snapshot.scene.fluidMaterials) ||
    !Array.isArray(snapshot.bodyStates) ||
    !Array.isArray(snapshot.emitterStates) ||
    !snapshot.channels ||
    typeof snapshot.channels !== 'object' ||
    Array.isArray(snapshot.channels)
  )
    return refusal('invalid-input', 'Checkpoint scene envelope mismatch');
  if (
    !snapshot.backendState ||
    snapshot.backendState.schema !== admission.backendSchema ||
    snapshot.backendState.version !== admission.backendVersion ||
    !snapshot.backendState.values ||
    typeof snapshot.backendState.values !== 'object' ||
    Array.isArray(snapshot.backendState.values) ||
    admission.requiredBackendKeys.some((key) => !Object.hasOwn(snapshot.backendState.values, key)) ||
    !validJson(snapshot.backendState.values)
  )
    return refusal('unsupported', 'Missing/invalid non-derivable backend state');
  if (new TextEncoder().encode(JSON.stringify(snapshot.backendState.values)).byteLength > 65536)
    return refusal('budget', 'Backend metadata exceeds 64 KiB; large state belongs in channels');
  const required: Record<string, readonly [string, number]> = {
    ...PARTICLE_CHANNELS,
    ...(snapshot.backendKind === 'mpm'
      ? { affine: ['f32', 12] as const, deformation: ['f32', 12] as const }
      : {}),
  };
  for (const name of [...Object.keys(required), ...admission.additionalChannels])
    if (!Object.hasOwn(snapshot.channels, name))
      return refusal('invalid-input', `Missing checkpoint channel: ${name}`);
  let bytes = 0;
  for (const [name, channel] of Object.entries(snapshot.channels)) {
    const expected = required[name];
    if (
      !channel ||
      !['u32', 'f32'].includes(channel.format) ||
      !Number.isSafeInteger(channel.components) ||
      channel.components < 1 ||
      channel.components > 16 ||
      !Number.isSafeInteger(channel.strideBytes) ||
      channel.strideBytes < channel.components * 4 ||
      channel.strideBytes % 4 !== 0 ||
      !(channel.bytes instanceof ArrayBuffer) ||
      channel.bytes.byteLength !== snapshot.capacity * channel.strideBytes ||
      (expected &&
        (expected[0] !== channel.format ||
          expected[1] !== channel.components ||
          channel.strideBytes !== expected[1] * 4))
    )
      return refusal('invalid-input', `Truncated or incompatible checkpoint channel: ${name}`);
    bytes += channel.bytes.byteLength;
    if (!Number.isSafeInteger(bytes) || bytes > admission.maxChannelBytes)
      return refusal('budget', 'Checkpoint channel byte budget exceeded');
  }
  const alive = new Uint32Array(snapshot.channels.alive.bytes),
    ids = new Uint32Array(snapshot.channels.id.bytes),
    materials = new Uint32Array(snapshot.channels.material.bytes);
  const mass = new Float32Array(snapshot.channels.mass.bytes),
    volume = new Float32Array(snapshot.channels.restVolume.bytes),
    dye = new Float32Array(snapshot.channels.dye.bytes);
  const position = new Float32Array(snapshot.channels.position.bytes),
    velocity = new Float32Array(snapshot.channels.velocity.bytes);
  const channels = Object.entries(snapshot.channels).map(([name, channel]) => ({
    ...channel,
    name,
    values: channel.format === 'f32' ? new Float32Array(channel.bytes) : new Uint32Array(channel.bytes),
  }));
  let live = 0;
  const unique = new Set<number>();
  for (let slot = 0; slot < snapshot.capacity; slot++) {
    if (alive[slot] > 1) return refusal('invalid-input', 'Alive channel is not a binary mask');
    if (alive[slot]) {
      live++;
      if (
        ids[slot] === 0 ||
        unique.has(ids[slot]) ||
        materials[slot] >= snapshot.scene.fluidMaterials.length ||
        mass[slot] <= 0 ||
        volume[slot] <= 0 ||
        dye[slot] < 0 ||
        dye[slot] > 1
      )
        return refusal('invalid-input', 'Particle identity, material, mass, volume or dye mismatch');
      unique.add(ids[slot]);
      if (
        position[slot * 4 + 3] !== 0 ||
        velocity[slot * 4 + 3] !== 0 ||
        (snapshot.dimension === 2 && (position[slot * 4 + 2] !== 0 || velocity[slot * 4 + 2] !== 0))
      )
        return refusal('invalid-input', 'Position/velocity padding or 2D embedding mismatch');
    }
    for (const channel of channels) {
      const values = channel.values;
      const stride = channel.strideBytes / 4;
      for (let component = 0; component < stride; component++) {
        const value = values[slot * stride + component];
        if (
          !Number.isFinite(value) ||
          (!alive[slot] && value !== 0) ||
          (component >= channel.components && value !== 0)
        )
          return refusal('invalid-input', 'Non-finite channel or nonzero inactive/padding slot');
        if (alive[slot] && channel.name === 'color' && (value < 0 || value > 1))
          return refusal('invalid-input', 'Dye color outside [0,1]');
        if (
          alive[slot] &&
          (channel.name === 'affine' || channel.name === 'deformation') &&
          component % 4 === 3 &&
          value !== 0
        )
          return refusal('invalid-input', 'Matrix column padding is not zero');
      }
    }
  }
  if (live !== snapshot.liveCount) return refusal('invalid-input', 'Checkpoint census mismatch');
  const idsMatch = (
    expected: readonly { readonly id: string }[],
    actual: readonly { readonly id: string }[],
  ) =>
    expected.every((value) => value && typeof value.id === 'string' && !!value.id.trim()) &&
    actual.every((value) => value && typeof value.id === 'string') &&
    expected.length === actual.length &&
    new Set(expected.map((value) => value.id)).size === expected.length &&
    new Set(actual.map((value) => value.id)).size === actual.length &&
    actual.every((value) => expected.some((item) => item.id === value.id));
  if (
    !idsMatch(snapshot.scene.bodies, snapshot.bodyStates) ||
    !idsMatch(snapshot.scene.emitters, snapshot.emitterStates) ||
    !validJson(snapshot.bodyStates) ||
    !validJson(snapshot.emitterStates)
  )
    return refusal('invalid-input', 'Missing or invalid dynamic body/emitter state');
  for (const body of snapshot.bodyStates) {
    if (
      !body.transform ||
      !finiteVec(body.transform.position, 3) ||
      !finiteVec(body.transform.orientation, 4) ||
      Math.abs(Math.hypot(...body.transform.orientation) - 1) > 1e-6 ||
      !finiteVec(body.transform.scale, 3) ||
      body.transform.scale.some((value: unknown) => typeof value !== 'number' || value <= 0) ||
      !finiteVec(body.velocityMPerSecond, 3) ||
      !finiteVec(body.angularVelocityRadPerSecond, 3)
    )
      return refusal('invalid-input', 'Incomplete dynamic body state');
  }
  for (const emitter of snapshot.emitterStates) {
    if (
      !Number.isFinite(emitter.unspentMassKg) ||
      emitter.unspentMassKg < 0 ||
      !Array.isArray(emitter.randomState) ||
      !emitter.randomState.length ||
      !Array.from(emitter.randomState).every(
        (value: unknown) =>
          typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4294967295,
      )
    )
      return refusal('invalid-input', 'Incomplete dynamic emitter state');
  }
  return success(undefined);
}
