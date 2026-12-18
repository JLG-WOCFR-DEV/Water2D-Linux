import { describe, expect, it } from 'vitest';
import { BENCH_SCENES, sceneById } from '../src/next/content/scenes';
import { debordementScene } from '../src/next/content/scenes/debordementScene';
import { AQUARIUM_TABLE_IDS, aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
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

  it('opens by its route in a dev build, out of the catalogue', () => {
    for (const id of Object.values(AQUARIUM_TABLE_IDS)) {
      expect(sceneById(id)).toBe(BENCH_SCENES[id]);
      expect(loadExperiences().some((item) => item.id === id)).toBe(false);
      expect(experienceById(id)?.scene).toBe(id);
      expect(routeOf(`#/play/${id}`)).toEqual({ kind: 'experience', id });
    }
  });
});
