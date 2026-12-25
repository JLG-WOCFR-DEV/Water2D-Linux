// K3 (roadmap-cuve-lumineuse-2026-12.md): the held gestures. « Pousser » stays the impulse it was; the three others are a
// force that lasts as long as the pointer is down: water spurting up, a whirl about the vertical, water drawn to the
// finger. Each brings the water towards a wanted velocity rather than adding to it, so that holding one never runs
// away and the speed given to the water is bounded by the constants below. State counted in solver ticks and journaled:
// a rewind replays the same water whatever the frame rate.
import { refusal, success, type Result, type Vec3 } from '../../contracts/common';
import { HELD_SHAPES, type HeldShape } from '../api';
import type { ApicLayout } from './layout';

export interface BrushSpec {
  readonly shape: HeldShape;
  readonly centerMetres: Vec3;
  /** Unit vector out of the water: the whirl turns about it, the spout rises along it. */
  readonly axis: Vec3;
  readonly radiusMetres: number;
  /** Half length along the axis (a whirl is a column). */
  readonly reachMetres: number;
  /** K5: share of the speeds of BRUSH_FORCE, 1 when absent: less in a small vessel. */
  readonly strength?: number;
}

/** Speed wanted at the strongest place (m/s) and time to come near it (s), set by eye in the resting tank. */
export const BRUSH_FORCE: Readonly<Record<HeldShape, { readonly speed: number; readonly seconds: number }>> =
  {
    spout: { speed: 2.6, seconds: 0.02 },
    swirl: { speed: 1, seconds: 0.06 },
    attract: { speed: 1.1, seconds: 0.03 },
  };
/** Radius of a whirl's solid core, as a share of the brush. */
const WHIRL_CORE = 0.35;
/** A tap still makes a whole gesture. */
export const BRUSH_MIN_SECONDS = 0.1;
export const BRUSH_BYTES = 48;

export function checkBrush(spec: BrushSpec): Result<BrushSpec> {
  const { centerMetres, axis, radiusMetres, reachMetres, strength = 1 } = spec;
  if (!HELD_SHAPES.includes(spec.shape)) return refusal('invalid-input', 'Unknown brush shape');
  if (![...centerMetres, ...axis, radiusMetres, reachMetres, strength].every(Number.isFinite))
    return refusal('invalid-input', 'Brush must be finite');
  if (radiusMetres <= 0 || reachMetres <= 0 || Math.abs(Math.hypot(...axis) - 1) > 1e-3)
    return refusal('invalid-input', 'Brush needs positive sizes and a unit axis');
  return success(spec);
}

/**
 * Where a held gesture acts, from the point of the surface under the pointer: a spout is pushed from under the surface, a
 * whirl turns the whole depth of water, and the water is drawn to a point a little above it.
 */
export function heldBrush(
  shape: HeldShape,
  radiusMetres: number,
  at: {
    readonly surface: Vec3;
    readonly centre: Vec3 | null;
    readonly depth: number;
    readonly strength?: number;
  },
): BrushSpec {
  const { surface, centre, depth, strength } = at;
  // Around a floating ball of water, out of the water is away from its middle.
  const out = centre ? surface.map((v, a) => v - centre[a]) : [0, 1, 0],
    length = Math.hypot(...out);
  const axis = (length > 1e-6 ? out.map((v) => v / length) : [0, 1, 0]) as unknown as Vec3;
  const below =
    shape === 'spout'
      ? Math.min(0.6 * radiusMetres, 0.6 * depth)
      : shape === 'swirl'
        ? depth / 2
        : -0.4 * radiusMetres;
  return {
    ...(strength === undefined ? {} : { strength }),
    shape,
    axis,
    radiusMetres,
    reachMetres: shape === 'swirl' ? Math.max(radiusMetres, 0.8 * depth) : radiusMetres,
    centerMetres: surface.map((v, a) => v - below * axis[a]) as unknown as Vec3,
  };
}

/** The shader's uniform (`Brush` in apic3d.wgsl). */
export function encodeBrush(
  spec: BrushSpec,
  layout: Pick<ApicLayout, 'originMetres' | 'dxMetres'>,
  quantumSeconds: number,
): Float32Array<ArrayBuffer> {
  const dx = layout.dxMetres,
    force = BRUSH_FORCE[spec.shape];
  return new Float32Array([
    ...spec.centerMetres.map((v, a) => (v - layout.originMetres[a]) / dx),
    spec.radiusMetres / dx,
    ...spec.axis,
    ((spec.strength ?? 1) * force.speed) / dx,
    HELD_SHAPES.indexOf(spec.shape),
    1 - Math.exp(-quantumSeconds / force.seconds),
    spec.radiusMetres / spec.reachMetres,
    WHIRL_CORE,
  ]);
}

export interface BrushState {
  readonly spec: BrushSpec;
  readonly sinceTick: number;
  /** First tick without the brush once let go; null while held. */
  readonly untilTick: number | null;
}

export class BrushClock {
  private state: BrushState | null = null;
  constructor(readonly quantumSeconds: number) {}
  /** Still held by the pointer (a brush let go may act a few ticks more). */
  get held(): boolean {
    return this.state !== null && this.state.untilTick === null;
  }
  active(tick: number): boolean {
    const state = this.state;
    return state !== null && (state.untilTick === null || tick < state.untilTick);
  }
  set(spec: BrushSpec | null, tick: number): void {
    const state = this.state;
    if (spec) {
      const goesOn = state && state.untilTick === null && state.spec.shape === spec.shape;
      this.state = {
        spec: structuredClone(spec),
        sinceTick: goesOn ? state.sinceTick : tick,
        untilTick: null,
      };
    } else if (state && state.untilTick === null) {
      const least = Math.max(1, Math.round(BRUSH_MIN_SECONDS / this.quantumSeconds));
      this.state = { ...state, untilTick: Math.max(tick, state.sinceTick + least) };
    }
  }
  /** Forgets a brush that has done its time. */
  settle(tick: number): void {
    if (!this.active(tick)) this.state = null;
  }
  /** The gesture acting on this quantum, or null. */
  spec(tick: number): BrushSpec | null {
    return this.active(tick) ? this.state!.spec : null;
  }
  save(): BrushState | null {
    return structuredClone(this.state);
  }
  restore(state: BrushState | null): void {
    this.state = structuredClone(state);
  }
}
