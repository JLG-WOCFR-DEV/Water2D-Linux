import { describe, expect, it } from 'vitest';
import { translatePlicFreeSpaceGrid3d } from '../src/next/mpm/plicTranslation3d';

const index = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
function state(water: number, normal: readonly [number, number, number],
  x = 1, y = 1, z = 1) {
  const volume = new Float64Array(27), mass = new Float64Array(27);
  const normals = new Float64Array(81), at = index(x, y, z);
  volume[at] = water; mass[at] = 10 * water;
  normals.set(normal, 3 * at);
  return { originMetres: [0, 0, 0] as const,
    cellSizeMetres: [1, 1, 1] as const,
    dimensions: [3, 3, 3] as const,
    volumeCubicMetres: volume, massKg: mass,
    interfaceNormalByCell: normals,
    velocityMPerSecond: [0.25, 0.2, 0.1] as const,
    dtSeconds: 1 };
}

describe('RF-23 multi-axis PLIC free-space translation', () => {
  it('carries a partial slab to diagonal neighbours without losing volume or mass', () => {
    const input = state(0.5, [-1, 0, 0]);
    const result = translatePlicFreeSpaceGrid3d(input);
    expect(result.transfers).toHaveLength(8);
    expect(result.volumeCubicMetres[index(2, 2, 2)]).toBeCloseTo(0.005, 12);
    expect(result.massKg[index(2, 2, 2)]).toBeCloseTo(0.05, 12);
    expect(result.totalVolumeAfterCubicMetres).toBeCloseTo(0.5, 12);
    expect(result.totalMassAfterKg).toBeCloseTo(5, 12);
    expect(input.volumeCubicMetres[index(1, 1, 1)]).toBe(0.5);
  });

  it('translates a full cell by exact 3D overlap fractions', () => {
    const result = translatePlicFreeSpaceGrid3d(state(1, [0, 0, 0]));
    expect(result.volumeCubicMetres[index(2, 2, 2)]).toBeCloseTo(0.005, 12);
    expect(result.totalVolumeAfterCubicMetres).toBeCloseTo(1, 12);
    expect(result.totalMassAfterKg).toBeCloseTo(10, 12);
  });

  it('carries unequal donor densities with the same conservative geometric flux', () => {
    const input = state(1, [0, 0, 0]);
    input.volumeCubicMetres[index(0, 1, 1)] = 1;
    input.massKg[index(0, 1, 1)] = 20;
    const result = translatePlicFreeSpaceGrid3d(input);
    expect(result.totalVolumeAfterCubicMetres).toBeCloseTo(2, 12);
    expect(result.totalMassAfterKg).toBeCloseTo(30, 12);
    expect(result.volumeCubicMetres[index(1, 1, 1)]).toBeCloseTo(0.8 * 0.9, 12);
    expect(result.massKg[index(1, 1, 1)]).toBeCloseTo((0.25 * 20 + 0.75 * 10) * 0.8 * 0.9, 12);
  });

  it('refuses real loss at the world boundary but admits a contained partial parcel', () => {
    expect(() => translatePlicFreeSpaceGrid3d(state(1, [0, 0, 0], 2, 1, 1)))
      .toThrow(/leaves the admitted world/);
    const contained = state(0.5, [1, 0, 0], 2, 1, 1);
    const moved = translatePlicFreeSpaceGrid3d(contained);
    expect(moved.totalVolumeAfterCubicMetres).toBeCloseTo(0.5, 12);
  });

  it('rejects sub-ULP world movement and unresolved oblique normals', () => {
    const huge = { ...state(0.5, [-1, 0, 0]),
      originMetres: [2 ** 52, 0, 0] as const };
    expect(() => translatePlicFreeSpaceGrid3d(huge)).toThrow(/below world-coordinate resolution/);
    expect(() => translatePlicFreeSpaceGrid3d(state(0.5, [1, 1e-6, 0])))
      .toThrow(/Ill-conditioned/);
    const underflow = state(1, [0, 0, 0]);
    underflow.massKg[index(1, 1, 1)] = Number.MIN_VALUE;
    expect(() => translatePlicFreeSpaceGrid3d(underflow))
      .toThrow(/below destination resolution/);
  });
});
