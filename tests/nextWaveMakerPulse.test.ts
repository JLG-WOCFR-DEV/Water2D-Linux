import { expect, it } from 'vitest';
import { checkWaveMakerPulse, LIQUID_LIMITS } from '../src/next/liquid/api';
import { WaveMakerClock, encodeWaveMaker } from '../src/next/liquid/apic/waveMaker';
import { ApicSim3d } from '../src/next/liquid/apic/ApicSim3d';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { TickJournal } from '../src/next/liquid/apic/rewind';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';

it('admits finite full strokes 0–30 cm, durations 0.2–3 s and plate speeds up to 1.6 m/s only', () => {
  for (const strokeMetres of [0, 0.06])
    for (const durationSeconds of [0.2, 3])
      expect(checkWaveMakerPulse({ strokeMetres, durationSeconds }).ok).toBe(true);
  expect(checkWaveMakerPulse({ strokeMetres: 0.3, durationSeconds: 0.5, holdSeconds: 1.5 }).ok).toBe(true);
  expect(checkWaveMakerPulse({ strokeMetres: 0.3, durationSeconds: 0.25 }).ok).toBe(false); // 1.9 m/s
  for (const holdSeconds of [-1, 10.1, NaN])
    expect(checkWaveMakerPulse({ strokeMetres: 0.03, durationSeconds: 1, holdSeconds }).ok).toBe(false);
  for (const strokeMetres of [-1, 0.300001, NaN, Infinity])
    expect(checkWaveMakerPulse({ strokeMetres, durationSeconds: 1 }).ok).toBe(false);
  for (const durationSeconds of [0, 0.19999, 3.0001, NaN, Infinity])
    expect(checkWaveMakerPulse({ strokeMetres: 0.03, durationSeconds }).ok).toBe(false);
  expect(checkWaveMakerPulse(null as never).ok).toBe(false);
});

it('holds a single half cosine indefinitely and integrates its full swept flux even across a fractional endpoint', () => {
  const clock = new WaveMakerClock(),
    spec = { strokeMetres: 0.06, durationSeconds: 0.333 };
  clock.pulse(spec, 17);
  spec.strokeMetres = 0;
  expect(clock.at(17)).toMatchObject({
    mode: 'pulse',
    phase: 'advancing',
    positionMetres: 0,
    velocityMPerSecond: 0,
  });
  expect(clock.at(17 + 0.333 * 60)?.positionMetres).toBeCloseTo(0.03, 14);
  expect(clock.at(57)).toMatchObject({ phase: 'held', positionMetres: 0.06, velocityMPerSecond: 0 });
  expect(clock.at(100000)).toEqual(clock.at(57));
  const result = apicLayout(productBaseScene(), DEFAULT_TIER);
  if (!result.ok) throw new Error(result.detail);
  let displacement = 0;
  for (let tick = 17; tick < 80; tick++)
    for (let s = 0; s < 2; s++)
      displacement += (encodeWaveMaker(clock, result.value, tick, s, 2)[1] * result.value.dxMetres) / 240;
  expect(displacement).toBeCloseTo(0.06, 8);
  const saved = clock.save();
  clock.set(null, 80);
  clock.restore(saved);
  expect(clock.at(100)).toEqual(clock.at(57));
});

it('returns smoothly from hold, defers an early stop, never restarts a return and refuses teleporting commands', () => {
  const clock = new WaveMakerClock();
  clock.pulse({ strokeMetres: 0.024, durationSeconds: 0.5 }, 10);
  const atStop = clock.at(30);
  clock.set(null, 30);
  expect(clock.at(30)).toEqual(atStop);
  expect(clock.at(70)).toMatchObject({ phase: 'returning', positionMetres: 0.024, velocityMPerSecond: 0 });
  expect(clock.at(250)?.positionMetres).toBeCloseTo(0.012, 14);
  expect(clock.at(250)!.velocityMPerSecond).toBeLessThan(0);
  const layout = apicLayout(productBaseScene(), DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  let returned = 0;
  for (let tick = 70; tick < 430; tick++)
    for (let s = 0; s < 2; s++)
      returned += (encodeWaveMaker(clock, layout.value, tick, s, 2)[1] * layout.value.dxMetres) / 240;
  expect(returned).toBeCloseTo(-0.024, 8);
  const saved = clock.save();
  clock.set(null, 300);
  expect(clock.save()).toEqual(saved);
  expect(clock.pulse({ strokeMetres: 0.01, durationSeconds: 1 }, 300)).toMatchObject({ code: 'busy' });
  expect(clock.set({ amplitudeMetres: 0.01, frequencyHz: 1 }, 300)).toMatchObject({ code: 'busy' });
  expect(clock.save()).toEqual(saved);
  expect(clock.at(430)).toMatchObject({ phase: 'parked', positionMetres: 0, velocityMPerSecond: 0 });
  expect(clock.active).toBe(true); // keep the same wall transport across arbitrary tick batches
  expect(clock.pulse({ strokeMetres: 0.01, durationSeconds: 1 }, 430).ok).toBe(true);
  const oscillating = new WaveMakerClock();
  oscillating.set({ amplitudeMetres: 0.01, frequencyHz: 1 }, 0);
  expect(oscillating.pulse({ strokeMetres: 0.01, durationSeconds: 1 }, 120)).toMatchObject({ code: 'busy' });
  oscillating.set(null, 120);
  expect(oscillating.at(120)).toBeNull();
});

it('goes home by itself after its hold, sooner if called, and is then ready for another stroke', () => {
  const clock = new WaveMakerClock(),
    spec = { strokeMetres: 0.3, durationSeconds: 0.5, holdSeconds: 1.5 },
    at = (seconds: number) => clock.at(seconds / clock.quantumSeconds)!;
  expect(clock.pulse(spec, 0).ok).toBe(true);
  expect(at(1.9)).toMatchObject({ phase: 'held', positionMetres: 0.3 });
  expect(at(2.5).phase).toBe('returning');
  expect(at(5)).toMatchObject({ phase: 'parked', positionMetres: 0 });
  const called = 1 / clock.quantumSeconds;
  clock.set(null, called);
  expect(at(4)).toMatchObject({ phase: 'parked', positionMetres: 0 });
  const saved = clock.save();
  clock.set(null, 2 * called); // already on its way
  expect(clock.save()).toEqual(saved);
  expect(clock.pulse(spec, 4 * called).ok).toBe(true);
  // A stroke may ask for a slower way back.
  const slow = new WaveMakerClock();
  expect(slow.pulse({ ...spec, returnSeconds: 5 }, 0).ok).toBe(true);
  expect(slow.at(5 / slow.quantumSeconds)?.phase).toBe('returning');
  expect(slow.at(7 / slow.quantumSeconds)).toMatchObject({ phase: 'parked', positionMetres: 0 });
  for (const returnSeconds of [0.5, 11, NaN])
    expect(checkWaveMakerPulse({ ...spec, returnSeconds }).ok).toBe(false);
});

it('admits the journal and tank envelope before mutation and copies the pulse request', () => {
  const result = apicLayout(productBaseScene(), DEFAULT_TIER);
  if (!result.ok) throw new Error(result.detail);
  const clock = new WaveMakerClock(),
    journal = new TickJournal<unknown>(1);
  const sim = Object.assign(Object.create(ApicSim3d.prototype) as object, {
    disposed: false,
    layout: result.value,
    waveMakerClock: clock,
    ticks: 73,
    history: { points: [], journal, head: 73 },
  }) as unknown as ApicSim3d;
  const spec = { strokeMetres: 0.03, durationSeconds: 0.5 };
  expect(sim.pulseWaveMaker(spec)).toMatchObject({ code: 'budget' });
  expect(clock.active).toBe(false);
  const accepted = new TickJournal<unknown>();
  Object.assign(sim, { history: { points: [], journal: accepted, head: 73 } });
  expect(sim.pulseWaveMaker(spec).ok).toBe(true);
  spec.strokeMetres = 0.06;
  expect(clock.at(200)?.positionMetres).toBe(0.03);
  expect(accepted.entries[0].value).toEqual({
    kind: 'waveMakerPulse',
    value: { strokeMetres: 0.03, durationSeconds: 0.5 },
  });
  const bytes = accepted.bytes;
  expect(sim.pulseWaveMaker(spec)).toMatchObject({ code: 'busy' });
  expect(accepted.bytes).toBe(bytes);
  clock.restore(null);
  Object.assign(sim, { layout: { ...result.value, tank: { min: [0, 0, 0], max: [0.04, 0.1, 0.1] } } });
  expect(sim.pulseWaveMaker(spec)).toMatchObject({ code: 'invalid-input' });
  expect(clock.active).toBe(false);
  expect(accepted.bytes).toBeLessThan(LIQUID_LIMITS.rewindJournalBudgetBytes);
});

it('exposes the same phases, pause, refusals, return and second pulse through the fake', () => {
  const fake = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['wave-maker'] });
  expect(fake.pulseWaveMaker({ strokeMetres: 0.024, durationSeconds: 0.5 }).ok).toBe(true);
  fake.advance(0.5);
  expect(fake.status().waveMaker).toMatchObject({
    phase: 'held',
    positionMetres: 0.024,
    velocityMPerSecond: 0,
  });
  fake.setTime({ paused: true });
  fake.setWaveMaker(null);
  const state = fake.status().waveMaker;
  fake.advance(10);
  expect(fake.status().waveMaker).toEqual(state);
  fake.setTime({ paused: false });
  fake.advance(3);
  expect(fake.status().waveMaker).toMatchObject({ phase: 'parked', positionMetres: 0 });
  expect(fake.pulseWaveMaker({ strokeMetres: 0.01, durationSeconds: 1 }).ok).toBe(true);
  fake.dispose();
  expect(fake.pulseWaveMaker({ strokeMetres: 0.01, durationSeconds: 1 })).toMatchObject({ code: 'disposed' });
  expect(
    createLiquidRuntimeFake({ schedule: (task) => task() }).pulseWaveMaker({
      strokeMetres: 0.01,
      durationSeconds: 1,
    }),
  ).toMatchObject({ code: 'unsupported' });
});
