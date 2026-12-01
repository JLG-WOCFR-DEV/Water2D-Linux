import { expect, it } from 'vitest';
import {
  MATERIALS,
  MATERIAL_IDS,
  PourClock,
  crossedRim,
  emittedParticles,
  materialCode,
  particleCapacity,
  particleLitres,
  seedMaterialCodes,
  viscosityRelaxation,
} from '../src/next/liquid/apic/materials';
import { apicLayout, DEFAULT_TIER, seedParticles } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { sceneById } from '../src/next/content/scenes';
import experiences from '../src/next/content/experiences.json';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { seedMatter } from '../src/next/liquid/apic/matter';

it('keeps stable material codes and the sourced SI properties', () => {
  expect(MATERIAL_IDS.map(materialCode)).toEqual([1, 2, 3, 4]);
  expect(materialCode('unknown')).toBe(0);
  expect(MATERIALS.map((m) => m.density)).toEqual([998.2, 1024.9, 1496, 920]);
  expect(MATERIALS[2].viscosity / MATERIALS[2].density).toBeCloseTo(0.0052473262, 10);
});
it('initialises only the seeded material slots and leaves the reservoir inactive', () => {
  const scene = productBaseScene(),
    layout = apicLayout(scene, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  const seed = seedParticles(scene, layout.value),
    count = seed.length / 3,
    capacity = particleCapacity(count, 65536);
  const codes = seedMaterialCodes(scene, layout.value, seed, capacity);
  expect(codes.slice(0, count).every((c) => c === 1)).toBe(true);
  expect(codes.slice(count).every((c) => c === 0)).toBe(true);
  expect(capacity - count).toBe(32768);
});
it('quantises throughput from integer ticks, independent of batching, pause and snapshot replay', () => {
  const dx = 0.0174,
    tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
  const request = { materialId: 'miel', positionMetres: [0, 0.32, 0] as const, rateLitresPerSecond: 0.1 };
  const a = new PourClock(100000, dx, 200),
    b = new PourClock(100000, dx, 200);
  expect(a.start(request, 120, tank).ok).toBe(true);
  b.start(request, 120, tank);
  let emitted = 0;
  for (let tick = 120; tick < 1320; tick++) emitted += a.next(tick)!.count;
  b.next(1319);
  expect(a.save()).toEqual(b.save());
  expect(emitted * particleLitres(dx)).toBeLessThanOrEqual(1);
  expect(1 - emitted * particleLitres(dx)).toBeLessThan(particleLitres(dx));
  expect(emitted).toBe(emittedParticles(0.1, 1200, dx));
  const saved = a.save();
  a.next(1600);
  a.restore(saved);
  expect(a.save()).toEqual(saved);
});
it('refuses invalid taps and caps emission at the allocated reservoir without reusing lost particles', () => {
  const clock = new PourClock(104, 0.01, 100),
    tank = { min: [-1, 0, -1], max: [1, 1, 1] } as const;
  const tap = {
    materialId: 'huile-tournesol',
    positionMetres: [0, 0.5, 0] as const,
    rateLitresPerSecond: 0.5,
  };
  expect(clock.start({ ...tap, rateLitresPerSecond: 0.501 }, 0, tank)).toMatchObject({
    code: 'invalid-input',
  });
  expect(clock.start({ ...tap, positionMetres: [0, 2, 0] }, 0, tank)).toMatchObject({
    code: 'invalid-input',
  });
  const started = clock.start(tap, 0, tank);
  if (!started.ok) throw new Error(started.detail);
  for (let i = 0; i < 3; i++) expect(clock.start(tap, 0, tank).ok).toBe(true);
  expect(clock.start(tap, 0, tank)).toMatchObject({ code: 'busy' });
  expect(clock.next(0)?.count).toBe(4);
  expect(clock.highWater).toBe(104);
  expect(clock.emitter).toBeNull();
  expect(clock.start(tap, 1, tank)).toMatchObject({ code: 'budget' });
});
it('counts an open-rim exit once, per material and exact particle volume, with a strict margin', () => {
  const codes = [1, 4, 3, 2, 0],
    y = [0.4011, 0.401, 0.5, 0.2, 1],
    counts = [0, 0, 0, 0];
  for (let repeat = 0; repeat < 2; repeat++)
    codes.forEach((c, i) => {
      if (c && crossedRim(y[i], 0.4, 0.001)) {
        counts[c - 1]++;
        codes[i] = 0;
      }
    });
  expect(counts).toEqual([1, 0, 1, 0]);
  expect(counts.reduce((a, b) => a + b, 0) * particleLitres(0.02)).toBeCloseTo(0.002);
});
it('routes all four experiments to validated authored scenes and keeps overflow opt-in and open', () => {
  for (const id of ['miel', 'vinaigrette', 'tour-densite', 'eureka']) {
    const scene = sceneById(id)!;
    expect(scene.id).toBe(id);
    expect(experiences.experiences.find((e) => e.id === id)?.scene).toBe(id);
    expect(validateSceneDoc4(scene, params).ok).toBe(true);
  }
  const eureka = sceneById('eureka')!;
  expect(eureka.world.overflow).toBe(true);
  expect(eureka.world.tankTopBoundary).toBe('open');
  expect(eureka.bodies).toEqual([]);
  expect(
    validateSceneDoc4({ ...eureka, world: { ...eureka.world, tankTopBoundary: 'closed' } }, params).ok,
  ).toBe(false);
  const layout = apicLayout(eureka, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  const seed = seedParticles(eureka, layout.value);
  expect(seed.length / 3).toBe(65536);
  expect((seed.length / 3) * particleLitres(layout.value.dxMetres)).toBeCloseTo(0.421875, 12);
});
it('keeps honey and oil as material identities without encoding either as salt', () => {
  const base = sceneById('miel')!;
  for (const fluidMaterialId of ['miel', 'huile-tournesol', 'eau-salee']) {
    const scene = {
      ...base,
      emitters: [],
      initialFluidRegions: [{ ...base.initialFluidRegions![0], fluidMaterialId }],
    };
    const layout = apicLayout(scene, DEFAULT_TIER);
    if (!layout.ok) throw new Error(layout.detail);
    const seed = seedParticles(scene, layout.value),
      records = new Float32Array((seed.length / 3) * 20);
    seedMatter(scene, layout.value, seed, records);
    expect(
      Array.from({ length: seed.length / 3 }, (_, i) => records[i * 20 + 19]).every(
        (s) => s === (fluidMaterialId === 'eau-salee' ? 1 : 0),
      ),
    ).toBe(true);
  }
});
it('requires an implicit honey solve at high resolution and records the actual explicit stability numbers', () => {
  const nu = MATERIALS[2].viscosity / MATERIALS[2].density,
    volume = 0.6 * 0.4 * 0.18;
  const alpha = (n: number) => nu / 120 / Math.cbrt((volume * 8) / n) ** 2;
  expect(alpha(65536)).toBeCloseTo(0.14433144, 7);
  expect(alpha(262144)).toBeGreaterThan(1 / 6);
});
it('damps the shortest 3D strain mode when plain implicit Jacobi would amplify it', () => {
  for (const alpha of [0.0721657206, 0.181846221, 1.58, 100]) {
    const relaxation = viscosityRelaxation(alpha),
      diagonal = 1 + 8 * alpha;
    const shortestEigenvalue = (1 + 24 * alpha) / diagonal,
      constantEigenvalue = 1 / diagonal;
    expect(Math.abs(1 - relaxation * shortestEigenvalue)).toBeLessThan(1);
    expect(Math.abs(1 - relaxation * constantEigenvalue)).toBeLessThan(1);
  }
  const high = 0.181846221;
  expect(Math.abs(1 - (1 + 24 * high) / (1 + 8 * high))).toBeGreaterThan(1);
});
