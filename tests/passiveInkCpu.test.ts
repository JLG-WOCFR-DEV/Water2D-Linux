import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sim, S } from '../src/sim';
import type { InkProfile, MaterialResult } from '../src/fluidMaterial';
import type { MaterialSnapshotV1 } from '../src/fluidMaterialSnapshot';

function profile(): InkProfile {
  return {
    schema: 1,
    speciesId: 1,
    reference: 'artistic-dilute',
    absorptionPerUnitAtReference: [0.16, 0.08, 0.02],
    diffusionPerSecond: 0,
  };
}

function accepted(result: MaterialResult): { epoch: number; revision: number } {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Material admission failed: ${result.reason}`);
  return result;
}

function smallSim(count = 32): Sim {
  const sim = new Sim(480, 360);
  sim.maxN = count;
  sim.spawn();
  expect(sim.N).toBe(count);
  return sim;
}

function physical(sim: Sim): Float32Array<ArrayBuffer> {
  const values = new Float32Array(sim.N * 4);
  for (let i = 0; i < sim.N; i++) values.set([sim.px[i], sim.py[i], sim.vx[i], sim.vy[i]], i * 4);
  return values;
}

function bits(values: Float32Array): number[] {
  return Array.from(new Uint32Array(values.slice().buffer));
}

function carriers(snapshot: MaterialSnapshotV1) {
  const cBits = new Uint32Array(snapshot.concentrations.buffer);
  return new Map(
    Array.from(
      snapshot.particleIds,
      (id, i) =>
        [
          id,
          {
            concentration: snapshot.concentrations[i],
            concentrationBits: cBits[i],
            physical: Array.from(snapshot.physical.slice(i * 4, i * 4 + 4)),
          },
        ] as const,
    ),
  );
}

function assertCanonical(snapshot: MaterialSnapshotV1): void {
  const concentrations = new Uint32Array(snapshot.concentrations.buffer);
  expect(snapshot.material.byteLength).toBe(snapshot.capacity * 16);
  expect(snapshot.physical.length).toBe(snapshot.capacity * 4);
  expect(new Set(snapshot.particleIds).size).toBe(snapshot.liveCount);
  expect(snapshot.particleIds.every((id) => id !== 0)).toBe(true);
  for (let i = 0; i < snapshot.liveCount; i++) {
    expect(Array.from(snapshot.material.slice(4 * i, 4 * i + 4))).toEqual([
      snapshot.particleIds[i],
      0,
      concentrations[i],
      0,
    ]);
    expect(snapshot.materialIds[i]).toBe(0);
    expect(snapshot.concentrations[i]).toBeGreaterThanOrEqual(0);
    expect(snapshot.concentrations[i]).toBeLessThanOrEqual(1);
  }
  expect(snapshot.material.subarray(snapshot.liveCount * 4).every((word) => word === 0)).toBe(true);
  const measuredQ = Array.from(snapshot.concentrations).reduce((sum, value) => sum + value, 0);
  expect(snapshot.QLive).toBe(measuredQ);
  const ledger = snapshot.ledger;
  const budget = ledger.initialQ + ledger.injectedQ + ledger.emittedQ + ledger.removedQ;
  expect(
    Math.abs(measuredQ - (ledger.initialQ + ledger.injectedQ + ledger.emittedQ - ledger.removedQ)),
  ).toBeLessThanOrEqual(1e-6 * Math.max(1, budget));
}

async function irregularInk(sim: Sim, epoch: number): Promise<void> {
  // Isolated doses at physical porters produce a nonuniform f32 motif through
  // the public API, without writing the material owner or canonical slots.
  for (let i = 0; i < sim.N; i++) {
    accepted(
      sim.addInk({ epoch, center: [sim.px[i], sim.py[i]], radius: S / 4, dose01: 0.07 + (i % 9) * 0.091 }),
    );
    if (i % 16 === 15) accepted(await sim.flushMaterialCommands());
  }
  accepted(await sim.flushMaterialCommands());
}

async function seeded<T>(work: (calls: () => number) => Promise<T>): Promise<T> {
  let state = 0x327bd159,
    count = 0;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => {
    count++;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  });
  try {
    return await work(() => count);
  } finally {
    random.mockRestore();
  }
}

describe('M1 passive ink on the real CPU Sim', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps default and enabled zero-ink physics, births and RNG bit identical at the same seed', async () => {
    const run = (enabled: boolean) =>
      seeded(async (calls) => {
        const sim = smallSim(48);
        const activationCalls = calls();
        if (enabled) {
          accepted(await sim.enablePassiveInk(profile()));
          expect(calls()).toBe(activationCalls);
        }
        sim.obstN = 1;
        sim.obst.set([240, sim.tank.floor - 24, 22, 0]);
        sim.tap.on = true;
        sim.tap.x = 0.5;
        sim.tap.rate = 24;
        for (let frame = 0; frame < 48; frame++) sim.step(1 / 120);
        const result = {
          count: sim.N,
          positionsAndVelocities: bits(physical(sim)),
          calls: calls(),
          tapAccumulator: sim.tap.acc,
        };
        if (enabled) {
          const snapshot = await sim.readMaterialSnapshot();
          expect(snapshot.QLive).toBe(0);
          assertCanonical(snapshot);
        }
        return result;
      });
    const off = await run(false),
      zero = await run(true);
    expect(off.count).toBeGreaterThan(48);
    expect(zero).toEqual(off);
  });

  it('refuses unrepresentable diffusion and unknown/invalid profiles before enabling material', async () => {
    const sim = smallSim();
    expect(await sim.enablePassiveInk({ ...profile(), diffusionPerSecond: Number.MIN_VALUE })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    for (const invalid of [
      { ...profile(), speciesId: 2 },
      { ...profile(), schema: 2 },
      { ...profile(), absorptionPerUnitAtReference: [NaN, 0, 0] },
      { ...profile(), absorptionPerUnitAtReference: [0.201, 0, 0] },
    ])
      expect(await sim.enablePassiveInk(invalid as InkProfile)).toEqual({ ok: false, reason: 'invalid' });
    await expect(sim.readMaterialSnapshot()).rejects.toMatchObject({ reason: 'unsupported' });
    expect(sim.setEmitterConcentration(0.5)).toEqual({ ok: false, reason: 'unsupported' });
    expect(sim.addInk({ epoch: 1, center: [200, 200], radius: 20, dose01: 0.2 })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  it('validates doses, dimensions, stale epochs and the queue of 32 without losing admitted commands', async () => {
    const sim = smallSim(4),
      { epoch } = accepted(await sim.enablePassiveInk(profile()));
    const base = { epoch, center: [sim.px[0], sim.py[0]], radius: 2, dose01: 0.01 };
    for (const command of [
      { ...base, center: [0, 0, 0] },
      { ...base, center: [NaN, 0] },
      { ...base, radius: 0 },
      { ...base, radius: Infinity },
      { ...base, dose01: -0.1 },
      { ...base, dose01: 1.01 },
      { ...base, dose01: NaN },
    ])
      expect(sim.addInk(command)).toEqual({ ok: false, reason: 'invalid' });
    expect(sim.addInk({ ...base, epoch: epoch + 1 })).toEqual({ ok: false, reason: 'stale' });
    for (const value of [NaN, Infinity, -0.1, 1.01])
      expect(sim.setEmitterConcentration(value)).toEqual({ ok: false, reason: 'invalid' });
    const revisions = [];
    for (let i = 0; i < 32; i++) revisions.push(accepted(sim.addInk(base)).revision);
    expect(sim.addInk(base)).toEqual({ ok: false, reason: 'budget' });
    // Admission owns the center even if its caller edits the original array.
    base.center[0] = -5000;
    const snapshot = await sim.readMaterialSnapshot();
    const injections = snapshot.ledger.events.filter((event) => event.kind === 'injection');
    expect(injections.map((event) => event.revision)).toEqual(revisions);
    expect(snapshot.revision).toBe(revisions.at(-1));
    const observedDeltas = injections.reduce((sum, event) => sum + event.acceptedQ, 0);
    expect(observedDeltas).toBe(snapshot.QLive);
    expect(snapshot.QLive).toBeGreaterThan(0);
    assertCanonical(snapshot);
    accepted(sim.addInk(base));
  });

  it('flushes a dose in pause without position, velocity, birth, RNG or simulated-time changes', async () => {
    await seeded(async (calls) => {
      const sim = smallSim(4),
        { epoch } = accepted(await sim.enablePassiveInk(profile()));
      const before = await sim.readMaterialSnapshot(),
        rawPhysical = bits(physical(sim));
      sim.tap.on = true;
      sim.tap.rate = 120;
      sim.tap.acc = 0.75;
      const rngBefore = calls();
      const receipt = accepted(sim.addInk({ epoch, center: [sim.px[0], sim.py[0]], radius: 2, dose01: 0.2 }));
      accepted(await sim.flushMaterialCommands());
      const after = await sim.readMaterialSnapshot();
      expect(after.QLive).toBeGreaterThan(0);
      expect(after.revision).toBe(receipt.revision);
      expect(bits(physical(sim))).toEqual(rawPhysical);
      expect(bits(after.physical)).toEqual(bits(before.physical));
      expect(after.liveCount).toBe(before.liveCount);
      expect(after.simulatedSeconds).toBe(before.simulatedSeconds);
      expect(sim.tap.acc).toBe(0.75);
      expect(calls()).toBe(rngBefore);
      assertCanonical(after);
    });
  });

  it('reports accepted quantity from stored f32 values, including radial falloff and saturation', async () => {
    const sim = smallSim(4);
    sim.px.set([120, 130, 140, 180]);
    sim.py.fill(160, 0, 4);
    const { epoch } = accepted(await sim.enablePassiveInk(profile()));
    const dose = 0.100000001;
    accepted(sim.addInk({ epoch, center: [120, 160], radius: 20, dose01: dose }));
    const first = await sim.readMaterialSnapshot();
    // At r=R/2 the analytic weight is (3/4)^3; at r=R and beyond it is zero.
    expect(Array.from(first.concentrations)).toEqual([
      Math.fround(dose),
      Math.fround((dose * 27) / 64),
      0,
      0,
    ]);
    expect(first.ledger.injectedQ).toBe(first.QLive);
    expect(first.ledger.injectedQ).not.toBe(dose * (1 + 27 / 64));
    accepted(sim.addInk({ epoch, center: [120, 160], radius: 20, dose01: 1 }));
    const saturated = await sim.readMaterialSnapshot();
    expect(saturated.concentrations[0]).toBe(1);
    expect(saturated.ledger.events.at(-1)!.acceptedQ).toBe(saturated.QLive - first.QLive);
    expect(saturated.ledger.clippedQ).toBeGreaterThan(0);
    accepted(sim.addInk({ epoch, center: [-1000, -1000], radius: 10, dose01: 1 }));
    const outside = await sim.readMaterialSnapshot();
    expect(outside.ledger.events.at(-1)!.acceptedQ).toBe(0);
    expect(bits(outside.concentrations)).toEqual(bits(saturated.concentrations));
    assertCanonical(outside);
  });

  it('keeps IDs, exact concentrations and physical alignment when several dead tail carriers replace the same slot', async () => {
    const sim = smallSim(12),
      { epoch } = accepted(await sim.enablePassiveInk(profile()));
    await irregularInk(sim, epoch);
    for (let i = 0; i < sim.N; i++) {
      sim.vx[i] = i * 3;
      sim.vy[i] = -i * 2;
    }
    const before = await sim.readMaterialSnapshot(),
      expected = carriers(before);
    const deadSlots = [0, 1, sim.N - 2, sim.N - 1];
    const deadIds = new Set(deadSlots.map((slot) => before.particleIds[slot]));
    const removedQ = deadSlots.reduce((sum, slot) => sum + before.concentrations[slot], 0);
    for (const slot of deadSlots) sim.px[slot] = -5000;
    sim.cull();
    const after = await sim.readMaterialSnapshot();
    expect(after.liveCount).toBe(before.liveCount - deadSlots.length);
    expect(after.ledger.removedQ).toBe(removedQ);
    expect(after.QLive).toBe(before.QLive - removedQ);
    for (const [id, actual] of carriers(after)) {
      expect(deadIds.has(id)).toBe(false);
      expect(actual).toEqual(expected.get(id));
    }
    expect(new Set(after.particleIds)).toEqual(
      new Set(Array.from(before.particleIds).filter((id) => !deadIds.has(id))),
    );
    assertCanonical(after);
  });

  it('applies emitter changes only to future births and never reuses an ID after removal', async () => {
    const sim = smallSim(8);
    accepted(await sim.enablePassiveInk(profile()));
    const original = await sim.readMaterialSnapshot();
    sim.tap.on = true;
    sim.tap.rate = 64;
    const value = 0.300000001,
      stored = Math.fround(value);
    accepted(sim.setEmitterConcentration(value));
    sim.emitTap(1 / 16);
    const colored = await sim.readMaterialSnapshot();
    const firstNewIds = Array.from(colored.particleIds.slice(original.liveCount));
    expect(firstNewIds.length).toBeGreaterThan(0);
    expect(firstNewIds.every((id) => id > Math.max(...original.particleIds))).toBe(true);
    expect(Array.from(colored.concentrations.slice(0, original.liveCount))).toEqual(
      Array(original.liveCount).fill(0),
    );
    expect(Array.from(colored.concentrations.slice(original.liveCount))).toEqual(
      Array(firstNewIds.length).fill(stored),
    );
    expect(colored.ledger.emittedQ).toBe(firstNewIds.length * stored);
    accepted(sim.setEmitterConcentration(0));
    sim.emitTap(1 / 16);
    const clear = await sim.readMaterialSnapshot();
    for (const id of firstNewIds)
      expect(carriers(clear).get(id)!.concentrationBits).toBe(carriers(colored).get(id)!.concentrationBits);
    expect(Array.from(clear.concentrations.slice(colored.liveCount))).toEqual(
      Array(clear.liveCount - colored.liveCount).fill(0),
    );
    const oldMaximum = Math.max(...clear.particleIds);
    const dyedSlot = Array.from(clear.particleIds).indexOf(firstNewIds[0]);
    sim.px[dyedSlot] = -5000;
    sim.cull();
    sim.emitTap(1 / 16);
    const final = await sim.readMaterialSnapshot();
    expect(final.particleIds.includes(firstNewIds[0])).toBe(false);
    expect(final.particleIds.some((id) => id > oldMaximum)).toBe(true);
    expect(final.ledger.removedQ).toBe(stored);
    assertCanonical(final);
  });

  it('resets epoch, pending doses, quantity and time while preserving the pure-water initialization', async () => {
    const sim = smallSim(12),
      { epoch } = accepted(await sim.enablePassiveInk(profile()));
    await irregularInk(sim, epoch);
    sim.step(1 / 120);
    const dyed = await sim.readMaterialSnapshot();
    expect(dyed.simulatedSeconds).toBeGreaterThan(0);
    accepted(sim.setEmitterConcentration(0.7));
    accepted(sim.addInk({ epoch, center: [sim.px[0], sim.py[0]], radius: 30, dose01: 1 }));
    sim.spawn();
    const reset = await sim.readMaterialSnapshot();
    expect(reset.epoch).not.toBe(epoch);
    expect(reset.QLive).toBe(0);
    expect(reset.simulatedSeconds).toBe(0);
    expect(reset.ledger.injectedQ).toBe(0);
    expect(reset.ledger.emittedQ).toBe(0);
    expect(reset.ledger.removedQ).toBe(0);
    expect(reset.ledger.events).toHaveLength(0);
    expect(sim.addInk({ epoch, center: [sim.px[0], sim.py[0]], radius: 30, dose01: 1 })).toEqual({
      ok: false,
      reason: 'stale',
    });
    assertCanonical(reset);
  });

  it('keeps c(id) bit exact through 600 real mechanical steps, sorting, obstacle contact, stirring and resize', async () => {
    await seeded(async () => {
      const sim = smallSim(32),
        { epoch } = accepted(await sim.enablePassiveInk(profile()));
      await irregularInk(sim, epoch);
      const before = await sim.readMaterialSnapshot(),
        reference = carriers(before);
      sim.obstN = 1;
      sim.obst.set([240, sim.tank.floor - 24, 24, 0]);
      sim.mouse.active = true;
      sim.mR = 36;
      let moved = false;
      for (let frame = 0; frame < 600; frame++) {
        sim.mouse.x = 210 + 36 * Math.sin(frame / 24);
        sim.mouse.y = sim.tank.floor - 45 + 14 * Math.cos(frame / 30);
        sim.mouse.vx = 45 * Math.cos(frame / 24);
        sim.mouse.vy = -20 * Math.sin(frame / 30);
        sim.step(1 / 120);
        if (frame % 30 === 29) {
          const snapshot = await sim.readMaterialSnapshot();
          expect(snapshot.liveCount).toBe(before.liveCount);
          for (const [id, state] of carriers(snapshot)) {
            expect(state.concentrationBits).toBe(reference.get(id)!.concentrationBits);
            if (
              state.physical[0] !== reference.get(id)!.physical[0] ||
              state.physical[1] !== reference.get(id)!.physical[1]
            )
              moved = true;
          }
          expect(snapshot.QLive).toBe(before.QLive);
          assertCanonical(snapshot);
        }
      }
      expect(moved).toBe(true);
      const advected = await sim.readMaterialSnapshot();
      expect(advected.simulatedSeconds).toBeCloseTo(600 / 120, 12);
      sim.resize(1.25, 0.9);
      const resized = await sim.readMaterialSnapshot();
      expect(Array.from(resized.particleIds)).toEqual(Array.from(advected.particleIds));
      expect(bits(resized.concentrations)).toEqual(bits(advected.concentrations));
      expect(resized.QLive).toBe(before.QLive);
      expect(resized.simulatedSeconds).toBe(advected.simulatedSeconds);
      assertCanonical(resized);
    });
  });

  it('owns snapshot arrays, profile and ledger independently of callers and later reads', async () => {
    const sim = smallSim(4);
    const input = {
      ...profile(),
      absorptionPerUnitAtReference: [0.16, 0.08, 0.02] as [number, number, number],
    };
    const { epoch } = accepted(await sim.enablePassiveInk(input));
    input.absorptionPerUnitAtReference[0] = 0.001;
    accepted(sim.addInk({ epoch, center: [sim.px[0], sim.py[0]], radius: 2, dose01: 0.25 }));
    const first = await sim.readMaterialSnapshot(),
      saved = {
        physical: bits(first.physical),
        material: Array.from(first.material),
        ids: Array.from(first.particleIds),
        concentrations: bits(first.concentrations),
        injectedQ: first.ledger.injectedQ,
      };
    first.physical.fill(-1000);
    first.material.fill(0);
    first.particleIds.fill(0);
    first.materialIds.fill(99);
    first.concentrations.fill(1);
    const event = first.ledger.events[0];
    if (!Object.isFrozen(event)) (event as { acceptedQ: number }).acceptedQ = 999;
    const second = await sim.readMaterialSnapshot();
    expect(bits(second.physical)).toEqual(saved.physical);
    expect(Array.from(second.material)).toEqual(saved.material);
    expect(Array.from(second.particleIds)).toEqual(saved.ids);
    expect(bits(second.concentrations)).toEqual(saved.concentrations);
    expect(second.ledger.injectedQ).toBe(saved.injectedQ);
    expect(second.ledger.events[0].acceptedQ).toBe(saved.injectedQ);
    expect(second.profile.absorptionPerUnitAtReference).toEqual([0.16, 0.08, 0.02]);
    expect(
      await sim.enablePassiveInk({ ...profile(), absorptionPerUnitAtReference: [0.1, 0.08, 0.02] }),
    ).toEqual({ ok: false, reason: 'unsupported' });
    assertCanonical(second);
  });

  it('does not consume pending doses on aborted flush/read and remains terminal after destruction', async () => {
    const sim = smallSim(4),
      signal = AbortSignal.abort();
    expect(await sim.enablePassiveInk(profile(), signal)).toEqual({ ok: false, reason: 'aborted' });
    const { epoch } = accepted(await sim.enablePassiveInk(profile()));
    const command = { epoch, center: [sim.px[0], sim.py[0]], radius: 2, dose01: 0.01 };
    for (let i = 0; i < 32; i++) accepted(sim.addInk(command));
    expect(await sim.flushMaterialCommands(signal)).toEqual({ ok: false, reason: 'aborted' });
    await expect(sim.readMaterialSnapshot(signal)).rejects.toMatchObject({ reason: 'aborted' });
    expect(sim.addInk(command)).toEqual({ ok: false, reason: 'budget' });
    const before = bits(physical(sim));
    sim.destroyPassiveInk();
    expect(sim.addInk(command)).toEqual({ ok: false, reason: 'aborted' });
    expect(sim.setEmitterConcentration(0.2)).toEqual({ ok: false, reason: 'aborted' });
    expect(await sim.enablePassiveInk(profile())).toEqual({ ok: false, reason: 'aborted' });
    expect(await sim.flushMaterialCommands()).toEqual({ ok: false, reason: 'aborted' });
    await expect(sim.readMaterialSnapshot()).rejects.toMatchObject({ reason: 'aborted' });
    expect(() => sim.step(1 / 120)).toThrow();
    expect(bits(physical(sim))).toEqual(before);
    sim.destroyPassiveInk();
  });

  it('cannot enable material after destruction even when it was never activated', async () => {
    const sim = smallSim(4),
      before = bits(physical(sim));
    sim.destroyPassiveInk();
    expect(await sim.enablePassiveInk(profile())).toEqual({ ok: false, reason: 'aborted' });
    await expect(sim.readMaterialSnapshot()).rejects.toMatchObject({ reason: 'aborted' });
    expect(bits(physical(sim))).toEqual(before);
  });
});
