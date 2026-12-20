import { createLedger, residualOf, type SpillLedger } from '../src/next/liquid/spill/ledger';
import { createSurfaceState, neighboursOf, transport } from '../src/next/liquid/spill/surface';
import type { SpillDeposit, SpillSurface, SurfaceState } from '../src/next/liquid/spill/types';
import { CELL_MAX_UNITS, MOMENTUM_PER_UNIT_LIMIT } from '../src/next/liquid/spill/units';

// Plain inputs (arrays of masks and demanded fluxes), so that the same vectors can be fed to the GPU kernels of lot 4.
export const DX = 0.0072;
export const TEN_ML = 219_479;

export function grid(
  options: Partial<Pick<SpillSurface, 'dims' | 'edge'>> & { map?: string[] } = {},
): SpillSurface {
  const map = options.map;
  const dims = map ? ([map[0].length, map.length] as const) : (options.dims ?? ([8, 8] as const));
  return {
    id: 'essai',
    originMetres: [0, 0, 0],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    normal: [0, 1, 0],
    cellMetres: DX / 2,
    dims,
    blocked: Uint8Array.from(map ? map.join('') : '.'.repeat(dims[0] * dims[1]), (c) => (c === '#' ? 1 : 0)),
    edge: options.edge ?? 'closed',
  };
}

/** Arrival at (u, v) counted in cells: (4, 4) is the corner shared by cells 3 and 4, (3.5, 3.5) the middle of cell 3. */
export const arrival = (
  units: number,
  [u, v]: readonly [number, number],
  velocityMPerSecond: readonly [number, number] = [0, 0],
  particle = 0,
): SpillDeposit => ({
  tick: 0,
  substep: 0,
  particle,
  units,
  uvMetres: [(u * DX) / 2, (v * DX) / 2],
  velocityMPerSecond,
  consumed: false,
});

/** A ledger whose whole source waits to land. */
export const waiting = (units: number): SpillLedger => ({
  ...createLedger(units),
  active: 0,
  pending: units,
});

export const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/** Where a run first goes wrong: the seed, the step, the cell, its neighbours and the residual. */
export function fault(surface: SpillSurface, state: SurfaceState, ledger: SpillLedger): object | null {
  let total = 0;
  for (let cell = 0; cell < state.volume.length; cell++) {
    const volume = state.volume[cell],
      momentum = [state.momentumU[cell], state.momentumV[cell]];
    total += volume;
    if (
      volume > CELL_MAX_UNITS ||
      (surface.blocked[cell] && volume) ||
      momentum.some((p) => Math.abs(p) > volume * MOMENTUM_PER_UNIT_LIMIT)
    )
      return {
        cell,
        volume,
        momentum,
        neighbours: [0, 1, 2, 3].map((d) => state.volume[neighboursOf(surface)[cell * 4 + d]] ?? null),
      };
  }
  const residual = residualOf(ledger);
  return residual !== 0 || total !== ledger.table ? { residual, total, table: ledger.table } : null;
}

export type Demand = (state: SurfaceState, surface: SpillSurface, step: number) => Uint32Array;
/** Runs `steps` transports on two alternating buffers and stops at the first fault, with the context to replay it. */
export function run(
  surface: SpillSurface,
  start: SurfaceState,
  ledger: SpillLedger,
  demand: Demand,
  steps: number,
  options: { seed?: number; onStep?: (state: SurfaceState, step: number) => void; firstStep?: number } = {},
): SurfaceState {
  let from = start,
    to = createSurfaceState(surface);
  for (let step = options.firstStep ?? 0; step < steps; step++) {
    const spare = from;
    transport(surface, from, to, demand(from, surface, step), ledger);
    [from, to] = [to, spare];
    const wrong = fault(surface, from, ledger);
    if (wrong) throw new Error(JSON.stringify({ seed: options.seed ?? null, step, ...wrong }));
    options.onStep?.(from, step);
  }
  return from;
}

/** A test flow, not the physics of lot 4: an eighth of the level difference, all of it off an open edge. */
export const levelling: Demand = (state, surface) => {
  const out = new Uint32Array(state.volume.length * 4),
    next = neighboursOf(surface);
  for (let i = 0; i < state.volume.length; i++)
    for (let d = 0; d < 4; d++) {
      const j = next[i * 4 + d];
      out[i * 4 + d] =
        j < 0 ? state.volume[i] : Math.max(0, Math.ceil((state.volume[i] - state.volume[j]) / 8));
    }
  return out;
};
