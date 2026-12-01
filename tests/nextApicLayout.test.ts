import { expect, it } from 'vitest';
import { productBaseScene, PRODUCT_TANK } from '../src/next/liquid/productTank';
import {
  APIC_LIMITS,
  DEFAULT_TIER,
  GUARD_CELLS,
  PARTICLES_PER_CELL,
  apicLayout,
  fluidBoxes,
  multigridLevels,
  seedParticles,
  toCells,
  toMetres,
} from '../src/next/liquid/apic/layout';
import { sloshPeriod, zeroCrossingPeriod } from '../src/next/liquid/spike/scenes';

it('rechecks the prescribed product-tank slosh reference and resolves a decaying mode sampled at fixed quanta', () => {
  const period = sloshPeriod(0.6, 0.18, 9.81);
  expect(period).toBeCloseTo(1.02, 2);
  expect(period).toBeGreaterThanOrEqual(0.97);
  expect(period).toBeLessThanOrEqual(1.073);
  const times = Array.from({ length: 720 }, (_, i) => (i + 1) / 120).filter((time) => time >= period / 2);
  const values = times.map(
    (time) => 0.02 * Math.exp(-0.1 * time) * Math.cos((2 * Math.PI * time) / period) + 0.001,
  );
  const measured = zeroCrossingPeriod(times, values);
  expect(measured).not.toBeNull();
  expect(Math.abs(measured! / period - 1)).toBeLessThan(0.01);
});

it('lays out a grid around the product tank with guard cells and a cell size from the particle budget', () => {
  const scene = productBaseScene(),
    layout = apicLayout(scene, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  const { dxMetres: dx, dims, lo, hi } = layout.value;
  expect(dx).toBeCloseTo(
    Math.cbrt((0.6 * 0.18 * 0.4 * PARTICLES_PER_CELL) / DEFAULT_TIER.targetParticles),
    12,
  );
  expect(lo).toEqual([GUARD_CELLS, GUARD_CELLS, GUARD_CELLS]);
  expect(hi[0] - lo[0]).toBeCloseTo(0.6 / dx, 9);
  expect(dims[1]).toBe(Math.ceil(0.4 / dx) + 2 * GUARD_CELLS);
  expect(toMetres(layout.value, toCells(layout.value, [0.1, 0.2, -0.05]))[1]).toBeCloseTo(0.2, 12);
  toCells(layout.value, PRODUCT_TANK.bounds.min as never).forEach((value, axis) =>
    expect(value).toBeCloseTo(lo[axis], 9),
  );
});

it('seeds about eight particles per fluid cell, deterministically, inside the fluid box', () => {
  const scene = productBaseScene(),
    layout = apicLayout(scene, { ...DEFAULT_TIER, targetParticles: 8192 });
  if (!layout.ok) throw new Error(layout.detail);
  const seed = seedParticles(scene, layout.value),
    count = seed.length / 3;
  expect(count / 8192).toBeGreaterThan(0.97);
  expect(count / 8192).toBeLessThan(1.03);
  expect(Array.from(seed)).toEqual(Array.from(seedParticles(scene, layout.value)));
  const [box] = fluidBoxes(scene);
  for (let i = 0; i < count; i++) {
    const metres = toMetres(layout.value, [seed[i * 3], seed[i * 3 + 1], seed[i * 3 + 2]]);
    for (let a = 0; a < 3; a++) {
      expect(metres[a]).toBeGreaterThanOrEqual(box.min[a]);
      expect(metres[a]).toBeLessThan(box.max[a]);
    }
  }
});

it('refuses budgets outside the limits and scenes without fluid', () => {
  expect(
    apicLayout(productBaseScene(), { ...DEFAULT_TIER, targetParticles: APIC_LIMITS.maxParticles + 1 }).ok,
  ).toBe(false);
  expect(apicLayout({ ...productBaseScene(), initialFluidRegions: [] }, DEFAULT_TIER)).toMatchObject({
    ok: false,
    code: 'invalid-input',
  });
});

it('builds the pressure multigrid hierarchy of the product tiers down to a 4-cell axis', () => {
  expect(multigridLevels([41, 29, 29])).toEqual([
    [41, 29, 29],
    [21, 15, 15],
    [11, 8, 8],
    [6, 4, 4],
  ]);
  expect(multigridLevels([61, 43, 43])).toEqual([
    [61, 43, 43],
    [31, 22, 22],
    [16, 11, 11],
    [8, 6, 6],
    [4, 3, 3],
  ]);
  expect(multigridLevels([4, 9, 9])).toEqual([[4, 9, 9]]);
  expect(DEFAULT_TIER).toMatchObject({
    transfer: 'tiled',
    pressureSolver: 'mgpcg',
    multigridCycles: 4,
    pcgTolerance: 1e-3,
    multigridCoarsening: 'fraction',
  });
});
