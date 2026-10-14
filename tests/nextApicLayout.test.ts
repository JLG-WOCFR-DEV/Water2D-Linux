import { expect, it } from 'vitest';
import { productBaseScene, PRODUCT_TANK } from '../src/next/liquid/productTank';
import { APIC_LIMITS, DEFAULT_TIER, GUARD_CELLS, PARTICLES_PER_CELL, apicLayout, fluidBoxes, seedParticles, toCells, toMetres } from '../src/next/liquid/apic/layout';

it('lays out a grid around the product tank with guard cells and a cell size from the particle budget', () => {
  const scene = productBaseScene(), layout = apicLayout(scene, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  const { dxMetres: dx, dims, lo, hi } = layout.value;
  expect(dx).toBeCloseTo(Math.cbrt(0.6 * 0.18 * 0.4 * PARTICLES_PER_CELL / DEFAULT_TIER.targetParticles), 12);
  expect(lo).toEqual([GUARD_CELLS, GUARD_CELLS, GUARD_CELLS]);
  expect(hi[0] - lo[0]).toBeCloseTo(0.6 / dx, 9);
  expect(dims[1]).toBe(Math.ceil(0.4 / dx) + 2 * GUARD_CELLS);
  expect(toMetres(layout.value, toCells(layout.value, [0.1, 0.2, -0.05]))[1]).toBeCloseTo(0.2, 12);
  toCells(layout.value, PRODUCT_TANK.bounds.min as never).forEach((value, axis) => expect(value).toBeCloseTo(lo[axis], 9));
});

it('seeds about eight particles per fluid cell, deterministically, inside the fluid box', () => {
  const scene = productBaseScene(), layout = apicLayout(scene, { ...DEFAULT_TIER, targetParticles: 8192 });
  if (!layout.ok) throw new Error(layout.detail);
  const seed = seedParticles(scene, layout.value), count = seed.length / 3;
  expect(count / 8192).toBeGreaterThan(0.97);
  expect(count / 8192).toBeLessThan(1.03);
  expect(Array.from(seed)).toEqual(Array.from(seedParticles(scene, layout.value)));
  const [box] = fluidBoxes(scene);
  for (let i = 0; i < count; i++) {
    const metres = toMetres(layout.value, [seed[i * 3], seed[i * 3 + 1], seed[i * 3 + 2]]);
    for (let a = 0; a < 3; a++) { expect(metres[a]).toBeGreaterThanOrEqual(box.min[a]); expect(metres[a]).toBeLessThan(box.max[a]); }
  }
});

it('refuses budgets outside the limits and scenes without fluid', () => {
  expect(apicLayout(productBaseScene(), { ...DEFAULT_TIER, targetParticles: APIC_LIMITS.maxParticles + 1 }).ok).toBe(false);
  expect(apicLayout({ ...productBaseScene(), initialFluidRegions: [] }, DEFAULT_TIER)).toMatchObject({ ok: false, code: 'invalid-input' });
});
