import { describe, expect, it } from 'vitest';
import { BRUSH_RADIUS_METRES, HELD_SHAPES } from '../src/next/liquid/api';
import { BRUSH_BYTES, BrushClock, checkBrush, encodeBrush, heldBrush } from '../src/next/liquid/apic/brush';

const still = { surface: [0.1, 0.18, 0] as const, centre: null, depth: 0.18 };

describe('K3 held gestures', () => {
  it('lasts while held, and a tap still makes a whole gesture', () => {
    const clock = new BrushClock(1 / 120);
    expect(clock.active(0)).toBe(false);
    clock.set(heldBrush('spout', 0.06, still), 10);
    clock.set(null, 11);
    expect(clock.held).toBe(false);
    expect([21, 22].map((tick) => clock.active(tick))).toEqual([true, false]);
    clock.set(heldBrush('spout', 0.06, still), 100);
    clock.set(heldBrush('spout', 0.06, still), 160); // moved: still the same gesture
    clock.set(null, 200);
    expect([199, 200].map((tick) => clock.active(tick))).toEqual([true, false]);
    clock.settle(200);
    expect(clock.save()).toBeNull();
  });
  it('goes through a checkpoint in the middle of a gesture', () => {
    const clock = new BrushClock(1 / 60),
      again = new BrushClock(1 / 60);
    clock.set(heldBrush('swirl', 0.05, still), 3);
    again.restore(clock.save());
    expect(again.save()).toEqual(clock.save());
    const layout = { originMetres: [-0.3, 0, -0.2], dxMetres: 0.01 } as const;
    expect(again.spec(4)).toEqual(clock.spec(4));
    expect(encodeBrush(clock.spec(4)!, layout, 1 / 60).byteLength).toBe(BRUSH_BYTES);
  });
  it('spouts from under the surface, turns the whole depth, pulls from above, and accepts every size', () => {
    const height = (shape: (typeof HELD_SHAPES)[number]) => heldBrush(shape, 0.06, still).centerMetres[1];
    expect(height('spout')).toBeLessThan(0.18);
    expect(height('swirl')).toBeCloseTo(0.09);
    expect(height('attract')).toBeGreaterThan(0.18);
    for (const shape of HELD_SHAPES)
      for (const radius of Object.values(BRUSH_RADIUS_METRES))
        expect(checkBrush(heldBrush(shape, radius, still)).ok).toBe(true);
  });
  it('points away from the middle of a floating ball of water', () => {
    expect(
      heldBrush('attract', 0.05, { surface: [0.1, 0.2, 0], centre: [0, 0.2, 0], depth: 0.1 }).axis,
    ).toEqual([1, 0, 0]);
  });
  it('refuses what the solver could not use', () => {
    const spec = heldBrush('swirl', 0.05, still);
    expect(checkBrush({ ...spec, radiusMetres: NaN }).ok).toBe(false);
    expect(checkBrush({ ...spec, axis: [0, 2, 0] }).ok).toBe(false);
  });
});
