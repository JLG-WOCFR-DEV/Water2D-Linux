import { describe, expect, it } from 'vitest';
import { sampleRf31Fields, summarizeRf31Field, volumeMatchRf31Potential } from '../src/next/dev/rf31Fields';
import { buildRf31Csr } from '../src/next/dev/rf31GpuField';
import type { ParticleSnapshot } from '../src/next/dev/particleSnapshot';

function fixture(xs: readonly number[], shift = 0): ParticleSnapshot {
  const records = new Float32Array(xs.length * 7);
  xs.forEach((x, particle) => { records[particle * 7] = x + shift; records[particle * 7 + 3] = 15; });
  return { version: 1, units: 'legacy-world', sceneId: 'analytic', particleCount: xs.length,
    pointRadius: 15, particleSpacing: 16, simulatedSeconds: 0, records,
    bounds: { min: [-12 + shift, -12, -12], max: [12 + shift, 12, 12] } };
}

function atX(grid: ReturnType<typeof sampleRf31Fields>, x: number): number {
  const [nx, ny] = grid.dimensions;
  const ix = Math.round((x - grid.min[0]) / grid.voxelSize - 0.5);
  const iy = Math.round((0 - grid.min[1]) / grid.voxelSize - 0.5);
  const iz = Math.round((0 - grid.min[2]) / grid.voxelSize - 0.5);
  return (iz * ny + iy) * nx + ix;
}

describe('RF-31 same-particle CPU field probe', () => {
  it('recovers the isolated-particle sphere radius and calibrated density crossing', () => {
    const grid = sampleRf31Fields(fixture([0]), 8);
    const center = atX(grid, 0), near = atX(grid, 8), far = atX(grid, 16);
    expect(grid.particleRadius).toBeCloseTo(Math.cbrt(3 / (4 * Math.PI)) * 16, 12);
    expect(grid.sphereProxy[center]).toBeCloseTo(-grid.particleRadius, 12);
    expect(grid.zhuBridsonPotential[center]).toBeCloseTo(-grid.particleRadius, 12);
    for (const field of [grid.sphereProxy, grid.densityPotential, grid.zhuBridsonPotential]) {
      expect(field[near]).toBeLessThan(0);
      expect(field[far]).toBeGreaterThan(0);
    }
    expect(grid.zhuBridsonPotential[atX(grid, 40)]).toBeGreaterThan(0);
  });

  it('keeps the same result when the particles and bounds translate together', () => {
    const base = sampleRf31Fields(fixture([-8, 8]), 8);
    const translated = sampleRf31Fields(fixture([-8, 8], 96), 8);
    expect(translated.sphereProxy).toEqual(base.sphereProxy);
    expect(translated.densityPotential).toEqual(base.densityPotential);
    expect(translated.zhuBridsonPotential).toEqual(base.zhuBridsonPotential);
  });

  it('moves the sampled field with a particle crossing spatial bins in fixed bounds', () => {
    const bounds = { min: [-64, -12, -12] as const, max: [64, 12, 12] as const };
    const base = sampleRf31Fields({ ...fixture([0]), bounds }, 8);
    const moved = sampleRf31Fields({ ...fixture([32]), bounds }, 8);
    // The x=-4 voxel and x=0 particle lie in adjacent 32-unit bins.
    const acrossBin = atX(base, -4);
    expect(base.sphereProxy[acrossBin]).toBeCloseTo(4 - base.particleRadius, 12);
    expect(base.zhuBridsonPotential[acrossBin]).toBeCloseTo(4 - base.particleRadius, 12);
    expect(base.densityPotential[acrossBin]).toBeCloseTo(base.densityIso - (1 - 4 ** 2 / 32 ** 2) ** 3, 12);
    const [nx, ny, nz] = base.dimensions;
    for (const key of ['sphereProxy', 'densityPotential', 'zhuBridsonPotential'] as const) {
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x + 4 < nx; x++) {
        const index = (z * ny + y) * nx + x;
        expect(moved[key][index + 4]).toBeCloseTo(base[key][index], 12);
      }
    }
  });

  it('counts reconstructed volume outside the tank without clipping the field', () => {
    const grid = sampleRf31Fields(fixture([0]), 8);
    const summary = summarizeRf31Field(grid, grid.zhuBridsonPotential,
      { min: [-4, -4, -4], max: [4, 4, 4] });
    expect(summary.insideCells).toBeGreaterThan(1);
    expect(summary.outsideTankInsideCells).toBeGreaterThan(0);
    expect(summary.aboveRimInsideCells).toBeGreaterThan(0);
    expect(summary.belowFloorInsideCells).toBeGreaterThan(0);
    expect(summary.beyondSideWallsInsideCells).toBeGreaterThan(0);
    expect(summary.interfaceFaces).toBeGreaterThan(0);
    expect(summary.insideVolumeWorldUnitsCubed).toBe(summary.insideCells * 8 ** 3);
  });

  it('moves an isovalue to particle-derived volume without splitting symmetric ties', () => {
    const grid = { ...sampleRf31Fields(fixture([0]), 8),
      dimensions: [4, 1, 1] as const, voxelSize: 1 };
    const matched = volumeMatchRf31Potential(grid,
      new Float64Array([-2, -1, 1, 3]), 2);
    expect(matched).toMatchObject({ targetCells: 2, insideCells: 2,
      representedVolume: 2, isoThreshold: 1 });
    expect(Array.from(matched.signed, value => value < 0)).toEqual([true, true, false, false]);
    const tied = volumeMatchRf31Potential(grid,
      new Float64Array([0, 0, 0, 1]), 1);
    expect(tied).toMatchObject({ targetCells: 1, insideCells: 0,
      representedVolume: 0, isoThreshold: 0 });
    expect(() => volumeMatchRf31Potential(grid,
      new Float64Array([0, Number.NaN, 1, 2]), 1)).toThrow(/Invalid/);
    expect(() => volumeMatchRf31Potential(grid,
      new Float64Array([0, 1, 2, 3]), 5)).toThrow(/Invalid/);
  });

  it('rejects invalid particles and an excessive grid instead of returning a false field', () => {
    const invalid = fixture([0]); invalid.records[0] = Number.NaN;
    expect(() => sampleRf31Fields(invalid, 8)).toThrow(/particle/);
    expect(() => sampleRf31Fields(fixture([0]), 0.01)).toThrow(/Invalid/);
    const huge = { ...fixture([0]), bounds: { min: [-1000, -1000, -1000] as const,
      max: [1000, 1000, 1000] as const } };
    expect(() => sampleRf31Fields(huge, 4)).toThrow(/budget/);
  });

  it('keeps finer CPU research grids opt-in while preserving the default floor', () => {
    expect(() => sampleRf31Fields(fixture([0]), 2)).toThrow(/Invalid/);
    const finer = sampleRf31Fields(fixture([0]), 2,
      { minimumVoxelFraction: 0.125 });
    expect(finer.voxelSize).toBe(2);
    expect(finer.sphereProxy.length).toBeGreaterThan(0);
  });

  it('places each particle exactly once in the GPU CSR index, including bin boundaries', () => {
    const snapshot = fixture([-8, 0, 8]);
    const grid = sampleRf31Fields(snapshot, 8);
    const csr = buildRf31Csr(snapshot, grid);
    expect(csr.offsets[0]).toBe(0);
    expect(csr.offsets.at(-1)).toBe(3);
    expect([...csr.indices].sort()).toEqual([0, 1, 2]);
    for (let bin = 0; bin + 1 < csr.offsets.length; bin++) {
      expect(csr.offsets[bin + 1]).toBeGreaterThanOrEqual(csr.offsets[bin]);
    }
  });
});
