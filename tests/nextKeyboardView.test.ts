import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../src/next/contracts/common';
import { fingerStep, KEY_SPEED, viewKeyFor, viewStep, type ViewKey } from '../src/next/ui/keyboardView';
import { OrbitCamera } from '../src/next/render/core/math';

const held = (...keys: ViewKey[]) => new Set(keys);
const tank = { min: [0, 0, 0], max: [0.6, 0.4, 0.4] } as const;

describe('U5 the water without a pointer', () => {
  it('reads Z and the arrows, and leaves the keys of the time bar and of the interface alone', () => {
    expect(['z', 'PageUp', 'Z', 'PageDown'].map(viewKeyFor)).toEqual(['in', 'in', 'out', 'out']);
    for (const key of ['+', '=', '-', ' ', '.', ',']) expect(viewKeyFor(key)).toBeNull();
    expect(viewKeyFor('ArrowLeft')).toBe('left');
    expect(viewKeyFor('h')).toBeNull();
  });
  it('moves the eye the way of the arrow, at the same speed whatever the pictures per second', () => {
    const camera = new OrbitCamera([0, 0, 0], 1, 0, 0.3),
      from = camera.eye;
    const step = viewStep(held('right', 'up'), 0.1);
    camera.orbit(step.yaw, step.pitch);
    expect(camera.eye[0]).toBeGreaterThan(from[0]);
    expect(camera.eye[1]).toBeGreaterThan(from[1]);
    expect(viewStep(held('left'), 1).yaw).toBeCloseTo(-KEY_SPEED.yaw);
    expect(viewStep(held('in'), 0.5).zoom ** 2).toBeCloseTo(viewStep(held('in'), 1).zoom);
    expect(viewStep(held('left', 'right'), 1).yaw).toBe(0);
    expect(viewStep(held('left', 'in'), 1, false).yaw).toBe(0);
  });
  it('moves the finger along the screen and stops before the glass', () => {
    // Seen from +z, x goes right and −z goes away; seen from +x, −z goes right and −x goes away.
    const near = (actual: Vec2, expected: Vec2) =>
      actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6));
    const inch = 1.2 / 0.7 / 100 / 2;
    near(fingerStep([0, 0], held('right'), 0.01, [1, 0, 0], tank), [inch, 0]);
    near(fingerStep([0, 0], held('up'), 0.01, [1, 0, 0], tank), [0, -inch]);
    near(fingerStep([0, 0], held('up'), 0.01, [0, 0, -1], tank), [-inch, 0]);
    near(fingerStep([0, 0], held('right', 'down'), 9, [1, 0, 0], tank), [0.24, 0.16]);
  });
});
