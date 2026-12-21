import { refusal, success, type Result, type Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import type { ImpactCandidate, ImpactId } from './types';

// Lot 2: the first surface a particle really reaches during a substep. Reading where the water stands (« within two
// cells of the floor ») cannot tell a drop that lands from one that bounces back up, nor one blocked by a pane from one
// on the table behind it. This is the reference on the CPU; apic/spillObserver.wgsl does the same on the GPU, and
// scripts/spill-check.mjs compares them on the live solver. Everything here is in grid cells, as in the solver; only a
// decoded candidate is in metres.

/** Particles rest this far from a solid (clampInside, fixedContact). */
export const CONTACT_SKIN = 0.001;
/** Hits closer than this share of the path are simultaneous: the order of the tests below settles them. */
export const SIMULTANEOUS = 1e-4;
export const MAX_SPILL_BOXES = 8;
export const SPILL_GEOMETRY_BYTES = 16 * (8 + 2 * MAX_SPILL_BOXES);

export interface SpillBox {
  readonly id: string;
  readonly kind: 'glass' | 'rim';
  readonly lo: Vec3;
  readonly hi: Vec3;
}
/** A glass container on a tray, upright, in grid cells. */
export interface SpillGeometry {
  /** Walls of the simulated domain. */
  readonly domainLo: Vec3;
  readonly domainHi: Vec3;
  /** The container: outer faces, floor to rim. */
  readonly outerLo: Vec3;
  readonly outerHi: Vec3;
  /** Free floor of the tray, between its rims (x, z), and the top of the rims. */
  readonly trayLo: readonly [number, number];
  readonly trayHi: readonly [number, number];
  readonly trayTop: number;
  /** A drop that crosses these planes outwards above the rims leaves the tray: half a cell before the domain's walls. */
  readonly exitLo: readonly [number, number];
  readonly exitHi: readonly [number, number];
  readonly boxes: readonly SpillBox[];
}

export function spillGeometry(
  scene: SceneDoc4,
  grid: { readonly originMetres: Vec3; readonly dxMetres: number },
): Result<SpillGeometry> {
  const { originMetres: origin, dxMetres: dx } = grid;
  const cells = (metres: readonly number[]) => metres.map((v, a) => (v - origin[a]) / dx) as unknown as Vec3;
  const glass = new Set(scene.world.glassColliderIds ?? []);
  const boxes: SpillBox[] = [];
  for (const { id, shape, transform } of scene.colliders) {
    const { position: p, orientation: q } = transform;
    if (shape.kind !== 'box' || q.slice(0, 3).some((value) => value !== 0))
      return refusal('unsupported', `Spilled water only goes around upright boxes (${id})`);
    const h = shape.halfExtentMetres as readonly number[];
    boxes.push({
      id,
      kind: glass.has(id) ? 'glass' : 'rim',
      lo: cells(p.map((v, a) => v! - h[a])),
      hi: cells(p.map((v, a) => v! + h[a])),
    });
  }
  const panes = boxes.filter((box) => box.kind === 'glass'),
    rims = boxes.filter((box) => box.kind === 'rim');
  if (!panes.length || boxes.length > MAX_SPILL_BOXES)
    return refusal('unsupported', `Spilled water needs a glass container, ${MAX_SPILL_BOXES} boxes at most`);
  const domainLo = cells(scene.tank.bounds.min),
    domainHi = cells(scene.tank.bounds.max);
  const most = (of: 'lo' | 'hi', a: number, pick: (...v: number[]) => number) =>
    pick(...panes.map((box) => box[of][a]));
  const outerLo = [0, 1, 2].map((a) => most('lo', a, Math.min)) as unknown as Vec3,
    outerHi = [0, 1, 2].map((a) => most('hi', a, Math.max)) as unknown as Vec3;
  // A rim runs along the side of the domain it touches; the free floor starts at its inner face.
  const trayLo = [domainLo[0], domainLo[2]] as [number, number],
    trayHi = [domainHi[0], domainHi[2]] as [number, number];
  for (const { id, lo, hi } of rims) {
    const sides = [0, 2].flatMap((a) => [
      { a, low: true, reach: hi[a] - domainLo[a], touches: lo[a] <= domainLo[a] + 0.1 },
      { a, low: false, reach: domainHi[a] - lo[a], touches: hi[a] >= domainHi[a] - 0.1 },
    ]);
    const side = sides.filter((s) => s.touches).sort((s, t) => s.reach - t.reach)[0];
    if (!side) return refusal('unsupported', `A box stands in the middle of the tray (${id})`);
    const k = side.a / 2;
    if (side.low) trayLo[k] = Math.max(trayLo[k], hi[side.a]);
    else trayHi[k] = Math.min(trayHi[k], lo[side.a]);
  }
  return success({
    domainLo,
    domainHi,
    outerLo,
    outerHi,
    trayLo,
    trayHi,
    trayTop: Math.max(domainLo[1], ...rims.map((box) => box.hi[1])),
    exitLo: [domainLo[0] + 0.5, domainLo[2] + 0.5],
    exitHi: [domainHi[0] - 0.5, domainHi[2] - 0.5],
    boxes,
  });
}

/** The uniform of spillObserver.wgsl: eight vec4, then two per box (w of the second: 1 for glass, 2 for a rim). */
export function encodeSpillGeometry(
  g: SpillGeometry,
  grid: { readonly originMetres: Vec3; readonly dxMetres: number },
): Float32Array {
  const data = new Float32Array(SPILL_GEOMETRY_BYTES / 4);
  data.set([...grid.originMetres, grid.dxMetres], 0);
  data.set([...g.domainLo, g.trayTop], 4);
  data.set([...g.domainHi, g.boxes.length], 8);
  data.set(g.outerLo, 12);
  data.set(g.outerHi, 16);
  data.set([...g.trayLo, ...g.trayHi], 20);
  data.set([...g.exitLo, ...g.exitHi], 24);
  g.boxes.forEach((box, i) => {
    data.set(box.lo, 32 + 8 * i);
    data.set([...box.hi, box.kind === 'glass' ? 1 : 2], 36 + 8 * i);
  });
  return data;
}

/** The container's whole footprint, walls included. */
export const overContainer = (g: SpillGeometry, x: number, z: number): boolean =>
  x >= g.outerLo[0] && x <= g.outerHi[0] && z >= g.outerLo[2] && z <= g.outerHi[2];
export const onFreeFloor = (g: SpillGeometry, x: number, z: number): boolean =>
  x >= g.trayLo[0] && x <= g.trayHi[0] && z >= g.trayLo[1] && z <= g.trayHi[1] && !overContainer(g, x, z);

export const HIT_KINDS = ['none', 'table', 'pane', 'rim', 'exit', 'limit', 'rejected'] as const;
export type HitKind = (typeof HIT_KINDS)[number];
export const HIT_FACES = ['side', 'top', 'inner'] as const;
export interface Hit {
  readonly kind: HitKind;
  /** Box index for a pane or a rim; for an exit or a limit, the side: 0 −x, 1 +x, 2 −z, 3 +z, 4 the top. */
  readonly surface: number;
  readonly face: (typeof HIT_FACES)[number];
  /** The particle was already in contact: it rests, it does not land. */
  readonly resting: boolean;
  readonly fraction: number;
}
const NONE: Hit = { kind: 'none', surface: 0, face: 'side', resting: false, fraction: 1 };

/** Where the path enters a box grown by the skin, as the solver's fixedContact finds it; null when it does not. */
function enterBox(box: SpillBox, a: Vec3, b: Vec3): { t: number; axis: number; sign: number } | null {
  let enter = 0,
    leave = 1,
    axis = -1,
    sign = 0;
  for (let k = 0; k < 3; k++) {
    const lo = box.lo[k] - CONTACT_SKIN,
      hi = box.hi[k] + CONTACT_SKIN,
      d = b[k] - a[k];
    if (Math.abs(d) < 1e-10) {
      if (a[k] < lo || a[k] > hi) return null;
      continue;
    }
    const t0 = (lo - a[k]) / d,
      t1 = (hi - a[k]) / d;
    if (Math.min(t0, t1) >= enter) {
      enter = Math.min(t0, t1);
      axis = k;
      sign = d > 0 ? -1 : 1;
    }
    leave = Math.min(leave, Math.max(t0, t1));
  }
  if (enter > leave || leave < 0) return null;
  if (axis >= 0) return { t: enter, axis, sign };
  // Already in the skin: held by the nearest face if it pushes into it.
  let gap = -Infinity;
  for (let k = 0; k < 3; k++) {
    const centre = (box.lo[k] + box.hi[k]) / 2,
      out = Math.abs(a[k] - centre) - (box.hi[k] - box.lo[k]) / 2 - CONTACT_SKIN;
    if (out > gap) {
      gap = out;
      axis = k;
      sign = a[k] >= centre ? 1 : -1;
    }
  }
  return (b[axis] - a[axis]) * sign < 0 ? { t: 0, axis, sign } : null;
}

/**
 * The first surface met on the way from `a` to `b`, the straight path of a substep before any contact. Tested in the
 * order that settles simultaneous hits: the table, the boxes in scene order, the exits, the domain's own limits. A
 * surface behind another can never win: its share of the path is longer.
 */
export function firstHit(g: SpillGeometry, a: Vec3, b: Vec3): Hit {
  if (![...a, ...b].every(Number.isFinite)) return { ...NONE, kind: 'rejected', fraction: 0 };
  let best = NONE;
  const offer = (hit: Hit) => {
    if (best.kind === 'none' ? hit.fraction <= 1 : hit.fraction < best.fraction - SIMULTANEOUS) best = hit;
  };
  const at = (k: number, t: number) => a[k] + (b[k] - a[k]) * t;
  const floor = g.domainLo[1] + CONTACT_SKIN;
  if (b[1] <= floor && b[1] <= a[1]) {
    const resting = a[1] <= floor + CONTACT_SKIN,
      t = resting ? 0 : (a[1] - floor) / (a[1] - b[1]);
    if (onFreeFloor(g, at(0, t), at(2, t)))
      offer({ kind: 'table', surface: 0, face: 'top', resting, fraction: t });
  }
  g.boxes.forEach((box, i) => {
    const met = enterBox(box, a, b);
    if (!met) return;
    let face: Hit['face'] = 'side';
    if (met.axis === 1) face = 'top';
    else if (box.kind === 'glass') {
      const outer =
        met.sign > 0
          ? box.hi[met.axis] >= g.outerHi[met.axis] - 0.01
          : box.lo[met.axis] <= g.outerLo[met.axis] + 0.01;
      if (!outer) face = 'inner';
    }
    const resting = met.t * Math.abs(b[met.axis] - a[met.axis]) <= CONTACT_SKIN; // as for the table
    offer({ kind: box.kind === 'glass' ? 'pane' : 'rim', surface: i, face, resting, fraction: met.t });
  });
  for (let side = 0; side < 4; side++) {
    const axis = side < 2 ? 0 : 2,
      out = side % 2 ? 1 : -1,
      plane = (out > 0 ? g.exitHi : g.exitLo)[axis / 2],
      d = b[axis] - a[axis];
    if ((a[axis] - plane) * out > 0 || (b[axis] - plane) * out <= 0) continue;
    const t = (plane - a[axis]) / d;
    if (at(1, t) > g.trayTop + CONTACT_SKIN)
      offer({ kind: 'exit', surface: side, face: 'side', resting: false, fraction: t });
  }
  for (let side = 0; side < 5; side++) {
    const axis = side === 4 ? 1 : side < 2 ? 0 : 2,
      out = side === 4 || side % 2 ? 1 : -1,
      plane = out > 0 ? g.domainHi[axis] - CONTACT_SKIN : g.domainLo[axis] + CONTACT_SKIN,
      d = b[axis] - a[axis];
    if ((b[axis] - plane) * out <= 0 || d * out <= 0) continue;
    const t = Math.min(1, Math.max(0, (plane - a[axis]) / d));
    offer({ kind: 'limit', surface: side, face: side === 4 ? 'top' : 'side', resting: t === 0, fraction: t });
  }
  // On the floor outside the container, yet on no surface known here: kept out of the count, and counted as such.
  if (best.kind === 'none' && b[1] <= floor && b[1] <= a[1] && !overContainer(g, b[0], b[2]))
    return { ...NONE, kind: 'rejected', fraction: 1 };
  return best;
}

/** Words of one particle's record: what it meets in the last substep, then where it first touched the table. */
export const RECORD_WORDS = 16;
export const packHit = (hit: Hit): number =>
  HIT_KINDS.indexOf(hit.kind) |
  (hit.surface << 4) |
  (HIT_FACES.indexOf(hit.face) << 12) |
  (Number(hit.resting) << 16);
export const unpackHit = (code: number, fraction: number): Hit => ({
  kind: HIT_KINDS[code & 15],
  surface: (code >>> 4) & 255,
  face: HIT_FACES[(code >>> 12) & 3],
  resting: ((code >>> 16) & 1) === 1,
  fraction,
});

export function candidateOf(
  id: ImpactId,
  hit: Hit,
  g: SpillGeometry,
  pointMetres: Vec3,
  velocityMPerSecond: Vec3,
): ImpactCandidate | null {
  if (hit.kind === 'none' || hit.kind === 'rejected') return null;
  const surfaceId =
    hit.kind === 'table'
      ? 'table'
      : hit.kind === 'pane' || hit.kind === 'rim'
        ? g.boxes[hit.surface].id
        : null;
  return { ...id, fraction: hit.fraction, contact: hit.kind, surfaceId, pointMetres, velocityMPerSecond };
}

/** Running totals since the start or the last rewind, in the order of the GPU counters. One count per particle and
 * substep; `landed` and `left` count each particle once for good. */
export const SPILL_COUNTERS = [
  'tableHit', // falls on the free floor
  'tableRest', // lies on it
  'glassHit', // a pane from outside, or its top
  'glassInner',
  'rimHit',
  'trayExit', // flies out over the tray's rim
  'sideClamp', // stopped by a wall of the domain, above the tray
  'topClamp',
  'nearSide', // within a cell and a half of such a wall: a neighbour, not a hit
  'underRim', // crosses the container's sides below its rim
  'throughWall', // and stays below it: a leak
  'rejected',
  'landed', // particles that have touched the table
  'left', // particles that have crossed an exit before landing
] as const;
export type SpillCounts = Record<(typeof SPILL_COUNTERS)[number], number>;
