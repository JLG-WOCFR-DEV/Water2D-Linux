import { expect, it } from 'vitest';
import { checkWaveMaker, LIQUID_LIMITS } from '../src/next/liquid/api';
import {
  encodeWaveMaker,
  pistonHeightToStroke,
  WaveMakerClock,
  waveNumber,
} from '../src/next/liquid/apic/waveMaker';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { TickJournal } from '../src/next/liquid/apic/rewind';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { ApicSim3d } from '../src/next/liquid/apic/ApicSim3d';

it('admits only the piston amplitude and frequency envelope, including null', () => {
  expect(checkWaveMaker(null).ok).toBe(true);
  for (const amplitudeMetres of [0, 0.03])
    for (const frequencyHz of [0.2, 3])
      expect(checkWaveMaker({ amplitudeMetres, frequencyHz }).ok).toBe(true);
  for (const amplitudeMetres of [-1, 0.030001, NaN, Infinity])
    expect(checkWaveMaker({ amplitudeMetres, frequencyHz: 1 }).ok).toBe(false);
  for (const frequencyHz of [0, 0.1999, 3.0001, NaN])
    expect(checkWaveMaker({ amplitudeMetres: 0.01, frequencyHz }).ok).toBe(false);
});
it('preserves prescribed motion and its exact swept flux across tick batches and snapshots', () => {
  const clock = new WaveMakerClock(),
    spec = { amplitudeMetres: 0.03, frequencyHz: 1 };
  clock.set(spec, 120);
  spec.amplitudeMetres = 0;
  expect(clock.at(120)).toMatchObject({ positionMetres: 0, phaseRadians: 0, velocityMPerSecond: 0 });
  expect(clock.at(180)?.positionMetres).toBeCloseTo(0.06, 12);
  expect(clock.at(240)?.positionMetres).toBeCloseTo(0, 12);
  const scene = productBaseScene(),
    layout = apicLayout(scene, DEFAULT_TIER);
  if (!layout.ok) throw new Error(layout.detail);
  let displacement = 0;
  for (let tick = 120; tick < 180; tick++)
    for (let s = 0; s < 2; s++)
      displacement += (encodeWaveMaker(clock, layout.value, tick, s, 2)[1] * layout.value.dxMetres) / 240;
  expect(displacement).toBeCloseTo(0.06, 8);
  const saved = clock.save(),
    before = clock.at(199.5);
  clock.set(null, 200);
  expect(clock.at(200)).toBeNull();
  clock.restore(saved);
  expect(clock.at(199.5)).toEqual(before);
  expect(clock.set({ amplitudeMetres: 0.04, frequencyHz: 1 }, 200).ok).toBe(false);
  expect(clock.save()).toEqual(saved);
});
it('matches the independent shallow/deep limits and solves finite-depth dispersion', () => {
  expect(pistonHeightToStroke(0)).toBe(0);
  expect(pistonHeightToStroke(1e-6) / 1e-6).toBeCloseTo(1, 10);
  expect(pistonHeightToStroke(1000)).toBe(2);
  expect(pistonHeightToStroke(0.5)).toBeCloseTo(0.499338301580737, 10);
  for (const f of [0.2, 0.8, 1.2, 3]) {
    const h = 0.12,
      k = waveNumber(f, h);
    expect(9.81 * k * Math.tanh(k * h)).toBeCloseTo((2 * Math.PI * f) ** 2, 10);
  }
  expect(() => waveNumber(0, 0.1)).toThrow();
  expect(() => pistonHeightToStroke(-1)).toThrow();
});
it('journals start, replacement and removal at exact ticks without retaining the caller', () => {
  type Command = { kind: 'waveMaker'; value: { amplitudeMetres: number; frequencyHz: number } | null };
  const journal = new TickJournal<Command>(),
    value = { amplitudeMetres: 0.003, frequencyHz: 1 };
  journal.append(7, { kind: 'waveMaker', value });
  value.amplitudeMetres = 0.03;
  journal.append(120, { kind: 'waveMaker', value: { amplitudeMetres: 0.006, frequencyHz: 2 } });
  journal.append(800, { kind: 'waveMaker', value: null });
  const a = new WaveMakerClock();
  for (const entry of journal.after(0, 121)) a.set(entry.value.value, entry.tick);
  expect(a.at(130)?.amplitudeMetres).toBe(0.006);
  expect(journal.entries[0].value.value?.amplitudeMetres).toBe(0.003);
  expect(journal.bytes).toBeLessThan(LIQUID_LIMITS.rewindJournalBudgetBytes);
});
it('publishes the piston position from completed ticks in the fake and freezes it during pause', () => {
  const fake = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['wave-maker'] });
  expect(fake.setWaveMaker({ amplitudeMetres: 0.01, frequencyHz: 1 }).ok).toBe(true);
  fake.advance(0.25);
  expect(fake.status().waveMaker?.positionMetres).toBeCloseTo(0.01, 12);
  const state = fake.status().waveMaker;
  fake.setTime({ paused: true });
  fake.advance(10);
  expect(fake.status().waveMaker).toEqual(state);
  expect(fake.setWaveMaker({ amplitudeMetres: 0.1, frequencyHz: 1 }).ok).toBe(false);
  expect(fake.status().waveMaker).toEqual(state);
  fake.setWaveMaker(null);
  expect(fake.status().waveMaker).toBeNull();
  fake.dispose();
  expect(fake.setWaveMaker(null)).toMatchObject({ code: 'disposed' });
  expect(createLiquidRuntimeFake({ schedule: (task) => task() }).setWaveMaker(null)).toMatchObject({
    code: 'unsupported',
  });
});
it('admits the piston journal before mutation, refuses a stroke outside the tank and logs null removal', () => {
  const admitted = apicLayout(productBaseScene(), DEFAULT_TIER);
  if (!admitted.ok) throw new Error(admitted.detail);
  const clock = new WaveMakerClock(),
    journal = new TickJournal<unknown>(1);
  const sim = Object.assign(Object.create(ApicSim3d.prototype) as object, {
    disposed: false,
    layout: admitted.value,
    waveMakerClock: clock,
    ticks: 73,
    history: { points: [], journal, head: 73 },
  }) as unknown as ApicSim3d;
  const spec = { amplitudeMetres: 0.01, frequencyHz: 1 };
  expect(sim.setWaveMaker(spec)).toMatchObject({ code: 'budget' });
  expect(clock.active).toBe(false);
  const accepted = new TickJournal<unknown>();
  Object.assign(sim, { history: { points: [], journal: accepted, head: 73 } });
  expect(sim.setWaveMaker(spec).ok).toBe(true);
  spec.amplitudeMetres = 0.03;
  expect(clock.at(73)?.amplitudeMetres).toBe(0.01);
  expect(sim.setWaveMaker(null).ok).toBe(true);
  expect(accepted.entries.map((e) => e.value)).toEqual([
    { kind: 'waveMaker', value: { amplitudeMetres: 0.01, frequencyHz: 1 } },
    { kind: 'waveMaker', value: null },
  ]);
  Object.assign(sim, { layout: { ...admitted.value, tank: { min: [0, 0, 0], max: [0.04, 0.1, 0.1] } } });
  expect(sim.setWaveMaker({ amplitudeMetres: 0.03, frequencyHz: 1 })).toMatchObject({
    code: 'invalid-input',
  });
  expect(clock.active).toBe(false);
});
it('sends spaced waves: a brief push, a slow way back, at rest where they meet, each wave alike', () => {
  const clock = new WaveMakerClock(),
    spec = { amplitudeMetres: 0.03, frequencyHz: 0.25, pushSeconds: 0.5 };
  expect(checkWaveMaker(spec).ok).toBe(true);
  for (const pushSeconds of [0.1, 2.1, NaN]) expect(checkWaveMaker({ ...spec, pushSeconds }).ok).toBe(false);
  clock.set(spec, 0);
  const at = (seconds: number) => clock.at(seconds * 120)!;
  expect(at(0)).toMatchObject({ positionMetres: 0, velocityMPerSecond: 0 });
  expect(at(0.5).positionMetres).toBeCloseTo(0.06, 12);
  expect(at(0.5).velocityMPerSecond).toBeCloseTo(0, 12);
  expect(at(2.25).positionMetres).toBeCloseTo(0.03, 12); // halfway back, over 3.5 s
  expect(at(0.25).velocityMPerSecond).toBeCloseTo((0.06 * Math.PI) / 2 / 0.5, 12);
  for (const t of [0.2, 0.5, 1.7, 3.9]) {
    expect(at(t + 4).positionMetres).toBeCloseTo(at(t).positionMetres, 12);
    // The velocity is the slope of the position.
    const slope = (at(t + 1e-4).positionMetres - at(t - 1e-4).positionMetres) / 2e-4;
    expect(at(t).velocityMPerSecond).toBeCloseTo(slope, 3);
  }
});
