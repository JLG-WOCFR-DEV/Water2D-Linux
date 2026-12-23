import { describe, expect, it } from 'vitest';
import { SHOWN_GLASS_METRES, shownAcross, shownBoxes } from '../src/next/liquid/shownGlass';
import debordement from '../src/next/content/scenes/debordement.json';
import type { SceneDoc4 } from '../src/next/scene-v2/types';
import { aquariumNightLightSpec, litWaterBounds, openingLight, presetOf } from '../src/next/ui/LightMenu';
import { checkLight } from '../src/next/liquid/api';

const scene = debordement as unknown as SceneDoc4;
describe('the aquarium glass as drawn', () => {
  const { boxes, map } = shownBoxes(scene);
  it('is a real pane, its inner face where the water is', () => {
    expect(map).not.toBeNull();
    const panes = boxes.filter((box) => box.glass);
    expect(panes).toHaveLength(4);
    for (const pane of panes) {
      const axis = pane.halfExtentMetres[0] < pane.halfExtentMetres[2] ? 0 : 2,
        real = scene.colliders.find((collider) => collider.id === pane.id)!,
        shape = real.shape as { halfExtentMetres: readonly number[] };
      expect(2 * pane.halfExtentMetres[axis]).toBeCloseTo(SHOWN_GLASS_METRES, 9);
      expect(Math.abs(pane.centreMetres[axis]) - pane.halfExtentMetres[axis]).toBeCloseTo(
        Math.abs(real.transform.position[axis]) - shape.halfExtentMetres[axis],
        9,
      );
      expect(pane.halfExtentMetres[1]).toBe(shape.halfExtentMetres[1]);
    }
  });
  it('leaves the tray where it is', () => {
    for (const box of boxes.filter((item) => !item.glass))
      expect(box.centreMetres).toEqual(
        scene.colliders.find((collider) => collider.id === box.id)!.transform.position as never,
      );
  });
  it('maps the drawn space onto the solver and back, in order, faces on faces', () => {
    const { wallMetres: wall, shownMetres: thin, inner, outer } = map!;
    for (const axis of [0, 1] as const) {
      let last = -Infinity;
      for (let p = -0.25; p <= 0.25; p += 0.0005) {
        const solver = shownAcross(p, axis, map, true);
        expect(solver).toBeGreaterThan(last);
        expect(shownAcross(solver, axis, map)).toBeCloseTo(p, 9);
        last = solver;
      }
      expect(shownAcross(inner[axis] + thin, axis, map, true)).toBeCloseTo(inner[axis] + wall, 9);
      expect(shownAcross(outer[axis], axis, map, true)).toBe(outer[axis]);
    }
  });
  it('changes nothing without an aquarium', () => {
    const bare = { ...scene, world: { ...scene.world, glassColliderIds: [] } } as unknown as SceneDoc4;
    expect(shownBoxes(bare).map).toBeNull();
  });
});

describe('the light of a desk aquarium', () => {
  it('opens in the low sun', () => {
    const light = openingLight(scene);
    expect(presetOf(light.sun, light.ambiance)).toBe('lowsun');
    expect(checkLight(light).ok).toBe(true);
  });
  it('hangs its neons inside the glass, thin as straws', () => {
    const water = litWaterBounds(scene),
      light = aquariumNightLightSpec(water);
    expect(checkLight(light).ok).toBe(true);
    expect(water.max[0]).toBeCloseTo(0.1078, 6);
    expect(water.max[2]).toBeCloseTo(0.0718, 6);
    for (const lamp of light.waterLights!) {
      expect(lamp.radiusMetres).toBeLessThanOrEqual(0.003);
      for (const end of [-1, 1])
        lamp.positionMetres.forEach((v, i) => {
          const at = v + end * lamp.axisMetres![i] * lamp.sizeMetres!;
          expect(at).toBeGreaterThan(water.min[i]);
          expect(at).toBeLessThan(water.max[i]);
        });
    }
  });
  it('refuses a tube too thick or too thin to be one', () => {
    const light = aquariumNightLightSpec(litWaterBounds(scene)),
      withRadius = (radiusMetres: number) => ({
        ...light,
        waterLights: [{ ...light.waterLights![0], radiusMetres }],
      });
    for (const bad of [0, 0.5, NaN]) expect(checkLight(withRadius(bad)).ok).toBe(false);
  });
});
