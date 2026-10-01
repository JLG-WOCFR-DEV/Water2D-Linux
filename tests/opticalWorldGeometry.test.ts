import { describe, expect, it } from 'vitest';
import {
  validateWorldGrid,
  worldHasAirBorder,
  worldKernelNormalization,
  worldSample,
  type WorldGrid,
  type WorldVec3,
} from '../src/opticalWorldGeometry';

const grid: WorldGrid = { min: [-1, -1, -1], max: [1, 1, 1], nodes: 33 };

function sampledField(fn: (x: number, y: number, z: number) => number): Float32Array {
  const field = new Float32Array(grid.nodes ** 3);
  for (let z = 0; z < grid.nodes; z++)
    for (let y = 0; y < grid.nodes; y++)
      for (let x = 0; x < grid.nodes; x++)
        field[x + grid.nodes * (y + grid.nodes * z)] = fn(-1 + x / 16, -1 + y / 16, -1 + z / 16);
  return field;
}

describe('R31 scalar geometry contract', () => {
  it('normalizes the centered regular lattice using all three neighbor shells', () => {
    const q = 16 ** 2 / 28 ** 2;
    const expected = 1 + 6 * (1 - q) ** 3 + 12 * (1 - 2 * q) ** 3 + 8 * (1 - 3 * q) ** 3;
    expect(worldKernelNormalization()).toBeCloseTo(expected, 14);
  });

  it('returns the analytic gradient in world units on an anisotropic grid', () => {
    const stretched: WorldGrid = { ...grid, min: [-2, -4, -8], max: [2, 4, 8] };
    const field = sampledField((x, y, z) => 4 * x - 12 * y + 32 * z + 1);
    const sample = worldSample(field, stretched, [0.25, -0.5, 1]);
    expect(sample.value).toBeCloseTo(7, 12);
    sample.gradient.forEach((value, axis) => expect(value).toBeCloseTo([2, -3, 4][axis], 12));
    expect(sample.medium).toBe('water');
  });

  it('keeps small nonzero fields distinct from an exact boundary', () => {
    expect(worldSample(sampledField(() => 5e-7), grid, [0, 0, 0]).medium).toBe('water');
    expect(worldSample(sampledField(() => -5e-7), grid, [0, 0, 0]).medium).toBe('air');
    expect(worldSample(sampledField(() => 0), grid, [0, 0, 0]).medium).toBe('boundary');
  });

  it('gives the opaque solid priority both inside and outside the field bounds', () => {
    const solidGrid: WorldGrid = { ...grid, solid: { min: [-2, -0.5, -0.5], max: [0.5, 0.5, 0.5] } };
    const field = sampledField(() => 1);
    expect(worldSample(field, solidGrid, [0, 0, 0]).medium).toBe('solid');
    expect(worldSample(field, solidGrid, [-1.5, 0, 0]).medium).toBe('solid');
    expect(worldSample(field, solidGrid, [1.5, 0, 0]).medium).toBe('air');
  });

  it('requires a strictly negative border without forbidding an interior water region', () => {
    const field = sampledField(() => -0.5);
    field[16 + 33 * (16 + 33 * 16)] = 1;
    expect(worldHasAirBorder(field, 33)).toBe(true);
    field[16 + 33 * (16 + 33 * 32)] = 0;
    expect(worldHasAirBorder(field, 33)).toBe(false);
  });

  it('rejects boxes which cannot define three finite nondegenerate GPU axes', () => {
    const invalidMinima = [[-1, -1], [-1, -1, Number.NaN], [1e40, -1, -1], [1, -1, -1]];
    for (const min of invalidMinima)
      expect(() => validateWorldGrid({ ...grid, min: min as unknown as WorldVec3 })).toThrow();
    expect(() => validateWorldGrid({ ...grid, max: [1 + 1e-12, 1, 1], min: [1, -1, -1] })).toThrow();
    expect(() => validateWorldGrid({ ...grid, solid: { min: [-0.5, 0, 0], max: [0.5, 0, 1] } })).toThrow();
    expect(() => validateWorldGrid(grid)).not.toThrow();
  });
});
