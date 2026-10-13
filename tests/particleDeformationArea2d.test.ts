import { describe, expect, it } from 'vitest';
import { particleDeformationArea2d } from './oracles/particleDeformationArea2d';

const patch = (shear = 0, scaleX = 1) => Array.from({ length: 49 }, (_, index) => {
  const x = index % 7, y = Math.floor(index / 7);
  return { position: [1 + 0.1 * (scaleX * x + shear * y), 1 + 0.1 * y],
    restVolume: 0.01, J: scaleX, deformation: [scaleX, shear, 0, 1] };
});

describe('RF-31 material deformation footprint', () => {
  it('preserves covered area under an affine area-preserving shear without topology', () => {
    const regular = particleDeformationArea2d(patch(), 0.0025);
    const sheared = particleDeformationArea2d(patch(1.2), 0.0025);
    expect(sheared.targetDeformationArea).toBeCloseTo(regular.targetDeformationArea, 12);
    expect(sheared.area / regular.area).toBeCloseTo(1, 2);
  });

  it('handles an irregular cloud in arbitrary particle order', () => {
    const irregular = patch().map((particle, index) => {
      const x = (index * 13 % 17 - 8) * 0.0008;
      const y = (index * 11 % 19 - 9) * 0.0008;
      return { ...particle, position: [particle.position[0] + x, particle.position[1] + y] };
    });
    const sheared = irregular.map(particle => ({ ...particle,
      position: [particle.position[0] + 1.2 * particle.position[1], particle.position[1]],
      deformation: [1, 1.2, 0, 1] }));
    const initial = particleDeformationArea2d(irregular, 0.0025);
    const shuffled = particleDeformationArea2d(sheared.reverse(), 0.0025);
    expect(shuffled.area / initial.area).toBeCloseTo(1, 2);
    expect(shuffled.maximumDeformationJMismatch).toBe(0);
  });

  it('follows coherent compression and exposes disagreement between F and J', () => {
    const regular = particleDeformationArea2d(patch(), 0.0025);
    const compressed = particleDeformationArea2d(patch(0, 0.85), 0.0025);
    expect(compressed.area / regular.area).toBeCloseTo(0.85, 2);
    expect(compressed.maximumDeformationJMismatch).toBe(0);
    const inconsistent = patch(0, 0.85);
    inconsistent[0].J = 1;
    expect(particleDeformationArea2d(inconsistent, 0.0025).maximumDeformationJMismatch)
      .toBeCloseTo(0.15, 12);
  });

  it('rejects inverted F and diagnostic grids above the resource budget', () => {
    const inverted = patch();
    inverted[0].deformation = [-1, 0, 0, 1];
    expect(() => particleDeformationArea2d(inverted, 0.005)).toThrow(/Invalid deformation/);
    expect(() => particleDeformationArea2d(patch(), 0.0001)).toThrow(/exceeds budget/);
  });
});
