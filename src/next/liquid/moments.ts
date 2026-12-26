// Lot 7 (ROADMAP.md, 25 December): the instants worth going back to, marked on the time bar: an object let go, one that
// strikes the water, water that starts going over the rim. Read from what the runtime already reads back a few times a
// second; the instant itself is worked out between two readings. Presentation only: nothing here acts on the water.
import type { SceneDoc4 } from '../scene-v2/types';
import type { HeightSnapshot } from './capture';

export type MomentKind = 'release' | 'impact' | 'overflow';
export interface Moment {
  readonly kind: MomentKind;
  /** Simulated time (s). */
  readonly seconds: number;
}

/** Two of a kind closer than this are one: three balls dropped together, or a moment read again after a rewind. */
const SAME_SECONDS = 0.3;
const MOST = 64;

export class MomentLog {
  private items: Moment[] = [];
  add(kind: MomentKind, seconds: number): boolean {
    if (this.items.some((item) => item.kind === kind && Math.abs(item.seconds - seconds) < SAME_SECONDS))
      return false;
    this.items = [...this.items, { kind, seconds }].sort((a, b) => a.seconds - b.seconds).slice(-MOST);
    return true;
  }
  /** What followed this instant no longer happened. */
  branch(seconds: number): void {
    this.items = this.items.filter((item) => item.seconds < seconds - 1e-9);
  }
  between(from: number, to: number): readonly Moment[] {
    return this.items.filter((item) => item.seconds >= from - 1e-9 && item.seconds <= to + 1e-9);
  }
}

interface Falling {
  readonly slot: number;
  readonly centerMetres: readonly [number, number, number];
  readonly velocityMPerSecond: readonly [number, number, number];
  readonly radiusMetres: number;
  readonly massKg?: number;
  readonly held: boolean;
}
export interface ImpactStrike {
  readonly seconds: number;
  readonly speedMPerSecond: number;
  readonly energyJoules: number;
  readonly positionMetres: readonly [number, number, number];
}
/** Slower, an object is laid on the water rather than dropped in it. */
const STRIKE_SPEED = 0.25;

/** The objects whose lowest point went under the water since the last reading. */
export class ImpactWatch {
  private seconds = 0;
  private before = new Map<number, { bottom: number; rise: number }>();
  seeStrikes(bodies: readonly Falling[], level: number, gravityY: number, seconds: number): ImpactStrike[] {
    const struck: ImpactStrike[] = [],
      span = seconds - this.seconds,
      next = new Map<number, { bottom: number; rise: number }>();
    for (const body of bodies) {
      const bottom = body.centerMetres[1] - body.radiusMetres,
        from = this.before.get(body.slot);
      if (body.held) continue;
      next.set(body.slot, { bottom, rise: body.velocityMPerSecond[1] });
      if (!from || span <= 0 || from.bottom <= level || bottom > level) continue;
      // In the air until then: height + rise t + g t² / 2 = level.
      const height = from.bottom - level,
        root = Math.sqrt(Math.max(0, from.rise ** 2 - 2 * gravityY * height)),
        after = gravityY < 0 ? (from.rise + root) / -gravityY : (span * height) / (from.bottom - bottom);
      const speed = Math.max(root, (from.bottom - bottom) / span);
      if (speed < STRIKE_SPEED) continue;
      const mass = body.massKg ?? (4 / 3) * Math.PI * body.radiusMetres ** 3 * 1000;
      struck.push({
        seconds: this.seconds + Math.min(span, after),
        speedMPerSecond: speed,
        energyJoules: 0.5 * mass * speed * speed,
        positionMetres: [body.centerMetres[0], level, body.centerMetres[2]],
      });
    }
    this.before = next;
    this.seconds = seconds;
    return struck;
  }
  see(bodies: readonly Falling[], level: number, gravityY: number, seconds: number): number[] {
    return this.seeStrikes(bodies, level, gravityY, seconds).map((strike) => strike.seconds);
  }
  reset(): void {
    this.before.clear();
  }
}

/** Seen from above, the glass that stands in a scene of its own (`world.glassColliderIds`): [x0, z0, x1, z1]. */
export type GlassRing = readonly [number, number, number, number];
export function glassRing(scene: Pick<SceneDoc4, 'world' | 'colliders'>): GlassRing | null {
  const ids = scene.world?.glassColliderIds;
  if (!ids?.length) return null;
  const ring: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { id, shape, transform } of scene.colliders) {
    if (!ids.includes(id) || shape.kind !== 'box') continue;
    const [x, , z] = transform.position,
      [hx, , hz] = shape.halfExtentMetres;
    ring[0] = Math.min(ring[0], x - hx);
    ring[1] = Math.min(ring[1], z - hz);
    ring[2] = Math.max(ring[2], x + hx);
    ring[3] = Math.max(ring[3], z + hz);
  }
  return ring[0] < ring[2] ? ring : null;
}
/** The heights of the columns of water inside the glass, or outside it; the empty columns are left out. */
export function columnHeights(surface: HeightSnapshot, ring: GlassRing | null, inside: boolean): number[] {
  const [nx] = surface.dims,
    out: number[] = [];
  surface.heights.forEach((height, i) => {
    if (!(height > 0)) return;
    const x = surface.originMetres[0] + ((i % nx) + 0.5) * surface.dxMetres,
      z = surface.originMetres[2] + (Math.floor(i / nx) + 0.5) * surface.dxMetres;
    const within = !ring || (x > ring[0] && x < ring[2] && z > ring[1] && z < ring[3]);
    if (within === inside) out.push(height);
  });
  return out;
}
/** Water still falling along the glass is drawn as a whole column: it counts for a layer of the tray. */
const LAYER_METRES = 0.02;
/** Water seen outside the glass (L), the most there has been: a puddle that spreads does not overflow again. */
export class OutsideWatch {
  private most = 0;
  see(surface: HeightSnapshot, ring: GlassRing): number {
    const depth = columnHeights(surface, ring, false).reduce(
      (sum, height) => sum + Math.min(LAYER_METRES, height),
      0,
    );
    this.most = Math.max(this.most, 1000 * depth * surface.dxMetres ** 2);
    return this.most;
  }
  reset(): void {
    this.most = 0;
  }
}

/** A few drops thrown over the rim are not an overflow. */
const SPILL_LITRES = 0.003;
/** Water that has stopped going over for this long: the next to go is another overflow. */
const DRY_SECONDS = 1.5;

export class OverflowWatch {
  private total: number | null = null;
  private seconds = 0;
  private spell: { from: number; litres: number; last: number; told: boolean } | null = null;
  /** When the water started going over, once, as soon as there is enough of it. */
  see(total: number, seconds: number): number | null {
    const before = this.total,
      since = this.seconds;
    this.total = total;
    this.seconds = seconds;
    if (before === null) return null;
    if (this.spell && seconds - this.spell.last > DRY_SECONDS) this.spell = null;
    if (total <= before) return null;
    this.spell ??= { from: (since + seconds) / 2, litres: 0, last: seconds, told: false };
    this.spell.litres += total - before;
    this.spell.last = seconds;
    if (this.spell.told || this.spell.litres < SPILL_LITRES) return null;
    this.spell.told = true;
    return this.spell.from;
  }
  reset(): void {
    this.total = null;
    this.spell = null;
  }
}
