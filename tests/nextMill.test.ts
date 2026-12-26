import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { MILL, MILL_DX_METRES, MILL_ID } from '../src/next/content/scenes/millScene';
import { checkPour } from '../src/next/liquid/api';
import { fixedDistance, fixedFluidVolume, fixedGeometry } from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS, toCells } from '../src/next/liquid/apic/layout';
import { stepsLong, tierForScene } from '../src/next/liquid/apic/openStep';
import { valveStops } from '../src/next/liquid/apic/valve';
import { experienceState, loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';
import { BODY_VISUAL, visualForMaterial } from '../src/next/render/core/bodies/visuals';

const scene = sceneById(MILL_ID)!,
  valve = scene.world.valves![0];

const built = (tier: (typeof TIERS)[keyof typeof TIERS]) => {
  const layout = apicLayout(scene, tier);
  if (!layout.ok) throw new Error(layout.detail);
  const boxes = fixedGeometry(scene, layout.value);
  if (!boxes.ok) throw new Error(boxes.detail);
  return { layout: layout.value, boxes: boxes.value };
};

describe('Le moulin à eau (two-tier watermill)', () => {
  it('fills exact 7 mm cells at 65 k once its five fixed solids are taken away', () => {
    const { layout, boxes } = built(TIERS.default);
    expect(scene.colliders).toHaveLength(5);
    expect(layout.dxMetres).toBeCloseTo(MILL_DX_METRES, 9);
    expect(fixedFluidVolume(scene, boxes, layout) / ((65_536 * MILL_DX_METRES ** 3) / 8)).toBeCloseTo(1, 2);
  });

  it('keeps every solid face 0.2 mm beyond a grid plane and every gate stop inside the tank', () => {
    for (const collider of scene.colliders) {
      const { halfExtentMetres: half } = collider.shape as unknown as { halfExtentMetres: number[] };
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = collider.transform.position[a] + side * half[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / MILL_DX_METRES) * MILL_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9);
        }
    }
    for (const opening of valve.openingsMetres)
      expect(opening / MILL_DX_METRES).toBeCloseTo(Math.round(opening / MILL_DX_METRES), 9);
    const maxOpen = Math.max(...valve.openingsMetres);
    expect(MILL.wallTopMetres + maxOpen).toBeLessThan(scene.tank.bounds.max[1]);
    const { layout, boxes } = built(TIERS.default);
    const gate = scene.colliders.findIndex((c) => c.id === valve.colliderId);
    expect(valveStops(valve, gate, boxes, layout).boxes).toHaveLength(valve.openingsMetres.length);
  });

  it('places both pinned oak paddlewheels clear of walls, terrace, glass panes and the 1.8 R solver envelope', () => {
    expect(scene.bodies).toHaveLength(2);
    const { layout, boxes } = built(TIERS.default);
    const [upper, lower] = scene.bodies;
    for (const w of [upper, lower]) {
      expect(visualForMaterial(w.pbrMaterialId)).toBe(BODY_VISUAL.wheel);
      const { radiusMetres: r } = w.shape as unknown as { radiusMetres: number };
      const [, , z] = w.transform.position;
      expect(z + 0.77 * r).toBeLessThan(scene.tank.bounds.max[2]);
      expect(z - 0.77 * r).toBeGreaterThan(scene.tank.bounds.min[2]);
      const reach = (1.8 * r) / layout.dxMetres;
      expect(fixedDistance(boxes, toCells(layout, w.transform.position))).toBeGreaterThan(reach + 0.001);
    }
    const r1 = (upper.shape as unknown as { radiusMetres: number }).radiusMetres,
      [x1, y1] = upper.transform.position;
    expect(x1 - 1.45 * r1).toBeGreaterThan(MILL.gateX[1] + 0.005);
    expect(y1 - 1.45 * r1).toBeGreaterThan(MILL.terraceTopMetres + 0.01);

    const r2 = (lower.shape as unknown as { radiusMetres: number }).radiusMetres,
      [x2, y2] = lower.transform.position;
    expect(x2 - 1.45 * r2).toBeGreaterThan(MILL.terraceEndX + 0.005);
    expect(x2 + 1.45 * r2).toBeLessThan(scene.tank.bounds.max[0] - 0.01);
    expect(y2 - 1.45 * r2).toBeGreaterThan(0.02);
  });

  it('keeps the floor drain clear of every basin wall and stays at standard 1/120 s step', () => {
    const [drain] = scene.drains;
    expect(drain.bounds.min[0]).toBeGreaterThan(MILL.terraceEndX + 0.02);
    expect(drain.bounds.max[0]).toBeLessThan(scene.tank.bounds.max[0] - 0.02);
    expect(drain.bounds.min[2]).toBeGreaterThan(scene.tank.bounds.min[2] + 0.02);
    expect(drain.bounds.max[2]).toBeLessThan(scene.tank.bounds.max[2] - 0.02);
    const [emitter] = scene.emitters;
    const density = scene.fluidMaterials[0].densityKgPerM3;
    expect(
      checkPour({
        materialId: emitter.fluidMaterialId,
        positionMetres: emitter.bounds.min.map((v, a) => (v + emitter.bounds.max[a]) / 2) as [number, number, number],
        rateLitresPerSecond: (emitter.massKgPerSecond / density) * 1000,
        velocityMPerSecond: emitter.velocityMPerSecond,
      }).ok,
    ).toBe(true);
    expect(minimumTierFor(MILL_ID)).toBe('default');
    expect(stepsLong(scene)).toBe(false);
    expect(tierForScene(TIERS.default, scene)).toBe(TIERS.default);
    const exp = loadExperiences().find((e) => e.id === MILL_ID)!;
    expect(experienceState(exp)).toBe('playable');
  });
});
