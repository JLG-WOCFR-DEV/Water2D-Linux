import { VESSEL_BASE_WALLS } from '../roundTank';
import { refusal, success, type Result, type Vec2 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import { move, type SpillLedger } from './ledger';
import type { SpillDeposit, SpillSurface, SurfaceState } from './types';
import { CELL_MAX_UNITS, distribute, MOMENTUM_PER_MPS, SPEED_LIMIT_MPS, splitMomentum } from './units';

/** Bytes of one cell in a solver buffer and in a rewind checkpoint. */
export const SURFACE_CELL_BYTES = 16;
/** Neighbours in their fixed order, which settles ties: −u, +u, −v, +v. */
export const DIRECTIONS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;
export const CLOSED = -1,
  EXIT = -2;

const neighbourTables = new WeakMap<SpillSurface, Int32Array>();
/** Per cell and direction: the next cell, CLOSED (a blocked cell or a wall) or EXIT (off an open edge). */
export function neighboursOf(surface: SpillSurface): Int32Array {
  let table = neighbourTables.get(surface);
  if (table) return table;
  const [nu, nv] = surface.dims;
  table = new Int32Array(nu * nv * 4);
  for (let cell = 0; cell < nu * nv; cell++)
    DIRECTIONS.forEach(([du, dv], d) => {
      const u = (cell % nu) + du,
        v = Math.floor(cell / nu) + dv;
      if (u < 0 || v < 0 || u >= nu || v >= nv)
        table![cell * 4 + d] = surface.edge === 'open' ? EXIT : CLOSED;
      else table![cell * 4 + d] = surface.blocked[v * nu + u] ? CLOSED : v * nu + u;
    });
  neighbourTables.set(surface, table);
  return table;
}

export const createSurfaceState = (surface: SpillSurface): SurfaceState => {
  const cells = surface.dims[0] * surface.dims[1];
  return {
    volume: new Uint32Array(cells),
    momentumU: new Int32Array(cells),
    momentumV: new Int32Array(cells),
    memory: new Uint32Array(cells),
  };
};

/** The canonical record of a surface (16 bytes a cell), the same whichever of the two working buffers is current. */
export function saveSurface(state: SurfaceState): Uint32Array {
  const out = new Uint32Array(state.volume.length * 4);
  for (let i = 0; i < state.volume.length; i++)
    out.set([state.volume[i], state.momentumU[i], state.momentumV[i], state.memory[i]], i * 4);
  return out;
}
export function restoreSurface(state: SurfaceState, saved: Uint32Array): void {
  if (saved.length !== state.volume.length * 4) throw new RangeError('Surface record of another size');
  for (let i = 0; i < state.volume.length; i++) {
    state.volume[i] = saved[i * 4];
    state.momentumU[i] = saved[i * 4 + 1]; // same bits, read back signed
    state.momentumV[i] = saved[i * 4 + 2];
    state.memory[i] = saved[i * 4 + 3];
  }
}

/** Half the oak table a round vessel stands on (m), along x and z: the one drawn (scene/geometry.ts, `tableHalfSize`). */
export const VESSEL_TABLE_HALF_METRES: readonly [number, number] = [0.8, 0.45];
/** K5: that whole table, under the vessel's base: water that spreads as far as its edge falls off it. */
export function vesselTable(scene: SceneDoc4, options: { readonly cellMetres: number }): SpillSurface {
  const { cellMetres: cell } = options;
  const { bounds, wallThicknessMetres: wall } = scene.tank,
    { min, max } = bounds,
    foot = (max[0] - min[0]) / 2 + wall,
    centre = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2],
    [halfU, halfV] = VESSEL_TABLE_HALF_METRES.map((half) => Math.round(half / cell));
  // A cell belongs to the foot when its middle does: a drop that falls along the glass then has open wood beside it.
  const blocked = new Uint8Array(4 * halfU * halfV);
  for (let v = 0; v < 2 * halfV; v++)
    for (let u = 0; u < 2 * halfU; u++)
      if (Math.hypot(u + 0.5 - halfU, v + 0.5 - halfV) * cell < foot) blocked[v * 2 * halfU + u] = 1;
  return {
    id: 'table',
    originMetres: [centre[0] - halfU * cell, min[1] - VESSEL_BASE_WALLS * wall, centre[1] - halfV * cell],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    normal: [0, 1, 0],
    cellMetres: cell,
    dims: [2 * halfU, 2 * halfV],
    blocked,
    edge: 'open',
  };
}

/**
 * The desk of a scene: a grid over the tank's floor, `marginMetres` beyond it, closed under the glass container (its
 * whole footprint, the opening included) and under every other box that stands on the floor.
 */
export function tableSurface(
  scene: SceneDoc4,
  options: { readonly cellMetres: number; readonly marginMetres?: number; readonly edge?: 'closed' | 'open' },
): Result<SpillSurface> {
  const { cellMetres: cell, marginMetres = 0, edge = 'closed' } = options;
  const { min, max } = scene.tank.bounds;
  if (!(cell > 0) || !(marginMetres >= 0)) return refusal('invalid-input', 'Invalid table cell or margin');
  const pad = Math.ceil(marginMetres / cell - 1e-9);
  const across = (axis: 0 | 2) => Math.ceil((max[axis] - min[axis]) / cell - 1e-6) + 2 * pad;
  const nu = across(0),
    nv = across(2);
  const glass = new Set(scene.world.glassColliderIds ?? []);
  const footprints: [lo: Vec2, hi: Vec2][] = [],
    container: [number[], number[]] = [
      [Infinity, Infinity],
      [-Infinity, -Infinity],
    ];
  for (const { id, shape, transform } of scene.colliders) {
    const { position: p, orientation: q } = transform;
    if (shape.kind !== 'box' || q.slice(0, 3).some((value) => value !== 0))
      return refusal('unsupported', `The table only goes around upright boxes (${id})`);
    const h = shape.halfExtentMetres as readonly number[];
    if (p[1]! - h[1] > min[1] + cell) continue; // does not stand on the table
    const lo = [p[0] - h[0], p[2]! - h[2]] as const,
      hi = [p[0] + h[0], p[2]! + h[2]] as const;
    if (!glass.has(id)) footprints.push([lo, hi]);
    else
      for (const a of [0, 1]) {
        container[0][a] = Math.min(container[0][a], lo[a]);
        container[1][a] = Math.max(container[1][a], hi[a]);
      }
  }
  if (container[0][0] < Infinity) footprints.push(container as unknown as [Vec2, Vec2]);
  const blocked = new Uint8Array(nu * nv);
  const originMetres = [min[0] - pad * cell, min[1], min[2] - pad * cell] as const;
  for (let v = 0; v < nv; v++)
    for (let u = 0; u < nu; u++) {
      const x = originMetres[0] + (u + 0.5) * cell,
        z = originMetres[2] + (v + 0.5) * cell;
      if (footprints.some(([lo, hi]) => x > lo[0] && x < hi[0] && z > lo[1] && z < hi[1]))
        blocked[v * nu + u] = 1;
    }
  return success({
    id: 'table',
    originMetres,
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    normal: [0, 1, 0],
    cellMetres: cell,
    dims: [nu, nv],
    blocked,
    edge,
  });
}

export interface SpillReceipt {
  readonly cells: readonly number[];
  readonly units: readonly number[];
  /** Momentum asked for less momentum stored, in units × m/s: the rounding, and the part cut at the speed limit. */
  readonly momentumLost: Vec2;
}

/**
 * Lands one arrival, whole or not at all: shared between the four cells around the point (weights in 1/256 of a cell),
 * less the blocked cells and those without room for all of it. The units leave `pending` for `table`.
 */
export function deposit(
  surface: SpillSurface,
  state: SurfaceState,
  ledger: SpillLedger,
  arrival: SpillDeposit,
): Result<SpillReceipt> {
  const { units, uvMetres, velocityMPerSecond } = arrival;
  if (arrival.consumed) return refusal('stale', 'This arrival has already landed');
  if (!Number.isSafeInteger(units) || units <= 0 || units > CELL_MAX_UNITS)
    return refusal('invalid-input', `An arrival holds 1 to ${CELL_MAX_UNITS} units`);
  if (![...uvMetres, ...velocityMPerSecond].every(Number.isFinite))
    return refusal('invalid-input', 'Invalid arrival point or speed');
  const [nu, nv] = surface.dims;
  // In 1/256 of a cell, from the centre of cell (0, 0).
  const at = uvMetres.map((metres) => Math.round((metres / surface.cellMetres - 0.5) * 256));
  const base = at.map((a) => Math.floor(a / 256)),
    part = at.map((a, k) => a - base[k] * 256);
  const cells: number[] = [],
    weights: number[] = [];
  for (const [du, dv] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const u = base[0] + du,
      v = base[1] + dv,
      cell = v * nu + u;
    const weight = (du ? part[0] : 256 - part[0]) * (dv ? part[1] : 256 - part[1]);
    if (weight === 0 || u < 0 || v < 0 || u >= nu || v >= nv || surface.blocked[cell]) continue;
    if (state.volume[cell] + units > CELL_MAX_UNITS) continue;
    cells.push(cell);
    weights.push(weight);
  }
  const shares = distribute(units, weights);
  if (!shares) return refusal('budget', 'No open cell with room around the arrival');
  if (!move(ledger, 'pending', 'table', units))
    return refusal('stale', 'These units are not waiting to land');
  const asked = velocityMPerSecond.map((v) => v * units * MOMENTUM_PER_MPS);
  const stored = velocityMPerSecond.map((v) =>
    Math.round(Math.max(-SPEED_LIMIT_MPS, Math.min(SPEED_LIMIT_MPS, v)) * units * MOMENTUM_PER_MPS),
  );
  const [alongU, alongV] = stored.map((momentum) => splitMomentum(momentum, shares, units));
  cells.forEach((cell, i) => {
    state.volume[cell] += shares[i];
    state.momentumU[cell] += alongU[i];
    state.momentumV[cell] += alongV[i];
  });
  arrival.consumed = true;
  return success({
    cells,
    units: shares,
    momentumLost: [0, 1].map((k) => (asked[k] - stored[k]) / MOMENTUM_PER_MPS) as unknown as Vec2,
  });
}

/**
 * One transport step: `demands` holds, per cell and direction, the units that want to leave. A cell never gives more
 * than it holds nor takes more than its room (each shortage shared by `distribute`); a closed side passes nothing, an
 * open edge loses the units for good, counted once. Momentum leaves with its share of the volume, and stays within the
 * speed limit by itself: a part is at most ⌈|p| f / V⌉, so at most the limit times its own volume f. Reads `from`, writes
 * every cell of `to`: the order of the cells does not matter. Returns the units gone past the edge.
 */
export function transport(
  surface: SpillSurface,
  from: SurfaceState,
  to: SurfaceState,
  demands: Uint32Array,
  ledger: SpillLedger,
): number {
  const cells = from.volume.length;
  if (demands.length !== cells * 4 || from === to) throw new RangeError('Invalid transport buffers');
  const next = neighboursOf(surface),
    flux = new Uint32Array(cells * 4);
  let exited = 0;
  for (let i = 0; i < cells; i++) {
    const held = from.volume[i];
    if (!held) continue;
    const asked = [0, 1, 2, 3].map((d) =>
      next[i * 4 + d] === CLOSED ? 0 : Math.min(demands[i * 4 + d], held),
    );
    flux.set(asked.reduce((sum, v) => sum + v, 0) > held ? distribute(held, asked)! : asked, i * 4);
  }
  // Receivers without enough room: what does not fit stays with its giver.
  const taken = new Uint32Array(flux);
  for (let j = 0; j < cells; j++) {
    if (surface.blocked[j]) continue;
    const gates = [0, 1, 2, 3].map((d) => {
      const i = next[j * 4 + d];
      return i >= 0 ? i * 4 + (d ^ 1) : -1; // the neighbour's flux in the opposite direction
    });
    const incoming = gates.map((gate) => (gate < 0 ? 0 : flux[gate])),
      room = CELL_MAX_UNITS - from.volume[j];
    if (incoming.reduce((sum, v) => sum + v, 0) <= room) continue;
    const shares = distribute(room, incoming)!;
    gates.forEach((gate, d) => gate >= 0 && (taken[gate] = shares[d]));
  }
  const split = (momentum: Int32Array) => {
    const out = new Int32Array(cells * 5); // the four directions, then what stays
    for (let i = 0; i < cells; i++) {
      if (!momentum[i]) continue;
      const leaving = [...taken.subarray(i * 4, i * 4 + 4)],
        stays = from.volume[i] - leaving.reduce((sum, v) => sum + v, 0);
      out.set(splitMomentum(momentum[i], [...leaving, stays], from.volume[i]), i * 5);
    }
    return out;
  };
  const alongU = split(from.momentumU),
    alongV = split(from.momentumV);
  for (let i = 0; i < cells; i++) {
    let volume = from.volume[i],
      u = alongU[i * 5 + 4],
      v = alongV[i * 5 + 4];
    for (let d = 0; d < 4; d++) {
      const out = taken[i * 4 + d],
        beside = next[i * 4 + d];
      volume -= out;
      if (beside === EXIT) exited += out;
      if (beside < 0 || surface.blocked[i]) continue;
      volume += taken[beside * 4 + (d ^ 1)];
      u += alongU[beside * 5 + (d ^ 1)];
      v += alongV[beside * 5 + (d ^ 1)];
    }
    to.volume[i] = volume;
    to.momentumU[i] = u;
    to.momentumV[i] = v;
    to.memory[i] = from.memory[i];
  }
  if (!move(ledger, 'table', 'exited', exited)) throw new RangeError('More water left than the table held');
  return exited;
}

export const surfaceUnits = (state: SurfaceState): number => state.volume.reduce((sum, v) => sum + v, 0);

/** GPU bytes of one surface: two working states and the step's fluxes, then one record per rewind checkpoint. */
export function surfaceBytes(
  surface: SpillSurface,
  checkpoints: number,
): { readonly working: number; readonly fluxes: number; readonly history: number } {
  const state = surface.dims[0] * surface.dims[1] * SURFACE_CELL_BYTES;
  return { working: 2 * state, fluxes: state, history: checkpoints * state };
}
