import { expect, it } from 'vitest';
import { conservativeTransport } from '../src/next/dev/conservativeBand';
it('transports a discontinuous volume and its uniform velocity together, without negative material', () => {
  let fields = [
    Float32Array.from({ length: 55 }, (_, i) => (i < 30 ? 1 : 0.25)),
    new Float32Array(55),
    Float32Array.from({ length: 55 }, (_, i) => (i < 10 ? 0.01 : 0)),
  ];
  fields[1] = fields[0].map((v) => v * 2);
  const sum = (q: Float32Array) => q.reduce((a, b) => a + b, 0),
    before = fields.map(sum);
  for (let step = 0; step < 960; step++) fields = conservativeTransport(fields, 0.3);
  fields.forEach((q, j) => expect(Math.abs(sum(q) / before[j] - 1)).toBeLessThan(1e-5));
  for (let i = 0; i < 55; i++) {
    expect(fields[1][i] / fields[0][i]).toBe(2);
    expect(fields[0][i]).toBeGreaterThan(0);
    expect(fields[2][i]).toBeGreaterThanOrEqual(0);
  }
});
