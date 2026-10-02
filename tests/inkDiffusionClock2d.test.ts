import { describe, expect, it } from 'vitest';
import { FixedStepClock, PHYSICS_TICK_SECONDS } from '../src/fixedStepClock';

describe('an unadmitted material batch holds the physical clock', () => {
  it('preserves pending ticks and every public counter across a long refusal', () => {
    const clock = new FixedStepClock();
    clock.take(0, true, false);
    clock.take(40, true, false);
    const before = clock.snapshot();
    clock.hold(1000);
    clock.hold(30000);
    expect(clock.snapshot()).toEqual(before);
    clock.update(30010, true);
    expect(clock.snapshot()).toEqual(before);
    expect(clock.take(30010, true, true)).toBe(2);
    expect(clock.snapshot().scheduledSeconds).toBeCloseTo(2 * PHYSICS_TICK_SECONDS, 12);
    expect(clock.snapshot().pendingSeconds).toBeCloseTo(.04 - 2 * PHYSICS_TICK_SECONDS, 12);
    expect(clock.snapshot().droppedSeconds).toBe(0);
  });

  it('rejects invalid hold timestamps without changing its public state', () => {
    const clock = new FixedStepClock();
    clock.take(100, true, false);
    const before = clock.snapshot();
    for (const time of [NaN, Infinity, 99]) expect(() => clock.hold(time)).toThrow(/invalide/);
    expect(clock.snapshot()).toEqual(before);
    expect(clock.take(120, true, true)).toBe(1);
  });
});
