import { describe, expect, it } from 'vitest';
import { createParticleSurfaceField2d,
  sampleParticleSurface2d } from '../src/next/dev/particleSurface2d';

const patch = (spacing: number, x0 = 0, y0 = 0) => Array.from({ length: 49 }, (_, index) => ({
  position: [x0 + (index % 7) * spacing, y0 + Math.floor(index / 7) * 0.1],
  restVolume: 0.01,
}));

describe('RF-31 bounded 2D surface from physical particles', () => {
  it('uses the same particle field at render samples and pressure-cell queries', () => {
    const particles = patch(0.1);
    const raster = sampleParticleSurface2d({ particles,
      particleSpacing: 0.1, sampleSpacing: 0.025 });
    const field = createParticleSurfaceField2d(particles, 0.1);
    for (let y = 0; y < raster.dimensions[1]; y++) for (let x = 0; x < raster.dimensions[0]; x++) {
      const positionX = raster.origin[0] + (x + 0.5) * raster.sampleSpacing;
      const positionY = raster.origin[1] + (y + 0.5) * raster.sampleSpacing;
      expect(field.sample(positionX, positionY).value).toBe(raster.field[y * raster.dimensions[0] + x]);
    }
  });

  it('has no independent guide: a translated snapshot preserves area and interface', () => {
    const first = sampleParticleSurface2d({ particles: patch(0.1),
      particleSpacing: 0.1, sampleSpacing: 0.005 });
    const moved = sampleParticleSurface2d({ particles: patch(0.1, 2.35, -0.43),
      particleSpacing: 0.1, sampleSpacing: 0.005 });
    expect(moved.reconstructedArea).toBeCloseTo(first.reconstructedArea, 10);
    expect(moved.discUnionArea).toBeCloseTo(first.discUnionArea, 10);
    expect(moved.interfaceEdges).toBe(first.interfaceEdges);
    expect(moved.field.length).toBe(first.field.length);
    let maximumFieldDifference = 0;
    for (let i = 0; i < moved.field.length; i++) {
      maximumFieldDifference = Math.max(maximumFieldDifference,
        Math.abs(moved.field[i] - first.field[i]));
    }
    expect(maximumFieldDifference).toBeLessThan(1e-12);
  });

  it('shows the area loss of geometrically compressed particles without changing nominal area', () => {
    const regular = sampleParticleSurface2d({ particles: patch(0.1),
      particleSpacing: 0.1, sampleSpacing: 0.005 });
    const compressed = sampleParticleSurface2d({ particles: patch(0.06),
      particleSpacing: 0.1, sampleSpacing: 0.005 });
    expect(compressed.nominalArea).toBe(regular.nominalArea);
    expect(compressed.discUnionArea).toBeLessThan(regular.discUnionArea);
    expect(compressed.reconstructedArea).toBeLessThan(regular.reconstructedArea);
  });

  it('splits a reconstructed patch between basin, outside world and above rim', () => {
    const input = { particles: patch(0.1, 0.8, 0.8), particleSpacing: 0.1,
      sampleSpacing: 0.005, tank: { min: [0, 0] as const, max: [1.1, 1.1] as const } };
    const result = sampleParticleSurface2d(input);
    expect(result.outsideTankArea).toBeGreaterThan(0);
    expect(result.aboveRimArea).toBeGreaterThan(0);
    expect(result.insideTankArea! + result.outsideTankArea!).toBeCloseTo(result.reconstructedArea, 10);
  });

  it('rejects mixed volumes and an unbounded sampling grid', () => {
    expect(() => sampleParticleSurface2d({ particles: [
      { position: [0, 0], restVolume: 0.01 }, { position: [0.1, 0], restVolume: 0.02 },
    ], particleSpacing: 0.1, sampleSpacing: 0.01 })).toThrow(/homogeneous/);
    expect(() => sampleParticleSurface2d({ particles: patch(0.1),
      particleSpacing: 0.1, sampleSpacing: 0.0001 })).toThrow(/exceeds budget/);
  });
});
