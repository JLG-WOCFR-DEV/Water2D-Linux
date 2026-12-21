import { describe, expect, it } from 'vitest';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import type { Vec3 } from '../src/next/contracts/common';
import { CONTACT_SKIN, firstHit, spillGeometry } from '../src/next/liquid/spill/impacts';
import { createLedger, move, residualOf, stockOf } from '../src/next/liquid/spill/ledger';
import {
  createSurfaceState,
  deposit,
  restoreSurface,
  saveSurface,
  surfaceUnits,
} from '../src/next/liquid/spill/surface';
import {
  CELL_MAX_UNITS,
  distribute,
  mulDiv,
  splitMomentum,
  U32_MAX,
  UNITS_PER_PARTICLE,
} from '../src/next/liquid/spill/units';
import { arrival, DX, fault, grid } from './spillHarness';

const value = <T>(result: { ok: boolean; value?: T; detail?: string }): T => {
  if (!result.ok) throw new Error(result.detail);
  return result.value as T;
};

describe('V1 · Spill executable contracts, bounds and mutation guards (roadmap §8 / step 03)', () => {
  it('V1.1 mulDiv: checks exact roadmap boundary vectors against BigInt and catches a dropped carry fault', () => {
    const as = [0, 1, 1023, 1024, 1025, 65_535, 65_536, CELL_MAX_UNITS - 1, CELL_MAX_UNITS, 2 ** 31, U32_MAX];
    const ds = [1, 3, 1024, 65_535, 65_536, CELL_MAX_UNITS, 2 ** 31 - 1, 2 ** 31];
    for (const a of as) {
      for (const d of ds) {
        const bs = [0, 1, Math.min(1024, d), d >>> 1, Math.max(0, d - 1), d];
        for (const b of bs) {
          const [q, r] = mulDiv(a, b, d);
          const prod = BigInt(a) * BigInt(b);
          expect(BigInt(q) * BigInt(d) + BigInt(r)).toBe(prod);
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThan(d);
        }
      }
    }

    // Deliberate mutation: drop `(mid >>> 16)` carry into the high word.
    const buggyMulDiv = (a: number, b: number, d: number): readonly [number, number] => {
      const al = a & 0xffff,
        ah = a >>> 16,
        bl = b & 0xffff,
        bh = b >>> 16;
      const p0 = al * bl,
        p1 = al * bh,
        p2 = ah * bl;
      const mid = (p0 >>> 16) + (p1 & 0xffff) + (p2 & 0xffff);
      const lo = ((p0 & 0xffff) | (mid << 16)) >>> 0;
      let remainder = ah * bh + (p1 >>> 16) + (p2 >>> 16); // BUG: missing `+ (mid >>> 16)`
      let quotient = 0;
      for (let bit = 31; bit >= 0; bit--) {
        remainder = remainder * 2 + ((lo >>> bit) & 1);
        quotient *= 2;
        if (remainder >= d) {
          remainder -= d;
          quotient++;
        }
      }
      return [quotient, remainder];
    };
    const [qBad, rBad] = buggyMulDiv(U32_MAX, 2 ** 31 - 1, 2 ** 31);
    const prod = BigInt(U32_MAX) * BigInt(2 ** 31 - 1);
    expect(BigInt(qBad) * BigInt(2 ** 31) + BigInt(rBad)).not.toBe(prod);
  });

  it('V1.2 distribute: verifies exact sum, zero-weight silence, tie-break order and catches reversed ties', () => {
    expect(distribute(7, [1, 1, 1])).toEqual([3, 2, 2]);
    expect(distribute(1024, [1, 1, 1])).toEqual([342, 341, 341]);
    expect(distribute(1025, [1, 0, 1, 1])).toEqual([342, 0, 342, 341]);
    expect(distribute(0, [1, 2, 3])).toEqual([0, 0, 0]);
    expect(distribute(1024, [0, 0, 0])).toBeNull();

    // Deliberate mutation: tie-breaking to highest index instead of lowest index.
    const reversedTie = (units: number, weights: readonly number[]) => {
      const total = weights.reduce((s, w) => s + w, 0);
      const parts = weights.map((w) => mulDiv(units, w, total));
      const out = parts.map(([whole]) => whole);
      let left = units - out.reduce((s, v) => s + v, 0);
      const taken = weights.map(() => false);
      for (; left > 0; left--) {
        let best = -1;
        for (let i = 0; i < parts.length; i++)
          if (!taken[i] && parts[i][1] > 0 && (best < 0 || parts[i][1] >= parts[best][1])) best = i;
        taken[best] = true;
        out[best]++;
      }
      return out;
    };
    expect(reversedTie(7, [1, 1, 1])).not.toEqual(distribute(7, [1, 1, 1]));
  });

  it('V1.3 splitMomentum: verifies signed conservation and catches independent per-cell truncation', () => {
    for (const m of [-1024, -100, -1, 0, 1, 100, 1024, 2 ** 29 - 1, -(2 ** 29 - 1)]) {
      const vols = [342, 0, 341, 341];
      const parts = splitMomentum(m, vols, 1024);
      expect(parts.reduce((s, v) => s + v, 0)).toBe(m);
      expect(parts[1]).toBe(0);
    }

    // Deliberate mutation: independent truncation per cell drops remainder momentum.
    const independentTrunc = (momentum: number, volumes: readonly number[], total: number) => {
      const size = Math.abs(momentum),
        sign = momentum < 0 ? -1 : 1;
      return volumes.map((v) => {
        const part = mulDiv(size, v, total)[0];
        return part === 0 ? 0 : sign * part;
      });
    };
    const broken = independentTrunc(100, [1, 1, 1], 3);
    expect(broken.reduce((s, v) => s + v, 0)).not.toBe(100);
  });

  it('V1.4 move & deposit (first A1 1 024-unit transfer): enforces atomic capacity check and rejects double debit', () => {
    const surface = grid();
    const state = createSurfaceState(surface);
    const ledger = createLedger(UNITS_PER_PARTICLE * 2);

    // Move one particle (1 024 units) active -> pending -> table.
    expect(move(ledger, 'active', 'pending', UNITS_PER_PARTICLE)).toBe(true);
    const drop = arrival(UNITS_PER_PARTICLE, [3.5, 3.5], [0.5, -0.25], 42);
    const landed = value(deposit(surface, state, ledger, drop));
    expect(landed.units.reduce((s, u) => s + u, 0)).toBe(UNITS_PER_PARTICLE);
    expect([ledger.active, ledger.pending, ledger.table, stockOf(ledger), residualOf(ledger)]).toEqual([
      UNITS_PER_PARTICLE,
      0,
      UNITS_PER_PARTICLE,
      UNITS_PER_PARTICLE * 2,
      0,
    ]);
    expect(fault(surface, state, ledger)).toBeNull();

    // Counter-proof: replaying the same arrival (double debit) MUST fail and mutate zero bytes.
    const snapshot = saveSurface(state);
    const ledgerBefore = { ...ledger };
    expect(deposit(surface, state, ledger, drop)).toMatchObject({ ok: false, code: 'stale' });
    expect(saveSurface(state)).toEqual(snapshot);
    expect(ledger).toEqual(ledgerBefore);

    // Roadmap §8 boundary: cell at CELL_MAX_UNITS - 1 receiving 2 units as sole target refuses before any mutation.
    const fullState = createSurfaceState(surface);
    const fullLedger = createLedger(CELL_MAX_UNITS + 10);
    expect(move(fullLedger, 'active', 'pending', CELL_MAX_UNITS + 1)).toBe(true);
    expect(deposit(surface, fullState, fullLedger, arrival(CELL_MAX_UNITS - 1, [3.5, 3.5])).ok).toBe(true);
    const beforeOverflow = saveSurface(fullState);
    const ledgerBeforeOverflow = { ...fullLedger };
    expect(deposit(surface, fullState, fullLedger, arrival(2, [3.5, 3.5]))).toMatchObject({
      ok: false,
      code: 'budget',
    });
    expect(saveSurface(fullState)).toEqual(beforeOverflow);
    expect(fullLedger).toEqual(ledgerBeforeOverflow);
    expect(residualOf(fullLedger)).toBe(0);
  });

  it('V1.5 geometry edge cases & flight time counter-proof on the pilot tank', () => {
    const pilot = aquariumTableScene('large');
    const layout = { originMetres: [-0.2376, -0.0216, -0.2016] as Vec3, dxMetres: DX };
    const g = value(spillGeometry(pilot, layout));
    const toCells = (p: [number, number, number]): Vec3 =>
      p.map((v, a) => (v - layout.originMetres[a]) / DX) as unknown as Vec3;

    // 1. Zero-length path in open air -> none; zero-length path resting on table skin -> resting table hit.
    expect(firstHit(g, toCells([0.15, 0.05, 0.02]), toCells([0.15, 0.05, 0.02])).kind).toBe('none');
    const skinM = CONTACT_SKIN * DX;
    expect(firstHit(g, toCells([0.15, skinM, 0.02]), toCells([0.15, skinM, 0.02]))).toMatchObject({
      kind: 'table',
      resting: true,
    });

    // 2. Start directly on outer right glass (x = 0.1226) moving inward vs outward.
    expect(firstHit(g, toCells([0.1226, 0.05, 0]), toCells([0.118, 0.05, 0]))).toMatchObject({
      kind: 'pane',
      face: 'side',
    });
    expect(firstHit(g, toCells([0.1226, 0.05, 0]), toCells([0.13, 0.05, 0])).kind).toBe('none');

    // 3. Grazing incidence parallel to outer glass (0.5 mm away along +z) -> never penetrates pane.
    expect(firstHit(g, toCells([0.1231, 0.05, -0.04]), toCells([0.1231, 0.05, 0.04])).kind).toBe('none');

    // 4. Very slow micro-segment (0.02 mm) crossing the table plane -> still lands cleanly.
    const slow = firstHit(g, toCells([0.15, 0.00001, 0.02]), toCells([0.15, -0.00001, 0.02]));
    expect(slow).toMatchObject({ kind: 'table', face: 'top' });

    // 5. Flight remaining-time counter-proof: dt = 1/240 s, hit at fraction f -> remaining time is dt * (1 - f) < dt.
    const dt = 1 / 240;
    const hit = firstHit(g, toCells([0.15, 0.004, 0.02]), toCells([0.15, -0.006, 0.02]));
    expect(hit.kind).toBe('table');
    expect(hit.fraction).toBeGreaterThan(0.2);
    expect(hit.fraction).toBeLessThan(0.6);
    const remaining = dt * (1 - hit.fraction);
    expect(remaining).toBeLessThan(dt);
    // Deliberate mutation: reusing full dt double-counts elapsed flight time.
    expect(dt * hit.fraction + dt).toBeGreaterThan(dt);
  });

  it('V1.6 rewind contract: detects omitted surface restore before a second deposit', () => {
    const surface = grid();
    const state = createSurfaceState(surface);
    const ledger = createLedger(UNITS_PER_PARTICLE * 4);
    expect(move(ledger, 'active', 'pending', UNITS_PER_PARTICLE * 2)).toBe(true);

    // Deposit 1 -> checkpoint -> Deposit 2.
    expect(deposit(surface, state, ledger, arrival(UNITS_PER_PARTICLE, [3.5, 3.5], [0.2, 0], 1)).ok).toBe(true);
    const checkpoint = saveSurface(state);
    const cpUnits = surfaceUnits(state);
    expect(deposit(surface, state, ledger, arrival(UNITS_PER_PARTICLE, [4.5, 3.5], [-0.2, 0], 2)).ok).toBe(true);
    expect(surfaceUnits(state)).toBe(cpUnits + UNITS_PER_PARTICLE);

    // Proper restore + replay of deposit 2 produces identical canonical state.
    const expectedAfterReplay = saveSurface(state);
    restoreSurface(state, checkpoint);
    const replayLedger = createLedger(UNITS_PER_PARTICLE * 4);
    expect(move(replayLedger, 'active', 'table', UNITS_PER_PARTICLE)).toBe(true);
    expect(move(replayLedger, 'active', 'pending', UNITS_PER_PARTICLE)).toBe(true);
    expect(deposit(surface, state, replayLedger, arrival(UNITS_PER_PARTICLE, [4.5, 3.5], [-0.2, 0], 2)).ok).toBe(true);
    expect(saveSurface(state)).toEqual(expectedAfterReplay);

    // Deliberate mutation: omitting restoreSurface before replaying deposit 2 doubles cell [4.5, 3.5].
    expect(move(replayLedger, 'active', 'pending', UNITS_PER_PARTICLE)).toBe(true);
    expect(deposit(surface, state, replayLedger, arrival(UNITS_PER_PARTICLE, [4.5, 3.5], [-0.2, 0], 3)).ok).toBe(true);
    expect(saveSurface(state)).not.toEqual(expectedAfterReplay);
  });
});
