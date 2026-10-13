export const PARTICLE_SNAPSHOT_MAGIC = 'W2DPSN01';
export const PARTICLE_SNAPSHOT_HEADER_BYTES = 96;
export const PARTICLE_SNAPSHOT_STRIDE_BYTES = 28;
const VERSION = 1;
const MAX_PARTICLES = 300_000;
const ascii = new TextEncoder();
const decoder = new TextDecoder('ascii', { fatal: true });

export interface ParticleSnapshotMeta {
  readonly sceneId: string;
  readonly simulatedSeconds: number;
  readonly particleSpacing: number;
  /** The legacy renderer's nominal SSFR point radius, in world units. */
  readonly pointRadius: number;
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
}

export interface ParticleSnapshot extends ParticleSnapshotMeta {
  readonly version: 1;
  readonly units: 'legacy-world';
  readonly particleCount: number;
  /** Interleaved x,y,z,r,vx,vy,vz; all values are f32. */
  readonly records: Float32Array<ArrayBuffer>;
}

function validMeta(meta: ParticleSnapshotMeta): boolean {
  const scene = ascii.encode(meta?.sceneId ?? '');
  return scene.length > 0 && scene.length <= 16 && Array.from(scene).every(byte => byte >= 0x21 && byte <= 0x7e)
    && Number.isFinite(meta.simulatedSeconds) && meta.simulatedSeconds >= 0
    && Number.isFinite(meta.particleSpacing) && meta.particleSpacing > 0
    && Number.isFinite(meta.pointRadius) && meta.pointRadius > 0
    && meta.bounds?.min?.length === 3 && meta.bounds?.max?.length === 3
    && [0, 1, 2].every(axis => Number.isFinite(meta.bounds.min[axis]) && Number.isFinite(meta.bounds.max[axis])
      && meta.bounds.max[axis] > meta.bounds.min[axis]);
}

/** Versioned, little-endian, owned binary snapshot for RF-30 rendering spikes. */
export function encodeParticleSnapshot(meta: ParticleSnapshotMeta, positions: ArrayLike<number>,
  velocities: ArrayLike<number>, particleCount: number): ArrayBuffer {
  if (!validMeta(meta) || !Number.isSafeInteger(particleCount) || particleCount < 1 || particleCount > MAX_PARTICLES
    || positions.length < particleCount * 4 || velocities.length < particleCount * 4) {
    throw Error('Invalid particle snapshot input');
  }
  const bytes = new ArrayBuffer(PARTICLE_SNAPSHOT_HEADER_BYTES + particleCount * PARTICLE_SNAPSHOT_STRIDE_BYTES);
  const data = new DataView(bytes), out = new Uint8Array(bytes);
  out.set(ascii.encode(PARTICLE_SNAPSHOT_MAGIC), 0);
  data.setUint32(8, VERSION, true);
  data.setUint32(12, PARTICLE_SNAPSHOT_HEADER_BYTES, true);
  data.setUint32(16, particleCount, true);
  data.setUint32(20, PARTICLE_SNAPSHOT_STRIDE_BYTES, true);
  data.setUint32(24, 3, true);
  data.setUint32(28, 1, true); // legacy world units; SI conversion is not yet established.
  data.setFloat64(32, meta.simulatedSeconds, true);
  data.setFloat32(40, meta.pointRadius, true);
  data.setFloat32(44, meta.particleSpacing, true);
  for (let axis = 0; axis < 3; axis++) {
    data.setFloat32(48 + axis * 4, meta.bounds.min[axis], true);
    data.setFloat32(60 + axis * 4, meta.bounds.max[axis], true);
  }
  out.set(ascii.encode(meta.sceneId), 76);
  for (let particle = 0; particle < particleCount; particle++) {
    const values = [positions[particle * 4], positions[particle * 4 + 1], positions[particle * 4 + 2],
      meta.pointRadius, velocities[particle * 4], velocities[particle * 4 + 1], velocities[particle * 4 + 2]];
    if (values.some(value => !Number.isFinite(value))) throw Error(`Non-finite particle ${particle}`);
    const offset = PARTICLE_SNAPSHOT_HEADER_BYTES + particle * PARTICLE_SNAPSHOT_STRIDE_BYTES;
    values.forEach((value, component) => data.setFloat32(offset + component * 4, value, true));
  }
  return bytes;
}

/** Rejects truncated/corrupted snapshots before GPU upload or surface reconstruction. */
export function decodeParticleSnapshot(bytes: ArrayBuffer): ParticleSnapshot {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < PARTICLE_SNAPSHOT_HEADER_BYTES) {
    throw Error('Truncated particle snapshot header');
  }
  const data = new DataView(bytes), raw = new Uint8Array(bytes);
  if (decoder.decode(raw.subarray(0, 8)) !== PARTICLE_SNAPSHOT_MAGIC
    || data.getUint32(8, true) !== VERSION || data.getUint32(12, true) !== PARTICLE_SNAPSHOT_HEADER_BYTES
    || data.getUint32(20, true) !== PARTICLE_SNAPSHOT_STRIDE_BYTES || data.getUint32(24, true) !== 3
    || data.getUint32(28, true) !== 1 || data.getUint32(72, true) !== 0 || data.getUint32(92, true) !== 0) {
    throw Error('Unsupported particle snapshot envelope');
  }
  const particleCount = data.getUint32(16, true);
  if (particleCount < 1 || particleCount > MAX_PARTICLES
    || bytes.byteLength !== PARTICLE_SNAPSHOT_HEADER_BYTES + particleCount * PARTICLE_SNAPSHOT_STRIDE_BYTES) {
    throw Error('Particle snapshot count or length mismatch');
  }
  const sceneBytes = raw.subarray(76, 92), sceneEnd = sceneBytes.indexOf(0);
  if (sceneEnd >= 0 && sceneBytes.subarray(sceneEnd).some(byte => byte !== 0)) throw Error('Nonzero scene padding');
  const meta: ParticleSnapshotMeta = {
    sceneId: decoder.decode(sceneEnd < 0 ? sceneBytes : sceneBytes.subarray(0, sceneEnd)),
    simulatedSeconds: data.getFloat64(32, true),
    pointRadius: data.getFloat32(40, true),
    particleSpacing: data.getFloat32(44, true),
    bounds: { min: [0, 1, 2].map(axis => data.getFloat32(48 + axis * 4, true)) as [number, number, number],
      max: [0, 1, 2].map(axis => data.getFloat32(60 + axis * 4, true)) as [number, number, number] },
  };
  if (!validMeta(meta)) throw Error('Invalid particle snapshot metadata');
  const records = new Float32Array(particleCount * 7);
  for (let particle = 0; particle < particleCount; particle++) {
    const offset = PARTICLE_SNAPSHOT_HEADER_BYTES + particle * PARTICLE_SNAPSHOT_STRIDE_BYTES;
    for (let component = 0; component < 7; component++) {
      const value = data.getFloat32(offset + component * 4, true);
      if (!Number.isFinite(value) || component === 3 && value <= 0) throw Error(`Invalid particle record ${particle}`);
      records[particle * 7 + component] = value;
    }
  }
  return { ...meta, version: 1, units: 'legacy-world', particleCount, records };
}
