import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { balancedMoonGravity } from '../src/next/content/scenes/flowScenes';
import { applyView, EXPERIENCE_VIEWS } from '../src/next/play/views';
import { OrbitCamera } from '../src/next/render/core/math';
import {
  clampMoon,
  moonKeyStep,
  MOON_MIN_SEPARATION_METRES,
  MOON_WORLD_MARGIN_METRES,
  tidesOf,
} from '../src/next/ui/tides';
import type { Vec3 } from '../src/next/contracts/common';

describe('P17 tides: the moon under the finger', () => {
  const scene = sceneById('marees')!,
    tides = tidesOf(scene)!,
    world = scene.world.bounds;

  it('finds the moon and the planet of Marées, and nothing elsewhere', () => {
    expect(tides).toEqual({ moon: [0, 0.55, 0], planet: [0, 0.2, 0], planetId: 'attracteur-central' });
    expect(tidesOf(sceneById('satellite')!)).toBeNull();
    expect(tidesOf(sceneById('calme')!)).toBeNull();
  });

  it('keeps every position of the measured course as it is', () => {
    for (const point of [
      [0, 0.46, 0],
      [0, 0.4, 0],
      [0.12, 0.4, 0],
      [-0.12, 0.4, 0],
      [0, 0.52, 0],
      [0, 0.55, 0],
    ] as Vec3[])
      expect(clampMoon(point, tides.planet, world)).toEqual(point);
  });

  it('keeps the moon in the world and away from the planet', () => {
    const high = clampMoon([1, 5, -1], tides.planet, world);
    expect(high).toEqual([
      world.max[0] - MOON_WORLD_MARGIN_METRES,
      world.max[1] - MOON_WORLD_MARGIN_METRES,
      world.min[2] + MOON_WORLD_MARGIN_METRES,
    ]);
    for (const point of [
      [0, 0.2, 0],
      [0.05, 0.25, 0],
      [0.1, 0.1, 0.1],
      [0, -1, 0],
    ] as Vec3[]) {
      const moon = clampMoon(point, tides.planet, world);
      expect(Math.hypot(...moon.map((v, a) => v - tides.planet[a]))).toBeGreaterThanOrEqual(
        MOON_MIN_SEPARATION_METRES - 1e-12,
      );
      moon.forEach((v, a) => {
        expect(v).toBeGreaterThanOrEqual(world.min[a]);
        expect(v).toBeLessThanOrEqual(world.max[a]);
      });
    }
  });

  it('moves a centimetre per arrow key in the screen plane', () => {
    expect(moonKeyStep('ArrowUp', [1, 0, 0])).toEqual([0, 0.01, 0]);
    expect(moonKeyStep('ArrowRight', [0, 0.2, 2])).toEqual([0, 0, 0.01]);
    expect(moonKeyStep('ArrowLeft', [1, 0, 0])![0]).toBeCloseTo(-0.01);
    expect(moonKeyStep('a', [1, 0, 0])).toBeNull();
  });

  it('compensates the moon at its authored place with the scene gravity', () => {
    balancedMoonGravity(tides.moon).forEach((v, a) => expect(v).toBeCloseTo(scene.gravityMPerSecond2[a], 6));
  });
});

describe('P17 first views', () => {
  it('frames the eight T6 experiences, the pool and Faraday (A1, seen low), and leaves the others to the runtime', () => {
    expect(Object.keys(EXPERIENCE_VIEWS).sort()).toEqual([
      'aquarium-table', // E1b bench pilots
      'aquarium-table-etroit',
      'aquarium-table-moyen',
      'canal-essai', // Le canal d'essai
      'courant-densite',
      'crique', // La crique
      'cuve-ronde', // K4 bench pilot
      'debordement',
      'ecluse', // L'écluse
      'feuilles-the',
      'fontaine-vasques',
      'ile',
      'jets-torricelli',
      'marees',
      'mer-lumineuse', // K7
      'moulin', // Le moulin à eau
      'ondes-faraday',
      'piscine',
      'plage',
      'rupture-barrage',
      'siphon', // Le siphon
      'souffleur', // Le souffleur
      'vanne', // K8
      'vases-communicants',
      'verre-eau', // Le verre d'eau
    ]);
    const camera = new OrbitCamera(),
      before = { ...camera, target: camera.target };
    applyView(camera, undefined);
    expect(camera.yaw).toBe(before.yaw);
    applyView(camera, EXPERIENCE_VIEWS['feuilles-the']);
    expect(camera.pitch).toBeGreaterThan(1);
    expect(camera.target).toEqual([0, 0.05, 0]);
  });
});
