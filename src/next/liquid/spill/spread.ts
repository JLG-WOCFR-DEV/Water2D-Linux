import { CLOSED, DIRECTIONS, EXIT, neighboursOf, transport } from './surface';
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
}
export const DESK_WATER: SpreadPhysics = {
  edgeMetres: 0.0022,
  filmMetres: 0.00015,
  kinematicViscosity: 1e-6,
  settlePerSecond: 1.5,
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
] as const satisfies readonly (keyof SpreadLaw)[];

const DEEP_METRES = 0.0048;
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
  };
}

/** Level that lets the water into dry cell `to`: a hollow between wet cells fills first, a tip last, as surface tension
 * would have it. A straight edge, along the grid or across it, has three wet cells around the next dry one. */
function edgeInto(surface: SpillSurface, volume: Uint32Array, to: number, edge: number): number {
  const [nu, nv] = surface.dims,
    u = to % nu,
    v = Math.floor(to / nu);
  let around = 0;
  for (let dv = -1; dv <= 1; dv++)
    for (let du = -1; du <= 1; du++) {
      if ((!du && !dv) || u + du < 0 || v + dv < 0 || u + du >= nu || v + dv >= nv) continue;
      const cell = (v + dv) * nu + u + du;
      if (volume[cell] || surface.blocked[cell]) around++;
    }
  return Math.floor((edge * (22 - 2 * around)) / 16);
}

/** Whether the water of `cell` may leave towards `d`: always into wet cells, over its edge into dry ones. */
function opens(
  surface: SpillSurface,
  volume: Uint32Array,
  momentum: Int32Array,
  law: SpreadLaw,
  cell: number,
  d: number,
): boolean {
  const beside = neighboursOf(surface)[cell * 4 + d];
  if (beside === CLOSED) return false;
  if (beside >= 0 && volume[beside]) return true;
  const held = volume[cell],
    along = d & 1 ? momentum[cell] : -momentum[cell];
  if (held < law.film) return false;
  const speed = along > 0 ? Math.min(law.speedMax, Math.floor(along / held)) : 0;
  const level = held + ((speed * speed * law.head) >>> 8);
  return level >= (beside === EXIT ? law.edge : edgeInto(surface, volume, beside, law.edge));
}

/** floor(√n) for n < 2^24. */
export function rootOf(n: number): number {
  let root = 0;
  for (let bit = 2048; bit > 0; bit >>>= 1) if ((root + bit) * (root + bit) <= n) root += bit;
  return root;
}

/** First pass: the speed of every cell, from the levels around it. Reads volumes only, so the order does not matter. */
export function pushSurface(surface: SpillSurface, state: SurfaceState, law: SpreadLaw): void {
  const next = neighboursOf(surface),
    { volume } = state;
  for (let i = 0; i < volume.length; i++) {
    const held = volume[i];
    if (!held) continue;
    const depth = Math.min(held, 32768),
      square = depth * depth;
    const pushed = [state.momentumU, state.momentumV].map((momentum, axis) => {
      const back = axis * 2,
        openBack = opens(surface, volume, momentum, law, i, back),
        openOn = opens(surface, volume, momentum, law, i, back + 1);
      const level = (d: number, open: boolean) => {
        const beside = next[i * 4 + d];
        return !open ? held : beside < 0 ? 0 : volume[beside]; // a side that holds pushes back as much
      };
      const drop = level(back, openBack) - level(back + 1, openOn);
      const gained = mulDiv(held * 128, Math.min(Math.abs(drop), law.pushMax) * law.push, 2 ** 23)[0];
      const p = momentum[i] + (drop < 0 ? -gained : gained);
      const kept = mulDiv(Math.abs(p), square, square + Math.floor(square / law.settle) + law.drag)[0];
      return (p < 0 && !openBack) || (p > 0 && !openOn) ? 0 : p < 0 ? -kept : kept;
    });
    // The same limit in every direction: taken axis by axis, it sent the water faster along the diagonals.
    const [u, v] = pushed.map((p) => Math.min(2047, Math.floor(Math.abs(p) / held))),
      speed = rootOf(u * u + v * v);
    [state.momentumU[i], state.momentumV[i]] = pushed.map((p) => {
      const size = speed < law.speedMax ? Math.abs(p) : mulDiv(Math.abs(p), law.speedMax, speed + 1)[0];
      return p < 0 ? -size : size;
    });
  }
}

/** Second pass: per cell and direction, what wants to leave. One signed proposal per face, read alike from both sides. */
export function spreadDemands(surface: SpillSurface, state: SurfaceState, law: SpreadLaw): Uint32Array {
  const next = neighboursOf(surface),
    { volume } = state,
    out = new Uint32Array(volume.length * 4);
  for (let i = 0; i < volume.length; i++) {
    if (!volume[i]) continue;
    for (let d = 0; d < DIRECTIONS.length; d++) {
      const momentum = d < 2 ? state.momentumU : state.momentumV;
      if (!opens(surface, volume, momentum, law, i, d)) continue;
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
  pushSurface(surface, from, law);
  return transport(surface, from, to, spreadDemands(surface, from, law), ledger);
}
