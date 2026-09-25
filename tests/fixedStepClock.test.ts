import { describe, expect, it } from 'vitest';
import { FixedStepClock, PhysicsTicks, PHYSICS_TICK_SECONDS as DT } from '../src/fixedStepClock';
import { HeightfieldSurface3D } from '../src/heightfieldSurface3d';

const balanced = (clock: FixedStepClock) => {
  const s = clock.snapshot();
  expect(s.activeSeconds).toBeCloseTo(s.scheduledSeconds + s.pendingSeconds + s.droppedSeconds, 9);
  expect(s.pendingSeconds).toBeLessThanOrEqual(4 * DT + 1e-9);
};

describe('horloge physique commune', () => {
  for (const hz of [15, 30, 60, 120]) it(`intègre exactement dix secondes à ${hz} Hz`, async () => {
    const clock = new FixedStepClock(), ticks = new PhysicsTicks();
    let pbf = 0, guide = 0;
    clock.take(0, true, true);
    for (let frame = 1; frame <= hz * 10; frame++) {
      const count = clock.take(frame * 1000 / hz, true, true);
      expect(count).toBeLessThanOrEqual(4);
      await ticks.advance(count, 2, { solve(dt) { pbf += dt; }, guide(dt) { guide += dt; }, async syncTelemetry() {}, checkAlive() {} });
      balanced(clock);
    }
    expect(ticks.completedTicks).toBe(600);
    expect(pbf).toBeCloseTo(10, 9); expect(guide).toBeCloseTo(10, 9);
    expect(clock.snapshot().droppedSeconds).toBeCloseTo(0, 9);
  });

  it('conserve les fractions avec jitter et un plafond de rendu à 30 Hz', () => {
    const clock = new FixedStepClock(); clock.take(0, true, true);
    let count = 0;
    for (let i = 1; i <= 1200; i++) count += clock.take(i * 1000 / 120 + (i === 1200 ? 0 : i % 2 * 0.12), true, i % 4 === 0);
    expect(count).toBe(600); balanced(clock);
  });

  it('publie le surplus d’une frame d’une seconde et du GPU occupé', () => {
    const clock = new FixedStepClock(); clock.take(0, true, true);
    expect(clock.take(1000, true, false)).toBe(0);
    expect(clock.snapshot().overloadSeconds).toBeCloseTo(1 - 4 * DT, 9);
    expect(clock.take(1010, true, true)).toBe(4);
    expect(clock.take(1010, true, true)).toBe(0);
    expect(clock.snapshot().scheduledSeconds).toBeCloseTo(4 * DT, 9); balanced(clock);
  });

  it('horodate pause/masquage sans rAF et ne rattrape pas le temps inactif', () => {
    const clock = new FixedStepClock(); clock.take(0, true, true);
    clock.update(12, false);
    clock.update(12012, true);
    expect(clock.take(12020, true, true)).toBe(0);
    expect(clock.take(12029, true, true)).toBe(1);
    expect(clock.snapshot().activeSeconds).toBeCloseTo(0.029, 9);
    expect(clock.snapshot().suspensionSeconds).toBeCloseTo(0.012, 9); balanced(clock);
  });

  it('ne soumet jamais le lot suivant avant la publication de télémétrie', async () => {
    const ticks = new PhysicsTicks(), order: string[] = [];
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const host = { solve() { order.push('solve'); }, guide() { order.push('guide'); }, checkAlive() {},
      async syncTelemetry() { order.push('sync-start'); await pending; order.push('sync-end'); } };
    await ticks.advance(3, 1, host);
    const batch = ticks.advance(2, 1, host);
    expect(order.slice(-3)).toEqual(['solve', 'guide', 'sync-start']);
    expect(ticks.completedTicks).toBe(4);
    release(); await batch;
    expect(order.slice(-3)).toEqual(['sync-end', 'solve', 'guide']);
    expect(ticks.completedTicks).toBe(5);
  });

  it('arrête les soumissions après annulation pendant le readback', async () => {
    const ticks = new PhysicsTicks(); let alive = true, solved = 0;
    const host = { solve() { solved++; }, guide() {}, checkAlive() { if (!alive) throw new Error('annulé'); },
      async syncTelemetry() { alive = false; } };
    await ticks.advance(3, 1, host);
    await expect(ticks.advance(2, 1, host)).rejects.toThrow('annulé');
    expect(solved).toBe(4);
  });

  it('permet un plafond de consommation inférieur sans élargir la réserve', () => {
    const clock = new FixedStepClock();
    clock.take(0, true, true);
    expect(clock.take(1000, true, true, 1)).toBe(1);
    expect(clock.snapshot().pendingSeconds).toBeCloseTo(3 * DT, 9);
    expect(clock.take(1010, true, true, 1)).toBe(1);
    balanced(clock);
  });

  it('ralentit le temps simulé sans changer le pas, et compte un pas manuel', () => {
    const clock = new FixedStepClock();
    clock.take(0, true, true, 4, 0.25);
    let count = 0;
    for (let frame = 1; frame <= 240; frame++) {
      count += clock.take(frame * 1000 / 60, true, true, 4, 0.25);
      balanced(clock);
    }
    expect(count).toBe(60);
    clock.update(4000, false, 0.25);
    clock.commitTick();
    balanced(clock);
    expect(clock.snapshot().scheduledSeconds).toBeCloseTo(61 * DT, 9);
    const rejected = new FixedStepClock();
    expect(() => rejected.take(0, true, true, 4, 0)).toThrow(/échelle/);
    expect(() => rejected.take(0, true, true, 4, 2)).toThrow(/échelle/);
  });

  it('refuse les horodatages et tailles de lot invalides', async () => {
    const clock = new FixedStepClock(); clock.take(100, true, true);
    expect(() => clock.take(NaN, true, true)).toThrow(/invalide/);
    expect(() => clock.take(99, true, true)).toThrow(/invalide/);
    expect(() => clock.take(200, true, true, 0)).toThrow(/invalide/);
    expect(() => clock.take(200, true, true, 5)).toThrow(/invalide/);
    const host = { solve() {}, guide() {}, async syncTelemetry() {}, checkAlive() {} };
    await expect(new PhysicsTicks().advance(5, 2, host)).rejects.toThrow(/invalide/);
    await expect(new PhysicsTicks().advance(1, 0, host)).rejects.toThrow(/invalide/);
  });

  it('subdivise le guide selon CFL sans raccourcir la durée demandée', () => {
    for (const resolution of [256, 512]) {
      const parts: number[] = [];
      const surface = Object.assign(Object.create(HeightfieldSurface3D.prototype), {
        resolution, minX: -220, maxX: 220, minZ: -220, maxZ: 220,
        stepStable(dt: number) { parts.push(dt); },
      }) as HeightfieldSurface3D;
      surface.step(1 / 30);
      expect(parts.reduce((sum, dt) => sum + dt, 0)).toBeCloseTo(1 / 30, 12);
      expect(Math.max(...parts)).toBeLessThanOrEqual(440 / (resolution - 1) / (42 * Math.SQRT2) * 0.9);
      for (const invalid of [0, -1, NaN, Infinity, 1 / 15]) expect(() => surface.step(invalid)).toThrow(/invalide/);
    }
  });
});
