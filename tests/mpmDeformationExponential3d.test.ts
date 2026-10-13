import { describe, expect, it } from 'vitest';
import { advanceMpmDeformationExponential3d } from './oracles/mpmDeformationExponential3d';

const determinant = (m: readonly number[]) => m[0] * (m[4] * m[8] - m[5] * m[7])
  - m[1] * (m[3] * m[8] - m[5] * m[6])
  + m[2] * (m[3] * m[7] - m[4] * m[6]);

describe('bounded f64 exponential MPM deformation', () => {
  it('preserves volume under a trace-free extension where Euler loses it', () => {
    const affine = [10, 0, 0, 0, -10, 0, 0, 0, 0];
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const dt = 0.01;
    expect((1 + dt * affine[0]) * (1 + dt * affine[4])).toBeCloseTo(0.99, 12);
    const updated = advanceMpmDeformationExponential3d(affine, identity, dt);
    expect(determinant(updated)).toBeCloseTo(1, 12);
    expect(updated[0]).toBeCloseTo(Math.exp(0.1), 12);
    expect(updated[4]).toBeCloseTo(Math.exp(-0.1), 12);
  });

  it('refuses nonfinite input and steps outside its bounded scale', () => {
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(() => advanceMpmDeformationExponential3d([NaN, ...identity.slice(1)],
      identity, 0.01)).toThrow(/Invalid/);
    expect(() => advanceMpmDeformationExponential3d(identity.map(value => value * 1e9),
      identity, 1)).toThrow(/bounded scale/);
  });
});
