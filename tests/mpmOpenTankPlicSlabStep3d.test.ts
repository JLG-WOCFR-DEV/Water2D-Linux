import { describe, expect, it } from 'vitest';
import { openTankWorldCells3d } from
  './oracles/mpmOpenTankWorldProjection3d';
import { advanceOpenTankPlicSlabStep3d } from
  './oracles/mpmOpenTankPlicSlabStep3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const topology = openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
const rim = topology.faces.findIndex(face =>
  face.firstCell === inside && face.secondCell === outside);
const volume = () => {
  const values = new Float64Array(topology.cellVolumeCubicMetres.length);
  values[inside] = topology.cellVolumeCubicMetres[inside] / 2;
  return values;
};
const step = (values: Float64Array, velocityMetresPerSecond = 0.3) =>
  advanceOpenTankPlicSlabStep3d({ topology, faceIndex: rim,
    volumeCubicMetres: values, densityKgPerCubicMetre: 1000,
    velocityMetresPerSecond, dtSeconds: 0.1 });
const facetY = (boundary: ReturnType<typeof step>['afterBoundary'],
  localCell: number, normalY: number) => {
  const candidates = boundary.patches.filter(patch =>
    patch.firstCell === localCell && patch.secondCell === null
    && patch.normalUnit[1] === normalY);
  expect(candidates).toHaveLength(1);
  return candidates[0].centroidMetres[1];
};

describe('moving PLIC slab across the open tank rim', () => {
  it('reconstructs both moving free surfaces from the transported volume', () => {
    expect(rim).toBeGreaterThanOrEqual(0);
    expect(topology.faces[rim].open).toBe(true);
    const initial = volume();
    const first = step(initial);
    const faceArea = topology.faces[rim].areaSquareMetres;
    const sweep = 0.3 * 0.1 * faceArea;
    expect(first.signedFaceWaterTransferCubicMetres)
      .toBeCloseTo(sweep, 12);
    expect(first.beforeCellIds).toEqual([inside]);
    expect(first.afterCellIds).toEqual([inside, outside]);
    expect(first.beforeBoundary.internalWaterPatchCount).toBe(0);
    expect(first.afterBoundary.internalWaterPatchCount).toBe(1);
    expect(first.transport.volumeCubicMetres[inside])
      .toBeCloseTo(initial[inside] - sweep, 12);
    expect(first.transport.volumeCubicMetres[outside])
      .toBeCloseTo(sweep, 12);
    expect(first.transport.insideTankBeforeCubicMetres)
      .toBeCloseTo(initial[inside], 12);
    expect(first.transport.insideTankAfterCubicMetres)
      .toBeCloseTo(initial[inside] - sweep, 12);
    expect(first.transport.outsideTankAfterCubicMetres)
      .toBeCloseTo(sweep, 12);
    expect(first.transport.volumeAfterCubicMetres)
      .toBeCloseTo(first.transport.volumeBeforeCubicMetres, 12);
    expect(first.transport.massAfterKg)
      .toBeCloseTo(first.transport.massBeforeKg, 9);
    expect(facetY(first.beforeBoundary, 0, -1))
      .toBeCloseTo(1.15, 12);
    expect(facetY(first.afterBoundary, 0, -1))
      .toBeCloseTo(1.18, 12);
    expect(facetY(first.afterBoundary, 1, 1))
      .toBeCloseTo(1.53, 12);
    expect(initial[outside]).toBe(0);
  });

  it('continues the overflow for another step and reverses without leakage', () => {
    const initial = volume();
    const first = step(initial);
    const second = step(first.transport.volumeCubicMetres);
    const reverse = step(second.transport.volumeCubicMetres, -0.3);
    expect(second.transport.outsideTankAfterCubicMetres)
      .toBeGreaterThan(first.transport.outsideTankAfterCubicMetres);
    expect(facetY(second.afterBoundary, 0, -1))
      .toBeCloseTo(1.21, 12);
    expect(facetY(second.afterBoundary, 1, 1))
      .toBeCloseTo(1.56, 12);
    expect(reverse.signedFaceWaterTransferCubicMetres)
      .toBeCloseTo(-0.3 * 0.1 * topology.faces[rim].areaSquareMetres, 12);
    expect(reverse.transport.volumeCubicMetres[inside])
      .toBeCloseTo(first.transport.volumeCubicMetres[inside], 12);
    expect(reverse.transport.volumeCubicMetres[outside])
      .toBeCloseTo(first.transport.volumeCubicMetres[outside], 12);
    expect(reverse.transport.volumeAfterCubicMetres)
      .toBeCloseTo(initial[inside], 12);
    expect(reverse.transport.massAfterKg)
      .toBeCloseTo(1000 * initial[inside], 9);
  });

  it('transports a descending exterior slab back into a dry tank cell', () => {
    const initial = new Float64Array(topology.cellVolumeCubicMetres.length);
    initial[outside] = topology.cellVolumeCubicMetres[outside] / 2;
    const result = step(initial, -0.3);
    const sweep = 0.3 * 0.1 * topology.faces[rim].areaSquareMetres;
    expect(result.beforeCellIds).toEqual([outside]);
    expect(result.afterCellIds).toEqual([inside, outside]);
    expect(result.signedFaceWaterTransferCubicMetres)
      .toBeCloseTo(-sweep, 12);
    expect(result.transport.volumeCubicMetres[inside])
      .toBeCloseTo(sweep, 12);
    expect(result.transport.volumeCubicMetres[outside])
      .toBeCloseTo(initial[outside] - sweep, 12);
    expect(result.transport.insideTankAfterCubicMetres)
      .toBeCloseTo(sweep, 12);
    expect(result.transport.outsideTankAfterCubicMetres)
      .toBeCloseTo(initial[outside] - sweep, 12);
    expect(result.afterBoundary.internalWaterPatchCount).toBe(1);
    expect(result.transport.massAfterKg)
      .toBeCloseTo(1000 * initial[outside], 9);
  });

  it('preserves the same swept-volume and facet-motion rule along x and z', () => {
    for (const [first, second, axis] of [
      [cell(0, 2, 1), cell(1, 2, 1), 0],
      [cell(1, 2, 0), cell(1, 2, 1), 2],
    ] as const) {
      const faceIndex = topology.faces.findIndex(face =>
        face.firstCell === first && face.secondCell === second
        && face.axis === axis);
      expect(topology.faces[faceIndex].open).toBe(true);
      const initial = new Float64Array(topology.cellVolumeCubicMetres.length);
      initial[first] = topology.cellVolumeCubicMetres[first] / 2;
      const result = advanceOpenTankPlicSlabStep3d({ topology,
        faceIndex, volumeCubicMetres: initial,
        densityKgPerCubicMetre: 1000,
        velocityMetresPerSecond: 0.1, dtSeconds: 0.1 });
      const sweep = 0.01 * topology.faces[faceIndex].areaSquareMetres;
      expect(result.signedFaceWaterTransferCubicMetres)
        .toBeCloseTo(sweep, 12);
      expect(result.transport.volumeCubicMetres[first])
        .toBeCloseTo(initial[first] - sweep, 12);
      expect(result.transport.volumeCubicMetres[second])
        .toBeCloseTo(sweep, 12);
      expect(result.afterBoundary.internalWaterPatchCount).toBe(1);
      const donorFacet = (boundary: typeof result.afterBoundary) => {
        const facets = boundary.patches.filter(patch =>
          patch.firstCell === 0 && patch.secondCell === null
          && patch.normalUnit[axis] === -1);
        expect(facets).toHaveLength(1);
        return facets[0].centroidMetres[axis];
      };
      expect(donorFacet(result.afterBoundary)
        - donorFacet(result.beforeBoundary)).toBeCloseTo(0.01, 12);
      expect(result.transport.volumeAfterCubicMetres)
        .toBeCloseTo(result.transport.volumeBeforeCubicMetres, 12);
    }
  });

  it('refuses a solid face, other occupied cells and depleted donor', () => {
    const initial = volume();
    const wall = topology.faces.findIndex(face =>
      face.firstCell === inside && face.secondCell === cell(2, 1, 1));
    expect(topology.faces[wall].open).toBe(false);
    expect(() => advanceOpenTankPlicSlabStep3d({ topology,
      faceIndex: wall, volumeCubicMetres: initial,
      densityKgPerCubicMetre: 1000, velocityMetresPerSecond: 0.3,
      dtSeconds: 0.1 })).toThrow(/solid face/);
    const extra = Float64Array.from(initial);
    extra[cell(0, 0, 0)] = 0.01;
    expect(() => step(extra)).toThrow(/two unsaturated adjacent cells/);
    expect(() => step(initial, 100)).toThrow(/depletes or overfills/);
    const almostFull = Float64Array.from(initial);
    almostFull[outside] = topology.cellVolumeCubicMetres[outside] - 0.001;
    expect(() => step(almostFull)).toThrow(/depletes or overfills/);
    const after = step(initial).transport.volumeCubicMetres;
    expect(() => step(after, 1e-18))
      .toThrow(/does not resolve in cell state/);
    const centeredWalls = { min: [0.5, 0.5, 0.5],
      max: [1.5, 1.5, 1.5], openTop: true } as const;
    const centered = openTankWorldCells3d([0, 0, 0], [2, 2, 2],
      centeredWalls);
    const centeredInside = cell(1, 1, 1), centeredOutside = cell(1, 2, 1);
    const centeredRim = centered.faces.findIndex(face =>
      face.firstCell === centeredInside
      && face.secondCell === centeredOutside);
    const tinyState = new Float64Array(centered.cellVolumeCubicMetres.length);
    tinyState[centeredInside] = 0.25;
    tinyState[centeredOutside] = 0.125;
    expect(() => advanceOpenTankPlicSlabStep3d({ topology: centered,
      faceIndex: centeredRim, volumeCubicMetres: tinyState,
      densityKgPerCubicMetre: 1,
      velocityMetresPerSecond: 2 ** -54, dtSeconds: 1 }))
      .toThrow(/geometry does not resolve motion/);
    expect(initial[outside]).toBe(0);
  });
});
