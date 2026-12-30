import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiquidRuntime, maxQuantaPerFrame, renderScaleFor } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import { PaceGovernor } from '../src/next/liquid/pace';
import { TIERS } from '../src/next/liquid/apic/layout';
import type { BodyState } from '../src/next/liquid/apic/ApicSim3d';
import type { LiquidStatus } from '../src/next/liquid/api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeTrackedCanvas(initialWidth = 300, initialHeight = 150) {
  let width = initialWidth;
  let height = initialHeight;
  let widthWrites = 0;
  let heightWrites = 0;
  const dataset: Record<string, string> = {};
  const ownerDocument = {
    hidden: false,
    visibilityState: 'visible' as DocumentVisibilityState,
  };
  const canvas = {
    dataset,
    ownerDocument,
    get width() {
      return width;
    },
    set width(value: number) {
      widthWrites++;
      width = value;
    },
    get height() {
      return height;
    },
    set height(value: number) {
      heightWrites++;
      height = value;
    },
  };
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    ownerDocument,
    dataset,
    get writes() {
      return { width: widthWrites, height: heightWrites };
    },
  };
}

describe('LiquidRuntime resize guards and swapchain no-op', () => {
  it('ignores non-finite and non-positive cssWidth, cssHeight and devicePixelRatio without mutating canvas', () => {
    const tracked = makeTrackedCanvas(800, 600);
    const runtime = new LiquidRuntime({ canvas: tracked.canvas, scene: productBaseScene() });
    runtime.resize(400, 300, 2);
    expect(tracked.canvas.width).toBe(800);
    expect(tracked.canvas.height).toBe(600);
    expect(tracked.writes).toEqual({ width: 0, height: 0 });

    const invalidInputs: [number, number, number][] = [
      [Number.NaN, 300, 1],
      [400, Number.NaN, 1],
      [400, 300, Number.NaN],
      [Number.POSITIVE_INFINITY, 300, 1],
      [400, Number.NEGATIVE_INFINITY, 1],
      [400, 300, Number.POSITIVE_INFINITY],
      [0, 300, 1],
      [400, 0, 1],
      [400, 300, 0],
      [-10, 300, 1],
      [400, -10, 1],
      [400, 300, -2],
    ];
    for (const [w, h, dpr] of invalidInputs) runtime.resize(w, h, dpr);

    expect(tracked.canvas.width).toBe(800);
    expect(tracked.canvas.height).toBe(600);
    expect(tracked.writes).toEqual({ width: 0, height: 0 });
    expect(tracked.dataset.renderScale).toBe('0.5');
    expect(renderScaleFor(Number.NaN, null)).toBe(1);
    expect(renderScaleFor(0, null)).toBe(1);
    expect(renderScaleFor(-2, null)).toBe(1);
  });

  it('skips canvas.width and canvas.height assignments when dimensions have not changed', () => {
    const tracked = makeTrackedCanvas(300, 150);
    const runtime = new LiquidRuntime({ canvas: tracked.canvas, scene: productBaseScene() });
    runtime.resize(640, 360, 2);
    expect(tracked.canvas.width).toBe(1280);
    expect(tracked.canvas.height).toBe(720);
    expect(tracked.writes).toEqual({ width: 1, height: 1 });

    // Repeating the same size must not touch canvas.width/height (avoids swapchain reallocation).
    runtime.resize(640, 360, 2);
    runtime.resize(640, 360, 2);
    expect(tracked.writes).toEqual({ width: 1, height: 1 });

    // Changing only height only writes canvas.height.
    runtime.resize(640, 400, 2);
    expect(tracked.canvas.width).toBe(1280);
    expect(tracked.canvas.height).toBe(800);
    expect(tracked.writes).toEqual({ width: 1, height: 2 });
  });
});

describe('LiquidRuntime visibilitychange, catch-up cap and body polling', () => {
  it('resets last timestamp and debt on visibilitychange and skips hidden frames without a 4-quanta jump', () => {
    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const tracked = makeTrackedCanvas(640, 360);
    const runtime = new LiquidRuntime({ canvas: tracked.canvas, scene: productBaseScene() });
    const renderedQuanta: number[] = [];
    const sim = {
      completedTicks: 0,
      hasActiveBodies: false,
      overflowOpen: false,
      activeCount: 65536,
      pourState: () => ({ activeEmitterId: null, remainingParticles: 0, capacity: 0 }),
      jet: () => null,
      jets: () => [],
      waveMaker: () => null,
      rewindInfo: () => ({
        gpuBytes: 0,
        gpuMaxBytes: 0,
        journalBytes: 0,
        snapshotIntervalSeconds: 1,
        availableSeconds: 0,
      }),
      readBodies: vi.fn(async () => []),
      readOverflow: vi.fn(async () => ({})),
    };
    const internal = runtime as unknown as {
      current: LiquidStatus;
      sim: typeof sim;
      pace: PaceGovernor;
      last: number;
      debt: number;
      renderFrame: (quanta: number) => void;
      handleVisibilityChange: () => void;
      loop: (now: number) => void;
    };
    internal.current = { ...runtime.status(), phase: 'ready' };
    internal.sim = sim;
    internal.pace = new PaceGovernor('default');
    internal.last = 1000;
    internal.debt = 0.02;
    internal.renderFrame = (q: number) => {
      renderedQuanta.push(q);
      sim.completedTicks += q;
    };

    // Tab goes hidden for 30 seconds; an rAF firing while hidden does not render or accumulate debt.
    tracked.ownerDocument.hidden = true;
    tracked.ownerDocument.visibilityState = 'hidden';
    internal.loop(15_000);
    expect(renderedQuanta).toEqual([]);
    expect(internal.debt).toBe(0);

    // Tab becomes visible after 30 s: visibilitychange refreshes last and resets debt.
    nowMs = 31_000;
    tracked.ownerDocument.hidden = false;
    tracked.ownerDocument.visibilityState = 'visible';
    internal.handleVisibilityChange();
    expect(internal.last).toBe(31_000);
    expect(internal.debt).toBe(0);

    // Next visible frame 16 ms later advances normal 1-2 quanta, never a 4-quanta burst.
    internal.loop(31_016);
    expect(renderedQuanta).toHaveLength(1);
    expect(renderedQuanta[0]).toBeLessThanOrEqual(2);
  });

  it('caps catch-up quanta to 2 on low tier, slow frames or overloaded pace', () => {
    expect(maxQuantaPerFrame('default', 1 / 60)).toBe(4);
    expect(maxQuantaPerFrame('high', 1 / 60)).toBe(4);
    expect(maxQuantaPerFrame('low', 1 / 60)).toBe(2);
    expect(maxQuantaPerFrame('low', 0.1)).toBe(2);
    expect(maxQuantaPerFrame('default', 0.05)).toBe(2);
    expect(maxQuantaPerFrame('default', 1 / 60, true)).toBe(2);

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1),
    );
    const tracked = makeTrackedCanvas(640, 360);
    const runtime = new LiquidRuntime({
      canvas: tracked.canvas,
      scene: productBaseScene(),
      tier: TIERS.low,
    });
    const renderedQuanta: number[] = [];
    const sim = {
      completedTicks: 0,
      hasActiveBodies: false,
      overflowOpen: false,
      activeCount: 32768,
      pourState: () => ({ activeEmitterId: null, remainingParticles: 0, capacity: 0 }),
      jet: () => null,
      jets: () => [],
      waveMaker: () => null,
      rewindInfo: () => ({
        gpuBytes: 0,
        gpuMaxBytes: 0,
        journalBytes: 0,
        snapshotIntervalSeconds: 1,
        availableSeconds: 0,
      }),
      readBodies: vi.fn(async () => []),
      readOverflow: vi.fn(async () => ({})),
    };
    const internal = runtime as unknown as {
      current: LiquidStatus;
      sim: typeof sim;
      last: number;
      renderFrame: (quanta: number) => void;
      loop: (now: number) => void;
    };
    internal.current = { ...runtime.status(), phase: 'ready' };
    internal.sim = sim;
    internal.last = 0;
    internal.renderFrame = (q: number) => {
      renderedQuanta.push(q);
      sim.completedTicks += q;
    };

    // Even after a 100 ms stall, low tier runs at most 2 quanta instead of 4.
    internal.loop(100);
    expect(renderedQuanta).toEqual([2]);
  });

  it('skips sim.readBodies when no body is active and avoids redundant publications when state is unchanged', async () => {
    const tracked = makeTrackedCanvas(640, 360);
    const runtime = new LiquidRuntime({ canvas: tracked.canvas, scene: productBaseScene() });
    const listener = vi.fn();
    runtime.subscribe(listener);

    const readBodies = vi.fn<() => Promise<BodyState[]>>(async () => []);
    const readOverflow = vi.fn<() => Promise<Record<string, number>>>(async () => ({ eau: 0 }));
    const sim = {
      completedTicks: 0,
      hasActiveBodies: false,
      overflowOpen: false,
      activeCount: 65536,
      pourState: () => ({ activeEmitterId: null, remainingParticles: 0, capacity: 0 }),
      jet: () => null,
      jets: () => [],
      waveMaker: () => null,
      rewindInfo: () => ({
        gpuBytes: 0,
        gpuMaxBytes: 0,
        journalBytes: 0,
        snapshotIntervalSeconds: 1,
        availableSeconds: 0,
      }),
      readBodies,
      readOverflow,
    };
    const internal = runtime as unknown as {
      current: LiquidStatus;
      sim: typeof sim;
      pollBodies: (now: number) => Promise<void>;
    };
    internal.current = {
      ...runtime.status(),
      phase: 'ready',
      particles: 65536,
      overflowedLitres: { eau: 0 },
    };
    internal.sim = sim;

    await internal.pollBodies(200);
    expect(readBodies).not.toHaveBeenCalled();
    expect(readOverflow).toHaveBeenCalledTimes(1);
    expect(listener).not.toHaveBeenCalled();

    // Once a body is active, readBodies runs and publishes when fields change, then stays silent if unchanged.
    sim.hasActiveBodies = true;
    const body: BodyState = {
      slot: 0,
      centerMetres: [0, 0.1, 0],
      velocityMPerSecond: [0, 0, 0],
      radiusMetres: 0.03,
      densityKgPerM3: 600,
      massKg: 0.067,
      held: false,
      visual: 0,
      materialId: 'chene',
    };
    readBodies.mockResolvedValue([body]);
    await internal.pollBodies(400);
    expect(readBodies).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(runtime.status().bodies).toHaveLength(1);

    // Same body fields on next poll do not re-publish.
    await internal.pollBodies(600);
    expect(readBodies).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
