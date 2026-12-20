import { describe, expect, it } from 'vitest';
import { residualOf } from '../src/next/liquid/spill/ledger';
import {
  createSurfaceState,
  deposit,
  restoreSurface,
  saveSurface,
  surfaceUnits,
  transport,
} from '../src/next/liquid/spill/surface';
import type { SurfaceState } from '../src/next/liquid/spill/types';
import { CELL_MAX_UNITS, MOMENTUM_PER_MPS } from '../src/next/liquid/spill/units';
import { arrival, fault, grid, levelling, random, run, TEN_ML, waiting, type Demand } from './spillHarness';

const PACES = 10_000;
const asking =
  (wanted: Record<number, readonly [number, number, number, number]>): Demand =>
  (state) => {
    const out = new Uint32Array(state.volume.length * 4);
    for (const [cell, flux] of Object.entries(wanted)) out.set(flux, Number(cell) * 4);
    return out;
  };

describe('Transport on a surface (lot 1)', () => {
  it('U0: a dry grid stays dry for 10 000 steps, whatever is asked of it', () => {
    const surface = grid({ edge: 'open' }),
      ledger = waiting(0);
    const end = run(
      surface,
      createSurfaceState(surface),
      ledger,
      () => new Uint32Array(256).fill(1000),
      PACES,
    );
    expect(saveSurface(end).every((word) => word === 0)).toBe(true);
    expect(ledger.exited).toBe(0);
  });

  it('U1: 10 mL spread for 10 000 steps, not one unit gained or lost', () => {
    for (const point of [
      [3.5, 3.5],
      [4, 4],
    ] as const) {
      const surface = grid(),
        ledger = waiting(TEN_ML),
        state = createSurfaceState(surface);
      deposit(surface, state, ledger, arrival(TEN_ML, point, [0.4, -0.2]));
      const end = run(surface, state, ledger, levelling, PACES);
      expect(surfaceUnits(end)).toBe(TEN_ML);
      // It did spread: every cell wet, near the mean.
      const mean = TEN_ML / 64;
      end.volume.forEach((volume) => expect(Math.abs(volume - mean)).toBeLessThan(40));
    }
  });

  it('keeps the momentum of a closed surface to the unit, and each cell within the speed limit', () => {
    const surface = grid(),
      ledger = waiting(3 * TEN_ML),
      state = createSurfaceState(surface);
    deposit(surface, state, ledger, arrival(TEN_ML, [3.3, 3.7], [4, -4]));
    deposit(surface, state, ledger, arrival(TEN_ML, [6.1, 1.2], [-0.35, 4], 1));
    deposit(surface, state, ledger, arrival(TEN_ML, [2, 6], [0.017, -1.3], 2));
    const along = (now: SurfaceState) =>
      [now.momentumU, now.momentumV].map((p) => p.reduce((a, b) => a + b, 0));
    const start = along(state);
    expect(start.every((p) => p !== 0)).toBe(true);
    // `run` also stops at a cell over the speed limit.
    run(surface, state, ledger, levelling, 2000, { onStep: (now) => expect(along(now)).toEqual(start) });
  });

  it('U4: seven units, four neighbours that ask for eight each: seven leave, in the fixed order', () => {
    const surface = grid(),
      ledger = waiting(7),
      state = createSurfaceState(surface),
      next = createSurfaceState(surface);
    deposit(surface, state, ledger, arrival(7, [3.5, 3.5], [1, 0]));
    transport(surface, state, next, asking({ 27: [8, 8, 8, 8] })(state, surface, 0), ledger);
    expect([27, 26, 28, 19, 35].map((cell) => next.volume[cell])).toEqual([0, 2, 2, 2, 1]);
    expect(next.momentumU.reduce((a, b) => a + b, 0)).toBe(7 * MOMENTUM_PER_MPS);
    expect(next.momentumU[27]).toBe(0);
    expect(fault(surface, next, ledger)).toBeNull();
  });

  it('never fills a cell past its room: the excess stays with its givers', () => {
    const surface = grid({ dims: [3, 1] }),
      ledger = waiting(2 * CELL_MAX_UNITS + 500),
      state = createSurfaceState(surface),
      next = createSurfaceState(surface);
    deposit(surface, state, ledger, arrival(CELL_MAX_UNITS, [0.5, 0.5], [4, 0]));
    deposit(surface, state, ledger, arrival(500, [1.5, 0.5]));
    deposit(surface, state, ledger, arrival(CELL_MAX_UNITS, [2.5, 0.5], [4, 0]));
    const all = CELL_MAX_UNITS;
    transport(
      surface,
      state,
      next,
      asking({ 0: [0, all, 0, 0], 2: [all, 0, 0, 0] })(state, surface, 0),
      ledger,
    );
    expect([...next.volume]).toEqual([all / 2 + 250, all, all / 2 + 250]);
    expect(fault(surface, next, ledger)).toBeNull();
  });

  it('U5: nothing through a wall, and one opening lets the water out, counted once', () => {
    const walls = [
      '########',
      '#......#',
      '#......#',
      '#......#',
      '#......#',
      '#......#',
      '#......#',
      '########',
    ];
    const everything: Demand = (state) => new Uint32Array(state.volume.length * 4).fill(CELL_MAX_UNITS);
    const closed = grid({ map: walls, edge: 'open' });
    let ledger = waiting(TEN_ML),
      state = createSurfaceState(closed);
    deposit(closed, state, ledger, arrival(TEN_ML, [1.5, 3.5]));
    const kept = run(closed, state, ledger, everything, 1000);
    expect([surfaceUnits(kept), ledger.exited]).toEqual([TEN_ML, 0]);

    const opened = grid({ map: walls.map((row, v) => (v === 3 ? '.......#' : row)), edge: 'open' });
    ledger = waiting(TEN_ML);
    state = createSurfaceState(opened);
    deposit(opened, state, ledger, arrival(TEN_ML, [1.5, 3.5]));
    let before = 0;
    const end = run(opened, state, ledger, levelling, PACES, {
      onStep: (now) => {
        expect(ledger.exited + surfaceUnits(now)).toBe(TEN_ML);
        expect(ledger.exited).toBeGreaterThanOrEqual(before);
        before = ledger.exited;
      },
    });
    expect(ledger.exited).toBeGreaterThan(TEN_ML * 0.99);
    expect([ledger.table, residualOf(ledger)]).toEqual([surfaceUnits(end), 0]);
  });

  it('U6: two pools joined by one cell, merged then drained over 10 000 steps', () => {
    const surface = grid({
      map: ['###.####', '#......#', '#......#', '###.####', '#......#', '#......#', '#......#', '########'],
      edge: 'open',
    });
    // The outlet (cell 3, off the open edge) only opens half-way.
    const outlet: Demand = (state, s, step) => {
      const out = levelling(state, s, step);
      if (step < PACES / 2) out.fill(0, 3 * 4, 4 * 4);
      return out;
    };
    const ledger = waiting(2 * TEN_ML),
      state = createSurfaceState(surface);
    deposit(surface, state, ledger, arrival(TEN_ML, [1.5, 1.5], [0.2, 0.1]));
    deposit(surface, state, ledger, arrival(TEN_ML, [5.5, 6.5], [-0.2, -0.1], 1));
    let dried = 0,
      crossed = 0,
      wet = new Set<number>();
    run(surface, state, ledger, outlet, PACES, {
      onStep: (now, step) => {
        if (now.volume[27]) crossed++;
        if (step === PACES / 2 - 1) expect(ledger.exited).toBe(0);
        const still = new Set<number>();
        now.volume.forEach((volume, cell) => volume && still.add(cell));
        for (const cell of wet) if (!still.has(cell)) dried++;
        wet = still;
      },
    });
    expect(crossed).toBeGreaterThan(PACES / 2);
    expect(dried).toBeGreaterThan(0);
    expect(ledger.exited).toBeGreaterThan(TEN_ML);
    expect(ledger.exited + ledger.table).toBe(2 * TEN_ML);
  });

  it('holds on random masks, arrivals and fluxes (50 seeds × 200 steps)', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const next = random(seed);
      const map = Array.from({ length: 8 }, () =>
        Array.from({ length: 8 }, () => (next() < 0.25 ? '#' : '.')).join(''),
      );
      const surface = grid({ map, edge: next() < 0.5 ? 'open' : 'closed' }),
        source = 6 * CELL_MAX_UNITS,
        ledger = waiting(source),
        state = createSurfaceState(surface);
      for (let particle = 0; particle < 40; particle++)
        deposit(
          surface,
          state,
          ledger,
          arrival(
            1 + Math.floor(next() * CELL_MAX_UNITS * 0.4),
            [next() * 8, next() * 8],
            [next() * 10 - 5, next() * 10 - 5],
            particle,
          ),
        );
      expect(fault(surface, state, ledger)).toBeNull();
      const wild: Demand = (now) =>
        Uint32Array.from({ length: now.volume.length * 4 }, () => Math.floor(next() ** 8 * 2 ** 32));
      run(surface, state, ledger, wild, 200, { seed });
    }
  });

  it('U8: stopped and resumed after an even or an odd number of steps, and run again: same records', () => {
    const surface = grid({ edge: 'open' });
    const start = () => {
      const ledger = waiting(TEN_ML),
        state = createSurfaceState(surface);
      deposit(surface, state, ledger, arrival(TEN_ML, [4.2, 2.7], [0.3, 0.6]));
      return { ledger, state };
    };
    const reference = start(),
      end = saveSurface(run(surface, reference.state, reference.ledger, levelling, 301));
    for (const stop of [0, 1, 150, 151]) {
      const { ledger, state } = start();
      const record = saveSurface(run(surface, state, ledger, levelling, stop)),
        books = structuredClone(ledger);
      // Into buffers that hold something else, as after a rewind.
      const resumed = createSurfaceState(surface);
      resumed.volume.fill(9);
      resumed.momentumU.fill(-9);
      restoreSurface(resumed, record);
      expect(saveSurface(resumed)).toEqual(record);
      expect(saveSurface(run(surface, resumed, books, levelling, 301, { firstStep: stop }))).toEqual(end);
      expect(books).toEqual(reference.ledger);
    }
  });
});
