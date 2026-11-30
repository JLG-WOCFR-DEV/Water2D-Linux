import { describe, expect, it } from 'vitest';
import { splashVelocity } from '../src/splash';

describe('impulsion Splash', () => {
  it('soulève le liquide selon les conventions monde 2D et 3D', () => {
    expect(splashVelocity([0, 0], { center: [0, 0], radius: 100, strength: 400 })).toEqual([0, -400]);
    expect(splashVelocity([0, 0, 0], { center: [0, 0, 0], radius: 100, strength: 400 })).toEqual([0, 400, 0]);
  });
  it('localise une impulsion symétrique, nulle hors de sa portée', () => {
    const impulse = { center: [10, 20], radius: 100, strength: 400 };
    expect(splashVelocity([110, 20], impulse)).toEqual([0, 0]);
    const left = splashVelocity([-40, 20], impulse), right = splashVelocity([60, 20], impulse);
    expect(left[0]).toBeCloseTo(-right[0]);
    expect(left[1]).toBe(right[1]);
    expect(right[1]).toBe(-225);
    expect(right[0]).toBeCloseTo(39.375);
  });
  it('borne la vitesse injectée et refuse les entrées non finies', () => {
    expect(splashVelocity([0, 0], { center: [0, 0], radius: 100, strength: 1e9 })).toEqual([0, -900]);
    expect(splashVelocity([0, 0], { center: [0, 0], radius: 0, strength: 400 })).toEqual([0, 0]);
    expect(splashVelocity([0, 0], { center: [0, 0], radius: 100, strength: NaN })).toEqual([0, 0]);
  });
});

it('projette une couronne de liquide dans le sens de l’impact', () => {
  const impulse = {center: [0, 0, 0], radius: 80, strength: 800, axis: [0, 0, 1]};
  const core = splashVelocity([0, 0, 0], impulse);
  const rim = splashVelocity([32, 0, 0], impulse);
  expect(rim[0]).toBeGreaterThan(0);
  expect(rim[2]).toBeGreaterThan(core[2]);
  expect(splashVelocity([80, 0, 0], impulse)).toEqual([0, 0, 0]);
});
