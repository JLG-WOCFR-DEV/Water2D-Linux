import { describe, expect, it } from 'vitest';
import { sceneById } from '../src/next/content/scenes';
import { CIRCUIT, CIRCUIT_DX_METRES, CIRCUIT_ID } from '../src/next/content/scenes/circuitScene';
import {
  encodeFixedBoxes,
  FIXED_BOX_BYTES,
  fixedDistance,
  fixedFluidVolume,
  fixedFractions,
  fixedGeometry,
} from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { FIXED_CUTS_OFFSET, ValveClock, valveStops } from '../src/next/liquid/apic/valve';
import { params } from '../src/next/params';
import { BODY_VISUAL, visualForMaterial } from '../src/next/render/core/bodies/visuals';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';

const scene = sceneById(CIRCUIT_ID)!,
  valve = scene.world.valves![0];
const built = (tier: (typeof TIERS)[keyof typeof TIERS]) => {
  const layout = apicLayout(scene, tier);
  if (!layout.ok) throw new Error(layout.detail);
  const boxes = fixedGeometry(scene, layout.value);
  if (!boxes.ok) throw new Error(boxes.detail);
  return { layout: layout.value, boxes: boxes.value };
};

describe('K8 the first circuit', () => {
  it('fills exactly 7 mm cells at 65 k once its solids are taken away', () => {
    const { layout, boxes } = built(TIERS.default);
    expect(layout.dxMetres).toBeCloseTo(CIRCUIT_DX_METRES, 9);
    expect(fixedFluidVolume(scene, boxes, layout) / ((65_536 * CIRCUIT_DX_METRES ** 3) / 8)).toBeCloseTo(
      1,
      2,
    );
  });
  it('keeps every face of every solid, and the gate at each stop, 0.2 mm beyond a grid plane', () => {
    for (const collider of scene.colliders) {
      const { halfExtentMetres: half } = collider.shape as unknown as { halfExtentMetres: number[] };
      for (const a of [0, 1, 2])
        for (const side of [-1, 1]) {
          const face = collider.transform.position[a] + side * half[a] - scene.tank.bounds.min[a],
            plane = Math.round(face / CIRCUIT_DX_METRES) * CIRCUIT_DX_METRES;
          expect(side * (face - plane)).toBeCloseTo(0.0002, 9);
        }
    }
    for (const opening of valve.openingsMetres)
      expect(opening / CIRCUIT_DX_METRES).toBeCloseTo(Math.round(opening / CIRCUIT_DX_METRES), 9);
  });
  it('starts with a jet that falls: the low basin stands under the duct', () => {
    expect(CIRCUIT.lowerMetres).toBeGreaterThan(0.04);
    expect(CIRCUIT.lowerMetres).toBeLessThan(CIRCUIT.sillMetres);
  });
  it('has its paddle wheel on its axle from the start, under the gate and clear of the walls', () => {
    const [wheel] = scene.bodies,
      { radiusMetres: r } = wheel.shape as unknown as { radiusMetres: number },
      [x, y, z] = wheel.transform.position;
    expect(scene.bodies).toHaveLength(1);
    expect(visualForMaterial(wheel.pbrMaterialId)).toBe(BODY_VISUAL.wheel);
    // The baked shape: 1.45 radii around the axle, 0.77 along it.
    expect(x - 1.45 * r).toBeGreaterThan(CIRCUIT.gateX[1]);
    expect(y - 1.45 * r).toBeGreaterThan(0);
    expect(y + r).toBeLessThan(CIRCUIT.sillMetres + 0.01);
    expect(z + 0.77 * r).toBeLessThan(scene.tank.bounds.max[2]);
  });
});

describe('K8 the gate', () => {
  it('moves one stop at a time, the same whatever the size of the batches', () => {
    const run = (batch: number) => {
      const clock = new ValveClock(1 / 120, 4, 0),
        seen: number[] = [];
      for (let tick = 0; tick < 240; tick += batch) {
        if (tick === 0) clock.set(3);
        if (tick === 120) clock.set(1.2);
        for (let q = 0; q < batch; q++) seen.push(clock.advance(tick + q));
      }
      return seen;
    };
    const one = run(1);
    expect(run(10)).toEqual(one);
    expect([one[0], one[29], one[30], one[60], one[119]]).toEqual([1, 1, 2, 3, 3]);
    expect([one[120], one[150], one[239]]).toEqual([2, 1, 1]);
  });
  it('glides on screen towards the stop the solver has, and rests there', () => {
    const clock = new ValveClock(1 / 120, 4, 1);
    expect(clock.shown(0)).toBe(1);
    clock.set(2);
    clock.advance(10);
    expect(clock.shown(10)).toBe(1);
    expect(clock.shown(25)).toBeCloseTo(1.5);
    expect(clock.shown(99)).toBe(2);
    expect([clock.moving(25), clock.moving(99)]).toEqual([true, false]);
  });
  it('comes back from a checkpoint in the middle of a move', () => {
    const clock = new ValveClock(1 / 120, 4, 0);
    clock.set(4);
    for (let tick = 0; tick < 40; tick++) clock.advance(tick);
    const saved = structuredClone(clock.save()),
      other = new ValveClock(1 / 120, 4, 0);
    other.restore(saved);
    for (let tick = 40; tick < 200; tick++) expect(other.advance(tick)).toBe(clock.advance(tick));
  });
  it('takes the nearest stop of any value', () => {
    const clock = new ValveClock(1 / 120, 4, 0);
    for (const [value, stop] of [
      [9, 4],
      [-2, 0],
      [2.6, 3],
      [Number.NaN, 0],
    ]) {
      clock.set(value);
      expect(clock.target).toBe(stop);
    }
  });
  it('gives, around the gate, the cut cells of the whole grid; nothing changes elsewhere', () => {
    const { layout, boxes } = built(TIERS.default),
      gate = scene.colliders.findIndex((c) => c.id === valve.colliderId),
      stops = valveStops(valve, gate, boxes, layout),
      size = layout.dims.map((v) => v + 1),
      shut = fixedFractions(boxes, layout);
    expect(stops.boxes).toHaveLength(valve.openingsMetres.length);
    for (const stop of [0, 1, valve.openingsMetres.length - 1]) {
      const whole = fixedFractions(stops.boxes[stop], layout),
        base = stop * stops.stride,
        { origin, size: part } = stops.region;
      expect(new Uint8Array(stops.data, base, FIXED_BOX_BYTES)).toEqual(
        new Uint8Array(encodeFixedBoxes(stops.boxes[stop])),
      );
      let wrong = 0;
      for (let z = 0; z < size[2]; z++)
        for (let y = 0; y < size[1]; y++)
          for (let x = 0; x < size[0]; x++) {
            const at = [x - origin[0], y - origin[1], z - origin[2]],
              i = 4 * (x + size[0] * (y + size[1] * z));
            const near = at.every((v, a) => v >= 0 && v < part[a]);
            const cells = near
              ? new Float32Array(
                  stops.data,
                  base + FIXED_CUTS_OFFSET + stops.bytesPerRow * (at[1] + part[1] * at[2]) + at[0] * 16,
                  4,
                )
              : shut.subarray(i, i + 4);
            for (let k = 0; k < 4; k++) if (cells[k] !== whole[i + k]) wrong++;
          }
      expect(wrong).toBe(0);
    }
    // Open, the water passes under the gate; shut, it does not.
    const under = [
      (0 - layout.originMetres[0]) / layout.dxMetres,
      (CIRCUIT.sillMetres - layout.originMetres[1]) / layout.dxMetres + 0.5,
      (0.03 - layout.originMetres[2]) / layout.dxMetres,
    ];
    under[0] = ((CIRCUIT.gateX[0] + CIRCUIT.gateX[1]) / 2 - layout.originMetres[0]) / layout.dxMetres;
    expect(fixedDistance(stops.boxes[0], under)).toBeLessThan(0);
    expect(fixedDistance(stops.boxes[1], under)).toBeGreaterThan(0.4);
  });
  it('is refused where it cannot slide', () => {
    const bad = (patch: object) =>
      validateSceneDoc4({ ...scene, world: { ...scene.world, valves: [{ ...valve, ...patch }] } }, params).ok;
    expect(bad({})).toBe(true);
    expect(bad({ colliderId: 'absente' })).toBe(false);
    expect(bad({ startStop: 6 })).toBe(false);
    expect(bad({ openingsMetres: [0.01, 0.02] })).toBe(false);
    expect(bad({ openingsMetres: [0, 0.02, 0.01] })).toBe(false);
  });
});
