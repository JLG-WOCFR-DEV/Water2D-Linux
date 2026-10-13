import { describe, expect, it } from 'vitest';
import { openTankWorldCells3d } from './oracles/mpmOpenTankWorldProjection3d';
import { advanceOpenTankWorldVolume3d } from './oracles/mpmOpenTankVolumeTransport3d';
import { assembleOpenTankSharedFaceFluxes3d,
  reconstructOpenTankWetFacePartitions3d } from './oracles/mpmOpenTankWetFacePartition3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const world = () => openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const faceBetween = (topology: ReturnType<typeof world>,
  first: number, second: number) => topology.faces.findIndex(face =>
  face.firstCell === first && face.secondCell === second);

describe('wet traces on the disjoint open-tank world', () => {
  it('assembles an open rim face once and excludes a solid tank wall', () => {
    const topology = world(), count = topology.cellVolumeCubicMetres.length;
    const volumeCubicMetres = new Float64Array(count);
    const interfaceNormalByCell = new Float64Array(3 * count);
    for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) {
        const index = cell(x, y, z);
        volumeCubicMetres[index] = plicWaterVolumeInBox3d([0, 1, 0], 1.6,
          [topology.breaks[0][x], topology.breaks[1][y],
            topology.breaks[2][z]],
          [topology.breaks[0][x + 1], topology.breaks[1][y + 1],
            topology.breaks[2][z + 1]]);
        interfaceNormalByCell[3 * index + 1] = 1;
      }
    const overRim = faceBetween(topology, cell(1, 2, 1), cell(2, 2, 1));
    const blocked = faceBetween(topology, cell(1, 1, 1), cell(2, 1, 1));
    const faceNormalVelocityMetresPerSecond = new Float64Array(
      topology.faces.length);
    faceNormalVelocityMetresPerSecond[overRim] = 0.3;
    const flux = assembleOpenTankSharedFaceFluxes3d({ topology,
      volumeCubicMetres, interfaceNormalByCell,
      faceNormalVelocityMetresPerSecond });
    expect(flux.byFace[overRim]?.waterWaterCubicMetresPerSecond)
      .toBeCloseTo(0.03, 12);
    expect(flux.byFace[blocked]).toBeNull();
    expect(flux.internalWaterOutflowByCellCubicMetresPerSecond[
      cell(1, 2, 1)]).toBeCloseTo(0.03, 12);
    expect(flux.internalWaterOutflowByCellCubicMetresPerSecond[
      cell(2, 2, 1)]).toBeCloseTo(-0.03, 12);
    expect(flux.internalWaterOutflowSumCubicMetresPerSecond)
      .toBeCloseTo(0, 12);
    expect(flux.unilateralWaterOutflowByCellCubicMetresPerSecond
      .every(value => value === 0)).toBe(true);
    faceNormalVelocityMetresPerSecond[blocked] = 0.1;
    expect(() => assembleOpenTankSharedFaceFluxes3d({ topology,
      volumeCubicMetres, interfaceNormalByCell,
      faceNormalVelocityMetresPerSecond }))
      .toThrow(/closed tank wall/);
  });

  it('uses one global horizontal plane on both sides of an open face', () => {
    const topology = world(), count = topology.cellVolumeCubicMetres.length;
    const volumeCubicMetres = new Float64Array(count);
    const interfaceNormalByCell = new Float64Array(3 * count);
    for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) {
        const index = cell(x, y, z);
        volumeCubicMetres[index] = plicWaterVolumeInBox3d([0, 1, 0], 1.6,
          [topology.breaks[0][x], topology.breaks[1][y],
            topology.breaks[2][z]],
          [topology.breaks[0][x + 1], topology.breaks[1][y + 1],
            topology.breaks[2][z + 1]]);
        interfaceNormalByCell[3 * index + 1] = 1;
      }
    const result = reconstructOpenTankWetFacePartitions3d({ topology,
      volumeCubicMetres, interfaceNormalByCell });
    const overRim = faceBetween(topology, cell(1, 2, 1), cell(2, 2, 1));
    const throughTop = faceBetween(topology, cell(1, 1, 1), cell(1, 2, 1));
    const blocked = faceBetween(topology, cell(1, 1, 1), cell(2, 1, 1));
    expect(result.byFace[overRim]?.waterWaterSquareMetres)
      .toBeCloseTo(0.1, 12);
    expect(result.byFace[overRim]?.waterAirSquareMetres)
      .toBeCloseTo(0, 12);
    expect(result.byFace[overRim]?.airWaterSquareMetres)
      .toBeCloseTo(0, 12);
    expect(result.byFace[throughTop]?.waterWaterSquareMetres)
      .toBeCloseTo(topology.faces[throughTop].areaSquareMetres, 12);
    expect(result.byFace[blocked]).toBeNull();
    expect(result.partialCells).toBe(9);
    expect(result.totalInternalFreeFacetAreaSquareMetres).toBeCloseTo(4, 12);
    expect(Array.from(result.freeSurfaceAreaVectorSquareMetresByCell
      .slice(3 * cell(1, 2, 1), 3 * cell(1, 2, 1) + 3)))
      .toEqual([0, 1.03, 0]);
    const centroid = result.freeFacetCentroidMetresByCell
      .slice(3 * cell(1, 2, 1), 3 * cell(1, 2, 1) + 3);
    expect(centroid[0]).toBeCloseTo(1.015, 12);
    expect(centroid[1]).toBeCloseTo(1.6, 12);
    expect(centroid[2]).toBeCloseTo(1, 12);
    expect(Number.isNaN(result.freeFacetCentroidMetresByCell[
      3 * cell(1, 1, 1)])).toBe(true);
  });

  it('keeps opposite half-face traces disconnected above the rim', () => {
    const topology = world(), count = topology.cellVolumeCubicMetres.length;
    const volumeCubicMetres = new Float64Array(count);
    const interfaceNormalByCell = new Float64Array(3 * count);
    const left = cell(0, 2, 1), right = cell(1, 2, 1);
    for (const index of [left, right])
      volumeCubicMetres[index] = topology.cellVolumeCubicMetres[index] / 2;
    interfaceNormalByCell[3 * left + 1] = 1;
    interfaceNormalByCell[3 * right + 1] = -1;
    const result = reconstructOpenTankWetFacePartitions3d({ topology,
      volumeCubicMetres, interfaceNormalByCell });
    const face = faceBetween(topology, left, right);
    const partition = result.byFace[face];
    expect(partition?.waterWaterSquareMetres).toBe(0);
    expect(partition?.waterAirSquareMetres)
      .toBeCloseTo(topology.faces[face].areaSquareMetres / 2, 12);
    expect(partition?.airWaterSquareMetres)
      .toBeCloseTo(topology.faces[face].areaSquareMetres / 2, 12);
  });

  it('does not gate a finite swept overflow by the initially dry rim', () => {
    const topology = world(), count = topology.cellVolumeCubicMetres.length;
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    const volumeCubicMetres = new Float64Array(count);
    const massKg = new Float64Array(count);
    const interfaceNormalByCell = new Float64Array(3 * count);
    const faceVelocityMetresPerSecond = new Float64Array(topology.faces.length);
    volumeCubicMetres[inside] = topology.cellVolumeCubicMetres[inside] / 2;
    massKg[inside] = 1000 * volumeCubicMetres[inside];
    interfaceNormalByCell[3 * inside + 1] = 1;
    faceVelocityMetresPerSecond[rim] = 1;
    const geometry = reconstructOpenTankWetFacePartitions3d({ topology,
      volumeCubicMetres, interfaceNormalByCell });
    expect(geometry.byFace[rim]?.waterAirSquareMetres).toBe(0);
    expect(geometry.byFace[rim]?.waterWaterSquareMetres).toBe(0);
    const moved = advanceOpenTankWorldVolume3d({ topology,
      volumeCubicMetres, massKg, faceVelocityMetresPerSecond,
      interfaceNormalByCell, dtSeconds: 0.4 });
    expect(moved.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(0.05 * topology.faces[rim].areaSquareMetres, 12);
    expect(moved.outsideTankAfterCubicMetres)
      .toBeCloseTo(moved.faceWaterTransferCubicMetres[rim], 12);
    expect(() => reconstructOpenTankWetFacePartitions3d({ topology,
      volumeCubicMetres: moved.volumeCubicMetres,
      interfaceNormalByCell })).toThrow(/PLIC requires/);
    const reusedDirection = Float64Array.from(interfaceNormalByCell);
    reusedDirection[3 * outside + 1] = 1;
    const after = reconstructOpenTankWetFacePartitions3d({ topology,
      volumeCubicMetres: moved.volumeCubicMetres,
      interfaceNormalByCell: reusedDirection });
    // Merely seeding the new cell with the old +y normal leaves a dry/wet
    // mismatch at the rim. A new interface must be reconstructed/advected.
    expect(after.byFace[rim]?.waterWaterSquareMetres).toBe(0);
    expect(after.byFace[rim]?.airWaterSquareMetres)
      .toBeCloseTo(topology.faces[rim].areaSquareMetres, 12);
  });
});
