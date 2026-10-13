import { describe, expect, it } from 'vitest';
import { particlePcaArea2d } from './oracles/particlePcaArea2d';

const patch = (shear = 0) => Array.from({ length: 49 }, (_, index) => {
  const x = index % 7, y = Math.floor(index / 7);
  return { position: [1 + 0.1 * (x + shear * y), 1 + 0.1 * y],
    restVolume: 0.01, J: 1 };
});

describe('RF-31 unstructured covariance footprint prototype', () => {
  it('does not depend on stored particle order', () => {
    const original = particlePcaArea2d(patch(1.2), 0.1, 0.005);
    const reordered = particlePcaArea2d(patch(1.2).reverse(), 0.1, 0.005);
    expect(reordered.targetMaterialArea).toBeCloseTo(original.targetMaterialArea, 12);
    expect(reordered.area / original.area).toBeCloseTo(1, 2);
    expect(reordered.fallbackParticles).toBe(original.fallbackParticles);
  });

  it('keeps an isolated droplet finite and follows its J-scaled material area', () => {
    const single = particlePcaArea2d([{ position: [0, 0], restVolume: 0.01, J: 1 }], 0.1, 0.002);
    const compressed = particlePcaArea2d([{ position: [0, 0], restVolume: 0.01, J: 0.85 }], 0.1, 0.002);
    expect(single.fallbackParticles).toBe(1);
    expect(single.area / single.targetMaterialArea).toBeCloseTo(1, 2);
    expect(compressed.targetMaterialArea / single.targetMaterialArea).toBeCloseTo(0.85, 12);
    expect(compressed.area / single.area).toBeCloseTo(0.85, 2);
  });

  it('caps covariance eccentricity and bounds allocation', () => {
    const sheared = particlePcaArea2d(patch(2), 0.1, 0.005,
      { supportFactor: 3, minimumNeighbors: 3, maximumAxisRatio: 1.25 });
    expect(sheared.maximumAxisRatio).toBeLessThanOrEqual(1.25);
    expect(sheared.cappedParticles).toBeGreaterThan(0);
    expect(() => particlePcaArea2d(patch(), 0.1, 0.0001)).toThrow(/exceeds budget/);
  });
});
