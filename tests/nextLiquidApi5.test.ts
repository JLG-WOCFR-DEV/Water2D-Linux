import { describe, expect, it, vi } from 'vitest';
import {
  LIQUID_API_VERSION,
  LIQUID_LIMITS,
  SIM_QUANTUM_SECONDS,
  checkDye,
  checkPour,
  type DyeRequest,
  type LiquidEvent,
  type LiquidRuntimeHandle,
  type PourRequest,
} from '../src/next/liquid/api';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const pour: PourRequest = { materialId: 'eau', positionMetres: [0.1, 0.25, 0], rateLitresPerSecond: 0.2 };
const dye: DyeRequest = { positionMetres: [0, 0.1, 0], radiusMetres: 0.05, pigment: 'cyan', amount: 0.5 };
const fake = () =>
  createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['dye', 'audio-events', 'rewind'] });
const value = (result: ReturnType<LiquidRuntimeHandle['pour']>) => {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
};
const bubbles = (events: readonly LiquidEvent[]) => events.filter((event) => event.kind === 'bubble');

describe('API v5 pure input guards', () => {
  it('publishes the exact inclusive pour and dye bounds', () => {
    expect(LIQUID_API_VERSION).toBe(10);
    expect(LIQUID_LIMITS.pour).toEqual({ maxEmitters: 4, rateLitresPerSecond: { min: 0.01, max: 0.5 } });
    expect(LIQUID_LIMITS.dye).toEqual({ radiusMetres: { min: 0.01, max: 0.1 }, amount: { min: 0, max: 1 } });
    for (const rateLitresPerSecond of [0.01, 0.5])
      expect(checkPour({ ...pour, rateLitresPerSecond }).ok).toBe(true);
    for (const pigment of ['cyan', 'magenta', 'yellow'] as const) {
      for (const radiusMetres of [0.01, 0.1]) {
        for (const amount of [0, 1])
          expect(checkDye({ ...dye, pigment, radiusMetres, amount }).ok).toBe(true);
      }
    }
  });
  it.each<Partial<PourRequest>>([
    { materialId: '' },
    { materialId: ' eau' },
    { materialId: 'A B' },
    { materialId: 'a'.repeat(65) },
    { positionMetres: [0, NaN, 0] },
    { positionMetres: [0, 0] as never },
    { positionMetres: new Array(3) as never },
    { rateLitresPerSecond: 0.009 },
    { rateLitresPerSecond: 0.501 },
    { rateLitresPerSecond: Infinity },
  ])('refuses malformed pour inputs %j', (patch) => {
    expect(checkPour({ ...pour, ...patch })).toMatchObject({ ok: false, code: 'invalid-input' });
  });
  it.each<Partial<DyeRequest>>([
    { positionMetres: [0, Infinity, 0] },
    { positionMetres: [0, 0] as never },
    { pigment: 'red' as never },
    { radiusMetres: 0.009 },
    { radiusMetres: 0.101 },
    { amount: -0.01 },
    { amount: 1.01 },
    { amount: NaN },
  ])('refuses malformed dye inputs %j', (patch) => {
    expect(checkDye({ ...dye, ...patch })).toMatchObject({ ok: false, code: 'invalid-input' });
  });
});

describe('v5 real runtime publication, without a device', () => {
  it('keeps pouring and dye busy until readiness, and events silent without a quantum', () => {
    const getContext = vi.fn();
    const runtime = new LiquidRuntime({
      canvas: { getContext } as unknown as HTMLCanvasElement,
      scene: { fluidMaterials: [] } as unknown as SceneDoc4,
    });
    expect(runtime.apiVersion).toBe(10);
    expect(runtime.pour(pour)).toMatchObject({ code: 'busy' });
    expect(runtime.stopPour('pour-1')).toMatchObject({ code: 'busy' });
    expect(runtime.paintDye(dye)).toMatchObject({ code: 'busy' });
    const listener = vi.fn(),
      unsubscribe = runtime.onEvents(listener);
    unsubscribe();
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
    expect(getContext).not.toHaveBeenCalled();
    expect(runtime.status().capabilities).toEqual([
      'bodies',
      'waves',
      'wave-maker',
      'gravity-vector',
      'gravity-fields',
      'shake',
      'rotation',
      'caustics',
      'underwater',
      'dye',
      'salinity',
      'diffuse',
      'audio-events',
      'viscosity',
      'oil',
      'overflow',
      'rewind',
      'surface-tension',
      'objectives',
    ]);
  });
});

describe('v5 deterministic CPU fake', () => {
  it('accepts catalog materials, copies inputs and stops only known emitters', () => {
    const runtime = fake();
    const request = { ...pour, positionMetres: [0.1, 0.25, 0] as [number, number, number] };
    const id = value(runtime.pour(request));
    request.positionMetres[0] = 99;
    request.rateLitresPerSecond = 0.5;
    expect(runtime.pours).toEqual([{ id, ...pour }]);
    expect(runtime.pour({ ...pour, materialId: 'unknown' })).toMatchObject({ code: 'invalid-input' });
    expect(runtime.pour({ ...pour, rateLitresPerSecond: 1 })).toMatchObject({ code: 'invalid-input' });
    expect(runtime.pours).toHaveLength(1);
    expect(runtime.stopPour('missing')).toMatchObject({ code: 'invalid-input' });
    expect(runtime.stopPour(id).ok).toBe(true);
    expect(runtime.pours).toHaveLength(0);
    expect(value(runtime.pour({ ...pour, materialId: 'huile-olive' }))).not.toBe(id);
    const paint = { ...dye, positionMetres: [0, 0.1, 0] as [number, number, number] };
    expect(runtime.paintDye(paint).ok).toBe(true);
    paint.positionMetres[0] = 99;
    expect(runtime.paintDye({ ...dye, amount: 2 })).toMatchObject({ code: 'invalid-input' });
    expect(runtime.dyePaints).toEqual([dye]);
  });
  it('emits a bubble for every 0.1 L, in frame batches with fixed simulated ticks', () => {
    const runtime = fake(),
      batches: (readonly LiquidEvent[])[] = [];
    runtime.onEvents((batch) => batches.push(batch));
    const id = value(runtime.pour(pour));
    runtime.advance(1);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([
      { kind: 'pour', tick: 0, rateLitresPerSecond: 0.2, positionMetres: pour.positionMetres },
      { kind: 'bubble', tick: 60, radiusMetres: 0.003, positionMetres: pour.positionMetres },
      { kind: 'bubble', tick: 120, radiusMetres: 0.003, positionMetres: pour.positionMetres },
    ]);
    runtime.stopPour(id);
    runtime.advance(1);
    expect(batches[1]).toEqual([
      { kind: 'pour', tick: 120, rateLitresPerSecond: 0, positionMetres: pour.positionMetres },
    ]);
  });
  it('produces the same ordered stream across frame groupings and multiple emitters', () => {
    const run = (frames: readonly number[]) => {
      const runtime = fake(),
        events: LiquidEvent[] = [];
      runtime.onEvents((batch) => events.push(...batch));
      runtime.pour({ ...pour, rateLitresPerSecond: 0.5 });
      runtime.pour({
        ...pour,
        materialId: 'sirop',
        positionMetres: [-0.1, 0.25, 0],
        rateLitresPerSecond: 0.03,
      });
      for (const dt of frames) runtime.advance(dt);
      return { events, tick: runtime.status().tick };
    };
    const whole = run([10]);
    expect(run(Array(600).fill(1 / 60))).toEqual(whole);
    expect(run(Array(300).fill(1 / 30))).toEqual(whole);
    expect(whole.tick).toBe(1200);
    expect(bubbles(whole.events)).toHaveLength(53);
    expect(
      whole.events.every((event, index) => index === 0 || event.tick >= whole.events[index - 1].tick),
    ).toBe(true);
  });
  it('uses pause, slow motion and single-step quanta to govern poured volume', () => {
    const runtime = fake(),
      events: LiquidEvent[] = [];
    runtime.onEvents((batch) => events.push(...batch));
    runtime.pour(pour);
    runtime.setTime({ paused: true });
    runtime.advance(20);
    expect(bubbles(events)).toHaveLength(0);
    expect(runtime.status().tick).toBe(0);
    for (let tick = 0; tick < 60; tick++) expect(runtime.step().ok).toBe(true);
    expect(bubbles(events)).toHaveLength(1);
    runtime.setTime({ paused: false, rate: 0.25 });
    runtime.advance(2);
    expect(runtime.status().simSeconds).toBe(1);
    expect(bubbles(events)).toHaveLength(2);
    expect(runtime.rewind(SIM_QUANTUM_SECONDS)).toMatchObject({ code: 'unsupported' });
  });
  it('respects dye/audio capabilities, future subscriptions and idempotent teardown', () => {
    const silent = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: [] }),
      uncalled = vi.fn();
    silent.onEvents(uncalled);
    silent.pour(pour);
    silent.advance(1);
    expect(uncalled).not.toHaveBeenCalled();
    expect(silent.paintDye(dye)).toMatchObject({ code: 'unsupported' });
    const runtime = fake(),
      first = vi.fn(),
      late = vi.fn();
    const off = runtime.onEvents(first);
    runtime.pour(pour);
    runtime.advance(1);
    runtime.onEvents(late);
    expect(late).not.toHaveBeenCalled();
    off();
    off();
    runtime.advance(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(bubbles(late.mock.calls[0][0])).toHaveLength(2);
    runtime.dispose();
    runtime.advance(1);
    expect(late).toHaveBeenCalledTimes(1);
    expect(runtime.pour(pour)).toMatchObject({ code: 'disposed' });
    expect(runtime.stopPour('pour-1')).toMatchObject({ code: 'disposed' });
    expect(runtime.paintDye(dye)).toMatchObject({ code: 'disposed' });
    expect(runtime.pours).toEqual([]);
  });
  it('isolates listener data and rejects loading mutations without allocating emitter ids', () => {
    const runtime = fake();
    runtime.onEvents((batch) => {
      (batch[0].positionMetres as unknown as number[])[0] = 99;
    });
    const second = vi.fn();
    runtime.onEvents(second);
    runtime.pour(pour);
    runtime.advance(1);
    expect(second.mock.calls[0][0][0].positionMetres).toEqual(pour.positionMetres);
    expect(runtime.pours[0].positionMetres).toEqual(pour.positionMetres);
    const queue: (() => void)[] = [];
    const loading = createLiquidRuntimeFake({ schedule: (task) => queue.push(task), capabilities: ['dye'] });
    for (const result of [loading.pour(pour), loading.stopPour('pour-1'), loading.paintDye(dye)]) {
      expect(result).toMatchObject({ code: 'busy' });
    }
    while (queue.length) queue.shift()!();
    expect(value(loading.pour(pour))).toBe('pour-1');
    const tick = loading.status().tick;
    loading.advance(Infinity);
    loading.advance(Number.MAX_VALUE);
    expect(loading.status().tick).toBe(tick);
  });
});
