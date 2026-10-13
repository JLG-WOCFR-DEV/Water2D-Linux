import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { sampleMaterialEllipsoidCoverage3d, sampleMaterialEllipsoidPotential3d,
  sampleMpmNodeMassPotential3d } from './oracles/rf31MpmFields3d';

const grid = { dimensions: [6, 6, 6] as const,
  min: [0.75, 0.75, 0.75] as const, voxelSize: 0.1 };
const center = (2 * 6 + 2) * 6 + 2;
const oracle = (positions: readonly (readonly number[])[]) => new MpmReference({
  dimension: 3, cells: [20, 20, 20], origin: [0, 0, 0], dx: 0.1,
  gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.5, 1.5],
}, positions.map(position => ({ position, velocity: [0, 0, 0],
  mass: 0.001, restVolume: 0.001 })));

describe('RF-31 same-grid material and MPM mass fields', () => {
  it('sees bulk nodal mass but exposes a missing isolated drop at a fixed iso threshold', () => {
    const isolated = oracle([[1, 1, 1]]);
    const lonely = sampleMpmNodeMassPotential3d(grid, isolated.nodeMassSnapshot(), 1);
    expect(lonely[center]).toBeGreaterThan(0);
    const dense = oracle(Array.from({ length: 125 }, (_, index) => [
      1 + (index % 5 - 2) * 0.1,
      1 + (Math.floor(index / 5) % 5 - 2) * 0.1,
      1 + (Math.floor(index / 25) - 2) * 0.1,
    ]));
    const bulk = sampleMpmNodeMassPotential3d(grid, dense.nodeMassSnapshot(), 1);
    expect(bulk[center]).toBeLessThan(0);
    expect(dense.nodeMassSnapshot().mass.reduce((sum, mass) => sum + mass, 0))
      .toBeCloseTo(0.125, 12);
  });

  it('keeps an isolated anisotropic particle in the material field', () => {
    const particle = { position: [1, 1, 1], restVolume: 0.001, J: 1,
      deformation: [1.5, 0, 0, 0, 2 / 3, 0, 0, 0, 1] };
    const field = sampleMaterialEllipsoidPotential3d(grid, [particle]);
    expect(field[center]).toBeCloseTo(-1, 12);
    expect(field[0]).toBeGreaterThan(0);
  });

  it('integrates detached droplets once while exposing a half-coverage iso miss', () => {
    const coverageGrid = { dimensions: [8, 8, 8] as const,
      min: [0.76, 0.76, 0.76] as const, voxelSize: 0.08 };
    const particle = { position: [1, 1, 1], restVolume: 0.001, J: 1,
      deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
    const one = sampleMaterialEllipsoidCoverage3d(coverageGrid, [particle], 3);
    const duplicate = sampleMaterialEllipsoidCoverage3d(coverageGrid, [particle, particle], 3);
    const detached = sampleMaterialEllipsoidCoverage3d(coverageGrid,
      [particle, { ...particle, position: [1.2, 1, 1] }], 3);
    expect(one.integratedVolume).toBeGreaterThan(0);
    expect(one.halfCoverageVolume).toBe(0);
    expect(one.partiallyCoveredCells).toBeGreaterThan(0);
    expect(duplicate.integratedVolume).toBe(one.integratedVolume);
    expect(Math.abs(detached.integratedVolume / one.integratedVolume - 2)).toBeLessThan(0.2);
    expect(() => sampleMaterialEllipsoidCoverage3d(coverageGrid,
      [{ ...particle, position: [1.4, 1, 1] }], 3)).toThrow(/clips/);
  });

  it('rejects channel mixing and an excessive common grid', () => {
    const nodes = oracle([[1, 1, 1]]).nodeMassSnapshot();
    expect(() => sampleMpmNodeMassPotential3d(grid, { ...nodes, channels: 2 }, 1))
      .toThrow(/mass lattice/);
    const huge = { ...grid, dimensions: [200, 200, 200] as const };
    expect(() => sampleMaterialEllipsoidPotential3d(huge, [{ position: [1, 1, 1],
      restVolume: 0.001, J: 1, deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }]))
      .toThrow(/common grid/);
  });
});
