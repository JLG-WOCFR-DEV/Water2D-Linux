import { describe, expect, it } from 'vitest';
import { eikonalUpdate, quadraticSpline, reconstructWorldDensity, redistanceWorldDensity, sampleWorldField } from '../src/next/render/core/world/reconstruction';

describe('M13 frozen world-surface reconstruction, CPU publication', () => {
  it('partitions unity with a compact symmetric quadratic spline', () => {
    for (const x of [-0.49, -0.13, 0, 0.28, 0.49]) expect(quadraticSpline(x - 1) + quadraticSpline(x) + quadraticSpline(x + 1)).toBeCloseTo(1, 14);
    expect(quadraticSpline(1.5)).toBe(0); expect(quadraticSpline(0.8)).toBe(quadraticSpline(-0.8));
  });
  it('deposits an independently known particle volume on a twice-finer grid, without clipping or mutation', () => {
    const positions = new Float64Array([0.417, 0.503, 0.461, 0]), before = positions.slice();
    const input = { positions, count: 1, particleVolumeMetres3: 0.001, simulationDxMetres: 0.1, simulationOriginMetres: [0, 0, 0] as const, simulationDims: [10, 10, 10] as const };
    const grid = reconstructWorldDensity(input);
    expect(grid.dims).toEqual([20, 20, 20]); expect(grid.dxMetres).toBe(0.05);
    expect(grid.density.reduce((sum, value) => sum + value, 0) * grid.dxMetres ** 3).toBeCloseTo(input.particleVolumeMetres3, 14);
    expect(positions).toEqual(before); expect(reconstructWorldDensity(input).density).toEqual(grid.density);
    expect(() => reconstructWorldDensity({ ...input, positions: [0, 0, 0, 0] })).toThrow('kernel');
    expect(() => reconstructWorldDensity({ ...input, positions: [0.16, 0.5, 0.5, 0] })).toThrow('kernel');
    expect(() => reconstructWorldDensity({ ...input, simulationDims: [1000, 1000, 1000] })).toThrow('budget');
  });
  it('solves the causal one-, two- and three-axis Eikonal updates', () => {
    expect(eikonalUpdate(0, 2, 3, 1)).toBe(1);
    expect(eikonalUpdate(0, 0, 3, 1)).toBeCloseTo(Math.SQRT1_2, 14);
    expect(eikonalUpdate(0, 0, 0, 1)).toBeCloseTo(1 / Math.sqrt(3), 14);
    expect(eikonalUpdate(3, 0, 0, 1)).toBe(eikonalUpdate(0, 0, 3, 1));
  });
  it('recovers a non-grid-aligned plane in metres and caps only outside the narrow band', () => {
    const dims = [16, 8, 8] as const, h = 0.05, density = new Float64Array(dims[0] * dims[1] * dims[2]);
    for (let i = 0; i < density.length; i++) density[i] = 0.5 + (0.333 - i % dims[0] * h) * 0.5;
    const grid = redistanceWorldDensity({ dims: [...dims], dxMetres: h, bounds: { min: [0, 0, 0], max: [0.75, 0.35, 0.35] }, density });
    for (let x = 0; x < dims[0]; x++) expect(grid.values[x]).toBeCloseTo(Math.max(-grid.bandMetres, Math.min(grid.bandMetres, x * h - 0.333)), 6);
    expect(sampleWorldField(grid, [0.333, 0.1, 0.1])).toBeCloseTo(0, 7);
    expect(sampleWorldField(grid, [-0.01, 0.1, 0.1])).toBeNull();
    expect(grid.quantizationError).toBeLessThan(2e-8); expect(grid.lipschitzUpper).toBeGreaterThanOrEqual(1);
  });
  it('keeps an empty density field finite and outside, without inventing an interface', () => {
    const grid = redistanceWorldDensity({ dims: [4, 4, 4], dxMetres: 0.1, bounds: { min: [0, 0, 0], max: [0.3, 0.3, 0.3] }, density: new Float64Array(64) });
    expect([...grid.values].every(value => value > 0 && Number.isFinite(value))).toBe(true);
    expect(sampleWorldField(grid, [0.15, 0.15, 0.15])).toBeCloseTo(0.6, 6);
  });
});
