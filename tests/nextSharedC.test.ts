import { expect, it } from 'vitest';
import { decodeC, encodeC, packParticles, unpackParticles } from '../src/next/dev/sharedC';

it('bounds shared C quantization and repacks decoded normals identically across exponents', () => {
  for (let exponent = -40; exponent <= 40; exponent++)
    for (let step = 0; step < 256; step++) {
      const a = Array.from({ length: 9 }, (_, j) =>
        Math.fround(2 ** exponent * Math.sin((step * 9 + j) * 2.399963)),
      );
      const packed = encodeC(a),
        decoded = decodeC(packed),
        maximum = Math.max(...a.map(Math.abs));
      expect(Math.max(...a.map((v, j) => Math.abs(v - decoded[j])))).toBeLessThanOrEqual(maximum / 32767);
      expect(encodeC(decoded)).toEqual(packed);
    }
  expect(decodeC(encodeC(Array<number>(9).fill(0)))).toEqual(Array<number>(9).fill(0));
});
it('keeps its error bound and repacking at both sides of every scale boundary', () => {
  for (let exponent = -40; exponent <= 40; exponent++)
    for (const sign of [-1, 1])
      for (const factor of [1 - 2 ** -24, 1 - 2 ** -16, 1, 1 + 2 ** -23]) {
        const a = Array.from({ length: 9 }, (_, i) =>
          Math.fround(sign * 2 ** exponent * factor * (i ? 0.1234567 * i : 1)),
        );
        const words = encodeC(a),
          decoded = decodeC(words),
          maximum = Math.max(...a.map(Math.abs));
        expect(Math.max(...a.map((v, j) => Math.abs(v - decoded[j])))).toBeLessThanOrEqual(maximum / 32767);
        expect(encodeC(decoded)).toEqual(words);
      }
});
it('keeps position, velocity, diagnostic and material bits, including signed zero and NaN payloads', () => {
  const snapshot = new Uint32Array(40),
    f = new Float32Array(snapshot.buffer);
  for (let i = 0; i < 2; i++) {
    for (const j of [0, 1, 2, 3, 4, 5, 6, 7, 11, 15, 19])
      snapshot[i * 20 + j] = [0x80000000, 0x7fc01234, 0x3f800001][j % 3];
    for (const j of [8, 9, 10, 12, 13, 14, 16, 17, 18]) f[i * 20 + j] = Math.sin(j) * 17;
  }
  const packed = packParticles(snapshot.buffer),
    restored = new Uint32Array(unpackParticles(packed.particles, packed.scalars.buffer));
  expect(packed.particles.byteLength).toBe(96);
  expect(packed.scalars.byteLength).toBe(32);
  for (let i = 0; i < 2; i++)
    for (const j of [0, 1, 2, 3, 4, 5, 6, 7, 11, 15, 19])
      expect(restored[i * 20 + j]).toBe(snapshot[i * 20 + j]);
  // Compared as words: a NaN payload is part of the contract, and Bun's toEqual calls two equal Float32Array holding NaN different.
  const words = (p: typeof packed) => [
    new Uint32Array(p.particles),
    new Uint32Array(p.scalars.buffer, p.scalars.byteOffset, p.scalars.length),
  ];
  expect(words(packParticles(restored.buffer))).toEqual(words(packed));
});
