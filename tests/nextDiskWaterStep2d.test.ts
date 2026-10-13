import { describe, expect, it } from 'vitest';
import { scatterCutCellsToMacFaces2d } from '../src/next/mpm/cutCellMacTransfer2d';
import { rasterizeDiskCutCells2d, diskCellWaterArea2d } from '../src/next/mpm/diskCutCells2d';
import { advanceDiskWater2d, createDiskWaterState2d,
  type DiskWaterWorld2d } from '../src/next/mpm/diskWaterStep2d';

const rho = 1000, dx = 0.02, radius = 0.12;
const world = (ratio = 1): DiskWaterWorld2d => ({
  cellWidth: 40, cellHeight: 32, cellSize: dx, origin: [-0.4, -0.36],
  waterDensity: rho, gravity: 9.81, radius,
  bodyMass: ratio * rho * Math.PI * radius * radius, timeStep: 1 / 120,
});

describe('fully immersed disk-water CPU step', () => {
  it('partitions disk-cut water mass into the same complete MAC faces', () => {
    const geometry = rasterizeDiskCutCells2d({ ...world(), center: [0.005, 0.003] });
    const transfer = scatterCutCellsToMacFaces2d(geometry.cells);
    const expected = rho * (0.8 * 0.64 - Math.PI * radius * radius);
    expect(Math.abs(geometry.waterMass - expected)).toBeLessThan(1e-8);
    expect(Math.max(...transfer.massResidual.map(Math.abs))).toBeLessThan(1e-9);
    expect(geometry.maximumRawPartitionError).toBeLessThan(1e-8);
    expect(diskCellWaterArea2d(-0.01, -0.01, 0.01, 0.01, 0, 0, radius)).toBe(0);
    expect(diskCellWaterArea2d(0.2, 0.2, 0.22, 0.22, 0, 0, radius))
      .toBeCloseTo(0.02 * 0.02, 15);
  });

  it('keeps a neutral disk at rest through eight moving-geometry steps', () => {
    const config = world();
    let state = createDiskWaterState2d(config, [0, 0], [0, 0]);
    for (let i = 0; i < 8; i++) {
      const result = advanceDiskWater2d(config, state);
      expect(Math.max(...result.wholeStepMomentumResidual.map(Math.abs))).toBeLessThan(1e-8);
      expect(Math.max(...result.remapMomentumResidual.map(Math.abs))).toBeLessThan(1e-8);
      expect(Math.abs(result.waterMassChange)).toBeLessThan(1e-8);
      state = result.state;
    }
    expect(Math.abs(state.bodyVelocity[1])).toBeLessThan(1e-9);
    expect(Math.abs(state.bodyCenter[1])).toBeLessThan(1e-9);
  });

  it('moves light and heavy bodies in opposite directions and books boundary flow reaction', () => {
    const light = advanceDiskWater2d(world(0.5),
      createDiskWaterState2d(world(0.5), [0, 0], [0.04, 0], [0.06, -0.03]));
    const heavy = advanceDiskWater2d(world(2),
      createDiskWaterState2d(world(2), [0, 0], [0.04, 0]));
    expect(light.state.bodyVelocity[1]).toBeGreaterThan(0);
    expect(heavy.state.bodyVelocity[1]).toBeLessThan(0);
    expect(light.projection.wallClampImpulse[0]).toBeLessThan(0);
    expect(light.projection.wallClampImpulse[1]).toBeGreaterThan(0);
    for (const result of [light, heavy]) {
      expect(Math.max(...result.wholeStepMomentumResidual.map(Math.abs))).toBeLessThan(1e-8);
      expect(Math.max(...result.projection.gatherMomentumResidual.map(Math.abs))).toBeLessThan(1e-8);
    }
  });

  it('refuses stale MAC mass fields and a body leaving this bounded domain', () => {
    const config = world();
    const state = createDiskWaterState2d(config, [0, 0], [0, 0]);
    state.xFaceMass[0] += 0.01;
    expect(() => advanceDiskWater2d(config, state)).toThrow(/Stale disk MAC/);
    expect(() => createDiskWaterState2d(config, [0.3, 0], [0, 0]))
      .toThrow(/fully immersed/);
  });
});
