import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiquidStatus } from '../src/next/liquid/api';
import { createStatusGate, STATUS_INTERVAL_MS } from '../src/next/ui/statusGate';

const bodies: LiquidStatus['bodies'] = [];
const status = (tick: number, patch: Partial<LiquidStatus> = {}) =>
  ({
    phase: 'ready',
    bodies,
    tick,
    simSeconds: tick / 120,
    jets: [],
    gestures: { undo: null, redo: null },
    pour: { activeEmitterId: null, remainingParticles: 1000 - tick, capacity: 1000 },
    pace: { tier: 'default', realTimeRatio: 1 + tick / 1e4, suggestedTier: null }, // as published: new on every frame
    ...patch,
  }) as unknown as LiquidStatus;

describe('status gate of the workshop', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('shows the passing of time ten times a second, and always ends on the last status', () => {
    const shown: number[] = [],
      gate = createStatusGate((s) => shown.push(s.tick), Date.now);
    for (let frame = 0; frame < 60; frame++) {
      gate.push(status(frame));
      vi.advanceTimersByTime(1000 / 60);
    }
    expect(shown.length).toBeGreaterThanOrEqual(9);
    expect(shown.length).toBeLessThanOrEqual(12);
    vi.advanceTimersByTime(STATUS_INTERVAL_MS);
    expect(shown.at(-1)).toBe(59);
  });

  it('lets through at once anything that happens', () => {
    const shown: LiquidStatus[] = [],
      gate = createStatusGate((s) => shown.push(s), Date.now);
    gate.push(status(0));
    const events: Partial<LiquidStatus>[] = [
      { phase: 'fault' },
      { pour: { activeEmitterId: 'tap', remainingParticles: 5, capacity: 9 } },
      { pour: { activeEmitterId: 'tap', remainingParticles: 0, capacity: 9 } },
      { gestures: { undo: { kind: 'move', seconds: 1 }, redo: null } } as Partial<LiquidStatus>,
      { bodies: [...bodies] },
      { pace: { tier: 'default', realTimeRatio: 0.5, suggestedTier: 'low' } } as unknown as Partial<LiquidStatus>,
    ];
    events.forEach((patch, i) => {
      gate.push(status(i + 1, patch));
      expect(shown.at(-1)!.tick).toBe(i + 1);
    });
  });

  it('forgets what it was holding once disposed', () => {
    const shown: number[] = [],
      gate = createStatusGate((s) => shown.push(s.tick), Date.now);
    gate.push(status(0));
    gate.push(status(1));
    gate.dispose();
    vi.advanceTimersByTime(1000);
    expect(shown).toEqual([0]);
  });
});
