import { describe, expect, it } from 'vitest';
import { particleLagrangianArea2d } from './oracles/particleLagrangianArea2d';

const sheet = (sx = 1, tx = 0, ty = 0) => Array.from({ length: 9 }, (_, index) => ({
  position: [tx + sx * (index % 3) * 0.1, ty + Math.floor(index / 3) * 0.1],
}));

describe('RF-20 structured particle material area', () => {
  it('tracks affine compression and ignores translation without using J', () => {
    const regular = particleLagrangianArea2d(sheet(), 3);
    const compressed = particleLagrangianArea2d(sheet(0.85, 1.2, 0.7), 3);
    expect(regular.signedArea).toBeCloseTo(0.04, 12);
    expect(compressed.signedArea / regular.signedArea).toBeCloseTo(0.85, 12);
    expect(regular.invertedQuads).toBe(0);
    expect(compressed.invertedQuads).toBe(0);
    expect(regular.maximumShapeDistortion).toBeCloseTo(1, 12);
    expect(compressed.maximumShapeDistortion).toBeGreaterThan(1);
  });

  it('reports inversion instead of converting a folded sheet into conserved fluid area', () => {
    const particles = sheet();
    particles[1].position = [0.4, 0];
    const result = particleLagrangianArea2d(particles, 3);
    expect(result.invertedQuads).toBeGreaterThan(0);
    expect(result.absoluteArea).toBeGreaterThan(result.signedArea);
    expect(result.maximumShapeDistortion).toBeGreaterThan(1);
  });

  it('requires a valid rectangular material sheet', () => {
    expect(() => particleLagrangianArea2d(sheet(), 4)).toThrow(/Invalid structured/);
    expect(() => particleLagrangianArea2d([{ position: [0, NaN] }, ...sheet().slice(1)], 3)).toThrow(/position/);
  });
});
