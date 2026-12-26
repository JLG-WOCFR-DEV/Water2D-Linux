import type { Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import { move, type SpillLedger } from './ledger';
import type { SpillSurface, SurfaceState } from './types';
import { CELL_MAX_UNITS, distribute, MOMENTUM_PER_MPS, mulDiv, splitMomentum, unitLitres } from './units';

// A5 (Lot 5, docs/refonte-2026-10/roadmap-atelier-2026-12.md): water on the four outer vertical glass faces of a desk
// aquarium. It clings below a pinning threshold, slides under the vertical component of gravity, and feeds the desk
// puddle at the foot of the glass without creating or losing a single unit. Pure 32-bit integers throughout so that
// apic/spillGlass.wgsl matches this reference to the unit.

/**
 * The four outer vertical faces of a rectangular glass container, unfolded into one 2D grid of width `nuTotal` and
 * height `nv` (v = 0 at the foot on the desk, v = nv - 1 at the rim):
 *   face 0 (-x): z from outerLo.z to outerHi.z, width nuZ, columns [0, nuZ)
 *   face 1 (+x): z from outerLo.z to outerHi.z, width nuZ, columns [nuZ, 2 * nuZ)
 *   face 2 (-z): x from outerLo.x to outerHi.x, width nuX, columns [2 * nuZ, 2 * nuZ + nuX)
 *   face 3 (+z): x from outerLo.x to outerHi.x, width nuX, columns [2 * nuZ + nuX, 2 * nuZ + 2 * nuX)
 */
export interface GlassSurface {
  readonly outerLo: Vec3;
  readonly outerHi: Vec3;
  readonly cellMetres: number;
  readonly nuZ: number;
  readonly nuX: number;
  readonly nuTotal: number;
  readonly nv: number;
  readonly faceOffset: readonly [number, number, number, number];
  readonly faceWidth: readonly [number, number, number, number];
  /** Per column [0 .. nuTotal), the open desk cell immediately outside the foot of that column, or -1 if closed. */
  readonly footCells: Int32Array;
}

export interface GlassState {
  readonly volume: Uint32Array;
  readonly momentumU: Int32Array;
  readonly momentumV: Int32Array;
  readonly memory: Uint32Array;
}

export interface GlassPhysics {
  /** Equivalent film thickness below which an isolated drop pins on dry glass (m). */
  readonly pinMetres: number;
  /** Thin tail threshold below which a receding cell empties completely into a wet neighbour (m). */
  readonly filmMetres: number;
  /** Thickness above which water spreads sideways onto dry glass (m). */
  readonly edgeMetres: number;
  readonly kinematicViscosity: number;
  /** Contact-line friction rate on glass (1/s). */
  readonly settlePerSecond: number;
  /** Maximum tangential speed on glass (m/s), also capped by 0.5 cell/step. */
  readonly maxSpeedMPerSecond: number;
  /** Time scale for a thinning tail to drain into the wet drop below it (s). */
  readonly drainSeconds: number;
  /** Glass micro-imperfection spot size (m) and relative variation of pinning. */
  readonly grainMetres: number;
  readonly grainShare: number;
}

export const GLASS_WATER: GlassPhysics = {
  pinMetres: 0.00055,
  filmMetres: 0.0001,
  edgeMetres: 0.0009,
  kinematicViscosity: 1e-6,
  settlePerSecond: 45,
  maxSpeedMPerSecond: 0.45,
  drainSeconds: 0.08,
  grainMetres: 0.0144,
  grainShare: 0.18,
};

/** Integer law uploaded to apic/spillGlass.wgsl. All fields fit 32-bit integers (`gAccel` is signed i32). */
export interface GlassLaw {
  /** Step / cell, per momentum unit, x 2^24. */
  readonly carry: number;
  /** Signed vertical gravity acceleration per excess unit per step, in (1/256 m/s) x 256. Negative pulls down (-v). */
  readonly gAccel: number;
  /** Speed limit in 1/256 m/s. */
  readonly speedMax: number;
  /** Viscous drag: units^2 added to depth^2. */
  readonly drag: number;
  /** Contact-line friction: one part in this many lost per step. */
  readonly settle: number;
  /** Base pinning threshold in units. */
  readonly pin: number;
  /** Thin film threshold in units. */
  readonly film: number;
  /** Sideways dry-edge threshold in units. */
  readonly edge: number;
  /** One part in this many drains from a tail into a wet downstream cell per step. */
  readonly ebb: number;
  /** Smoothing depth cap in units. */
  readonly deep: number;
  /** Cells across a grain spot. */
  readonly patch: number;
  /** Grain share in 1/1024 of `pin`. */
  readonly grain: number;
}

export const GLASS_LAW_FIELDS = [
  'carry',
  'gAccel',
  'speedMax',
  'drag',
  'settle',
  'pin',
  'film',
  'edge',
  'ebb',
  'deep',
  'patch',
  'grain',
] as const satisfies readonly (keyof GlassLaw)[];

/** Outward velocity added to the desk cell when water leaves the foot of the glass (1/256 m/s per unit: 32 = 0.125 m/s). */
export const GLASS_FOOT_PUSH = 32;
const DEEP_METRES = 0.0036;
const LEVEL_ENOUGH = 5;
const CLOSED = -1;
const FOOT = -2;

export function glassGravityAccel(gravityY: number, stepSeconds: number): number {
  return Math.round(MOMENTUM_PER_MPS * gravityY * stepSeconds * 256);
}

export function glassLaw(
  options: {
    readonly dxMetres: number;
    readonly cellMetres: number;
    readonly stepSeconds: number;
    readonly gravityY: number;
  },
  physics: GlassPhysics = GLASS_WATER,
): GlassLaw {
  const { dxMetres, cellMetres: cell, stepSeconds: dt, gravityY } = options;
  const height = unitLitres(dxMetres) / 1000 / cell ** 2;
  const units = (metres: number) => Math.max(1, Math.round(metres / height));
  const cflSpeed = Math.floor((cell / dt / 2) * MOMENTUM_PER_MPS);
  const physSpeed = Math.floor(physics.maxSpeedMPerSecond * MOMENTUM_PER_MPS);
  return {
    carry: Math.round((dt / (MOMENTUM_PER_MPS * cell)) * 2 ** 24),
    gAccel: glassGravityAccel(gravityY, dt),
    speedMax: Math.max(1, Math.min(cflSpeed, physSpeed)),
    drag: Math.max(1, Math.round((dt * 3 * physics.kinematicViscosity) / height ** 2)),
    settle: Math.max(1, Math.round(1 / (dt * physics.settlePerSecond))),
    pin: units(physics.pinMetres),
    film: units(physics.filmMetres),
    edge: units(physics.edgeMetres),
    ebb: Math.max(1, Math.round(physics.drainSeconds / dt)),
    deep: units(DEEP_METRES),
    patch: Math.max(1, Math.round(physics.grainMetres / cell)),
    grain: Math.round(1024 * physics.grainShare),
  };
}

/** Builds the four-face glass surface of a rectangular desk aquarium, or null when the scene has none. */
export function glassSurface(scene: SceneDoc4, desk: SpillSurface): GlassSurface | null {
  const glassIds = new Set(scene.world.glassColliderIds ?? []);
  if (glassIds.size !== 4) return null;
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  for (const { id, shape, transform } of scene.colliders) {
    if (!glassIds.has(id)) continue;
    if (shape.kind !== 'box' || transform.orientation.slice(0, 3).some((v) => v !== 0)) return null;
    count++;
    const p = transform.position;
    const h = shape.halfExtentMetres as readonly number[];
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p[a]! - h[a]!);
      hi[a] = Math.max(hi[a], p[a]! + h[a]!);
    }
  }
  if (count !== 4) return null;
  const yMin = scene.tank.bounds.min[1];
  const yMax = hi[1];
  const cell = desk.cellMetres;
  if (!(cell > 0) || !(yMax > yMin + cell)) return null;
  const nuZ = Math.max(1, Math.round((hi[2] - lo[2]) / cell));
  const nuX = Math.max(1, Math.round((hi[0] - lo[0]) / cell));
  const nv = Math.max(1, Math.ceil((yMax - yMin) / cell - 1e-6));
  const nuTotal = 2 * nuZ + 2 * nuX;
  const faceOffset = [0, nuZ, 2 * nuZ, 2 * nuZ + nuX] as const;
  const faceWidth = [nuZ, nuZ, nuX, nuX] as const;
  const footCells = new Int32Array(nuTotal).fill(-1);
  const [deskNu, deskNv] = desk.dims;
  const [ox, , oz] = desk.originMetres;

  for (let face = 0; face < 4; face++) {
    const nx = face === 0 ? -1 : face === 1 ? 1 : 0;
    const nz = face === 2 ? -1 : face === 3 ? 1 : 0;
    const width = faceWidth[face];
    for (let uLocal = 0; uLocal < width; uLocal++) {
      const col = faceOffset[face] + uLocal;
      const along = (uLocal + 0.5) * cell;
      const wx = face === 0 ? lo[0] - 0.5 * cell : face === 1 ? hi[0] + 0.5 * cell : lo[0] + along;
      const wz = face === 2 ? lo[2] - 0.5 * cell : face === 3 ? hi[2] + 0.5 * cell : lo[2] + along;
      let du = Math.floor((wx - ox) / cell);
      let dv = Math.floor((wz - oz) / cell);
      for (let step = 0; step < 3; step++) {
        if (du < 0 || dv < 0 || du >= deskNu || dv >= deskNv) break;
        const idx = dv * deskNu + du;
        if (!desk.blocked[idx]) {
          footCells[col] = idx;
          break;
        }
        du += nx;
        dv += nz;
      }
    }
  }

  return {
    outerLo: [lo[0], yMin, lo[2]],
    outerHi: [hi[0], yMax, hi[2]],
    cellMetres: cell,
    nuZ,
    nuX,
    nuTotal,
    nv,
    faceOffset,
    faceWidth,
    footCells,
  };
}

export function createGlassState(surface: GlassSurface): GlassState {
  const cells = surface.nuTotal * surface.nv;
  return {
    volume: new Uint32Array(cells),
    momentumU: new Int32Array(cells),
    momentumV: new Int32Array(cells),
    memory: new Uint32Array(cells),
  };
}

export function saveGlass(state: GlassState): Uint32Array {
  const out = new Uint32Array(state.volume.length * 4);
  for (let i = 0; i < state.volume.length; i++)
    out.set([state.volume[i], state.momentumU[i], state.momentumV[i], state.memory[i]], i * 4);
  return out;
}

export function restoreGlass(state: GlassState, saved: Uint32Array): void {
  if (saved.length !== state.volume.length * 4) throw new RangeError('Glass record of another size');
  for (let i = 0; i < state.volume.length; i++) {
    state.volume[i] = saved[i * 4];
    state.momentumU[i] = saved[i * 4 + 1];
    state.momentumV[i] = saved[i * 4 + 2];
    state.memory[i] = saved[i * 4 + 3];
  }
}

export const glassUnits = (state: GlassState): number => state.volume.reduce((sum, v) => sum + v, 0);

export function faceOfColumn(surface: GlassSurface, col: number): number {
  if (col < surface.faceOffset[1]) return 0;
  if (col < surface.faceOffset[2]) return 1;
  if (col < surface.faceOffset[3]) return 2;
  return 3;
}

export function glassCellOf(surface: GlassSurface, face: number, uLocal: number, v: number): number {
  const clampedU = Math.max(0, Math.min(surface.faceWidth[face] - 1, uLocal));
  const clampedV = Math.max(0, Math.min(surface.nv - 1, v));
  return clampedV * surface.nuTotal + surface.faceOffset[face] + clampedU;
}

/** Deposits whole units onto one outer glass cell (CPU reference helper: `pending -> films`). */
export function glassDeposit(
  surface: GlassSurface,
  state: GlassState,
  ledger: SpillLedger,
  arrival: {
    readonly face: number;
    readonly uLocal: number;
    readonly v: number;
    readonly units: number;
    readonly vuMps?: number;
    readonly vvMps?: number;
  },
): boolean {
  const { face, uLocal, v, units, vuMps = 0, vvMps = 0 } = arrival;
  if (face < 0 || face > 3 || !Number.isSafeInteger(units) || units <= 0) return false;
  const cell = glassCellOf(surface, face, uLocal, v);
  if (state.volume[cell] + units > CELL_MAX_UNITS) return false;
  if (!move(ledger, 'pending', 'films', units)) return false;
  state.volume[cell] += units;
  state.momentumU[cell] += Math.round(Math.max(-4, Math.min(4, vuMps)) * MOMENTUM_PER_MPS) * units;
  state.momentumV[cell] += Math.round(Math.max(-4, Math.min(4, vvMps)) * MOMENTUM_PER_MPS) * units;
  return true;
}

function spotOf(u: number, v: number): number {
  let h = (Math.imul(u, 374761393) + Math.imul(v, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h >>> 16) & 255) - 128;
}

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

/** Deterministic pinning variation per glass cell, in 1/1024 of `pin`. */
function grainOf(col: number, v: number, law: GlassLaw): number {
  const fine = spotsOf(col, v, law.patch);
  const wide = spotsOf(col + 64, v + 64, 2 * law.patch);
  return Math.trunc((fine * 4 * law.grain + wide * (law.grain >> 1)) / (512 * law.patch * law.patch));
}

function pinAt(col: number, v: number, law: GlassLaw): number {
  const share = Math.max(256, 1024 + grainOf(col, v, law));
  return Math.max(1, Math.floor((law.pin * share) / 1024));
}

/** Neighbour of glass cell `(col, v)` along `d`: 0 = -u, 1 = +u, 2 = -v (down), 3 = +v (up). */
function besideGlass(surface: GlassSurface, col: number, v: number, d: number): number {
  const face = faceOfColumn(surface, col);
  const start = surface.faceOffset[face];
  const end = start + surface.faceWidth[face];
  if (d === 0) return col > start ? v * surface.nuTotal + col - 1 : CLOSED;
  if (d === 1) return col + 1 < end ? v * surface.nuTotal + col + 1 : CLOSED;
  if (d === 2) {
    if (v > 0) return (v - 1) * surface.nuTotal + col;
    return surface.footCells[col] >= 0 ? FOOT : CLOSED;
  }
  return v + 1 < surface.nv ? (v + 1) * surface.nuTotal + col : CLOSED;
}

/** Exact unsigned integer multiply by `absG / 256` without overflowing u32 or violating mulDiv's `b <= d`. */
function gravityGain(excess: number, absG: number): number {
  const whole = absG >>> 8;
  const rem = absG & 255;
  return excess * whole + mulDiv(excess, rem, 256)[0];
}

function clampAxisMomentum(p: number, held: number, speedMax: number): number {
  const limit = held * speedMax;
  if (p > limit) return limit;
  if (p < -limit) return -limit;
  return p;
}

/**
 * One conservative step of water on the four outer glass faces, including foot transfer into the desk.
 * Reads `from`, updates `from`'s momenta in place, writes `to`, credits `deskState` and moves `films -> table`
 * in `ledger`. Returns the exact units transferred from glass to desk in this step.
 */
export function glassStep(
  surface: GlassSurface,
  from: GlassState,
  to: GlassState,
  deskState: SurfaceState,
  law: GlassLaw,
  ledger: SpillLedger,
): number {
  const { nuTotal, nv } = surface;
  const cells = nuTotal * nv;
  if (from === to) throw new RangeError('Invalid glass buffers');
  const gSign = law.gAccel < 0 ? -1 : law.gAccel > 0 ? 1 : 0;
  const absG = Math.abs(law.gAccel);
  const downDir = gSign < 0 ? 2 : gSign > 0 ? 3 : -1;

  // 1. pushGlass: tangential gravity (minus pinning) + viscous and contact-line drag.
  for (let i = 0; i < cells; i++) {
    const held = from.volume[i];
    if (!held) {
      from.momentumU[i] = 0;
      from.momentumV[i] = 0;
      continue;
    }
    const col = i % nuTotal;
    const v = Math.floor(i / nuTotal);
    const depth = Math.min(held, 32768);
    const square = depth * depth;
    const denom = square + Math.floor(square / law.settle) + law.drag;
    const pinEff = pinAt(col, v, law);
    const downBeside = downDir >= 0 ? besideGlass(surface, col, v, downDir) : CLOSED;
    const downWet = downBeside === FOOT || (downBeside >= 0 && from.volume[downBeside] > 0);

    // Horizontal momentum decays cleanly and stops at face edges.
    let pu = from.momentumU[i];
    const left = besideGlass(surface, col, v, 0);
    const right = besideGlass(surface, col, v, 1);
    if ((pu < 0 && left === CLOSED) || (pu > 0 && right === CLOSED)) pu = 0;
    const keptU = mulDiv(Math.abs(pu), square, denom)[0];
    pu = clampAxisMomentum(pu < 0 ? -keptU : keptU, held, law.speedMax);

    // Vertical momentum: gravity accelerates excess over pinning; a wet downstream cell drops the pinning barrier.
    let pv = from.momentumV[i];
    if (gSign !== 0) {
      const excess = downWet ? held : held > pinEff ? held - pinEff : 0;
      if (excess > 0) {
        const dv = gravityGain(excess, absG);
        pv += gSign < 0 ? -dv : dv;
      }
    }
    const backV = besideGlass(surface, col, v, 2);
    const onV = besideGlass(surface, col, v, 3);
    if ((pv < 0 && backV === CLOSED) || (pv > 0 && onV === CLOSED)) pv = 0;
    const keptV = mulDiv(Math.abs(pv), square, denom)[0];
    pv = clampAxisMomentum(pv < 0 ? -keptV : keptV, held, law.speedMax);

    from.momentumU[i] = pu;
    from.momentumV[i] = pv;
  }

  // 2. askGlassFluxes: vertical slide/drain and narrow horizontal spreading.
  const fluxes = new Uint32Array(cells * 4);
  for (let i = 0; i < cells; i++) {
    const held = from.volume[i];
    if (!held) continue;
    const col = i % nuTotal;
    const v = Math.floor(i / nuTotal);
    const pinEff = pinAt(col, v, law);
    const asked = [0, 0, 0, 0];

    for (let d = 0; d < 4; d++) {
      const beside = besideGlass(surface, col, v, d);
      if (beside === CLOSED) continue;
      const isFoot = beside === FOOT;
      const there = isFoot ? 0 : from.volume[beside];
      const isDown = d === downDir;

      if (d < 2) {
        // Horizontal spread: only into already-wet side neighbours, or when thicker than `edge` (keeps drops compact).
        if (there === 0 && held < law.edge) continue;
        const sum = from.momentumU[i] + from.momentumU[beside];
        const carried = mulDiv(Math.abs(sum), law.carry, 2 ** 25)[0];
        const apart = Math.abs(held - there);
        const [whole, part] = mulDiv(apart, Math.min(held + there, 2 * law.deep), 32 * law.deep);
        const levelled = whole + (part && apart >= LEVEL_ENOUGH ? 1 : 0);
        const leaving =
          (sum > 0 === !!(d & 1) ? carried : -carried) + (held > there ? levelled : -levelled);
        if (leaving > 0) asked[d] = Math.min(leaving, held);
      } else {
        // Vertical direction:
        if (isDown) {
          // Moving in gravity direction: pinned if isolated on dry glass and <= pinEff.
          if (!isFoot && there === 0 && held <= pinEff) continue;
          const sum = from.momentumV[i] + (isFoot ? from.momentumV[i] : from.momentumV[beside]);
          const carried = mulDiv(Math.abs(sum), law.carry, 2 ** 25)[0];
          const along = (sum > 0) === (d === 3) ? carried : 0;
          // Tail drainage into a wet downstream cell or the desk foot keeps drops intact instead of smearing.
          const tailDrain =
            isFoot || there > 0
              ? held <= law.film
                ? held
                : Math.floor(held / law.ebb) + 1
              : 0;
          asked[d] = Math.min(held, Math.max(along, tailDrain));
        } else {
          // Against gravity: only upward momentum (e.g. splash impact before gravity reverses it).
          if (there === 0 && held < law.edge) continue;
          const sum = from.momentumV[i] + (isFoot ? 0 : from.momentumV[beside]);
          if ((sum > 0) === (d === 3)) {
            const carried = mulDiv(Math.abs(sum), law.carry, 2 ** 25)[0];
            asked[d] = Math.min(held, carried);
          }
        }
      }
    }
    const totalOut = asked[0] + asked[1] + asked[2] + asked[3];
    const clamped = totalOut > held ? distribute(held, asked)! : asked;
    fluxes.set(clamped, i * 4);
  }

  // 3. roomGlassFluxes: clamp incoming internal fluxes to receiver's available room.
  const taken = new Uint32Array(fluxes);
  for (let j = 0; j < cells; j++) {
    const col = j % nuTotal;
    const v = Math.floor(j / nuTotal);
    const gates = [0, 1, 2, 3].map((d) => {
      const i = besideGlass(surface, col, v, d);
      return i >= 0 ? i * 4 + (d ^ 1) : -1;
    });
    const incoming = gates.map((g) => (g < 0 ? 0 : fluxes[g]));
    const room = CELL_MAX_UNITS - from.volume[j];
    if (incoming[0] + incoming[1] + incoming[2] + incoming[3] <= room) continue;
    const shares = distribute(room, incoming)!;
    gates.forEach((gate, d) => {
      if (gate >= 0) taken[gate] = shares[d];
    });
  }

  // 4. moveGlass: internal transport across the glass.
  const split = (momentum: Int32Array) => {
    const out = new Int32Array(cells * 5);
    for (let i = 0; i < cells; i++) {
      if (!momentum[i]) continue;
      const leaving = [taken[i * 4], taken[i * 4 + 1], taken[i * 4 + 2], taken[i * 4 + 3]];
      const stays = from.volume[i] - leaving[0] - leaving[1] - leaving[2] - leaving[3];
      out.set(splitMomentum(momentum[i], [...leaving, stays], from.volume[i]), i * 5);
    }
    return out;
  };
  const alongU = split(from.momentumU);
  const alongV = split(from.momentumV);

  for (let i = 0; i < cells; i++) {
    const col = i % nuTotal;
    const v = Math.floor(i / nuTotal);
    const leaving = taken[i * 4] + taken[i * 4 + 1] + taken[i * 4 + 2] + taken[i * 4 + 3];
    let volume = from.volume[i] - leaving;
    let mu = alongU[i * 5 + 4];
    let mv = alongV[i * 5 + 4];
    for (let d = 0; d < 4; d++) {
      const beside = besideGlass(surface, col, v, d);
      if (beside < 0) continue;
      const gate = d ^ 1;
      const come = taken[beside * 4 + gate];
      if (!come) continue;
      volume += come;
      mu += alongU[beside * 5 + gate];
      mv += alongV[beside * 5 + gate];
    }
    to.volume[i] = volume;
    to.momentumU[i] = mu;
    to.momentumV[i] = mv;
    to.memory[i] = from.memory[i];
  }

  // 5. footToDesk: debit glass = credit desk in the same step; refused units stay on the glass cell.
  let transferredToDesk = 0;
  for (let col = 0; col < nuTotal; col++) {
    const want = taken[col * 4 + 2]; // v = 0, d = 2 (-v)
    if (!want) continue;
    const footCell = surface.footCells[col];
    if (footCell < 0) {
      to.volume[col] += want;
      continue;
    }
    const room = CELL_MAX_UNITS - deskState.volume[footCell];
    const accepted = Math.min(want, room);
    if (accepted > 0) {
      deskState.volume[footCell] += accepted;
      const face = faceOfColumn(surface, col);
      const nx = face === 0 ? -1 : face === 1 ? 1 : 0;
      const nz = face === 2 ? -1 : face === 3 ? 1 : 0;
      deskState.momentumU[footCell] += nx * accepted * GLASS_FOOT_PUSH;
      deskState.momentumV[footCell] += nz * accepted * GLASS_FOOT_PUSH;
      transferredToDesk += accepted;
    }
    if (accepted < want) to.volume[col] += want - accepted;
  }

  if (transferredToDesk > 0 && !move(ledger, 'films', 'table', transferredToDesk)) {
    throw new RangeError('More water left the glass than it held');
  }
  return transferredToDesk;
}
