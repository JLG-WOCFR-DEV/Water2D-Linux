import type { Aabb } from '../contracts/common';
import type { RippleDrop } from '../render/core/ripples';
import type { SceneDoc4 } from '../scene-v2/types';
import type { LiquidEvent } from './api';
import type { GlassRing } from './moments';

/**
 * Rain on the water surface (`feat/pluie`): deterministic, simulated-time-paced raindrops that drive the existing R1
 * capillary-gravity ripple solver (`addRippleDrops` / `07-ripples.wgsl`) and emit matching Minnaert bubble/pour events
 * for the live Web Audio synthesizer. Zero extra GPU buffers or textures; pauses, slows down, and rewinds cleanly.
 */
export const RAIN_MODES = ['off', 'light', 'shower', 'storm'] as const;
export type RainMode = (typeof RAIN_MODES)[number];

export interface RainPreset {
  /** Mean drops hitting the water per simulated second. */
  readonly ratePerSecond: number;
  /** Dent depth range in millimetres (`addRippleDrops` receives negative values). */
  readonly depthRangeMm: readonly [number, number];
  /** Ripple impact radius range in metres. */
  readonly radiusRangeMetres: readonly [number, number];
  /** Continuous soft rain ambiance rate (L/s equivalent) for `BubbleSound`. */
  readonly pourRateLps: number;
}

export const RAIN_SPECS: Readonly<Record<RainMode, RainPreset>> = {
  off: { ratePerSecond: 0, depthRangeMm: [0, 0], radiusRangeMetres: [0, 0], pourRateLps: 0 },
  light: { ratePerSecond: 7, depthRangeMm: [2.2, 3.8], radiusRangeMetres: [0.0055, 0.0085], pourRateLps: 0.012 },
  shower: { ratePerSecond: 24, depthRangeMm: [3.0, 5.2], radiusRangeMetres: [0.0065, 0.0105], pourRateLps: 0.045 },
  storm: { ratePerSecond: 58, depthRangeMm: [4.2, 7.2], radiusRangeMetres: [0.0075, 0.0125], pourRateLps: 0.12 },
};

export interface RainArea {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly circular: boolean;
}

const WALL_MARGIN_METRES = 0.014;
const MAX_DROPS_PER_STEP = 32;

/** Horizontal area over which raindrops land: inside the inner glass ring of a desk aquarium, or the live tank interior. */
export function rainAreaFor(
  scene: Pick<SceneDoc4, 'world' | 'tank'>,
  liveBounds: Aabb | null,
  glass: GlassRing | null,
): RainArea | null {
  if (scene.world.tankShape === 'sphere') return null;
  const bounds = liveBounds ?? scene.tank.bounds;
  // On a desk aquarium, `glass` spans the outer glass faces; pull inward by wall thickness + margin to stay inside water.
  const pad = glass ? Math.max(WALL_MARGIN_METRES, scene.tank.wallThicknessMetres + 0.008) : WALL_MARGIN_METRES;
  const minX = (glass ? glass[0] : bounds.min[0]) + pad;
  const maxX = (glass ? glass[2] : bounds.max[0]) - pad;
  const minZ = (glass ? glass[1] : bounds.min[2]) + pad;
  const maxZ = (glass ? glass[3] : bounds.max[2]) - pad;
  if (!(maxX > minX + 1e-3 && maxZ > minZ + 1e-3)) return null;
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    circular: scene.world.tankShape === 'cylinder',
  };
}

/** Deterministic integer hash -> [0, 1). */
function hashUnit(seed: number): number {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

export interface RainStepResult {
  readonly drops: readonly RippleDrop[];
  readonly events: readonly LiquidEvent[];
}

/**
 * Generates deterministic raindrops for the simulated interval `(fromSeconds, toSeconds]`.
 * Returns empty when paused (`toSeconds <= fromSeconds`), `mode === 'off'`, or `area === null`.
 */
export function rainDropsForInterval(
  mode: RainMode,
  fromSeconds: number,
  toSeconds: number,
  area: RainArea | null,
  waterLevelMetres: number,
  tick: number,
): RainStepResult {
  const spec = RAIN_SPECS[mode];
  if (!area || spec.ratePerSecond <= 0 || !(toSeconds > fromSeconds)) {
    return { drops: [], events: [] };
  }
  const rate = spec.ratePerSecond;
  const firstSlot = Math.floor(fromSeconds * rate) + 1;
  const lastSlot = Math.floor(toSeconds * rate);
  if (lastSlot < firstSlot) return { drops: [], events: [] };

  const count = Math.min(MAX_DROPS_PER_STEP, lastSlot - firstSlot + 1);
  const startSlot = lastSlot - count + 1;
  const cx = 0.5 * (area.minX + area.maxX);
  const cz = 0.5 * (area.minZ + area.maxZ);
  const hx = 0.5 * (area.maxX - area.minX);
  const hz = 0.5 * (area.maxZ - area.minZ);
  const drops: RippleDrop[] = [];
  const events: LiquidEvent[] = [];

  for (let i = 0; i < count; i++) {
    const slot = startSlot + i;
    const u = hashUnit(slot * 3 + 1);
    const v = hashUnit(slot * 3 + 2);
    const size = hashUnit(slot * 3 + 3);
    let xMetres: number;
    let zMetres: number;
    if (area.circular) {
      const r = Math.sqrt(u);
      const theta = v * Math.PI * 2;
      xMetres = cx + Math.cos(theta) * r * hx;
      zMetres = cz + Math.sin(theta) * r * hz;
    } else {
      xMetres = area.minX + u * (area.maxX - area.minX);
      zMetres = area.minZ + v * (area.maxZ - area.minZ);
    }
    const radiusMetres =
      spec.radiusRangeMetres[0] + size * (spec.radiusRangeMetres[1] - spec.radiusRangeMetres[0]);
    const depthMm = -(spec.depthRangeMm[0] + size * (spec.depthRangeMm[1] - spec.depthRangeMm[0]));
    drops.push({ xMetres, zMetres, radiusMetres, depthMm });

    // Cap audible plinks per frame so heavy storms sound crisp rather than clipping.
    if (i < 4) {
      events.push({
        kind: 'bubble',
        tick,
        radiusMetres: 0.00085 + size * 0.0014,
        positionMetres: [xMetres, waterLevelMetres, zMetres],
      });
    }
  }

  if (spec.pourRateLps > 0) {
    events.push({
      kind: 'pour',
      tick,
      rateLitresPerSecond: spec.pourRateLps,
      positionMetres: [cx, waterLevelMetres, cz],
    });
  }

  return { drops, events };
}
