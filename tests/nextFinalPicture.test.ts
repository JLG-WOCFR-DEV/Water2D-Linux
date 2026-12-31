import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json';
import { sceneById } from '../src/next/content/scenes';
import { closestCover, EVERYTHING, USES, usesMask } from '../src/next/render/core/finalPicture';
import { waterShader } from '../src/next/render/core/water';
import { openingUses, opensWithOil } from '../src/next/liquid/openingPicture';
import { laserLightSpec } from '../src/next/liquid/api';
import { openingLight } from '../src/next/ui/LightMenu';

const scene = (id: string) => sceneById(id)!;
const uses = (id: string) => openingUses(scene(id), openingLight(scene(id)));

describe('the final picture is compiled for what a scene uses', () => {
  it('gives each use a bit of its own, and the shader the same ones', () => {
    expect(Object.values<number>(USES).reduce((a, b) => a | b)).toBe(EVERYTHING);
    expect(new Set(Object.values(USES)).size).toBe(Object.keys(USES).length);
    expect(waterShader('box')).toContain(`const USES = ${EVERYTHING}u;`);
    expect(waterShader('box', false, 5)).toContain('const USES = 5u;');
    expect(usesMask({ bodies: 2, jets: true, lights: 0, views: null })).toBe(USES.bodies | USES.jets);
  });
  it('draws with the narrowest program that leaves nothing out', () => {
    expect(closestCover([EVERYTHING, 3, 1], 1)).toBe(1);
    expect(closestCover([EVERYTHING, 3], 1)).toBe(3);
    expect(closestCover([3, 1], 4)).toBeNull();
  });
  it('compiles the laser only for a scene that has it lit', () => {
    const calme = scene('calme');
    expect(openingUses(calme, openingLight(calme), { anything: true }) & USES.laser).toBe(0);
    expect(openingUses(calme, laserLightSpec(openingLight(calme), { min: [-0.2, 0, -0.1], max: [0.2, 0.2, 0.1] }))).toBe(USES.lights | USES.laser);
  });
  it('foresees what each experience opens with', () => {
    expect(uses('calme')).toBe(0);
    expect(uses('crique') & USES.boxes).toBeTruthy(); // the wave maker
    expect(uses('piscine-nuit') & USES.lights).toBeTruthy();
    expect(uses('fontaine-colladon') & USES.jets).toBeTruthy();
    expect(uses('encre') & USES.liquids || uses('courant-densite') & USES.liquids).toBeTruthy();
    expect(opensWithOil(scene('vinaigrette'))).toBe(true);
    expect(opensWithOil(scene('calme'))).toBe(false);
    for (const { id } of experiences.experiences) {
      const { bodies, world } = scene(id);
      expect(Boolean(uses(id) & USES.bodies), id).toBe(bodies.length > 0);
      expect(Boolean(uses(id) & USES.open), id).toBe(world.surface === 'desk');
    }
  });
});
