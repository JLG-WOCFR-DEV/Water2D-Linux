import { expect, it } from 'vitest';
import { LOBOVSKY, lobovskyScene } from '../src/next/content/scenes/flowScenes';
import { lobovskyBudget } from '../src/next/dev/lobovskyCheck';
import { APIC_LIMITS, DEFAULT_TIER, apicLayout } from '../src/next/liquid/apic/layout';
import { params } from '../src/next/params';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';

it('authors the Lobovsky H = 300 mm tank and column as a valid scene', () => {
  const scene = lobovskyScene(),
    result = validateSceneDoc4(scene, params);
  if (!result.ok) throw new Error(result.detail);
  expect(scene.tank.bounds).toEqual({ min: [0, 0, -0.075], max: [1.61, 0.6, 0.075] });
  expect(scene.initialFluidRegions).toHaveLength(1);
  expect(scene.initialFluidRegions![0].bounds).toEqual({ min: [0, 0, -0.075], max: [0.6, 0.3, 0.075] });
  // Fig. 3: gate to wall A = 1010 mm, reservoir B = 600 mm.
  expect(LOBOVSKY.lengthM - LOBOVSKY.reservoirM).toBeCloseTo(1.01, 12);
});

it('snaps the particle budget so that the impact wall lies on a grid plane', () => {
  for (const requested of [32_768, 65_536, 131_072, 262_144]) {
    const budget = lobovskyBudget(requested),
      layout = apicLayout(lobovskyScene(), { ...DEFAULT_TIER, targetParticles: budget });
    if (!layout.ok) throw new Error(layout.detail);
    expect(budget).toBeLessThanOrEqual(APIC_LIMITS.maxParticles);
    expect(Math.abs(budget / requested - 1)).toBeLessThan(0.1);
    expect(Math.abs(layout.value.hi[0] - Math.round(layout.value.hi[0]))).toBeLessThan(1e-3);
  }
});
