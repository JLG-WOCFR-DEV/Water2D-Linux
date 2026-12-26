import { CLOSED, DIRECTIONS, neighboursOf, transport } from './surface';
import type { SpillLedger } from './ledger';
import type { SpillSurface, SurfaceState } from './types';
import { MOMENTUM_PER_MPS, mulDiv, unitLitres } from './units';

// A3a (docs/refonte-2026-10/roadmap-atelier-2026-12.md §0): what makes the spilled water move. Shallow water on a flat
// desk, one cell deep: the level difference accelerates it, viscosity slows it the more it is thin, and its edge holds
// until it stands high enough. Only 32-bit integers, so that apic/spillSpread.wgsl gives the same cells to the unit
// (scripts/spill-spread-check.mjs); `transport` then moves the water without losing any.

export interface SpreadPhysics {
  /** Height at which a straight edge starts to advance on dry wood. Chosen by eye within what water does on varnish:
   * 2 ℓc sin(θ/2), ℓc = 2.7 mm, is 2.1 mm at 45° and 2.7 mm at 60°. */
  readonly edgeMetres: number;
  /** A film thinner than this never wets a new cell, however fast. */
  readonly filmMetres: number;
  readonly kinematicViscosity: number;
  /** Losses the depth does not explain (edges, grain of the wood), per second. Artistic. */
  readonly settlePerSecond: number;
  /** Spots where the varnish holds the water more, or less: their size, and by how much of `edgeMetres`. By eye. */
  readonly grainMetres: number;
  readonly grainShare: number;
  /** A3b: level under which an edge draws back over the wood it wetted: 2 ℓc sin(θ/2) at a receding angle near 26°. */
  readonly recedeMetres: number;
  /** Time in which a cell that draws back loses 63 % of its water. By eye. */
  readonly recedeSeconds: number;
}
export const DESK_WATER: SpreadPhysics = {
  edgeMetres: 0.0022,
  filmMetres: 0.00015,
  kinematicViscosity: 1e-6,
  settlePerSecond: 1.5,
  grainMetres: 0.0216,
  grainShare: 0.13,
  recedeMetres: 0.0012,
  recedeSeconds: 0.25,
};

/** The law in units, cells and steps. Every field is a u32 of the shader's uniform, in this order. */
export interface SpreadLaw {
  /** Step / cell, per momentum unit, × 2^24. */
  readonly carry: number;
  /** Speed gained per unit of level difference in a step, × 2^16. */
  readonly push: number;
  /** Largest level difference `push` applies to: keeps its product under 2^23. */
  readonly pushMax: number;
  /** Speed limit in 1/256 m/s: half a cell a step. */
  readonly speedMax: number;
  /** Viscous loss: units² to add to the depth's square. */
  readonly drag: number;
  /** One part in this many lost at each step. */
  readonly settle: number;
  /** Depth from which the smoothing of the level stops growing. */
  readonly deep: number;
  readonly film: number;
  readonly edge: number;
  /** Units of height per (1/256 m/s)², × 2^8: what the speed is worth against the edge. */
  readonly head: number;
  /** Cells across a spot of the grain. */
  readonly patch: number;
  /** What a spot adds at most, in 1/1024 of `edge`. */
  readonly grain: number;
  /** Depth from which the waves go no faster: WAVE_REACH of a cell a step. */
  readonly wave: number;
  /** Mean level under which the edge draws back. */
  readonly recede: number;
  /** One part in this many leaves a cell that draws back, at each step. */
  readonly ebb: number;
}
export const SPREAD_LAW_FIELDS = [
  'carry',
  'push',
  'pushMax',
  'speedMax',
  'drag',
  'settle',
  'deep',
  'film',
  'edge',
  'head',
  'patch',
  'grain',
  'wave',
  'recede',
  'ebb',
] as const satisfies readonly (keyof SpreadLaw)[];

const DEEP_METRES = 0.0048;
/**
 * Waves on shallow water run at √(g h). Past about 1.2 cells a step, every other cell rose and emptied its neighbours for
 * good: in High and Ultra, whose cells are finer and steps longer than Standard's, 200 mL fallen in one place left the
 * tray covered with a grid of dots. Water deeper than the depth of this speed is pushed as if it were that deep: 4.7 mm
 * in High, 3 mm in Ultra, 47 mm in Standard, which no puddle reaches.
 */
const WAVE_REACH = 0.8;
/** Units between two cells that no longer count as a difference: less would pass one unit to and fro for ever. */
const LEVEL_ENOUGH = 5;

export function spreadLaw(
  options: {
    readonly dxMetres: number;
    readonly cellMetres: number;
    readonly stepSeconds: number;
    readonly gravity: number;
  },
  physics: SpreadPhysics = DESK_WATER,
): SpreadLaw {
  const { dxMetres, cellMetres: cell, stepSeconds: dt, gravity: g } = options;
  const height = unitLitres(dxMetres) / 1000 / cell ** 2, // of one unit in one cell, metres
    units = (metres: number) => Math.max(1, Math.round(metres / height));
  const push = Math.max(1, Math.round(((MOMENTUM_PER_MPS * dt * g * height) / (2 * cell)) * 2 ** 16));
  return {
    carry: Math.round((dt / (MOMENTUM_PER_MPS * cell)) * 2 ** 24),
    push,
    pushMax: Math.floor(2 ** 23 / push),
    speedMax: Math.floor((cell / dt / 2) * MOMENTUM_PER_MPS),
    drag: Math.round((dt * 3 * physics.kinematicViscosity) / height ** 2),
    settle: Math.round(1 / (dt * physics.settlePerSecond)),
    deep: units(DEEP_METRES),
    film: units(physics.filmMetres),
    edge: units(physics.edgeMetres),
    head: Math.max(1, Math.round(2 ** 8 / (MOMENTUM_PER_MPS ** 2 * 2 * g * height))),
    patch: Math.max(1, Math.round(physics.grainMetres / cell)),
    grain: Math.round(1024 * physics.grainShare),
    wave: units((WAVE_REACH * cell) ** 2 / (dt ** 2 * g)),
    recede: units(physics.recedeMetres),
    ebb: Math.max(1, Math.round(physics.recedeSeconds / dt)),
  };
}

/** floor(√n) for n < 2^24. */
export function rootOf(n: number): number {
  let root = 0;
  for (let bit = 2048; bit > 0; bit >>>= 1) if ((root + bit) * (root + bit) <= n) root += bit;
  return root;
}

/** Radius of the disc in which an edge is judged, cells: 28 of them around the one in its middle. */
const SHORE = 3;
/**
 * The level that lets the water into a dry cell, in 1/1024 of `edge`: BARE without any neighbour, less NEAR for each wet
 * or blocked cell of the disc (a hollow between wet cells fills first, a tip last, as surface tension would have it).
 * An edge along the grid has fewer cells of its disc wet than a slanted one: up to SLANT is given back to the latter.
 * Without it, and with the eight nearest cells alone, a round pour came to rest square.
 */
const BARE = 1782,
  NEAR = 73,
  SLANT = 164,
  LEAST = 307;
/**
 * A3b: the same for an edge that draws back, in 1/1024 of `recede`. A straight one has STRAIGHT of its disc wet or
 * blocked; each cell less, as on a tip, makes it leave sooner, each cell more, as in a hollow, later.
 */
const STRAIGHT = 17,
  BEND = 60;

/** The water around `cell`: wet or blocked cells of the disc, wet ones, and the way out of the water. */
function shoreOf(surface: SpillSurface, volume: Uint32Array, cell: number, visit?: (wet: number) => void) {
  const [nu, nv] = surface.dims,
    u = cell % nu,
    v = Math.floor(cell / nu);
  let around = 0,
    wet = 0,
    outU = 0,
    outV = 0;
  for (let dv = -SHORE; dv <= SHORE; dv++)
    for (let du = -SHORE; du <= SHORE; du++) {
      if ((!du && !dv) || du * du + dv * dv > SHORE * SHORE) continue;
      if (u + du < 0 || v + dv < 0 || u + du >= nu || v + dv >= nv) continue;
      const other = (v + dv) * nu + u + du;
      if (surface.blocked[other]) around++;
      if (!volume[other]) continue;
      around++;
      wet++;
      outU -= du;
      outV -= dv;
      visit?.(other);
    }
  return { around, wet, outU, outV };
}

/** -128 to 127, the same for a spot for ever. */
function spotOf(u: number, v: number): number {
  let h = (Math.imul(u, 374761393) + Math.imul(v, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h >>> 16) & 255) - 128;
}
/** Smooth between spots `size` cells apart, × size². */
function spotsOf(u: number, v: number, size: number): number {
  const a = Math.floor(u / size),
    b = Math.floor(v / size),
    fu = u % size,
    fv = v % size;
  return (
    (spotOf(a, b) * (size - fu) + spotOf(a + 1, b) * fu) * (size - fv) +
    (spotOf(a, b + 1) * (size - fu) + spotOf(a + 1, b + 1) * fu) * fv
  );
}
/** What the wood adds to the level in a cell, in 1/1024 of `edge`: spots, and others half as strong twice as wide. */
function grainOf(u: number, v: number, { patch, grain }: SpreadLaw): number {
  const fine = spotsOf(u, v, patch),
    wide = spotsOf(u + 64, v + 64, 2 * patch);
  return Math.trunc((fine * 4 * grain + wide * (grain >> 1)) / (512 * patch * patch));
}

/** A3b: a wet cell of the edge whose water draws back. */
const RECEDES = 2;
/**
 * First pass: the dry cells the water may enter, 1 each; and the thin cells of an edge it leaves, RECEDES each. Decided once per cell, for all its sides alike, from the mean
 * level of the water in the disc and its speed straight out of the edge: judged side by side, from the one cell behind it
 * and along the grid, the edge let the water out along the diagonals.
 */
export function openEdges(surface: SpillSurface, state: SurfaceState, law: SpreadLaw): Uint8Array {
  const next = neighboursOf(surface),
    { volume, momentumU, momentumV } = state,
    open = new Uint8Array(volume.length);
  for (let to = 0; to < volume.length; to++) {
    if (surface.blocked[to]) continue;
    const held = volume[to],
      beside = (test: (units: number) => boolean) =>
        [0, 1, 2, 3].some((d) => next[to * 4 + d] >= 0 && test(volume[next[to * 4 + d]]));
    if (held ? held >= law.recede || !beside((units) => !units) : !beside((units) => units >= law.film))
      continue;
    let sum = 0,
      speedU = 0,
      speedV = 0;
    const { around, wet, outU, outV } = shoreOf(surface, volume, to, (cell) => {
      sum += volume[cell];
      speedU += Math.trunc(momentumU[cell] / volume[cell]);
      speedV += Math.trunc(momentumV[cell] / volume[cell]);
    });
    if (!wet) continue;
    const [least, most] = [Math.abs(outU), Math.abs(outV)].sort((a, b) => a - b);
    const along = speedU * outU + speedV * outV,
      length = rootOf(256 * (outU * outU + outV * outV)); // × 16
    const speed = along > 0 ? Math.min(law.speedMax, Math.floor((along * 16) / (length * wet))) : 0;
    const level = Math.floor(sum / wet) + ((speed * speed * law.head) >>> 8);
    if (held) {
      const slant = most ? Math.min(BEND, Math.floor((150 * least) / most)) : BEND;
      const share =
        1024 +
        BEND * (STRAIGHT - around) -
        slant +
        grainOf(to % surface.dims[0], Math.floor(to / surface.dims[0]), law);
      if (level < Math.floor((law.recede * share) / 1024)) open[to] = RECEDES;
      continue;
    }
    const slant = most ? Math.min(SLANT, Math.floor((410 * least) / most)) : SLANT,
      grain = grainOf(to % surface.dims[0], Math.floor(to / surface.dims[0]), law);
    const share = Math.max(LEAST, BARE - NEAR * around + slant + grain);
    if (level >= Math.floor((law.edge * share) / 1024)) open[to] = 1;
  }
  return open;
}

/** Whether the water of `cell` may leave towards `d`: into wet cells that do not draw back, over its edge into dry ones. */
function opens(
  surface: SpillSurface,
  volume: Uint32Array,
  momentum: Int32Array,
  open: Uint8Array,
  law: SpreadLaw,
  cell: number,
  d: number,
): boolean {
  const beside = neighboursOf(surface)[cell * 4 + d];
  if (beside === CLOSED) return false;
  if (beside >= 0 && volume[beside]) return open[beside] !== RECEDES;
  const held = volume[cell];
  if (held < law.film) return false;
  if (beside >= 0) return open[beside] === 1;
  const along = d & 1 ? momentum[cell] : -momentum[cell],
    speed = along > 0 ? Math.min(law.speedMax, Math.floor(along / held)) : 0;
  return held + ((speed * speed * law.head) >>> 8) >= law.edge;
}

/** What is left of a momentum that runs into an edge which holds: its part along the edge, whatever the grid. */
function alongEdge(p: readonly number[], outU: number, outV: number): number[] {
  const square = outU * outU + outV * outV;
  if (!square || (p[0] >> 8) * outU + (p[1] >> 8) * outV <= 0) return [...p];
  const part = (value: number, times: number) => {
    const size = mulDiv(Math.abs(value), Math.abs(times), square)[0];
    return value < 0 !== times < 0 ? -size : size;
  };
  return [
    part(p[0], outV * outV) - part(p[1], outU * outV),
    part(p[1], outU * outU) - part(p[0], outU * outV),
  ];
}

/** Second pass: the speed of every cell, from the levels around it. Reads volumes only, so the order does not matter. */
export function pushSurface(
  surface: SpillSurface,
  state: SurfaceState,
  open: Uint8Array,
  law: SpreadLaw,
): void {
  const next = neighboursOf(surface),
    { volume } = state;
  for (let i = 0; i < volume.length; i++) {
    const held = volume[i];
    if (!held) continue;
    const depth = Math.min(held, 32768),
      square = depth * depth;
    let holds = false;
    const free = [state.momentumU, state.momentumV].map((momentum, axis) => {
      const back = axis * 2,
        openBack = opens(surface, volume, momentum, open, law, i, back),
        openOn = opens(surface, volume, momentum, open, law, i, back + 1);
      const level = (d: number, open: boolean) => {
        const beside = next[i * 4 + d];
        return !open ? held : beside < 0 ? 0 : volume[beside]; // a side that holds pushes back as much
      };
      const drop = level(back, openBack) - level(back + 1, openOn);
      const gained = mulDiv(
        Math.min(held, law.wave) * 128,
        Math.min(Math.abs(drop), law.pushMax) * law.push,
        2 ** 23,
      )[0];
      const p = momentum[i] + (drop < 0 ? -gained : gained);
      const kept = mulDiv(Math.abs(p), square, square + Math.floor(square / law.settle) + law.drag)[0];
      if ((p < 0 && next[i * 4 + back] === CLOSED) || (p > 0 && next[i * 4 + back + 1] === CLOSED)) return 0;
      holds ||= !openBack || !openOn;
      return p < 0 ? -kept : kept;
    });
    let pushed = free;
    if (holds) {
      const { outU, outV } = shoreOf(surface, volume, i);
      pushed = alongEdge(free, outU, outV);
    }
    // The same limit in every direction: taken axis by axis, it sent the water faster along the diagonals.
    const [u, v] = pushed.map((p) => Math.min(2047, Math.floor(Math.abs(p) / held))),
      speed = rootOf(u * u + v * v);
    [state.momentumU[i], state.momentumV[i]] = pushed.map((p) => {
      const size = speed < law.speedMax ? Math.abs(p) : mulDiv(Math.abs(p), law.speedMax, speed + 1)[0];
      return p < 0 ? -size : size;
    });
  }
}

/**
 * A3b: whether a cell that draws back gives its water to `beside`: to any wet cell that does not, or, where the whole
 * place does, to the fuller one, so that a thread of water gathers into drops.
 */
const takes = (volume: Uint32Array, open: Uint8Array, cell: number, beside: number): boolean =>
  beside >= 0 &&
  volume[beside] > 0 &&
  (open[beside] !== RECEDES ||
    volume[beside] > volume[cell] ||
    (volume[beside] === volume[cell] && beside > cell));

/** Third pass: per cell and direction, what wants to leave. One signed proposal per face, read alike from both sides. */
export function spreadDemands(
  surface: SpillSurface,
  state: SurfaceState,
  open: Uint8Array,
  law: SpreadLaw,
): Uint32Array {
  const next = neighboursOf(surface),
    { volume } = state,
    out = new Uint32Array(volume.length * 4);
  for (let i = 0; i < volume.length; i++) {
    if (!volume[i]) continue;
    if (open[i] === RECEDES) {
      const ways = [0, 1, 2, 3].filter((d) => takes(volume, open, i, next[i * 4 + d])),
        leaving = volume[i] <= law.film ? volume[i] : Math.floor(volume[i] / law.ebb) + 1;
      ways.forEach((d, k) => {
        out[i * 4 + d] = Math.floor(leaving / ways.length) + (k < leaving % ways.length ? 1 : 0);
      });
      continue;
    }
    for (let d = 0; d < DIRECTIONS.length; d++) {
      const momentum = d < 2 ? state.momentumU : state.momentumV;
      if (!opens(surface, volume, momentum, open, law, i, d)) continue;
      const beside = next[i * 4 + d],
        there = beside < 0 ? 0 : volume[beside],
        sum = momentum[i] + (beside < 0 ? 0 : momentum[beside]);
      const carried = mulDiv(Math.abs(sum), law.carry, 2 ** 25)[0], // the mean speed of the two cells
        apart = Math.abs(volume[i] - there);
      const [whole, part] = mulDiv(apart, Math.min(volume[i] + there, 2 * law.deep), 16 * law.deep);
      // Rounded up: rounded down, it left every other cell higher for good, in dots.
      const levelled = whole + (part && apart >= LEVEL_ENOUGH ? 1 : 0);
      const leaving =
        (sum > 0 === !!(d & 1) ? carried : -carried) + (volume[i] > there ? levelled : -levelled);
      if (leaving > 0) out[i * 4 + d] = leaving;
    }
  }
  return out;
}

/** One step of the spilled water. `from` gets its new speeds; `to` its new cells. Returns the units gone off the desk. */
export function spreadStep(
  surface: SpillSurface,
  from: SurfaceState,
  to: SurfaceState,
  law: SpreadLaw,
  ledger: SpillLedger,
): number {
  const open = openEdges(surface, from, law);
  pushSurface(surface, from, open, law);
  return transport(surface, from, to, spreadDemands(surface, from, open, law), ledger);
}
