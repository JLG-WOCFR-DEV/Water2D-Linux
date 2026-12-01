import { expect, it } from 'vitest';
import {
  balancedMoonGravity,
  softenedTidalReference,
  tidesScene,
} from '../src/next/content/scenes/flowScenes';
import { referenceGravityFieldAcceleration } from '../src/next/scene-v2/gravity';
import type { Vec3 } from '../src/next/contracts/common';

it('derives the tidal eigenvalues independently by differentiating the existing S6 acceleration', () => {
  const [central, moon] = tidesScene.gravityFields,
    reference = softenedTidalReference(0.1),
    epsilon = 1e-6;
  for (let axis = 0; axis < 3; axis++) {
    const plus = central.centerMetres.map((v, a) => v + (a === axis ? epsilon : 0)) as unknown as Vec3;
    const minus = central.centerMetres.map((v, a) => v - (a === axis ? epsilon : 0)) as unknown as Vec3;
    const a = referenceGravityFieldAcceleration(moon, tidesScene, plus, 'fluid');
    const b = referenceGravityFieldAcceleration(moon, tidesScene, minus, 'fluid');
    for (let component = 0; component < 3; component++)
      expect((a[component] - b[component]) / (2 * epsilon)).toBeCloseTo(
        component !== axis ? 0 : axis === 1 ? reference.parallelPerSecond2 : reference.transversePerSecond2,
        7,
      );
  }
  expect(reference.parallelPerSecond2).toBeGreaterThan(0);
  expect(reference.transversePerSecond2).toBeLessThan(0);
  expect(reference.ellipticity).toBeGreaterThan(0);
});
it('balances the lunar uniform acceleration after moving it, without moving the planet or editing the scene', () => {
  const before = structuredClone(tidesScene),
    position: Vec3 = [0.1, 0.5, 0];
  const gravity = balancedMoonGravity(position),
    [central, moon] = tidesScene.gravityFields;
  const a = referenceGravityFieldAcceleration(
    { ...moon, centerMetres: position },
    tidesScene,
    central.centerMetres,
    'fluid',
  );
  expect(a.map((v, i) => v + gravity[i])).toEqual([0, 0, 0]);
  expect(tidesScene).toEqual(before);
  balancedMoonGravity(moon.centerMetres).forEach((v, i) =>
    expect(v).toBeCloseTo(tidesScene.gravityMPerSecond2[i], 14),
  );
});
it('refuses applying the outer-core tidal expansion outside its derived domain', () => {
  for (const radius of [0, 0.01, 0.3, 0.35, NaN, Infinity])
    expect(() => softenedTidalReference(radius)).toThrow();
});
