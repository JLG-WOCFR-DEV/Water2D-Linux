import { describe, expect, it } from 'vitest';
import type { ToolPointerEvent } from '../src/next/contracts/tools';
import {
  LIQUID_LIMITS,
  LOAD_STAGES,
  SIM_QUANTUM_SECONDS,
  bodyVolumeM3,
  floatPrediction,
  type LoadProgress,
} from '../src/next/liquid/api';
import {
  createLiquidRuntimeFake,
  type LiquidRuntimeFake,
  type LiquidRuntimeFakeOptions,
} from '../src/next/liquid/fake';

function manual() {
  const queue: (() => void)[] = [];
  return {
    schedule: (task: () => void) => {
      queue.push(task);
    },
    flush: () => {
      while (queue.length) queue.shift()!();
    },
  };
}
function readyFake(options: LiquidRuntimeFakeOptions = {}): LiquidRuntimeFake {
  const scheduler = manual();
  const fake = createLiquidRuntimeFake({ ...options, schedule: scheduler.schedule });
  scheduler.flush();
  return fake;
}
const pointer = (phase: ToolPointerEvent['phase']): ToolPointerEvent => ({
  device: 'mouse',
  pointerId: 1,
  phase,
  canvasCssPixels: [10, 10],
  worldMetres: null,
  pressure: 0.5,
  tiltRadians: [0, 0],
  buttons: 1,
  timestampSeconds: 0,
});

describe('liquid runtime fake (V2-01 contract)', () => {
  it('reports the five load stages in order with a monotone fraction, then becomes ready', () => {
    const scheduler = manual();
    const fake = createLiquidRuntimeFake({ schedule: scheduler.schedule });
    const seen: LoadProgress[] = [];
    fake.onProgress((progress) => seen.push(progress));
    expect(fake.status().phase).toBe('loading');
    expect(fake.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500 })).toMatchObject({
      ok: false,
      code: 'busy',
    });
    scheduler.flush();
    expect(seen.slice(1).map((progress) => progress.stage)).toEqual([...LOAD_STAGES]);
    for (let index = 1; index < seen.length; index++)
      expect(seen[index].fraction).toBeGreaterThanOrEqual(seen[index - 1].fraction);
    expect(seen.at(-1)).toEqual({ stage: 'ready', fraction: 1 });
    expect(fake.status()).toMatchObject({ phase: 'ready', backend: 'fake', simSeconds: 0 });
    const late: LoadProgress[] = [];
    fake.onProgress((progress) => late.push(progress));
    expect(late).toEqual([{ stage: 'ready', fraction: 1 }]);
  });

  it('faults at the requested stage without reaching ready', () => {
    const fake = readyFake({ failAt: 'pipelines' });
    expect(fake.status().phase).toBe('fault');
    expect(fake.status().error).toContain('pipelines');
    expect(fake.time().paused).toBe(false);
    expect(fake.step()).toMatchObject({ ok: false, code: 'busy' });
  });

  it('advances simulated time in fixed quanta that follow pause and playback rate only', () => {
    const fake = readyFake();
    fake.advance(0.5);
    expect(fake.status().tick).toBe(60);
    expect(fake.setTime({ rate: 0.25 }).ok).toBe(true);
    fake.advance(0.5);
    expect(fake.status().tick).toBe(75);
    expect(fake.setTime({ paused: true }).ok).toBe(true);
    fake.advance(1);
    expect(fake.status().tick).toBe(75);
    expect(fake.step().ok).toBe(true);
    expect(fake.status().simSeconds).toBeCloseTo(76 * SIM_QUANTUM_SECONDS, 12);
    expect(fake.setTime({ rate: 0.3 as never })).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(fake.setTime({ paused: false }).ok).toBe(true);
    expect(fake.step()).toMatchObject({ ok: false, code: 'busy' });
  });

  it('bounds rewind by the available history and the ten-second window', () => {
    const fake = readyFake();
    fake.advance(2);
    expect(fake.time().rewindAvailableSeconds).toBeCloseTo(2, 9);
    expect(fake.rewind(3)).toMatchObject({ ok: false, code: 'budget' });
    expect(fake.rewind(1).ok).toBe(true);
    expect(fake.status().tick).toBe(120);
    fake.advance(20);
    expect(fake.time().rewindAvailableSeconds).toBeCloseTo(LIQUID_LIMITS.rewindMaxSeconds, 9);
    expect(fake.rewind(0)).toMatchObject({ ok: false, code: 'invalid-input' });
    const noRewind = readyFake({ capabilities: ['bodies'] });
    noRewind.advance(1);
    expect(noRewind.time().rewindAvailableSeconds).toBe(0);
    expect(noRewind.rewind(0.5)).toMatchObject({ ok: false, code: 'unsupported' });
  });

  it('validates bodies, derives mass from density and volume, and caps their number', () => {
    const fake = readyFake();
    expect(fake.addBody({ shape: 'sphere', sizeMetres: 0.001, densityKgPerM3: 500 })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(fake.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 10 })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(
      fake.addBody({
        shape: 'sphere',
        sizeMetres: 0.02,
        densityKgPerM3: 500,
        positionMetres: [0, Number.NaN, 0],
      }),
    ).toMatchObject({ ok: false });
    const added = fake.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500 });
    if (!added.ok) throw new Error(added.detail);
    expect(fake.status().bodies[0].massKg).toBeCloseTo(((500 * 4) / 3) * Math.PI * 0.02 ** 3, 12);
    expect(fake.setBody(added.value, { densityKgPerM3: 2000 }).ok).toBe(true);
    expect(fake.status().bodies[0].massKg).toBeCloseTo(2000 * bodyVolumeM3('sphere', 0.02), 12);
    expect(fake.setBody('nope', { densityKgPerM3: 900 })).toMatchObject({ ok: false, code: 'invalid-input' });
    for (let index = 1; index < LIQUID_LIMITS.maxBodies; index++)
      expect(fake.addBody({ shape: 'box', sizeMetres: 0.02, densityKgPerM3: 700 }).ok).toBe(true);
    expect(fake.addBody({ shape: 'box', sizeMetres: 0.02, densityKgPerM3: 700 })).toMatchObject({
      ok: false,
      code: 'budget',
    });
    expect(fake.liftBody(added.value).ok).toBe(true);
    expect(fake.liftBody('nope')).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(fake.removeBody(added.value).ok).toBe(true);
    expect(fake.status().bodies).toHaveLength(LIQUID_LIMITS.maxBodies - 1);
  });

  it('records gestures and commands, holds a body while grabbing, and refuses unsupported commands', () => {
    const fake = readyFake();
    const id = fake.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500 });
    if (!id.ok) throw new Error(id.detail);
    fake.pointer(pointer('start'), 'grab');
    expect(fake.status().bodies[0].held).toBe(true);
    fake.pointer(pointer('end'), 'grab');
    expect(fake.status().bodies[0].held).toBe(false);
    expect(
      fake.command({
        kind: 'impulse',
        centerMetres: [0, 0, 0],
        radiusMetres: 0.05,
        deltaVelocityMPerSecond: [0, 1, 0],
      }).ok,
    ).toBe(true);
    expect(
      fake.command({
        kind: 'dye',
        centerMetres: [0, 0, 0],
        radiusMetres: 0.05,
        concentration: 1,
        colorLinear: [1, 0, 0, 1],
      }),
    ).toMatchObject({ ok: false, code: 'unsupported' });
    expect(
      fake.command({
        kind: 'grab',
        bodyId: 'missing',
        targetMetres: [0, 0, 0],
        stiffnessNewtonsPerMetre: 10,
      }),
    ).toMatchObject({ ok: false });
    expect(fake.events.map((event) => event.kind)).toEqual(['pointer', 'pointer', 'command']);
  });

  it('notifies subscribers until unsubscribed or disposed', () => {
    const fake = readyFake();
    let calls = 0;
    const unsubscribe = fake.subscribe(() => calls++);
    fake.advance(0.1);
    unsubscribe();
    unsubscribe();
    fake.advance(0.1);
    expect(calls).toBe(1);
    fake.subscribe(() => calls++);
    fake.dispose();
    fake.advance(0.1);
    expect(calls).toBe(1);
    expect(fake.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500 })).toMatchObject({
      ok: false,
      code: 'disposed',
    });
  });

  it('predicts floating with the ±5 % neutral band of the buoyancy criterion', () => {
    expect(floatPrediction(500, 1000)).toBe('floats');
    expect(floatPrediction(1000, 1000)).toBe('neutral');
    expect(floatPrediction(1040, 1000)).toBe('neutral');
    expect(floatPrediction(2600, 1000)).toBe('sinks');
  });

  it('accepts waves and gravity only with their capabilities and within bounds (API v3)', () => {
    const fake = readyFake({ capabilities: ['waves', 'gravity-vector'] });
    expect(fake.makeWave(0.5).ok).toBe(true);
    expect(fake.makeWave(2)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(fake.setGravity([0, 0, 0]).ok).toBe(true);
    expect(fake.setGravity([0, -500, 0])).toMatchObject({ ok: false, code: 'invalid-input' });
    const limited = readyFake({ capabilities: [] });
    expect(limited.makeWave(0.5)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(limited.setGravity([0, -9.81, 0])).toMatchObject({ ok: false, code: 'unsupported' });
  });
});
