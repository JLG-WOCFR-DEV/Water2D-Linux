import { describe, expect, it } from 'vitest';
import {
  packParticles,
  PARTICLE_STRIDE_BYTES,
  unpackParticles,
} from '../src/next/liquid/apic/particleLayout';

describe('lossless 64-byte particle storage', () => {
  it('keeps position/velocity offsets and puts C in nine contiguous f32 words', () => {
    const src = Float32Array.from({ length: 40 }, (_, i) => i),
      packed = packParticles(src.buffer);
    expect(PARTICLE_STRIDE_BYTES).toBe(64);
    expect([...new Float32Array(packed.particles).slice(0, 16)]).toEqual([
      0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18,
    ]);
    expect([...packed.scalars.slice(0, 4)]).toEqual([7, 11, 15, 19]);
    expect(new Float32Array(unpackParticles(packed.particles, packed.scalars.buffer))).toEqual(src);
  });
  it('round trips all bits, including signed zero, subnormals and NaN payloads, without float arithmetic', () => {
    const src = new Uint32Array(20 * 64);
    let word = 123456789;
    for (let i = 0; i < src.length; i++) {
      word ^= word << 13;
      word ^= word >>> 17;
      word ^= word << 5;
      src[i] = word;
    }
    src.set([0x80000000, 1, 0x7fc12345, 0xff800000, 0x7f800000]);
    const packed = packParticles(src.buffer);
    expect(new Uint32Array(unpackParticles(packed.particles, packed.scalars.buffer))).toEqual(src);
  });
});
