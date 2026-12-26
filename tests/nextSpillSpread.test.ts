import { describe, expect, it } from 'vitest';
import { DESK_WATER, rootOf, spreadLaw, spreadStep } from '../src/next/liquid/spill/spread';
import {
  createSurfaceState,
  neighboursOf,
  restoreSurface,
  saveSurface,
  surfaceUnits,
} from '../src/next/liquid/spill/surface';
import type { SpillSurface, SurfaceState } from '../src/next/liquid/spill/types';
import { DX, fault, grid, TEN_ML, waiting } from './spillHarness';

// The law on the CPU. The same cells come out of the GPU: scripts/spill-spread-check.mjs, which also runs 10 000 steps.
const GRID = { dxMetres: DX, cellMetres: DX / 2, stepSeconds: 1 / 240, gravity: 9.81 };
const LAW = spreadLaw(GRID);
/** The same wood everywhere: only the grid could give a puddle its shape. */
const PLAIN = spreadLaw(GRID, { ...DESK_WATER, grainShare: 0 });

/** A round pour of `units` around cell `at`, thrown at `speed` m/s. */
function pour(
  surface: SpillSurface,
  state: SurfaceState,
  units: number,
  at: readonly [number, number],
  radius: number,
  speed: readonly [number, number] = [0, 0],
): void {
  const cells: number[] = [];
  for (let v = 0; v < surface.dims[1]; v++)
    for (let u = 0; u < surface.dims[0]; u++)
      if (Math.hypot(u - at[0], v - at[1]) <= radius) cells.push(v * surface.dims[0] + u);
  for (const cell of cells) {
    const each = Math.floor(units / cells.length);
    state.volume[cell] += each;
    state.momentumU[cell] += Math.round(each * speed[0] * 256);
    state.momentumV[cell] += Math.round(each * speed[1] * 256);
  }
}

function flow(surface: SpillSurface, start: SurfaceState, steps: number, law = LAW) {
  const units = surfaceUnits(start),
    ledger = { ...waiting(units), pending: 0, table: units };
  let from = start,
    to = createSurfaceState(surface);
  for (let step = 0; step < steps; step++) {
    spreadStep(surface, from, to, law, ledger);
    [from, to] = [to, from];
    if (step % 60 === 59) expect(fault(surface, from, ledger)).toBeNull();
  }
  return { state: from, ledger };
}

function saved(surface: SpillSurface, state: SurfaceState): SurfaceState {
  const copy = createSurfaceState(surface);
  restoreSurface(copy, saveSurface(state));
  return copy;
}
const wetOf = (state: SurfaceState) => state.volume.filter(Boolean).length;
function centreOf({ dims }: SpillSurface, { volume }: SurfaceState): [number, number] {
  let u = 0,
    v = 0,
    sum = 0;
  volume.forEach((held, i) => {
    u += held * (i % dims[0]);
    v += held * Math.floor(i / dims[0]);
    sum += held;
  });
  return [u / sum, v / sum];
}
/** Pieces of water joined by a side. */
function pieces(surface: SpillSurface, { volume }: SurfaceState): number {
  const seen = new Set<number>(),
    next = neighboursOf(surface);
  let count = 0;
  volume.forEach((held, first) => {
    if (!held || seen.has(first)) return;
    count++;
    const queue = [first];
    seen.add(first);
    for (const cell of queue)
      for (let d = 0; d < 4; d++) {
        const beside = next[cell * 4 + d];
        if (beside >= 0 && volume[beside] && !seen.has(beside)) {
          seen.add(beside);
          queue.push(beside);
        }
      }
  });
  return count;
}

/** How much of the disc that holds a puddle is wet, and its longest side along the grid over its width. */
function outline({ dims: [nu, nv] }: SpillSurface, state: SurfaceState) {
  const wet = (u: number, v: number) => u >= 0 && v >= 0 && u < nu && v < nv && state.volume[v * nu + u] > 0;
  const cells = [...state.volume.keys()]
      .filter((i) => state.volume[i])
      .map((i) => [i % nu, Math.floor(i / nu)] as const),
    middle = [0, 1].map((axis) => cells.reduce((sum, cell) => sum + cell[axis], 0) / cells.length),
    reach = Math.max(...cells.map((cell) => Math.hypot(cell[0] - middle[0], cell[1] - middle[1]) + 0.5));
  let side = 0;
  for (const [du, dv] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ])
    for (const [u, v] of cells) {
      let run = 0;
      while (wet(u + run * Math.abs(dv), v + run * Math.abs(du))) {
        if (wet(u + run * Math.abs(dv) + du, v + run * Math.abs(du) + dv)) break;
        run++;
      }
      side = Math.max(side, run);
    }
  return { round: cells.length / (Math.PI * reach ** 2), side: side / (2 * reach) };
}

describe('spilled water on the desk', () => {
  it('takes the integer square root', () => {
    for (const n of [0, 1, 2, 3, 4, 8, 9, 12_099, 12_100, 2 * 2047 ** 2])
      expect(rootOf(n)).toBe(Math.floor(Math.sqrt(n)));
  });

  it('spreads 5 mL into a round puddle, then lies still', () => {
    const surface = grid({ dims: [48, 48] }),
      start = createSurfaceState(surface);
    pour(surface, start, TEN_ML / 2, [24, 24], 4);
    const { state } = flow(surface, start, 480);
    const wet = [...state.volume.keys()].filter((i) => state.volume[i]);
    const cm2 = wet.length * (DX / 2) ** 2 * 1e4;
    expect(cm2).toBeGreaterThan(20); // 2.5 mm deep, what an edge on varnish can hold
    expect(cm2).toBeLessThan(50); // 1 mm deep, what it keeps once it has stopped
    expect(outline(surface, state).round).toBeGreaterThan(0.6); // the grain of the wood draws a tip here and there
    expect(pieces(surface, state)).toBe(1);
    expect(Math.hypot(...centreOf(surface, state).map((c) => c - 24))).toBeLessThan(1); // cell; the grain holds one side more
    const later = flow(surface, structuredClone(state), 120).state;
    expect([...later.volume.keys()].filter((i) => !later.volume[i] !== !state.volume[i])).toEqual([]);
    const moved = later.volume.reduce((sum, held, i) => sum + Math.abs(held - state.volume[i]), 0);
    expect(moved / surfaceUnits(state)).toBeLessThan(0.02);
  });

  it.each([
    ['5 mL from 4 cells', 0.5, 4],
    ['10 mL from 8 cells', 1, 8],
    ['20 mL from 11 cells', 2, 11],
    ['20 mL from 6 cells, which rush out', 2, 6],
  ] as const)('comes to rest round on even wood: %s', (_, tens, radius) => {
    const surface = grid({ dims: [60, 60] }),
      start = createSurfaceState(surface);
    pour(surface, start, tens * TEN_ML, [30, 30], radius);
    const { state } = flow(surface, start, 300, PLAIN),
      { round, side } = outline(surface, state);
    console.log(_, round.toFixed(2), side.toFixed(2));
    expect(round).toBeGreaterThan(0.8); // a square would have 0.64, a cross less
    expect(Math.hypot(...centreOf(surface, state).map((c) => c - 30))).toBeLessThan(0.1);
    expect(side).toBeLessThan(0.45); // of its width, along the grid: the old edge came to rest on sides of 0.5 to 0.8
  });

  it('leaves no chequered level behind a throw', () => {
    const surface = grid({ dims: [61, 61] }),
      start = createSurfaceState(surface);
    pour(surface, start, TEN_ML / 5, [20, 20], 3, [0.28, 0.28]);
    const { volume } = flow(surface, start, 720).state;
    // Where a cell and its eight neighbours are wet: the part of the level that alternates from one cell to the next.
    let most = 0;
    for (let i = 0; i < volume.length; i++) {
      const around = [-1, 0, 1].flatMap((dv) => [-1, 0, 1].map((du) => volume[i + dv * 61 + du]));
      if (!around.every(Boolean)) continue;
      const [a, b, c, d, e, f, g, h, k] = around;
      most = Math.max(most, Math.abs(4 * e - 2 * (b + d + f + h) + a + c + g + k) / 16);
    }
    expect(most).toBeLessThan(2); // units, of the 300 to 400 in a cell: a hundredth of a millimetre
  });

  it('holds a drop where it fell', () => {
    const surface = grid({ dims: [12, 12] }),
      start = createSurfaceState(surface);
    pour(surface, start, 1024, [6, 6], 0.5);
    const { state } = flow(surface, start, 240);
    expect(wetOf(state)).toBeLessThanOrEqual(5);
    expect(pieces(surface, state)).toBe(1);
  });

  it.each([
    [0.4, 0],
    [0, 0.4],
    [0.28, 0.28],
  ] as const)('runs along its throw (%s, %s), and the other way when it is reversed', (vu, vv) => {
    const surface = grid({ dims: [61, 61] });
    const [there, back] = [1, -1].map((sign) => {
      const start = createSurfaceState(surface);
      pour(surface, start, TEN_ML / 5, [30, 30], 3, [vu * sign, vv * sign]);
      return centreOf(surface, flow(surface, start, 120).state).map((c) => c - 30);
    });
    const along = (moved: number[]) => (moved[0] * vu + moved[1] * vv) / Math.hypot(vu, vv);
    expect(along(there)).toBeGreaterThan(3);
    expect(along(back)).toBeLessThan(-3);
    expect(Math.hypot(there[0] + back[0], there[1] + back[1])).toBeLessThan(1); // mirror
  });

  it('joins two puddles that meet and keeps them joined', () => {
    const surface = grid({ dims: [48, 30] }),
      start = createSurfaceState(surface);
    pour(surface, start, TEN_ML / 4, [17, 15], 3);
    pour(surface, start, TEN_ML / 4, [30, 15], 3);
    expect(pieces(surface, start)).toBe(2);
    const { state } = flow(surface, start, 360);
    expect(pieces(surface, state)).toBe(1);
  });

  it('never crosses a wall one cell thick, not even by its corner', () => {
    const surface = grid({
      map: Array.from({ length: 20 }, (_, v) =>
        Array.from({ length: 20 }, (_, u) => (u + v === 19 || u + v === 20 ? '#' : '.')).join(''),
      ),
    });
    const start = createSurfaceState(surface);
    pour(surface, start, TEN_ML, [4, 4], 3, [1, 1]);
    const { state } = flow(surface, start, 240);
    state.volume.forEach((held, i) => {
      if ((i % 20) + Math.floor(i / 20) > 18) expect(held).toBe(0);
    });
  });

  it('runs off an open edge and counts what it loses', () => {
    const surface = grid({ dims: [20, 20], edge: 'open' }),
      start = createSurfaceState(surface);
    pour(surface, start, TEN_ML / 2, [16, 10], 3, [0.4, 0]);
    const units = surfaceUnits(start),
      { state, ledger } = flow(surface, start, 240);
    expect(ledger.exited).toBeGreaterThan(0);
    expect(surfaceUnits(state) + ledger.exited).toBe(units);
  });

  // High and Ultra: finer cells and longer steps. Every other cell rose and emptied its neighbours, and the tray was
  // covered with a grid of dots (25 December).
  it.each([
    ['high', 0.00454, 1 / 120],
    ['ultra', 0.0036, 1 / 120],
  ])('levels a deep pour without a grid of dots (%s)', (_tier, dxMetres, stepSeconds) => {
    const surface = grid({ dims: [40, 40], edge: 'closed' }),
      start = createSurfaceState(surface),
      law = spreadLaw({ ...GRID, dxMetres, cellMetres: dxMetres / 2, stepSeconds });
    // 30 mm deep over half the tray, uneven from one cell to the next.
    const deep = Math.round((0.03 / (dxMetres / 2)) * 1024);
    for (let i = 0; i < 1600; i++) if (i % 40 < 20) start.volume[i] = deep + ((i * 7919) % 401) - 200;
    const { state } = flow(surface, start, 240, law);
    let rough = 0;
    for (let v = 1; v < 39; v++)
      for (let u = 1; u < 39; u++) {
        const i = v * 40 + u,
          around = state.volume[i - 1] + state.volume[i + 1] + state.volume[i - 40] + state.volume[i + 40];
        rough += Math.abs(state.volume[i] - around / 4);
      }
    expect(rough / surfaceUnits(state)).toBeLessThan(0.02);
  });

  it('draws its thin edge back into a smaller, thicker puddle, then holds', () => {
    const surface = grid({ dims: [32, 32] }),
      start = createSurfaceState(surface),
      cells = Array.from({ length: 1024 }, (_, i) => i).filter(
        (i) => Math.hypot((i % 32) - 16, Math.floor(i / 32) - 16) < 10,
      );
    // Half the height an edge draws back from: a film left by a wave.
    for (const cell of cells) start.volume[cell] = Math.floor(LAW.recede / 2);
    const units = surfaceUnits(start),
      kept = flow(
        surface,
        saved(surface, start),
        480,
        spreadLaw(GRID, { ...DESK_WATER, recedeMetres: 1e-9 }),
      ),
      drawn = flow(surface, start, 960);
    expect(wetOf(kept.state)).toBeGreaterThan(0.9 * cells.length);
    expect(wetOf(drawn.state)).toBeLessThan(0.6 * cells.length);
    expect(surfaceUnits(drawn.state)).toBe(units);
    const still = wetOf(drawn.state);
    expect(Math.abs(wetOf(flow(surface, drawn.state, 240).state) - still)).toBeLessThan(0.02 * still);
  });

  it('goes on from a saved surface as if it had never stopped', () => {
    const surface = grid({ dims: [30, 30] }),
      start = createSurfaceState(surface);
    pour(surface, start, TEN_ML / 4, [14, 14], 3, [0.2, -0.1]);
    const half = flow(surface, start, 50).state,
      resumed = createSurfaceState(surface);
    restoreSurface(resumed, saveSurface(half));
    expect(saveSurface(flow(surface, resumed, 50).state)).toEqual(saveSurface(flow(surface, half, 50).state));
  });
});
