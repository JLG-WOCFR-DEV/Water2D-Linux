import { describe, expect, it } from 'vitest';
import { decodeParticleSnapshot, encodeParticleSnapshot, PARTICLE_SNAPSHOT_HEADER_BYTES,
  PARTICLE_SNAPSHOT_STRIDE_BYTES } from '../src/next/dev/particleSnapshot';

const meta = { sceneId: 'rest-12k', simulatedSeconds: 0.5, particleSpacing: 16, pointRadius: 15,
  bounds: { min: [-220, 0, -220] as const, max: [220, 300, 220] as const } };
const positions = new Float32Array([-8, 20, 12, 1, 8, 36, -12, 1]);
const velocities = new Float32Array([2, 3, 4, 0, -2, -3, -4, 0]);

describe('RF-30 particle snapshot binary format', () => {
  it('round-trips positions, velocities, radius, bounds and time in a fixed little-endian layout', () => {
    const bytes = encodeParticleSnapshot(meta, positions, velocities, 2);
    expect(bytes.byteLength).toBe(PARTICLE_SNAPSHOT_HEADER_BYTES + 2 * PARTICLE_SNAPSHOT_STRIDE_BYTES);
    const restored = decodeParticleSnapshot(bytes);
    expect(restored.sceneId).toBe('rest-12k');
    expect(restored.particleCount).toBe(2);
    expect(restored.simulatedSeconds).toBe(0.5);
    expect(restored.bounds).toEqual(meta.bounds);
    expect(Array.from(restored.records)).toEqual([-8, 20, 12, 15, 2, 3, 4, 8, 36, -12, 15, -2, -3, -4]);
    expect(new DataView(bytes).getUint32(16, true)).toBe(2);
  });

  it('rejects truncation, unsupported versions and non-finite values', () => {
    const bytes = encodeParticleSnapshot(meta, positions, velocities, 2);
    expect(() => decodeParticleSnapshot(bytes.slice(0, -1))).toThrow();
    new DataView(bytes).setUint32(8, 2, true);
    expect(() => decodeParticleSnapshot(bytes)).toThrow();
    expect(() => encodeParticleSnapshot(meta, positions, new Float32Array([NaN, 0, 0, 0, 0, 0, 0, 0]), 2)).toThrow();
  });

  it('rejects a record with invalid radius and a trailing payload', () => {
    const bytes = encodeParticleSnapshot(meta, positions, velocities, 2);
    new DataView(bytes).setFloat32(PARTICLE_SNAPSHOT_HEADER_BYTES + 12, 0, true);
    expect(() => decodeParticleSnapshot(bytes)).toThrow();
    expect(() => decodeParticleSnapshot(new Uint8Array([...new Uint8Array(bytes), 0]).buffer)).toThrow();
  });
});
