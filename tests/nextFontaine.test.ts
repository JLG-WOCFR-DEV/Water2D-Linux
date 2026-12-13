import { describe, expect, it } from 'vitest';
import { PourClock, PUMP_MAX_RATE_LPS, pumpTickLimit, emittedParticles } from '../src/next/liquid/apic/materials';
import { fixedBoxes, MAX_FIXED_BOXES } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { fontaineScene } from '../src/next/content/scenes/fontaineScene';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';

const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
const tap = { materialId: 'eau', positionMetres: [0, 0.3, 0] as const, rateLitresPerSecond: 0.05 };

describe('Fontaine: recirculating emitters', () => {
  it('ask the drains for ranks instead of slots, and never touch the reservoir', () => {
    const dx = 0.01,
      clock = new PourClock(105, dx, 100, true);
    const a = clock.start(tap, 0, tank),
      b = clock.start({ ...tap, rateLitresPerSecond: 0.1 }, 0, tank);
    if (!a.ok || !b.ok) throw new Error('Fixture failed');
    let totalA = 0,
      totalB = 0;
    for (let tick = 0; tick < 1200; tick++) {
      const [first, second] = clock.nextAll(tick);
      expect(first.first).toBe(0);
      expect(second.first).toBe(first.count); // ranks of one tick, in start order
      totalA += first.count;
      totalB += second.count;
    }
    expect(totalA).toBe(emittedParticles(0.05, 1200, dx));
    expect(totalB).toBe(emittedParticles(0.1, 1200, dx));
    expect(clock.highWater).toBe(100);
    expect(clock.emitters).toHaveLength(2); // ten seconds past a 5-slot reservoir
    const saved = clock.save();
    clock.nextAll(1200);
    clock.restore(saved);
    expect(clock.save()).toEqual(saved);
  });

  it('start even with a full reservoir, scale the tick cap to litres/s, and never exceed capacity', () => {
    const tiny = new PourClock(100, 0.001, 100, true);
    expect(tiny.start({ ...tap, rateLitresPerSecond: 0.5 }, 0, tank).ok).toBe(true);
    const tinyCount = tiny.nextAll(0)[0].count;
    expect(tinyCount).toBe(pumpTickLimit(0.001, 1 / 120, 100));
    expect(tinyCount).toBe(100);
    // High & Ultra Torricelli at 1/60 s ask ~1233 and ~2465 particles per tick for 0.4991 L/s: never starved at 256.
    const high = new PourClock(262_144, 0.00378, 262_144, true, 1 / 60);
    expect(high.start({ ...tap, rateLitresPerSecond: 0.4991 }, 0, tank).ok).toBe(true);
    const highTick = high.nextAll(0)[0].count;
    expect(highTick).toBeGreaterThan(1200);
    expect(highTick).toBeLessThanOrEqual(pumpTickLimit(0.00378, 1 / 60, 262_144));
    // Jumping multiple ticks still caps one tick at PUMP_MAX_RATE_LPS.
    expect(high.nextAll(10)[0].count).toBe(pumpTickLimit(0.00378, 1 / 60, 262_144));
    expect(PUMP_MAX_RATE_LPS).toBe(0.5);
    expect(new PourClock(100, 0.01, 100).start(tap, 0, tank)).toMatchObject({ code: 'budget' }); // without drains: as before
  });
});

describe('Fontaine à vasques', () => {
  it('is a playable experience of the flows group, kept at the normal quality', () => {
    expect(sceneById('fontaine-vasques')?.colliders).toHaveLength(fontaineScene.colliders.length); // validated and registered
    const experience = loadExperiences().find((item) => item.id === 'fontaine-vasques');
    expect(experience?.tranche).toBe('T6');
    expect(experience?.scene).toBe('fontaine-vasques');
    expect(minimumTierFor('fontaine-vasques')).toBe('default');
  });

  it('has eight fixed boxes, each at least two cells thick at 65 k, one spout and one drain inside the pool', () => {
    expect(fontaineScene.colliders).toHaveLength(MAX_FIXED_BOXES);
    const layout = apicLayout(fontaineScene, TIERS.default);
    if (!layout.ok) throw new Error(layout.detail);
    expect(fixedBoxes(fontaineScene.colliders, layout.value).ok).toBe(true);
    expect(fixedBoxes([...fontaineScene.colliders, fontaineScene.colliders[0]], layout.value).ok).toBe(false);
    const [drain] = fontaineScene.drains,
      pool = fontaineScene.initialFluidRegions![0].bounds,
      bounds = fontaineScene.tank.bounds;
    expect(fontaineScene.drains).toHaveLength(1);
    expect(fontaineScene.emitters).toHaveLength(1);
    expect(drain.bounds.max[1]).toBeLessThan(pool.max[1]); // under the resting pool surface
    for (let a = 0; a < 3; a++) {
      expect(drain.bounds.min[a]).toBeGreaterThanOrEqual(bounds.min[a]);
      expect(drain.bounds.max[a]).toBeLessThanOrEqual(bounds.max[a]);
    }
    expect(fontaineScene.world.tankTopBoundary).toBe('closed'); // no water leaves: the pump keeps what there is
  });

  it('keeps its water clear of the boxes at the start', () => {
    for (const region of fontaineScene.initialFluidRegions!)
      for (const collider of fontaineScene.colliders) {
        if (collider.shape.kind !== 'box') continue;
        const { position } = collider.transform,
          half = collider.shape.halfExtentMetres;
        const overlap = [0, 1, 2].every(
          (a) =>
            region.bounds.min[a] < position[a] + half[a] - 1e-9 &&
            region.bounds.max[a] > position[a] - half[a] + 1e-9,
        );
        expect(overlap, `${region.id} / ${collider.id}`).toBe(false);
      }
  });
});

describe('B6: the two older fountains recirculate', () => {
  it('gives Colladon and the crossed fountains drains under their resting water, inside the tank, within the solver limit', async () => {
    const { MAX_DRAINS } = await import('../src/next/liquid/apic/MaterialSystem');
    for (const id of ['fontaine-colladon', 'fontaines-croisees']) {
      const scene = sceneById(id)!,
        level = scene.initialFluidRegions![0].bounds.max[1],
        bounds = scene.tank.bounds;
      const drains = scene.drains.filter((drain) => drain.enabled);
      expect(drains.length, id).toBeGreaterThan(0);
      expect(drains.length, id).toBeLessThanOrEqual(MAX_DRAINS);
      for (const drain of drains) {
        expect(drain.bounds.max[1], `${id} ${drain.id}`).toBeLessThanOrEqual(level);
        for (let a = 0; a < 3; a++) {
          expect(drain.bounds.min[a]).toBeGreaterThanOrEqual(bounds.min[a]);
          expect(drain.bounds.max[a]).toBeLessThanOrEqual(bounds.max[a]);
          expect(drain.bounds.max[a]).toBeGreaterThan(drain.bounds.min[a]);
        }
      }
      expect(scene.emitters.filter((emitter) => emitter.enabled).length, id).toBe(
        id === 'fontaines-croisees' ? 4 : 1,
      );
    }
  });
  it('lays their tanks on the 65 k grid, keeps the drains off the walls and the nozzles more than a cell from theirs', () => {
    for (const id of ['fontaine-colladon', 'fontaines-croisees']) {
      const scene = sceneById(id)!,
        layout = apicLayout(scene, TIERS.default),
        bounds = scene.tank.bounds;
      if (!layout.ok) throw new Error(layout.detail);
      const dx = layout.value.dxMetres;
      for (const a of [0, 2]) {
        // The far wall lies 0.02 cell short of a grid plane: no thin last cell to trap particles under a steady current.
        const cells = (bounds.max[a] - bounds.min[a]) / dx;
        expect(Math.ceil(cells) - cells, `${id} axis ${a}`).toBeCloseTo(0.02, 3);
        for (const drain of scene.drains) {
          expect(drain.bounds.min[a] - bounds.min[a], `${id} ${drain.id}`).toBeGreaterThan(2 * dx);
          expect(bounds.max[a] - drain.bounds.max[a], `${id} ${drain.id}`).toBeGreaterThan(2 * dx);
        }
        // Under one cell, the wall face (zero velocity) weighs on what the leaving particles read back: the jet slows.
        for (const emitter of scene.emitters) {
          const centre = (emitter.bounds.min[a] + emitter.bounds.max[a]) / 2;
          expect(
            Math.min(centre - bounds.min[a], bounds.max[a] - centre),
            `${id} ${emitter.id}`,
          ).toBeGreaterThan(1.1 * dx);
        }
      }
    }
  });
});
