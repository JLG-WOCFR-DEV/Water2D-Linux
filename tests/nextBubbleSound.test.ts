import { describe, expect, it } from 'vitest';
import type { LiquidEvent } from '../src/next/liquid/api';
import { ImpactWatch } from '../src/next/liquid/moments';
import {
  BubbleSound,
  impactPlopHz,
  minnaertHz,
  panFromMetres,
  pourStreamGain,
} from '../src/next/ui/bubbleSound';

function createFakeAudioContext() {
  const oscStarts: { f0: number; start: number; stop: number }[] = [];
  const noiseStarts: { loop: boolean; start: number; stop?: number }[] = [];
  const gainTargets: { value: number; at: number; tau: number }[] = [];
  const panValues: number[] = [];

  const makeParam = (initial = 0) => {
    const param = {
      value: initial,
      setValueAtTime(v: number) {
        param.value = v;
        return param;
      },
      exponentialRampToValueAtTime(v: number) {
        param.value = v;
        return param;
      },
      setTargetAtTime(v: number, at: number, tau: number) {
        param.value = v;
        gainTargets.push({ value: v, at, tau });
        return param;
      },
      cancelScheduledValues() {
        return param;
      },
    };
    return param;
  };
  const connectChain = () => ({
    connect<T>(next: T): T {
      return next;
    },
  });

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: connectChain(),
    async resume() {
      ctx.state = 'running';
    },
    async suspend() {
      ctx.state = 'suspended';
    },
    async close() {
      ctx.state = 'closed';
    },
    createGain() {
      return { ...connectChain(), gain: makeParam(1) };
    },
    createStereoPanner() {
      const pan = makeParam(0);
      return {
        ...connectChain(),
        pan: new Proxy(pan, {
          set(target, prop, value) {
            if (prop === 'value') panValues.push(Number(value));
            Reflect.set(target, prop, value);
            return true;
          },
        }),
      };
    },
    createBiquadFilter() {
      return { ...connectChain(), type: 'bandpass', frequency: makeParam(500), Q: makeParam(1) };
    },
    createBuffer(_ch: number, len: number) {
      const buf = new Float32Array(len);
      return { getChannelData: () => buf };
    },
    createBufferSource() {
      const rec: { loop: boolean; start: number; stop?: number } = { loop: false, start: 0 };
      return {
        ...connectChain(),
        buffer: null,
        get loop() {
          return rec.loop;
        },
        set loop(v: boolean) {
          rec.loop = v;
        },
        start(at = 0) {
          rec.start = at;
          noiseStarts.push(rec);
        },
        stop(at = 0) {
          rec.stop = at;
        },
      };
    },
    createOscillator() {
      let f0 = 0;
      const freq = {
        value: 0,
        setValueAtTime(v: number) {
          f0 = v;
          freq.value = v;
        },
        exponentialRampToValueAtTime(v: number) {
          freq.value = v;
        },
      };
      const rec = { f0: 0, start: 0, stop: 0 };
      return {
        ...connectChain(),
        type: 'sine',
        frequency: freq,
        start(at = 0) {
          rec.f0 = f0;
          rec.start = at;
          oscStarts.push(rec);
        },
        stop(at = 0) {
          rec.stop = at;
        },
      };
    },
  };

  return {
    ctx: ctx as unknown as AudioContext,
    oscStarts,
    noiseStarts,
    gainTargets,
    panValues,
  };
}

describe('simulation-driven water synthesis (BubbleSound & ImpactWatch)', () => {
  it('computes bounded, monotonic physical acoustic quantities', () => {
    expect(minnaertHz(0.002)).toBeCloseTo(1630, 0);
    expect(impactPlopHz(0.001)).toBeGreaterThan(impactPlopHz(0.5));
    expect(impactPlopHz(10)).toBeGreaterThanOrEqual(115);
    expect(impactPlopHz(0)).toBeLessThanOrEqual(380);
    expect(pourStreamGain(0)).toBe(0);
    expect(pourStreamGain(-1)).toBe(0);
    expect(pourStreamGain(0.5)).toBeGreaterThan(pourStreamGain(0.1));
    expect(pourStreamGain(100)).toBeLessThanOrEqual(0.24);
    expect(panFromMetres(-1)).toBe(-0.85);
    expect(panFromMetres(1)).toBe(0.85);
    expect(panFromMetres(0)).toBe(0);
  });

  it('ImpactWatch.seeStrikes computes impact energy and surface position for plunging bodies', () => {
    const watch = new ImpactWatch();
    const level = 0.1;
    // Frame 1: pebble above water falling downward.
    const first = watch.seeStrikes(
      [{ slot: 0, centerMetres: [0.05, 0.16, 0.02], velocityMPerSecond: [0, -1.0, 0], radiusMetres: 0.035, massKg: 0.48, held: false }],
      level,
      -9.81,
      1.0,
    );
    expect(first).toHaveLength(0);
    // Frame 2: bottom crossed below level.
    const strikes = watch.seeStrikes(
      [{ slot: 0, centerMetres: [0.05, 0.12, 0.02], velocityMPerSecond: [0, -1.4, 0], radiusMetres: 0.035, massKg: 0.48, held: false }],
      level,
      -9.81,
      1.04,
    );
    expect(strikes).toHaveLength(1);
    expect(strikes[0].speedMPerSecond).toBeGreaterThan(1.0);
    expect(strikes[0].energyJoules).toBeGreaterThan(0.2);
    expect(strikes[0].positionMetres).toEqual([0.05, level, 0.02]);
  });

  it('filters every source on a dive and sounds each crossing once, except in pause', async () => {
    const fake = createFakeAudioContext();
    const sound = new BubbleSound();
    await sound.enable(
      () => () => {},
      () => fake.ctx,
    );
    sound.setImmersed(true, true);
    expect(fake.noiseStarts).toHaveLength(0);
    sound.setImmersed(false);
    expect(fake.gainTargets.at(-1)?.value).toBe(fake.ctx.sampleRate / 2);
    sound.setImmersed(true);
    sound.setImmersed(true);
    expect(fake.gainTargets.at(-1)?.value).toBe(820);
    expect(fake.noiseStarts).toHaveLength(2);
    sound.setPaused(true);
    sound.setImmersed(false);
    expect(fake.noiseStarts).toHaveLength(2);
    expect(fake.gainTargets.at(-1)?.value).toBe(fake.ctx.sampleRate / 2);
    sound.dispose();
  });

  it('synthesizes bubbles, plunge impacts, and continuous pour streams, and mutes cleanly on pause', async () => {
    const fake = createFakeAudioContext();
    const sound = new BubbleSound();
    let emit: ((events: readonly LiquidEvent[]) => void) | null = null;
    let unsubscribed = false;

    const ok = await sound.enable(
      (listener) => {
        emit = listener;
        return () => {
          unsubscribed = true;
          emit = null;
        };
      },
      () => fake.ctx,
    );
    expect(ok).toBe(true);
    expect(sound.enabled).toBe(true);

    // Bubble events
    emit!([{ kind: 'bubble', tick: 10, radiusMetres: 0.002, positionMetres: [0.1, 0.1, 0] }]);
    expect(fake.oscStarts.length).toBe(1);
    expect(fake.oscStarts[0].f0).toBeCloseTo(1630, 0);
    expect(fake.panValues.at(-1)).toBeCloseTo(0.4, 2);

    // Impact event: cavity plop + splash noise burst + secondary droplets
    const oscBeforeImpact = fake.oscStarts.length;
    const noiseBeforeImpact = fake.noiseStarts.length;
    emit!([{ kind: 'impact', tick: 20, energyJoules: 0.35, positionMetres: [-0.08, 0.1, 0] }]);
    expect(fake.oscStarts.length).toBeGreaterThanOrEqual(oscBeforeImpact + 3);
    expect(fake.noiseStarts.length).toBe(noiseBeforeImpact + 1);
    expect(fake.noiseStarts.at(-1)!.loop).toBe(false);

    // Pour event: starts looping stream bed, schedules target gain + auto-fade to 0
    emit!([{ kind: 'pour', tick: 30, rateLitresPerSecond: 0.4, positionMetres: [0.05, 0.2, 0] }]);
    expect(fake.noiseStarts.some((n) => n.loop)).toBe(true);
    expect(fake.gainTargets.some((g) => g.value > 0)).toBe(true);
    expect(fake.gainTargets.some((g) => g.value === 0 && g.at > 1.0)).toBe(true);

    // Pause silences continuous bed and suppresses new voices
    const oscBeforePause = fake.oscStarts.length;
    sound.setPaused(true);
    expect(fake.gainTargets.at(-1)!.value).toBe(0);
    emit!([{ kind: 'bubble', tick: 40, radiusMetres: 0.002, positionMetres: [0, 0.1, 0] }]);
    expect(fake.oscStarts.length).toBe(oscBeforePause);

    sound.dispose();
    expect(unsubscribed).toBe(true);
    expect(sound.enabled).toBe(false);
  });
});
