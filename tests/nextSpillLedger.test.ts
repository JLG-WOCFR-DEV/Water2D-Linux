import { describe, expect, it } from 'vitest';
import { BENCH_SCENES, sceneById } from '../src/next/content/scenes';
import { AQUARIUM_TABLE_IDS } from '../src/next/content/scenes/aquariumTableScene';
import { particleLitres } from '../src/next/liquid/apic/materials';
import { createLedger, move, residualOf, stockOf } from '../src/next/liquid/spill/ledger';
import { spillModeOf } from '../src/next/liquid/spill/mode';
import {
  createSurfaceState,
  deposit,
  saveSurface,
  surfaceBytes,
  surfaceUnits,
  tableSurface,
} from '../src/next/liquid/spill/surface';
import {
  CELL_MAX_UNITS,
  checkSourceUnits,
  distribute,
  MOMENTUM_PER_MPS,
  mulDiv,
  splitMomentum,
  unitLitres,
  unitsOf,
  UNITS_PER_PARTICLE,
} from '../src/next/liquid/spill/units';
import { arrival, DX, fault, grid, random, TEN_ML, waiting } from './spillHarness';

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
const value = <T>(result: { ok: boolean; value?: T; detail?: string }): T => {
  if (!result.ok) throw new Error(result.detail);
  return result.value as T;
};

describe('Spill units (lot 1)', () => {
  it('counts 1 024 units per particle and rounds 10 mL once, at the pilot cell', () => {
    expect(unitLitres(DX) * UNITS_PER_PARTICLE).toBeCloseTo(particleLitres(DX), 15);
    expect(unitLitres(DX) * 1e6).toBeCloseTo(0.0455625, 10); // µL
    expect(unitsOf(0.01, DX)).toBe(TEN_ML);
    expect(TEN_ML * unitLitres(DX) * 1000).toBeCloseTo(10.0000119375, 9);
  });

  it('refuses at load a scene whose water overflows a 32-bit count', () => {
    expect(checkSourceUnits(524_288 * 1.5).ok).toBe(true); // the Ultra tier and its pour reserve
    expect(checkSourceUnits(2 ** 22 - 1).ok).toBe(true);
    expect(checkSourceUnits(2 ** 22)).toMatchObject({ ok: false, code: 'overflow' });
    expect(checkSourceUnits(0).ok).toBe(false);
  });

  it('multiplies then divides as bigint does, at the bounds and on 20 000 draws', () => {
    const check = (a: number, b: number, d: number) => {
      const product = BigInt(a) * BigInt(b);
      expect([a, b, d, ...mulDiv(a, b, d)]).toEqual([
        a,
        b,
        d,
        Number(product / BigInt(d)),
        Number(product % BigInt(d)),
      ]);
    };
    for (const a of [0, 1, 65_535, 65_536, 2 ** 29, 2 ** 31, 2 ** 32 - 1])
      for (const d of [1, 3, 65_536, 2 ** 29 + 1, 2 ** 31 - 1, 2 ** 31])
        for (const b of [0, 1, d >>> 1, d - 1, d]) check(a, b, d);
    const next = random(1);
    for (let i = 0; i < 20_000; i++) {
      const d = 1 + Math.floor(next() * 2 ** (1 + Math.floor(next() * 31)));
      check(
        Math.floor(next() * 2 ** 32),
        Math.floor(next() * (Math.min(d, 2 ** 31) + 1)),
        Math.min(d, 2 ** 31),
      );
    }
    expect(() => mulDiv(1, 1, 0)).toThrow(RangeError);
    expect(() => mulDiv(1, 1, 2 ** 31 + 1)).toThrow(RangeError);
  });

  it('gives the leftover units to the largest remainders, ties to the lowest index', () => {
    expect(distribute(7, [1, 1, 1])).toEqual([3, 2, 2]);
    expect(distribute(7, [1, 0, 2])).toEqual([2, 0, 5]); // remainders 1/3 and 2/3
    expect(distribute(5, [0, 0])).toBeNull();
    const next = random(2);
    for (let i = 0; i < 5000; i++) {
      const weights = Array.from({ length: 4 }, () => (next() < 0.2 ? 0 : Math.floor(next() * 65_537)));
      const units = Math.floor(next() * 2 ** 29),
        total = sum(weights),
        parts = distribute(units, weights);
      if (!total) continue;
      expect(sum(parts!)).toBe(units);
      parts!.forEach((part, k) => {
        expect(Math.abs(part - (units * weights[k]) / total)).toBeLessThan(1);
        if (!weights[k]) expect(part).toBe(0);
      });
    }
  });

  it('splits a momentum exactly, nothing to an empty volume, everything out of an emptied cell', () => {
    expect(splitMomentum(-100, [1, 0, 2], 3)).toEqual([-33, 0, -67]);
    expect(splitMomentum(5, [0, 0], 0)).toEqual([0, 0]);
    const next = random(3);
    for (let i = 0; i < 5000; i++) {
      const volumes = Array.from({ length: 5 }, () => Math.floor(next() * 2 ** 17)),
        momentum = Math.round((next() * 2 - 1) * 2 ** 30);
      if (sum(volumes)) expect(sum(splitMomentum(momentum, volumes, sum(volumes)))).toBe(momentum);
    }
  });
});

describe('Spill ledger (lot 1)', () => {
  it('holds each unit in one place and names the missing ones', () => {
    const l = createLedger(1000);
    expect(move(l, 'active', 'flight', 300)).toBe(true);
    expect(move(l, 'flight', 'pending', 300)).toBe(true);
    expect(move(l, 'pending', 'table', 200)).toBe(true);
    expect(move(l, 'table', 'wiped', 50)).toBe(true);
    expect(move(l, 'table', 'exited', 25)).toBe(true);
    expect([stockOf(l), residualOf(l)]).toEqual([925, 0]);
    expect(move(l, 'table', 'films', 126)).toBe(false); // 125 left: nothing moves
    expect(move(l, 'table', 'films', 0.5)).toBe(false);
    expect([l.table, l.films, residualOf(l)]).toEqual([125, 0, 0]);
    l.table -= 3;
    expect(residualOf(l)).toBe(3);
  });
});

describe('Arrivals on a surface (lot 1)', () => {
  it('U1: 10 mL at a cell centre, then on a corner, same 219 479 units and same volume by area', () => {
    for (const [point, cells] of [
      [[3.5, 3.5], 1],
      [[4, 4], 4],
    ] as const) {
      const surface = grid(),
        state = createSurfaceState(surface),
        ledger = waiting(TEN_ML);
      const landed = value(deposit(surface, state, ledger, arrival(TEN_ML, point)));
      expect(landed.units).toHaveLength(cells);
      expect(surfaceUnits(state)).toBe(TEN_ML);
      expect(fault(surface, state, ledger)).toBeNull();
      // The physical height field integrated over the area, in double precision: within one unit.
      const area = surface.cellMetres ** 2,
        unitM3 = unitLitres(DX) / 1000;
      const heights = Array.from(state.volume, (units) => (units * unitM3) / area);
      expect(Math.abs(sum(heights.map((h) => h * area)) - 1e-5)).toBeLessThan(unitM3);
    }
    expect(distribute(TEN_ML, [1, 1, 1, 1])).toEqual([54_870, 54_870, 54_870, 54_869]);
  });

  it('U2: around the container everything goes to the open cells, under it nothing lands', () => {
    const surface = grid({
      map: ['........', '........', '..####..', '..####..', '..####..', '..####..', '........', '........'],
    });
    const state = createSurfaceState(surface),
      ledger = waiting(3000);
    // On the corner (2, 2) of the footprint: three open cells, one blocked.
    const landed = value(deposit(surface, state, ledger, arrival(1000, [2, 2])));
    expect(landed.cells).toEqual([9, 10, 17]);
    expect(landed.units).toEqual([334, 333, 333]);
    const before = saveSurface(state);
    const inside = arrival(1000, [4, 4]);
    expect(deposit(surface, state, ledger, inside)).toMatchObject({ ok: false, code: 'budget' });
    expect(inside.consumed).toBe(false);
    expect(saveSurface(state)).toEqual(before);
    expect([ledger.pending, ledger.table, residualOf(ledger)]).toEqual([2000, 1000, 0]);
    // Off the grid: refused as well, the water still waits.
    expect(deposit(surface, state, ledger, arrival(1000, [-3, 4])).ok).toBe(false);
    expect(fault(surface, state, ledger)).toBeNull();
  });

  it('U3: two opposite arrivals in one cell, in either order: same volume, momenta that cancel', () => {
    const records = [false, true].map((reversed) => {
      const surface = grid(),
        state = createSurfaceState(surface),
        ledger = waiting(2 * TEN_ML);
      const both = [arrival(TEN_ML, [3.5, 3.5], [0.7, -0.3], 1), arrival(TEN_ML, [3.5, 3.5], [-0.7, 0.3], 2)];
      for (const one of reversed ? both.reverse() : both) {
        const { momentumLost } = value(deposit(surface, state, ledger, one));
        // Rounded to 1/256 of a unit × m/s, half a step at most per arrival.
        momentumLost.forEach((lost) =>
          expect(Math.abs(lost)).toBeLessThanOrEqual(0.5 / MOMENTUM_PER_MPS + 1e-9),
        );
      }
      expect([state.volume[27], state.momentumU[27], state.momentumV[27]]).toEqual([2 * TEN_ML, 0, 0]);
      return saveSurface(state);
    });
    expect(records[0]).toEqual(records[1]);
  });

  it('reports the momentum cut at the speed limit', () => {
    const surface = grid(),
      state = createSurfaceState(surface);
    const { momentumLost } = value(deposit(surface, state, waiting(1000), arrival(1000, [3.5, 3.5], [5, 0])));
    expect(momentumLost[0]).toBeCloseTo(1000, 6); // 1 m/s over the limit, on 1 000 units
    expect(state.momentumU[27]).toBe(1000 * 4 * MOMENTUM_PER_MPS);
  });

  it('U7: a full cell, the largest arrival and one already landed: whole or refused, never a part', () => {
    const surface = grid(),
      state = createSurfaceState(surface),
      ledger = waiting(CELL_MAX_UNITS + 2000);
    const largest = arrival(CELL_MAX_UNITS, [3.5, 3.5], [4, -4]);
    expect(deposit(surface, state, ledger, largest).ok).toBe(true);
    expect(state.momentumV[27]).toBe(-(2 ** 30));
    const before = saveSurface(state);
    expect(deposit(surface, state, ledger, largest)).toMatchObject({ ok: false, code: 'stale' });
    expect(deposit(surface, state, ledger, arrival(1, [3.5, 3.5]))).toMatchObject({
      ok: false,
      code: 'budget',
    });
    for (const units of [0, 1.5, CELL_MAX_UNITS + 1])
      expect(deposit(surface, state, ledger, arrival(units, [5.5, 3.5]))).toMatchObject({
        code: 'invalid-input',
      });
    expect(deposit(surface, state, ledger, arrival(2001, [5.5, 3.5]))).toMatchObject({ code: 'stale' });
    expect(saveSurface(state)).toEqual(before);
    // Next to the full cell, all of it goes to the others.
    expect(value(deposit(surface, state, ledger, arrival(2000, [4, 3.5]))).cells).toEqual([28]);
    expect(fault(surface, state, ledger)).toBeNull();
  });
});

describe('The desk of the pilot (lot 1)', () => {
  const pilot = BENCH_SCENES[AQUARIUM_TABLE_IDS.large];

  it('closes the aquarium, opening included, and the tray rims, on cells aligned with the solver', () => {
    const surface = value(tableSurface(pilot, { cellMetres: DX / 2 }));
    expect(surface.dims).toEqual([116, 96]);
    const at = (x: number, z: number) => {
      const [u, v] = [x, z].map((m, k) => Math.floor((m - surface.originMetres[k * 2]) / surface.cellMetres));
      return surface.blocked[v * surface.dims[0] + u];
    };
    expect([at(0, 0), at(0.115, 0), at(0, -0.08)]).toEqual([1, 1, 1]); // opening, right pane, back pane
    expect([at(0.125, 0), at(-0.18, 0.1), at(0, 0.1)]).toEqual([0, 0, 0]); // tray
    expect([at(0.205, 0), at(0, -0.17)]).toEqual([1, 1]); // rims
    // Glass footprint 34 × 24 solver cells, rims two cells wide around 58 × 48.
    const open = 54 * 44 - 34 * 24;
    expect(sum(surface.blocked)).toBe((58 * 48 - open) * 4);
  });

  it('can reach past the tray, and refuses a tilted or a round obstacle', () => {
    const wide = value(tableSurface(pilot, { cellMetres: DX, marginMetres: 0.05, edge: 'open' }));
    expect(wide.dims).toEqual([58 + 14, 48 + 14]);
    expect(wide.blocked[0]).toBe(0);
    const tilted = structuredClone(pilot) as unknown as {
      colliders: { transform: { orientation: number[] } }[];
    };
    tilted.colliders[0].transform.orientation = [0.1, 0, 0, 0.995];
    expect(tableSurface(tilted as never, { cellMetres: DX })).toMatchObject({
      ok: false,
      code: 'unsupported',
    });
  });

  it('gives its bytes: 16 a cell, two working states, one flux buffer, one record per checkpoint', () => {
    expect(surfaceBytes(grid({ dims: [128, 96] }), 12)).toEqual({
      working: 2 * 192 * 1024,
      fluxes: 192 * 1024,
      history: 12 * 192 * 1024,
    });
  });

  it('observes the wide pilot, allows dev ?spill=transfer only there, and is off everywhere else', () => {
    expect(spillModeOf('aquarium-table')).toBe('observe');
    expect(spillModeOf('aquarium-table', '?spill=off')).toBe('off');
    expect(spillModeOf('aquarium-table', '?spill=transfer')).toBe('transfer');
    for (const id of [
      ...Object.keys(BENCH_SCENES).filter((name) => name !== 'aquarium-table'),
      'debordement',
      'x',
    ]) {
      expect(spillModeOf(id)).toBe('off');
      expect(spillModeOf(id, '?spill=transfer')).toBe('off');
    }
    expect(sceneById('debordement')).toBeDefined();
  });
});
