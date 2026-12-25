import { expect, it } from 'vitest';
import { PourClock, emittedParticles, particleLitres } from '../src/next/liquid/apic/materials';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';

const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
const tap = { materialId: 'eau', positionMetres: [0, 0.3, 0] as const, rateLitresPerSecond: 0.05 };
it('admits four copied emitters, refuses a fifth without consuming an id, and stops each independently', () => {
  const clock = new PourClock(100000, 0.01, 100),
    ids = [];
  for (let i = 0; i < 4; i++) {
    const r = clock.start(tap, 0, tank);
    if (!r.ok) throw new Error(r.detail);
    ids.push(r.value);
  }
  const before = clock.save();
  expect(clock.start(tap, 0, tank)).toMatchObject({ code: 'busy' });
  expect(clock.save()).toEqual(before);
  expect(clock.stop(ids[1]).ok).toBe(true);
  expect(clock.emitter?.id).toBe(ids[0]);
  expect(clock.stop('unknown').ok).toBe(false);
  expect(clock.start(tap, 4, tank)).toMatchObject({ ok: true, value: 'pour-5' });
  clock.stop(ids[0]);
  expect(clock.emitter?.id).toBe(ids[2]);
});
it('allocates disjoint increasing slots and the sum of individually quantised rates across starts and stops', () => {
  const dx = 0.01,
    clock = new PourClock(100000, dx, 100),
    a = clock.start(tap, 0, tank),
    b = clock.start({ ...tap, rateLitresPerSecond: 0.1 }, 120, tank);
  if (!a.ok || !b.ok) throw new Error('Fixture failed');
  let next = 100;
  const counts = new Map<string, number>();
  for (let tick = 120; tick < 600; tick++)
    for (const e of clock.nextAll(tick)) {
      expect(e.first).toBe(next);
      next += e.count;
      counts.set(e.emitter.id, (counts.get(e.emitter.id) ?? 0) + e.count);
    }
  expect(counts.get(a.value)).toBe(emittedParticles(0.05, 600, dx));
  expect(counts.get(b.value)).toBe(emittedParticles(0.1, 480, dx));
  expect(Math.abs((clock.highWater - 100) * particleLitres(dx) - (0.05 * 5 + 0.1 * 4))).toBeLessThan(
    2 * particleLitres(dx),
  );
  const saved = clock.save();
  clock.stop(a.value);
  clock.nextAll(610);
  clock.restore(saved);
  expect(clock.save()).toEqual(saved);
});
it('shares exhaustion in deterministic start order and does not reuse a stopped or lost slot', () => {
  const clock = new PourClock(105, 0.01, 100);
  clock.start({ ...tap, rateLitresPerSecond: 0.05 }, 0, tank);
  clock.start({ ...tap, rateLitresPerSecond: 0.1 }, 0, tank);
  const emissions = clock.nextAll(0);
  expect(emissions.map((e) => e.count)).toEqual([3, 2]);
  expect(clock.highWater).toBe(105);
  expect(clock.emitters).toEqual([]);
  expect(clock.start(tap, 1, tank)).toMatchObject({ code: 'budget' });
});
it('preserves the previous single-emitter first/count sequence exactly for taps and directed jets', () => {
  for (const velocity of [undefined, [1.5, 0, 0] as const]) {
    const clock = new PourClock(10000, 0.0174, 200);
    clock.start({ ...tap, velocityMPerSecond: velocity }, 123, tank);
    let previous = 200;
    for (let tick = 123; tick < 1323; tick++) {
      const end = Math.min(10000, 200 + emittedParticles(0.05, tick + 1 - 123, 0.0174));
      const e = clock.next(tick)!;
      expect({ first: e.first, count: e.count }).toEqual({ first: previous, count: end - previous });
      previous = end;
    }
  }
});
it('publishes active taps and nozzles with ids in the fake and retains first-emitter compatibility', () => {
  const fake = createLiquidRuntimeFake({ schedule: (task) => task() }),
    a = fake.pour(tap),
    b = fake.pour({ ...tap, velocityMPerSecond: [1.5, 0, 0] });
  if (!a.ok || !b.ok) throw new Error('Fixture failed');
  expect(fake.status().jets?.map((j) => j.id)).toEqual([a.value, b.value]);
  expect(fake.status().pour?.activeEmitterId).toBe(a.value);
  fake.stopPour(a.value);
  expect(fake.status().pour?.activeEmitterId).toBe(b.value);
  expect(fake.status().pour?.tapEmitterId).toBeNull(); // the nozzle still runs, the tap does not
  expect(fake.status().jets?.[0].direction).toEqual([1, 0, 0]);
  const again = fake.pour(tap);
  expect(fake.status().pour?.tapEmitterId).toBe(again.ok && again.value);
  fake.pour(tap);
  fake.pour(tap);
  expect(fake.pour(tap)).toMatchObject({ code: 'busy' });
  fake.dispose();
});
