import { describe, expect, it } from 'vitest';
import { depositMaterialVolumeGrid3d } from '../src/next/mpm/materialVolumeGrid3d';

const grid = { originMetres: [0, 0, 0] as const,
  dimensions: [20, 20, 20] as const,
  voxelSizeMetres: 0.1, supportRadiusMetres: 0.2 };
const tank = { min: [0.5, 0.5, 0.5] as const,
  max: [1.5, 1.5, 1.5] as const };
const particle = (positionMetres: readonly [number, number, number],
  deformationDeterminant = 1) => ({ positionMetres, massKg: 8,
  restVolumeCubicMetres: 0.008, deformationDeterminant });
const sum = (values: Float64Array) => values.reduce((value, next) =>
  value + next, 0);

describe('material volume from the RF-31 current-volume kernel', () => {
  it('partitions the same V0·J and mass continuously across the open rim', () => {
    const below = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1.45, 1])] });
    const level = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1.5, 1])] });
    const above = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1.55, 1])] });
    for (const result of [below, level, above]) {
      expect(result.totalMaterialVolumeCubicMetres).toBeCloseTo(0.008, 14);
      expect(result.worldMaterialVolumeCubicMetres).toBeCloseTo(0.008, 14);
      expect(result.escapedWorldVolumeCubicMetres).toBeCloseTo(0, 14);
      expect(result.totalMassKg).toBeCloseTo(8, 14);
      expect(result.worldMassKg).toBeCloseTo(8, 12);
      expect(result.insideTankVolumeCubicMetres
        + result.outsideTankWorldVolumeCubicMetres)
        .toBeCloseTo(0.008, 14);
      expect(result.insideTankMassKg
        + result.outsideTankWorldMassKg).toBeCloseTo(8, 12);
      expect(sum(result.volumeCubicMetres)).toBeCloseTo(0.008, 14);
      expect(result.kernelSupportVoxel.every((wet, index) =>
        wet === Number(result.fillRatio[index] > 0))).toBe(true);
      expect(result.insideTankVolumeCubicMetres
        + result.aboveRimWorldVolumeCubicMetres
        + result.belowFloorWorldVolumeCubicMetres
        + result.lateralWorldVolumeCubicMetres)
        .toBeCloseTo(result.worldMaterialVolumeCubicMetres, 14);
    }
    expect(below.insideTankVolumeCubicMetres).toBeGreaterThan(
      level.insideTankVolumeCubicMetres);
    expect(level.insideTankVolumeCubicMetres).toBeCloseTo(0.004, 12);
    expect(level.aboveRimWorldVolumeCubicMetres).toBeCloseTo(0.004, 12);
    expect(above.insideTankVolumeCubicMetres).toBeLessThan(
      level.insideTankVolumeCubicMetres);
    expect(below.insideTankVolumeCubicMetres
      - level.insideTankVolumeCubicMetres).toBeCloseTo(
      level.insideTankVolumeCubicMetres
        - above.insideTankVolumeCubicMetres, 12);
    const nearBelow = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1.5 - 1e-6, 1])] });
    const nearAbove = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1.5 + 1e-6, 1])] });
    expect(Math.abs(nearBelow.insideTankVolumeCubicMetres
      - nearAbove.insideTankVolumeCubicMetres)).toBeLessThan(1e-6);
  });

  it('uses current material volume while mass stays independently conserved', () => {
    const result = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1, 1], 1.25)] });
    expect(result.totalMaterialVolumeCubicMetres).toBeCloseTo(0.01, 14);
    expect(result.worldMaterialVolumeCubicMetres).toBeCloseTo(0.01, 14);
    expect(result.worldMassKg).toBeCloseTo(8, 12);
    expect(result.insideTankVolumeCubicMetres).toBeCloseTo(0.01, 14);
    expect(result.maximumKernelQuadratureError).toBeGreaterThan(0.01);
    const fine = depositMaterialVolumeGrid3d({ grid: { ...grid,
      dimensions: [40, 40, 40], voxelSizeMetres: 0.05 }, tank,
    particles: [particle([1, 1, 1], 1.25)] });
    expect(fine.maximumKernelQuadratureError).toBeLessThan(0.005);
    expect(fine.worldMaterialVolumeCubicMetres).toBeCloseTo(0.01, 14);
  });

  it('keeps the former continuous-only kernel phase error measurable', () => {
    const coarse = { originMetres: [0, 0, 0] as const,
      dimensions: [20, 20, 20] as const, voxelSizeMetres: 0.1,
      supportRadiusMetres: 0.1 };
    const centered = depositMaterialVolumeGrid3d({ grid: coarse, tank,
      particles: [particle([1.05, 1.05, 1.05])] });
    const corner = depositMaterialVolumeGrid3d({ grid: coarse, tank,
      particles: [particle([1, 1, 1])] });
    for (const result of [centered, corner])
      expect(result.worldMaterialVolumeCubicMetres).toBeCloseTo(0.008, 14);
    expect(centered.continuousKernelSampledWorldVolumeCubicMetres / 0.008)
      .toBeCloseTo(315 / (64 * Math.PI), 10);
    expect(corner.continuousKernelSampledWorldVolumeCubicMetres / 0.008)
      .toBeCloseTo(315 / (512 * Math.PI), 10);
    expect(sum(centered.continuousKernelSampledVolumeCubicMetres))
      .toBeCloseTo(centered.continuousKernelSampledWorldVolumeCubicMetres, 14);
  });

  it('keeps escaped water outside the finite world explicit', () => {
    const grazing = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1.95, 1, 1])] });
    expect(grazing.worldMaterialVolumeCubicMetres).toBeGreaterThan(0);
    expect(grazing.escapedWorldVolumeCubicMetres).toBeGreaterThan(0);
    expect(grazing.worldMaterialVolumeCubicMetres
      + grazing.escapedWorldVolumeCubicMetres).toBeCloseTo(0.008, 14);
    expect(grazing.worldMassKg + grazing.escapedWorldMassKg)
      .toBeCloseTo(8, 12);
    const departed = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([3, 1, 1])] });
    expect(departed.worldMaterialVolumeCubicMetres).toBe(0);
    expect(departed.escapedWorldVolumeCubicMetres).toBe(0.008);
    expect(departed.escapedWorldMassKg).toBe(8);
  });

  it('classifies floor and side overlap separately from water above the rim', () => {
    const floor = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 0.5, 1])] });
    const side = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1.5, 1, 1])] });
    expect(floor.belowFloorWorldVolumeCubicMetres).toBeCloseTo(0.004, 12);
    expect(floor.aboveRimWorldVolumeCubicMetres).toBe(0);
    expect(side.lateralWorldVolumeCubicMetres).toBeCloseTo(0.004, 12);
    expect(side.aboveRimWorldVolumeCubicMetres).toBe(0);
    expect(side.lateralWorldMassKg).toBeCloseTo(4, 12);
  });

  it('reports overlap above voxel capacity instead of clipping it', () => {
    const heavy = { ...particle([1, 1, 1]),
      restVolumeCubicMetres: 0.02 };
    const result = depositMaterialVolumeGrid3d({ grid, tank,
      particles: [heavy, heavy] });
    expect(result.totalMaterialVolumeCubicMetres).toBeCloseTo(0.04, 14);
    expect(result.worldMaterialVolumeCubicMetres).toBeCloseTo(0.04, 14);
    expect(result.overfilledVolumeCubicMetres).toBeGreaterThan(0);
    expect(result.maximumFillRatio).toBeGreaterThan(1);
    expect(sum(result.volumeCubicMetres)).toBeCloseTo(0.04, 14);
  });

  it('refuses an invalid volume, tank or sampling budget', () => {
    expect(() => depositMaterialVolumeGrid3d({ grid, tank,
      particles: [particle([1, 1, 1], -1)] })).toThrow(/particle/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      supportRadiusMetres: 0.05 }, tank,
    particles: [particle([1, 1, 1])] })).toThrow(/grid/);
    expect(() => depositMaterialVolumeGrid3d({ grid, tank: { ...tank,
      max: [2.5, 1.5, 1.5] },
    particles: [particle([1, 1, 1])] })).toThrow(/Tank/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      originMetres: [1e16, 1e16, 1e16],
      voxelSizeMetres: 1, supportRadiusMetres: 1 },
    tank: { min: [1e16, 1e16, 1e16],
      max: [1e16 + 20, 1e16 + 20, 1e16 + 20] },
    particles: [particle([1e16 + 10, 1e16 + 10, 1e16 + 10])] }))
      .toThrow(/geometry/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      voxelSizeMetres: 1e-200, supportRadiusMetres: 1e-200 },
    tank: { min: [0, 0, 0], max: [2e-199, 2e-199, 2e-199] },
    particles: [particle([1, 1, 1])] })).toThrow(/voxel capacity/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      voxelSizeMetres: 1, supportRadiusMetres: 1 },
    tank: { min: [0, 0, 0], max: [20, 20, 20] },
    particles: [{ ...particle([10, 10, 10]), massKg: 1,
      restVolumeCubicMetres: Number.MIN_VALUE }] }))
      .toThrow(/particle/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      voxelSizeMetres: 1, supportRadiusMetres: 1 },
    tank: { min: [0, 0, 0], max: [20, 20, 20] },
    particles: [{ ...particle([10, 10, 10]), massKg: 1,
      restVolumeCubicMetres: 25 * Number.MIN_VALUE }] }))
      .toThrow(/particle/);
    expect(() => depositMaterialVolumeGrid3d({ grid: { ...grid,
      voxelSizeMetres: 1, supportRadiusMetres: 1 },
    tank: { min: [0, 0, 0], max: [20, 20, 20] },
    particles: [{ ...particle([10, 10, 10]), massKg: 1,
      restVolumeCubicMetres: 2 ** -1022 }] }))
      .toThrow(/sample is unresolved/);
    const broad = { ...grid, supportRadiusMetres: 3.2 };
    expect(() => depositMaterialVolumeGrid3d({ grid: broad, tank,
      particles: Array.from({ length: 16 }, () => particle([1, 1, 1])) }))
      .toThrow(/budget/);
  });
});
