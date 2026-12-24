import { describe, expect, it } from 'vitest';
import { checkpointBefore, rewindPlan, TickJournal } from '../src/next/liquid/apic/rewind';
import {
  capillarySubsteps,
  capillaryTimeStep,
  levelSetCurvature,
} from '../src/next/liquid/apic/surfaceTension';
import { checkPour } from '../src/next/liquid/api';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { PourClock } from '../src/next/liquid/apic/materials';

describe('P8 tick journal and lossless checkpoint admission', () => {
  it('copies commands, preserves same-tick order and includes the checkpoint sequence boundary', () => {
    const journal = new TickJournal<{ impulse: number[] }>(),
      command = { impulse: [1, 2, 3] };
    expect(journal.append(61, command).ok).toBe(true);
    command.impulse[0] = 9;
    journal.append(61, { impulse: [4] });
    journal.append(100, { impulse: [5] });
    expect(journal.after(0, 61).map((e) => e.value.impulse)).toEqual([[1, 2, 3], [4]]);
    expect(journal.after(1, 61).map((e) => e.sequence)).toEqual([1]);
    journal.branch(61);
    expect(journal.entries.map((e) => e.tick)).toEqual([61, 61]);
    journal.prune(1);
    expect(journal.entries.map((e) => e.sequence)).toEqual([1]);
  });
  it('refuses an exhausted journal without changing accepted commands', () => {
    const j = new TickJournal<string>(32);
    expect(j.append(0, 'a').ok).toBe(true);
    expect(j.append(1, 'b')).toMatchObject({ ok: false, code: 'budget' });
    expect(j.entries).toHaveLength(1);
  });
  it('selects the newest predecessor, including exact ticks and uneven frame batches', () => {
    const points = [{ tick: 0 }, { tick: 67 }, { tick: 129 }, { tick: 193 }];
    expect(checkpointBefore(points, 128)?.tick).toBe(67);
    expect(checkpointBefore(points, 129)?.tick).toBe(129);
    expect(checkpointBefore(points, -1)).toBeUndefined();
  });
  it('bounds the complete GPU ring and chooses a coarser cadence before refusing a budget', () => {
    expect(rewindPlan(8 * 1024 ** 2)).toMatchObject({ ok: true, value: { intervalTicks: 60, slots: 22 } });
    const plan = rewindPlan(33 * 1024 ** 2);
    expect(plan.ok && plan.value.bytes <= 256 * 1024 ** 2).toBe(true);
    expect(rewindPlan(90 * 1024 ** 2)).toMatchObject({ code: 'budget' });
    expect(rewindPlan(100, 299)).toMatchObject({ code: 'budget' });
    // High, 1/60 s a tick: ten seconds are 600 ticks, so the same memory halves what one step back replays.
    expect(plan.ok && plan.value.intervalTicks).toBe(240);
    expect(rewindPlan(33 * 1024 ** 2, undefined, 600)).toMatchObject({
      ok: true,
      value: { intervalTicks: 120, slots: 7 },
    });
  });
});
describe('P8 capillarity and directed emission', () => {
  it('has curvature +2/R for a sphere in independent axial and oblique directions', () => {
    const radius = 0.03,
      sphere = (x: number, y: number, z: number) => Math.hypot(x, y, z) - radius;
    for (const v of [
      [1, 0, 0],
      [1, 1, 1],
      [-2, 1, 3],
    ]) {
      const p = v.map((x) => (x * radius) / Math.hypot(...v));
      expect(levelSetCurvature(sphere, p, 0.0005)).toBeCloseTo(2 / radius, 1);
    }
    expect(levelSetCurvature((x, y, z) => 2 * x - y + z, [0, 0, 0], 0.001)).toBeCloseTo(0, 8);
  });
  it('keeps physical sigma and resolves the capillary bound with a half-bound safety margin', () => {
    expect(capillaryTimeStep(998.2, 0.0174, 0.07274)).toBeCloseTo(0.10727, 4);
    for (const dx of [0.0174, 0.003, 0.0018])
      expect(1 / 120 / capillarySubsteps(998.2, dx, 0.07274)).toBeLessThan(
        0.5 * capillaryTimeStep(998.2, dx, 0.07274),
      );
  });
  it('admits finite initial jet velocities up to the transport limit', () => {
    const pour = { materialId: 'eau', positionMetres: [0, 0.1, 0] as const, rateLitresPerSecond: 0.05 };
    expect(checkPour({ ...pour, velocityMPerSecond: [0.64, 0, 0] }).ok).toBe(true);
    for (const velocityMPerSecond of [
      [0, 0, 0],
      [5, 0, 0],
      [NaN, 0, 0],
    ] as const)
      expect(checkPour({ ...pour, velocityMPerSecond }).ok).toBe(false);
  });
  it('publishes a copied jet descriptor in the CPU fake', () => {
    const runtime = createLiquidRuntimeFake({ schedule: (task) => task() }),
      velocity: [number, number, number] = [0.64, 0, 0];
    const result = runtime.pour({
      materialId: 'eau',
      positionMetres: [0, 0.1, 0],
      rateLitresPerSecond: 0.05,
      velocityMPerSecond: velocity,
    });
    expect(result.ok).toBe(true);
    velocity[0] = 3;
    expect(runtime.status().jet).toMatchObject({
      active: true,
      direction: [1, 0, 0],
      velocityMPerSecond: [0.64, 0, 0],
    });
    if (result.ok) runtime.stopPour(result.value);
    expect(runtime.status().jet).toMatchObject({ active: false, velocityMPerSecond: [0.64, 0, 0] });
  });
  it('refuses an unbounded or wall-crossing nozzle before consuming an emitter id', () => {
    const clock = new PourClock(1000, 0.005, 100),
      tank = { min: [-0.1, 0, -0.1], max: [0.1, 0.2, 0.1] } as const;
    const request = { materialId: 'eau', positionMetres: [0, 0.1, 0] as const, rateLitresPerSecond: 0.05 };
    expect(clock.start({ ...request, velocityMPerSecond: [1e-300, 0, 0] }, 0, tank)).toMatchObject({
      code: 'invalid-input',
    });
    expect(
      clock.start({ ...request, positionMetres: [0, 0.199, 0], velocityMPerSecond: [0.64, 0, 0] }, 0, tank),
    ).toMatchObject({ code: 'invalid-input' });
    expect(clock.start({ ...request, velocityMPerSecond: [0.64, 0, 0] }, 0, tank)).toMatchObject({
      ok: true,
      value: 'pour-1',
    });
  });
});
