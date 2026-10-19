import { describe, expect, it } from 'vitest';
import { fromHalf, packParticles, PARTICLE_STRIDE_BYTES, toHalf, unpackParticles } from '../src/next/liquid/apic/particleLayout';

describe('48-byte particle storage', () => {
  it('round trips every finite binary16 pattern, including signed zero and subnormals', () => {
    for (let h = 0; h < 65536; h++) if ((h & 0x7c00) !== 0x7c00) expect(toHalf(fromHalf(h))).toBe(h);
    expect(toHalf(1 + 2 ** -11)).toBe(toHalf(1));
    expect(toHalf(1 + 3 * 2 ** -11)).toBe(toHalf(1 + 2 ** -9));
  });
  it('preserves f32 positions, velocities, diagnostics and all four scalar channels, bounding C error', () => {
    const src = new Float32Array(40);
    for (let i = 0; i < src.length; i++) src[i] = Math.sin(i) * 100;
    const packed = packParticles(src.buffer), decoded = new Float32Array(unpackParticles(packed.particles, packed.scalars.buffer));
    expect(packed.particles.byteLength).toBe(2 * PARTICLE_STRIDE_BYTES);
    const affine = [8, 9, 10, 12, 13, 14, 16, 17, 18];
    for (let i = 0; i < src.length; i++) {
      if (affine.includes(i % 20)) expect(Math.abs(decoded[i] - src[i])).toBeLessThanOrEqual(Math.max(2 ** -25, Math.abs(src[i]) * 2 ** -11));
      else expect(decoded[i]).toBe(src[i]);
    }
    expect(packParticles(decoded.buffer).particles).toEqual(packed.particles);
  });
});
