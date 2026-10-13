import { describe, expect, it } from 'vitest';
import { p2gVisibleNode3d } from './oracles/mpmVisibleNodeTransfer3d';
import { buildPlicRectCellBoundary3d } from
  './oracles/mpmPlicRectCellPatches3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';
import { projectPlicApicP2g3d } from
  './oracles/mpmPlicApicPatchProjection3d';

const normal = [1 / Math.sqrt(3), 1 / Math.sqrt(3),
  1 / Math.sqrt(3)] as const;
const dimensions = [9, 9, 9] as const;
const origin = [-12, -12, -12] as const;
const dx = 4;
const walls = { min: [-20, -20, -20], max: [20, 20, 20],
  openTop: true } as const;
const cloud = [{ position: [3.75, 3.2, 3.2] as const,
  velocity: [0.4, -0.2, 0.1] as const, mass: 1200,
  affine: [0.3, 0.02, 0.01, -0.04, -0.1, 0.05,
    0.03, 0.02, 0.2] }];
const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles: cloud, partition: 'convex-cover' });
const project = (cells: Parameters<typeof buildPlicRectCellBoundary3d>[0]) => {
  const boundary = buildPlicRectCellBoundary3d(cells);
  return { boundary, result: projectPlicApicP2g3d({
    cellCount: cells.length, patches: boundary.patches,
    cellWaterVolumeCubicMetres: boundary.cellWaterVolumeCubicMetres,
    particles: cloud, transfer, dimensions, origin, dx, walls,
    dtSeconds: 1 / 120,
  }) };
};

describe('complete PLIC boundaries assembled from rectangular liquid cells', () => {
  it('derives the oblique single-cell facet and preserves affine flux closure', () => {
    const { boundary, result } = project([{ minMetres: [3, 3, 3],
      maxMetres: [4, 4, 4], waterVolumeCubicMetres: 0.5,
      outwardNormal: normal }]);
    expect(boundary.internalWaterPatchCount).toBe(0);
    expect(boundary.patches.filter(patch =>
      patch.firstCell === 0 && patch.secondCell === null
      && patch.normalUnit[0] === normal[0])).toHaveLength(1);
    expect(result.divergenceBeforeCubicMetresPerSecond[0])
      .toBeCloseTo(0.2, 12);
    expect(result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-11);
  });

  it('builds one shared water patch for a continuous oblique plane', () => {
    const firstVolume = plicWaterVolumeInBox3d(normal,
      1.25 / Math.sqrt(3), [0, 0, 0], [1, 1, 1]);
    const secondVolume = plicWaterVolumeInBox3d(normal,
      0.25 / Math.sqrt(3), [0, 0, 0], [1, 1, 1]);
    const first = { minMetres: [3, 3, 3], maxMetres: [4, 4, 4],
      waterVolumeCubicMetres: firstVolume,
      outwardNormal: normal } as const;
    const second = { minMetres: [4, 3, 3], maxMetres: [5, 4, 4],
      waterVolumeCubicMetres: secondVolume,
      outwardNormal: normal } as const;
    const { boundary, result } = project([first, second]);
    expect(firstVolume / secondVolume).toBeCloseTo(122, 9);
    expect(boundary.internalWaterPatchCount).toBe(1);
    const shared = boundary.patches.filter(patch =>
      patch.firstCell === 0 && patch.secondCell === 1);
    expect(shared).toHaveLength(1);
    expect(shared[0].areaSquareMetres).toBeCloseTo(1 / 32, 12);
    expect(boundary.patches.filter(patch =>
      patch.centroidMetres[0] === 4 && patch.normalUnit[0] === 1))
      .toHaveLength(1);
    expect(result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-11);
    const reversed = project([second, first]);
    expect(reversed.boundary.internalWaterPatchCount).toBe(1);
    expect(reversed.result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-11);
    for (let cell = 0; cell < 2; cell++)
      expect(reversed.result.divergenceBeforeCubicMetresPerSecond[cell])
        .toBeCloseTo(result.divergenceBeforeCubicMetresPerSecond[1 - cell],
          11);
    for (let component = 0; component < 9; component++)
      expect(reversed.result.particles[0].affine![component])
        .toBeCloseTo(result.particles[0].affine![component], 11);
  });

  it('keeps water–air and air–water portions distinct on a mismatched face', () => {
    const cells = [
      { minMetres: [3, 3, 3], maxMetres: [4, 4, 4],
        waterVolumeCubicMetres: 0.6,
        outwardNormal: [0, 1, 0] },
      { minMetres: [4, 3, 3], maxMetres: [5, 4, 4],
        waterVolumeCubicMetres: 0.6,
        outwardNormal: [0, -1, 0] },
    ] as const;
    const { boundary, result } = project(cells);
    expect(boundary.internalWaterPatchCount).toBe(1);
    const shared = boundary.patches.filter(patch =>
      patch.centroidMetres[0] === 4 && patch.normalUnit[0] === 1);
    expect(shared).toHaveLength(3);
    expect(shared.find(patch => patch.firstCell === 0
      && patch.secondCell === 1)?.areaSquareMetres)
      .toBeCloseTo(0.2, 12);
    expect(shared.find(patch => patch.firstCell === 0
      && patch.secondCell === null)?.areaSquareMetres)
      .toBeCloseTo(0.4, 12);
    expect(shared.find(patch => patch.firstCell === null
      && patch.secondCell === 1)?.areaSquareMetres)
      .toBeCloseTo(0.4, 12);
    for (const cell of [0, 1])
      expect(result.divergenceBeforeCubicMetresPerSecond[cell])
        .toBeCloseTo(0.6 * 0.4, 11);
    expect(result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-11);
  });

  it('refuses overlapping and nonconforming cells before pressure', () => {
    const left = { minMetres: [3, 3, 3], maxMetres: [4, 4, 4],
      waterVolumeCubicMetres: 1 } as const;
    expect(() => buildPlicRectCellBoundary3d([left,
      { minMetres: [3.5, 3, 3], maxMetres: [4.5, 4, 4],
        waterVolumeCubicMetres: 1 }])).toThrow(/Overlapping/);
    expect(() => buildPlicRectCellBoundary3d([left,
      { minMetres: [4, 3, 3], maxMetres: [5, 4.5, 4],
        waterVolumeCubicMetres: 1.5 }])).toThrow(/Nonconforming/);
    const flatCapacity = 1e200 * 1e-170 * 1e-170;
    expect(() => buildPlicRectCellBoundary3d([{
      minMetres: [0, 0, 0], maxMetres: [1e200, 1e-170, 1e-170],
      waterVolumeCubicMetres: flatCapacity,
    }])).toThrow(/Full PLIC face area is unresolved/);
    expect(() => buildPlicRectCellBoundary3d([{
      minMetres: [2 ** 53, 0, 0],
      maxMetres: [2 ** 53 + 2, 2, 2],
      waterVolumeCubicMetres: 4, outwardNormal: [1, 0, 0],
    }])).toThrow(/Assembled PLIC boundary moment is unresolved/);
  });

  it('assembles des voisinages pleins anisotropes selon y et z', () => {
    const first = { minMetres: [3, 3, 3], maxMetres: [4, 5, 6],
      waterVolumeCubicMetres: 6 } as const;
    for (const axis of [1, 2]) {
      const shift = [0, 0, 0];
      shift[axis] = first.maxMetres[axis] - first.minMetres[axis];
      const second = { minMetres: first.minMetres.map((value, index) =>
        value + shift[index]) as [number, number, number],
      maxMetres: first.maxMetres.map((value, index) =>
        value + shift[index]) as [number, number, number],
      waterVolumeCubicMetres: 6 };
      const boundary = buildPlicRectCellBoundary3d([first, second]);
      const shared = boundary.patches.filter(patch =>
        patch.firstCell === 0 && patch.secondCell === 1);
      expect(boundary.internalWaterPatchCount).toBe(1);
      expect(shared).toHaveLength(1);
      expect(shared[0].areaSquareMetres).toBe(axis === 1 ? 3 : 2);
      expect(boundary.cellWaterVolumeCubicMetres)
        .toEqual(Float64Array.of(6, 6));
    }
  });
});
