import { describe, expect, it } from 'vitest';
import { estimateParticleVolume3D } from '../src/next/dev/particleVolume3d';

const bounds = (maxX = 32, maxY = 16, maxZ = 16) => ({
  min: [0, 0, 0] as const, max: [maxX, maxY, maxZ] as const,
});

describe('fixed spatial volume estimate', () => {
  it('measures one 16-cube exactly at 4 and 8-unit voxel resolution', () => {
    for (const voxel of [4, 8]) {
      const result = estimateParticleVolume3D([8, 8, 8, 1], 1, bounds(16), voxel, 16);
      expect(result.nominalVolume).toBe(4096);
      expect(result.lowerBoundVolume).toBe(4096);
      expect(result.upperBoundVolume).toBe(4096);
      expect(result.lowerToNominalRatio).toBe(1);
      expect(result.kernelClippedByBoundsCount).toBe(0);
    }
  });

  it('integrates fractional edge cells without overcounting a shifted box', () => {
    for (const voxel of [4, 8]) {
      const result = estimateParticleVolume3D([12.7, 13.1, 12.3, 1], 1, bounds(32, 32, 32), voxel, 16);
      expect(result.lowerBoundVolume).toBeCloseTo(4096, 3);
      expect(result.upperBoundVolume).toBeCloseTo(4096, 3);
      expect(result.upperBoundVolume).toBeLessThanOrEqual(result.nominalVolume + 0.01);
    }
  });

  it('counts overlapping particle kernels once, independent of input order', () => {
    const overlapping = [8, 8, 8, 1, 8, 8, 8, 1];
    const separated = [8, 8, 8, 1, 24, 8, 8, 1];
    expect(estimateParticleVolume3D(overlapping, 2, bounds(), 4, 16).lowerBoundVolume).toBe(4096);
    expect(estimateParticleVolume3D(overlapping, 2, bounds(), 4, 16).upperBoundVolume).toBe(4096);
    expect(estimateParticleVolume3D(separated, 2, bounds(), 4, 16).lowerBoundVolume).toBe(8192);
    expect(estimateParticleVolume3D(separated.slice(4).concat(separated.slice(0, 4)), 2, bounds(), 4, 16)
      .upperBoundVolume).toBe(8192);
  });

  it('brackets a union split between two boxes within one voxel', () => {
    const result = estimateParticleVolume3D([10, 8, 8, 1, 26, 8, 8, 1], 2, bounds(40), 8, 16);
    expect(result.lowerBoundVolume).toBeLessThan(8192);
    expect(result.upperBoundVolume).toBe(8192);
  });

  it('clips occupied cells at the declared domain and reports clipping', () => {
    const result = estimateParticleVolume3D([8, 8, 8, 1], 1, bounds(12), 4, 16);
    expect(result.lowerBoundVolume).toBe(3072);
    expect(result.upperBoundVolume).toBe(3072);
    expect(result.kernelClippedByBoundsCount).toBe(1);
  });

  it('refuses non-finite positions, invalid dimensions and excessive grids', () => {
    expect(() => estimateParticleVolume3D([NaN, 8, 8, 1], 1, bounds(), 4, 16)).toThrow();
    expect(() => estimateParticleVolume3D([8, 8, 8, 1], 1, bounds(), 0, 16)).toThrow();
    expect(() => estimateParticleVolume3D([8, 8, 8, 1], 1, bounds(2000, 2000, 2000), 4, 16)).toThrow();
  });
});
