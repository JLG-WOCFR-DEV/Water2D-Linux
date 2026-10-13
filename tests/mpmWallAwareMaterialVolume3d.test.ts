import { describe, expect, it } from 'vitest';
import { openTankWorldCells3d } from './oracles/mpmOpenTankWorldProjection3d';
import { openTankSegmentVisible3d,
  remapWallAwareMaterialVolume3d } from './oracles/mpmWallAwareMaterialVolume3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const world = () => openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const particle = (positionMetres: readonly [number, number, number],
  massKg = 8, deformationDeterminant = 1,
  restVolumeCubicMetres = 0.008) => ({ positionMetres, massKg,
  restVolumeCubicMetres, deformationDeterminant });
const remap = (particles: readonly ReturnType<typeof particle>[],
  samplesPerAxis: 2 | 4 | 8 | 16 = 8) =>
  remapWallAwareMaterialVolume3d({ topology: world(), particles,
    supportRadiusMetres: 0.2, samplesPerAxis });

describe('wall-aware particle material volume on disjoint world cells', () => {
  it('distinguishes hidden and visible points in the same cell above the rim', () => {
    const point = [1.5, 1.49, 1] as const;
    expect(openTankSegmentVisible3d(point, [1.56, 1.49, 1], walls))
      .toBe(false);
    expect(openTankSegmentVisible3d(point, [1.56, 1.501, 1], walls))
      .toBe(false);
    expect(openTankSegmentVisible3d(point, [1.56, 1.55, 1], walls))
      .toBe(true);
    expect(openTankSegmentVisible3d(point, [1.56, 1.51, 1], walls))
      .toBe(false);
    expect(() => openTankSegmentVisible3d([1.53, 1.1, 1],
      [1.56, 1.55, 1], walls)).toThrow(/solid sheet/);
    expect(() => openTankSegmentVisible3d([-1e308, 1.1, 1],
      [1e308, 1.1, 1], walls)).toThrow(/segment is unresolved/);
  });

  it('keeps visibility symmetric across a sweep at the exact rim', () => {
    const from = [1.5, 1.49, 1] as const;
    for (const y of [1.49, 1.5, 1.505, 1.51, 1.515, 1.55]) {
      const to = [1.56, y, 1] as const;
      const expected = y > 1.51;
      expect(openTankSegmentVisible3d(from, to, walls)).toBe(expected);
      expect(openTankSegmentVisible3d(to, from, walls)).toBe(expected);
    }
  });

  it('blocks all five solid sheets from either side', () => {
    const inside = [1, 1.1, 1] as const;
    for (const outside of [[0.4, 1.1, 1], [1.6, 1.1, 1],
      [1, 0.7, 1], [1, 1.1, 0.4], [1, 1.1, 1.6]] as const) {
      expect(openTankSegmentVisible3d(inside, outside, walls)).toBe(false);
      expect(openTankSegmentVisible3d(outside, inside, walls)).toBe(false);
    }
    expect(openTankSegmentVisible3d(inside, [1, 1.6, 1], walls))
      .toBe(true);
  });

  it('conserves volume and mass without depositing through the side wall', () => {
    const result = remap([particle([1.5, 1.1, 1])]);
    expect(result.volumeCubicMetres[cell(2, 1, 1)]).toBe(0);
    expect(result.massKg[cell(2, 1, 1)]).toBe(0);
    expect(result.insideTankVolumeCubicMetres).toBeCloseTo(0.008, 13);
    expect(result.outsideTankVolumeCubicMetres).toBeCloseTo(0, 13);
    expect(result.totalMaterialVolumeCubicMetres).toBe(0.008);
    expect(result.totalMassKg).toBe(8);
    expect(result.massKg.reduce((sum, value) => sum + value, 0))
      .toBeCloseTo(8, 12);
    expect(result.visibleKernelIntegralByParticle[0]).toBeGreaterThan(0);
    expect(result.visibleKernelIntegralByParticle[0]).toBeLessThan(1);
    expect(result.normalizedWeightByParticleCell.reduce((sum, value) =>
      sum + value, 0)).toBeCloseTo(1, 12);
  });

  it('allows the open top to carry material into the exterior world', () => {
    const result = remap([particle([1, 1.49, 1])]);
    expect(result.volumeCubicMetres[cell(1, 2, 1)]).toBeGreaterThan(0);
    expect(result.insideTankVolumeCubicMetres).toBeGreaterThan(0);
    expect(result.outsideTankVolumeCubicMetres).toBeGreaterThan(0);
    expect(result.insideTankVolumeCubicMetres
      + result.outsideTankVolumeCubicMetres).toBeCloseTo(0.008, 13);
    expect(result.massKg.reduce((sum, value) => sum + value, 0))
      .toBeCloseTo(8, 12);
  });

  it('screens different parts of one exterior cut cell at the rim', () => {
    const result = remap([particle([1.5, 1.49, 1])], 16);
    expect(result.volumeCubicMetres[cell(2, 1, 1)]).toBe(0);
    expect(result.volumeCubicMetres[cell(2, 2, 1)]).toBeGreaterThan(0);
    expect(result.insideTankVolumeCubicMetres
      + result.outsideTankVolumeCubicMetres).toBeCloseTo(0.008, 13);
  });

  it('deposits neither way through any of the five walls away from edges', () => {
    const cases = [
      { inside: [0.51, 1.1, 1], outside: [0.49, 1.1, 1],
        insideCell: cell(1, 1, 1), outsideCell: cell(0, 1, 1) },
      { inside: [1.52, 1.1, 1], outside: [1.54, 1.1, 1],
        insideCell: cell(1, 1, 1), outsideCell: cell(2, 1, 1) },
      { inside: [1, 0.81, 1], outside: [1, 0.79, 1],
        insideCell: cell(1, 1, 1), outsideCell: cell(1, 0, 1) },
      { inside: [1, 1.1, 0.51], outside: [1, 1.1, 0.49],
        insideCell: cell(1, 1, 1), outsideCell: cell(1, 1, 0) },
      { inside: [1, 1.1, 1.49], outside: [1, 1.1, 1.51],
        insideCell: cell(1, 1, 1), outsideCell: cell(1, 1, 2) },
    ] as const;
    for (const entry of cases) {
      const inner = remap([particle(entry.inside)]);
      const outer = remap([particle(entry.outside)]);
      expect(inner.volumeCubicMetres[entry.outsideCell]).toBe(0);
      expect(outer.volumeCubicMetres[entry.insideCell]).toBe(0);
      expect(inner.volumeCubicMetres.reduce((sum, value) => sum + value, 0))
        .toBeCloseTo(0.008, 13);
      expect(outer.massKg.reduce((sum, value) => sum + value, 0))
        .toBeCloseTo(8, 12);
    }
  });

  it('is stable under translation and reports finite quadrature variation', () => {
    const baseline = remap([particle([1, 1.49, 1])], 16);
    const shiftedWalls = { min: [10.5, 10.8, 10.5],
      max: [11.53, 11.5, 11.5], openTop: true } as const;
    const shifted = remapWallAwareMaterialVolume3d({
      topology: openTankWorldCells3d([10, 10, 10],
        [12, 12, 12], shiftedWalls),
      particles: [particle([11, 11.49, 11])],
      supportRadiusMetres: 0.2, samplesPerAxis: 16,
    });
    expect(shifted.outsideTankVolumeCubicMetres)
      .toBeCloseTo(baseline.outsideTankVolumeCubicMetres, 12);
    const coarse = remap([particle([1, 1.49, 1])], 8);
    expect(Math.abs(coarse.outsideTankVolumeCubicMetres
      - baseline.outsideTankVolumeCubicMetres)).toBeLessThan(0.001);
    const nudged = remap([particle([1, 1.49001, 1])], 16);
    expect(Math.abs(nudged.outsideTankVolumeCubicMetres
      - baseline.outsideTankVolumeCubicMetres)).toBeLessThan(0.0001);
  });

  it('keeps J, mass, permutation and particle subdivision independent', () => {
    const first = particle([1, 1.49, 1]);
    const base = remap([first]);
    const enlarged = remap([particle(first.positionMetres, 8, 2)]);
    const heavier = remap([particle(first.positionMetres, 16)]);
    for (let cellIndex = 0; cellIndex < base.volumeCubicMetres.length;
      cellIndex++) {
      expect(enlarged.volumeCubicMetres[cellIndex])
        .toBeCloseTo(2 * base.volumeCubicMetres[cellIndex], 13);
      expect(enlarged.massKg[cellIndex])
        .toBeCloseTo(base.massKg[cellIndex], 12);
      expect(heavier.volumeCubicMetres[cellIndex])
        .toBeCloseTo(base.volumeCubicMetres[cellIndex], 13);
      expect(heavier.massKg[cellIndex])
        .toBeCloseTo(2 * base.massKg[cellIndex], 12);
    }
    const second = particle([1.1, 1.2, 1.1]);
    const pair = remap([first, second]);
    const swapped = remap([second, first]);
    const split = remap([particle(first.positionMetres, 4, 1, 0.004),
      particle(first.positionMetres, 4, 1, 0.004), second]);
    for (let cellIndex = 0; cellIndex < pair.volumeCubicMetres.length;
      cellIndex++) {
      expect(swapped.volumeCubicMetres[cellIndex])
        .toBeCloseTo(pair.volumeCubicMetres[cellIndex], 13);
      expect(swapped.massKg[cellIndex])
        .toBeCloseTo(pair.massKg[cellIndex], 12);
      expect(split.volumeCubicMetres[cellIndex])
        .toBeCloseTo(pair.volumeCubicMetres[cellIndex], 13);
      expect(split.massKg[cellIndex])
        .toBeCloseTo(pair.massKg[cellIndex], 12);
    }
  });

  it('reports overfill rather than clipping the material field', () => {
    const result = remap([particle([1, 1.1, 1], 1000, 1, 1)]);
    expect(result.overfilledVolumeCubicMetres).toBeGreaterThan(0);
    expect(result.maximumFillRatio).toBeGreaterThan(1);
    expect(result.volumeCubicMetres.reduce((sum, value) =>
      sum + value, 0)).toBeCloseTo(1, 12);
  });

  it('refuses unsupported world escape, solid starts and unresolved quadrature', () => {
    expect(() => remap([particle([1.95, 1.1, 1])]))
      .toThrow(/complete world support/);
    expect(() => remap([particle([1.53, 1.1, 1])]))
      .toThrow(/Particle/);
    expect(() => remap([particle([1, 1, 1])], 2))
      .toThrow(/kernel is unresolved/);
    expect(() => remap([particle([1.079375, 1.33125001, 0.9375],
      8, 1, 2 ** -1022)], 8)).toThrow(/contribution is unresolved/);
    expect(() => remapWallAwareMaterialVolume3d({ topology: world(),
      particles: Array.from({ length: 40 }, () => particle([1, 1, 1])),
      supportRadiusMetres: 0.2, samplesPerAxis: 16 }))
      .toThrow(/budget/);
  });
});
