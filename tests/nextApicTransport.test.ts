import { expect, it } from 'vitest';
import type { Vec3 } from '../src/next/contracts/common';
import {
  APIC_TRANSPORT_MODELS,
  advanceMacCell,
  advanceMarker,
  packApicOptions,
  sampleMacVelocity,
  type MacFaceField,
} from '../src/next/liquid/apic/transport';

const potential = (i: number, j: number, k: number) =>
  Math.sin(0.71 * i + 0.17 * k) * Math.cos(0.53 * j) + 0.1 * Math.sin(1.3 * i - 0.9 * j);
// A fake discrete curl: its MAC divergence cancels algebraically before any interpolation.
const curlFake: MacFaceField = ([i, j, k], a) =>
  a === 0
    ? potential(i, j + 1, k) - potential(i, j, k)
    : a === 1
      ? potential(i, j, k) - potential(i + 1, j, k)
      : 0;
const points: readonly Vec3[] = [
  [0.23, 0.31, 1.17],
  [2.31, 4.77, 3.11],
  [-0.19, 1.27, -2.1],
  [1.49, 2.51, 3.49],
];
function divergence(velocity: (p: Vec3) => Vec3, p: Vec3): number {
  const epsilon = 1e-5;
  return [0, 1, 2].reduce((sum, a) => {
    const lo = [...p],
      hi = [...p];
    lo[a] -= epsilon;
    hi[a] += epsilon;
    return sum + (velocity(hi as unknown as Vec3)[a] - velocity(lo as unknown as Vec3)[a]) / (2 * epsilon);
  }, 0);
}
it('preserves discrete incompressibility between MAC faces, unlike the old all-quadratic interpolation', () => {
  const oldErrors = points.map((p) =>
    Math.abs(divergence((x) => sampleMacVelocity(x, curlFake, 'grid-rk2'), p)),
  );
  expect(Math.max(...oldErrors)).toBeGreaterThan(0.001);
  for (const p of points) {
    expect(Math.abs(divergence((x) => sampleMacVelocity(x, curlFake, 'compatible-rk2'), p))).toBeLessThan(
      1e-8,
    );
    expect(Math.abs(divergence((x) => sampleMacVelocity(x, curlFake, 'cell-rk2'), p))).toBeLessThan(1e-8);
  }
});
it('reproduces a constant translation and affine velocity with compatible component degrees', () => {
  const affine = ([x, y, z]: Vec3): Vec3 => [2 * x + 3 * y - z + 4, -x - y + 2 * z - 1, 2 * x - y - z + 3];
  const field: MacFaceField = (node, a) =>
    affine(node.map((x, b) => x + (a === b ? 0 : 0.5)) as unknown as Vec3)[a];
  for (const p of points) {
    sampleMacVelocity(p, () => 3, 'compatible-rk2').forEach((value) => expect(value).toBeCloseTo(3, 12));
    sampleMacVelocity(p, field, 'compatible-rk2').forEach((value, a) =>
      expect(value).toBeCloseTo(affine(p)[a], 12),
    );
  }
});
it('commutes with discrete divergence on a field whose divergence is deliberately nonzero', () => {
  const field: MacFaceField = ([i, j, k], a) => Math.sin(0.31 * i - 0.71 * j + 0.17 * k + a);
  for (const p of points) {
    const base = p.map((x) => Math.floor(x - 0.5)),
      f = p.map((x, a) => x - 0.5 - base[a]);
    let expected = 0;
    for (let z = 0; z < 2; z++)
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          const cell = [base[0] + x, base[1] + y, base[2] + z] as const;
          const discrete = [0, 1, 2].reduce((sum, a) => {
            const right = [...cell];
            right[a]++;
            return sum + field(right as unknown as Vec3, a) - field(cell, a);
          }, 0);
          expected += (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]) * discrete;
        }
    expect(divergence((x) => sampleMacVelocity(x, field, 'compatible-rk2'), p)).toBeCloseTo(expected, 8);
  }
});
it('limits spurious volume change in a rotational field with midpoint trajectories', () => {
  const velocity = ([x, y]: Vec3): Vec3 => [-y, x, 0];
  let p: Vec3 = [1, 0, 0],
    euler: Vec3 = [1, 0, 0];
  for (let step = 0; step < 100; step++) {
    p = advanceMarker(p, 0.01, velocity);
    const v = velocity(euler);
    euler = euler.map((x, a) => x + 0.01 * v[a]) as unknown as Vec3;
  }
  // The 2D area multiplier of this linear rotation equals the squared radius; z remains unchanged.
  expect(Math.abs(p[0] ** 2 + p[1] ** 2 - 1)).toBeLessThan(1e-5);
  expect(euler[0] ** 2 + euler[1] ** 2 - 1).toBeGreaterThan(0.01);
  expect(p[2]).toBe(0);
});
it('keeps surface traction independent of the selected transport and rejects unknown encodings', () => {
  APIC_TRANSPORT_MODELS.forEach((mode, code) => {
    expect(packApicOptions(false, mode)).toBe(code * 2);
    expect(packApicOptions(true, mode)).toBe(code * 2 + 1);
    expect(packApicOptions(true, mode) & 1).toBe(1);
    expect(packApicOptions(true, mode) >> 1).toBe(code);
  });
  expect(packApicOptions(true)).toBe(1);
  expect(() => packApicOptions(false, 'invalid' as never)).toThrow(RangeError);
  expect(() => advanceMarker([0, 0, 0], NaN, () => [0, 0, 0])).toThrow(RangeError);
});

it('preserves volume through MAC cell crossings rather than applying midpoint across tangential jumps', () => {
  for (const p of points) {
    const dt = 0.4,
      epsilon = 1e-6;
    const columns = [0, 1, 2].map((a) => {
      const lo = [...p],
        hi = [...p];
      lo[a] -= epsilon;
      hi[a] += epsilon;
      const l = advanceMacCell(lo as unknown as Vec3, dt, curlFake),
        h = advanceMacCell(hi as unknown as Vec3, dt, curlFake);
      return h.map((v, b) => (v - l[b]) / (2 * epsilon));
    });
    const [a, b, c] = columns;
    const determinant =
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      b[0] * (a[1] * c[2] - a[2] * c[1]) +
      c[0] * (a[1] * b[2] - a[2] * b[1]);
    expect(determinant).toBeCloseTo(1, 7);
  }
});

it('matches the exponential affine flow across cells and handles negative crossings from an exact face', () => {
  const field: MacFaceField = (n, a) => (a === 0 ? 0.8 + 0.3 * n[0] : a === 1 ? 0.6 - 0.3 * n[1] : 0.2);
  for (const p of [...points, [1, 2, 3] as const]) {
    const dt = 0.4,
      expected = [
        (p[0] + 0.8 / 0.3) * Math.exp(0.3 * dt) - 0.8 / 0.3,
        (p[1] - 2) * Math.exp(-0.3 * dt) + 2,
        p[2] + 0.2 * dt,
      ];
    advanceMacCell(p, dt, field).forEach((v, a) => expect(v).toBeCloseTo(expected[a], 12));
    const translation = [-2, 1, -0.25];
    advanceMacCell(p, 1.1, (_n, a) => translation[a]).forEach((v, a) =>
      expect(v).toBeCloseTo(p[a] + 1.1 * translation[a], 12),
    );
  }
});
