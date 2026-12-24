import { describe, expect, it } from 'vitest';
import { BENCH_SCENES, sceneById, T6_SCENES } from '../src/next/content/scenes';
import { debordementScene } from '../src/next/content/scenes/debordementScene';
import {
  AQUARIUM_TABLE_IDS,
  AQUARIUM_TABLE_PEBBLE,
  AQUARIUM_TABLE_TRIALS,
  aquariumTableScene,
} from '../src/next/content/scenes/aquariumTableScene';
import { HELD_AT_START } from '../src/next/play/held';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { experienceById, loadExperiences, routeOf } from '../src/next/play/model';

const DX = 0.0072;
const onGrid = (metres: number) => Math.abs(metres / DX - Math.round(metres / DX)) < 1e-6;

describe('E1b bench pilot: the aquarium on the table', () => {
  it('keeps the aquarium, its water and its cell, drops the tap and adds 7.2 cm of air', () => {
    const large = aquariumTableScene('large');
    expect(large.emitters).toEqual([]);
    expect(large.initialFluidRegions).toEqual(debordementScene.initialFluidRegions);
    expect(large.tank.bounds.max[1]).toBeCloseTo(0.288, 9);
    // The widest tray is `debordement`'s: same footprint, same eight boxes.
    expect(large.tank.bounds.min[0]).toBeCloseTo(debordementScene.tank.bounds.min[0], 9);
    expect(large.tank.bounds.max[2]).toBeCloseTo(debordementScene.tank.bounds.max[2], 9);
    large.colliders.forEach((collider, i) => {
      const original = debordementScene.colliders[i];
      expect(collider.id).toBe(original.id);
      collider.transform.position.forEach((v, k) => expect(v).toBeCloseTo(original.transform.position[k], 9));
      if (collider.shape.kind === 'box' && original.shape.kind === 'box')
        collider.shape.halfExtentMetres.forEach((v, k) =>
          expect(v).toBeCloseTo((original.shape as typeof collider.shape).halfExtentMetres[k], 9),
        );
    });
    for (const band of ['large', 'moyen', 'etroit'] as const) {
      const scene = aquariumTableScene(band);
      const layout = apicLayout(scene, DEFAULT_TIER);
      expect(layout.ok && layout.value.dxMetres).toBeCloseTo(DX, 9);
      for (const value of [...scene.tank.bounds.min, ...scene.tank.bounds.max])
        expect(onGrid(value)).toBe(true);
      // Tray rims: their inner faces 0.2 mm inside a grid plane, towards the open side.
      const rim = scene.colliders.find((c) => c.id === 'plateau-droit')!;
      const inner =
        rim.transform.position[0] - (rim.shape.kind === 'box' ? rim.shape.halfExtentMetres[0] : 0);
      expect(onGrid(inner + 0.0002)).toBe(true); // the right rim: its face lies on the centre side
      expect(scene.colliders).toHaveLength(8);
    }
    expect(aquariumTableScene('etroit').tank.bounds.max[0]).toBeCloseTo((17 + 3 + 2) * DX, 9);
  });

  it('holds its granite pebble 10 cm above the water, clear of the glass, until a release', () => {
    for (const id of Object.values(AQUARIUM_TABLE_IDS)) {
      const scene = sceneById(id)!;
      expect(HELD_AT_START[id]).toEqual([AQUARIUM_TABLE_PEBBLE.id]);
      expect(scene.bodies).toHaveLength(1);
      const [pebble] = scene.bodies;
      expect(pebble.id).toBe(AQUARIUM_TABLE_PEBBLE.id);
      expect(pebble.pbrMaterialId).toBe('granite');
      expect(scene.pbrMaterials.some((material) => material.id === 'granite')).toBe(true);
      const r = pebble.shape.kind === 'sphere' ? pebble.shape.radiusMetres : 0;
      expect(pebble.massKg).toBeCloseTo(2700 * (4 / 3) * Math.PI * r ** 3, 9);
      const [, y] = pebble.transform.position;
      const water = scene.initialFluidRegions![0].bounds.max[1];
      // The baked pebble reaches 1.6 radii from its centre: above the water and the rim, under the domain's top.
      expect(y - 1.6 * r - water).toBeGreaterThan(0.04);
      expect(y + 1.6 * r).toBeLessThan(scene.tank.bounds.max[1]);
    }
  });

  it('shows the wide tray in the catalogue, and opens the two trials by their route in a dev build', () => {
    expect(sceneById(AQUARIUM_TABLE_IDS.large)).toBe(T6_SCENES['aquarium-table']);
    expect(loadExperiences().some((item) => item.id === AQUARIUM_TABLE_IDS.large)).toBe(true);
    expect(AQUARIUM_TABLE_TRIALS).toHaveLength(2);
    for (const [, id] of AQUARIUM_TABLE_TRIALS) {
      expect(sceneById(id)).toBe(BENCH_SCENES[id]);
      expect(loadExperiences().some((item) => item.id === id)).toBe(false);
      expect(experienceById(id)?.scene).toBe(id);
      expect(routeOf(`#/play/${id}`)).toEqual({ kind: 'experience', id });
    }
  });
});
