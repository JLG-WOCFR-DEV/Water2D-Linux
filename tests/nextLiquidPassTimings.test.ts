import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiquidStatus, PassTiming } from '../src/next/liquid/api';
import { createLiquidRuntimeFake, type LiquidRuntimeFakeOptions } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const fixture = [
  { name: 'pressure', ms: 0.125 },
  { name: 'pressure', ms: 0 },
  { name: 'render', ms: 2.5 },
];
const fake = (options: LiquidRuntimeFakeOptions = {}) =>
  createLiquidRuntimeFake({ schedule: (task) => task(), ...options });
afterEach(() => vi.unstubAllGlobals());

describe('M23 pass timing contract for D4', () => {
  it('stays empty without enabled timestamp queries or without completed results', () => {
    for (const options of [
      {},
      { passTimingFixture: fixture },
      { timestampQuery: false, passTimingFixture: fixture },
      { timestampQuery: true },
    ]) {
      const runtime = fake(options);
      expect(runtime.passTimings()).toEqual([]);
      expect(runtime.status().capabilities).toEqual(['bodies', 'waves', 'rewind']);
    }
  });

  it('copies authored rows and every reading, preserving order, repeated names and zero durations', () => {
    const input = structuredClone(fixture);
    const options = { timestampQuery: true, passTimingFixture: input };
    const runtime = fake(options);
    options.timestampQuery = false;
    input[0].ms = 99;
    input[1].name = 'changed';
    input.push({ name: 'extra', ms: 1 });
    const reading = runtime.passTimings();
    expect(reading).toEqual(fixture);
    const mutable = reading as { name: string; ms: number }[];
    mutable[0].ms = 88;
    mutable.pop();
    expect(runtime.passTimings()).toEqual(fixture);
  });

  it('exposes no timings during loading, after a load failure or after disposal', () => {
    const queue: (() => void)[] = [];
    const runtime = fake({
      timestampQuery: true,
      passTimingFixture: fixture,
      schedule: (task) => queue.push(task),
    });
    expect(runtime.status().phase).toBe('loading');
    expect(runtime.passTimings()).toEqual([]);
    while (queue.length) queue.shift()!();
    expect(runtime.passTimings()).toEqual(fixture);
    runtime.dispose();
    expect(runtime.passTimings()).toEqual([]);
    expect(
      fake({ timestampQuery: true, passTimingFixture: fixture, failAt: 'pipelines' }).passTimings(),
    ).toEqual([]);
  });

  it('does not advance time, publish status/events or invalidate a grid lease when read', () => {
    const runtime = fake({
      timestampQuery: true,
      passTimingFixture: fixture,
      capabilities: ['audio-events'],
    });
    const statuses = vi.fn(),
      events = vi.fn();
    runtime.subscribe(statuses);
    runtime.onEvents(events);
    const before = runtime.status(),
      time = runtime.time(),
      grid = runtime.acquireGrid('pressure');
    expect(grid.ok).toBe(true);
    if (!grid.ok) throw new Error(grid.detail);
    for (let i = 0; i < 5; i++) expect(runtime.passTimings()).toEqual(fixture);
    expect(runtime.status()).toBe(before);
    expect(runtime.time()).toBe(time);
    expect(statuses).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
    expect(grid.value.read().ok).toBe(true);
    grid.value.release();
  });

  it.each(
    [
      [{ name: '', ms: 1 }],
      [{ name: ' \t', ms: 1 }],
      [{ name: 42, ms: 1 }],
      [{ name: 'pressure', ms: -1 }],
      [{ name: 'pressure', ms: NaN }],
      [{ name: 'pressure', ms: Infinity }],
      [{ name: 'pressure', ms: '1' }],
      [null],
      new Array(1),
      {},
      null,
    ].map((input) => ({ input })),
  )('rejects malformed synthetic timings $input', ({ input }) => {
    expect(() => fake({ passTimingFixture: input as unknown as readonly PassTiming[] })).toThrow(
      'Invalid pass timing fixture',
    );
  });

  it('rejects a malformed simulated feature flag', () => {
    expect(() => fake({ timestampQuery: 'true' as never })).toThrow('Invalid pass timing fixture');
  });

  it('publishes the empty fallback on the actual runtime without a canvas, adapter or GPU allocation', () => {
    const runtime = new LiquidRuntime({
      canvas: {} as HTMLCanvasElement,
      scene: { fluidMaterials: [] } as unknown as SceneDoc4,
    });
    expect(runtime.passTimings()).toEqual([]);
    for (const phase of ['ready', 'fault'] as const) {
      (runtime as unknown as { current: LiquidStatus }).current = { ...runtime.status(), phase };
      expect(runtime.passTimings()).toEqual([]);
    }
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    runtime.dispose();
    expect(runtime.passTimings()).toEqual([]);
  });
});
