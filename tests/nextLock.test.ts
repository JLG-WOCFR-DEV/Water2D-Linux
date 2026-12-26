import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { sceneById } from '../src/next/content/scenes';
import { LOCK, LOCK_DX_METRES, LOCK_ID } from '../src/next/content/scenes/lockScene';
import { fixedDistance, fixedFluidVolume, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS, toCells } from '../src/next/liquid/apic/layout';
import { regionsMeet, valveStops } from '../src/next/liquid/apic/valve';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';

const scene = sceneById(LOCK_ID)!,
  valves = scene.world.valves!,
  layout = (() => {
    const result = apicLayout(scene, TIERS.default);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })(),
  boxes = (() => {
    const result = fixedGeometry(scene, layout);
    if (!result.ok) throw new Error(result.detail);
    return result.value;
  })(),
  gateOf = (i: number) => scene.colliders.findIndex((c) => c.id === valves[i].colliderId);

describe('L’écluse', () => {
  it('fills exact 7 mm cells at 65 k, every solid face 0.2 mm beyond a grid plane', () => {
    expect(layout.dxMetres).toBeCloseTo(LOCK_DX_METRES, 9);
    expect(fixedFluidVolume(scene, boxes, layout) / ((65_536 * LOCK_DX_METRES ** 3) / 8)).toBeCloseTo(1, 2);
    for (const collider of scene.colliders) {
      const { halfExtentMetres: half } = collider.shape as unknown as { halfExtentMetres: number[] };
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = collider.transform.position[a] + side * half[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / LOCK_DX_METRES) * LOCK_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9);
        }
    }
  });
  it('has two gates that never cut the same cells and stay inside the tank wide open', () => {
    expect(valves.map((v) => v.colliderId)).toEqual(['porte-amont', 'porte-aval']);
    const stops = valves.map((valve, i) => valveStops(valve, gateOf(i), boxes, layout));
    expect(regionsMeet(stops[0].region, stops[1].region)).toBe(false);
    expect(regionsMeet(stops[0].region, stops[0].region)).toBe(true);
    for (const valve of valves)
      expect(LOCK.topMetres + Math.max(...valve.openingsMetres)).toBeLessThan(scene.tank.bounds.max[1]);
    // Each one's stops leave the other where the scene has it, shut.
    for (const [i, { boxes: at }] of stops.entries())
      for (const stop of at) expect(stop[gateOf(1 - i)]).toEqual(boxes[gateOf(1 - i)]);
  });
  it('lets the duck under a gate wide open, and starts it clear of every wall', () => {
    const [duck] = scene.bodies,
      { radiusMetres: r } = duck.shape as unknown as { radiusMetres: number },
      widest = Math.max(...LOCK.openingsMetres);
    // The duck's top stands about 1.6 R over the water it floats on (journal/ecluse-2026-12.md).
    expect(widest - LOCK.lowerWaterMetres).toBeGreaterThan(1.6 * r);
    expect(LOCK.sillMetres + widest - LOCK.crestMetres - 0.02).toBeGreaterThan(1.6 * r);
    expect(fixedDistance(boxes, toCells(layout, duck.transform.position))).toBeGreaterThan(
      (1.8 * r) / layout.dxMetres + 0.001,
    );
  });
  it('gives back the water of a passage within a few seconds, through a drain clear of the walls', () => {
    const [pump] = scene.emitters!,
      chamber =
        (LOCK.lowerX[0] - LOCK.upperX[1]) *
        (LOCK.chamberZ[1] - LOCK.chamberZ[0]) *
        (LOCK.crestMetres + 0.02 - LOCK.lowerWaterMetres) *
        1000;
    expect(chamber / (pump.massKgPerSecond! / 0.9982)).toBeLessThan(6);
    const {
      bounds: { min, max },
    } = scene.drains![0];
    expect(min[0]).toBeGreaterThan(LOCK.lowerX[1] + LOCK_DX_METRES);
    expect(max[0]).toBeLessThan(scene.tank.bounds.max[0] - LOCK_DX_METRES);
  });
  it('is refused with the same gate twice, or three gates', () => {
    const ok = (list: readonly unknown[]) =>
      validateSceneDoc4({ ...scene, world: { ...scene.world, valves: list } }, params).ok;
    expect(ok(valves)).toBe(true);
    expect(ok([valves[0], valves[0]])).toBe(false);
    expect(ok([...valves, { ...valves[0], colliderId: 'deversoir' }])).toBe(false);
  });
});
