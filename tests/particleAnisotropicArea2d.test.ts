import { describe, expect, it } from 'vitest';
import { particleAnisotropicArea2d } from './oracles/particleAnisotropicArea2d';

const patch = (shear = 0, scaleX = 1, J = scaleX) => Array.from({ length: 49 }, (_, index) => {
  const x = index % 7, y = Math.floor(index / 7);
  return { position: [1 + 0.1 * (scaleX * x + shear * y), 1 + 0.1 * y],
    restVolume: 0.01, J };
});

describe('RF-31 material ellipse surface candidate', () => {
  it('preserves covered area under an affine area-preserving shear', () => {
    const regular = particleAnisotropicArea2d(patch(), 7, [0.1, 0.1], 0.0025);
    const sheared = particleAnisotropicArea2d(patch(1.2), 7, [0.1, 0.1], 0.0025);
    expect(regular.targetMaterialArea).toBeCloseTo(0.49, 12);
    expect(sheared.targetMaterialArea).toBeCloseTo(regular.targetMaterialArea, 12);
    expect(sheared.area / regular.area).toBeCloseTo(1, 2);
  });

  it('follows coherent affine J compression instead of normalizing it away', () => {
    const regular = particleAnisotropicArea2d(patch(), 7, [0.1, 0.1], 0.0025);
    const compressed = particleAnisotropicArea2d(patch(0, 0.85, 0.85), 7, [0.1, 0.1], 0.0025);
    expect(compressed.targetMaterialArea / regular.targetMaterialArea).toBeCloseTo(0.85, 12);
    expect(compressed.area / regular.area).toBeCloseTo(0.85, 2);
  });

  it('rejects a folded local basis and unbounded diagnostic resolution', () => {
    expect(() => particleAnisotropicArea2d(patch(0, -1, 1), 7, [0.1, 0.1], 0.005)).toThrow(/inverted/);
    expect(() => particleAnisotropicArea2d(patch(), 7, [0.1, 0.1], 0.0001)).toThrow(/exceeds budget/);
  });
});
