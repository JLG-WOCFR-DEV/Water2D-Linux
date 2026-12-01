import type { Aabb } from '../../contracts/common';

/**
 * R1 fine ripples (presentation only): a height field over the tank interior, finer than the solver grid, under the
 * damped wave equation. See water/07-ripples.wgsl.
 */
export const RIPPLE = {
  /** Target texel (m): ripples of 5 mm wavelength and up are resolved. */
  texelMetres: 0.0012,
  /** Texels along the longer side at most; a larger tank gets coarser texels. */
  maxTexels: 640,
  /**
   * Phase speed (m/s). The gravity-capillary dispersion of water, c² = g/k + σk/ρ, stays within 0.23–0.25 m/s for
   * wavelengths of 0.7 to 4 cm around its minimum at λ = 1.7 cm (σ = 0.0728 N/m, ρ = 998 kg/m³), so one speed serves.
   */
  speedMPerSecond: 0.245,
  /** β of h_tt = c²∇²h − β h_t (1/s): amplitude halves in about 1.2 s (visual choice, film-covered tap water). */
  damping: 1.2,
  /** Kinematic viscosity of water at 20 °C (m²/s): ripples of wavenumber k decay at 2νk² (NBS 1952, as calme's water). */
  viscosityM2PerSecond: 1.0e-6,
  /** Courant number of the explicit step, below the 2D limit of 1/√2. */
  courant: 0.5,
  maxSubsteps: 24,
  /** Drops splatted per frame at most: the pointer's plus the particles plunging through the surface. */
  dropCapacity: 1024,
  /** Height (mm) a plunging particle dents per m/s of descent above the onset, at most `impactMaxMm`. */
  impactMmPerMPerSecond: 0.6,
  impactOnsetMPerSecond: 0.2,
  /** Share of an object's change of submerged column height passed to the ripples (the solver carries the bulk). */
  bodyGain: 0.25,
  /** Time constant (s) of the low-pass through which the ripples follow an object (its contact jitter stays out). */
  bodyFollowSeconds: 0.08,
  /** Speed (m/s) below which an object pushes no ripples: floating objects drift and bob slower than this. */
  bodyOnsetMPerSecond: 0.03,
  /**
   * Slopes are drawn this many times steeper than the heights give (visual choice): millimetre ripples show in real
   * water through sharp reflections of lamps and windows, which the soft atelier panorama does not have.
   */
  slopeGain: 5,
} as const;

export interface RippleGrid {
  readonly originMetres: readonly [number, number];
  readonly texelMetres: number;
  readonly dims: readonly [number, number];
}

/** Texels covering the tank interior in x and z, at the target size unless the tank is too long for `maxTexels`. */
export function rippleGrid(tank: Aabb): RippleGrid {
  const width = tank.max[0] - tank.min[0],
    depth = tank.max[2] - tank.min[2];
  const texel = Math.max(RIPPLE.texelMetres, Math.max(width, depth) / RIPPLE.maxTexels);
  return {
    originMetres: [tank.min[0], tank.min[2]],
    texelMetres: texel,
    dims: [Math.max(2, Math.ceil(width / texel)), Math.max(2, Math.ceil(depth / texel))],
  };
}

/** Substeps for `stepSeconds` of simulated time within the Courant limit; past `maxSubsteps` the ripples lag behind. */
export function rippleSubsteps(
  stepSeconds: number,
  texelMetres: number,
): { count: number; dtSeconds: number } {
  if (!(stepSeconds > 0) || !(texelMetres > 0)) return { count: 0, dtSeconds: 0 };
  const limit = (RIPPLE.courant * texelMetres) / RIPPLE.speedMPerSecond;
  const count = Math.min(RIPPLE.maxSubsteps, Math.ceil(stepSeconds / limit - 1e-9));
  return { count, dtSeconds: Math.min(stepSeconds / count, limit) };
}

/** A dent of `depthMm` at the centre with a raised rim, back to zero at `radiusMetres` (water/*.wgsl splatRippleDrops). */
export interface RippleDrop {
  readonly xMetres: number;
  readonly zMetres: number;
  readonly radiusMetres: number;
  readonly depthMm: number;
}

/**
 * The pointer stirring the water from `from` to `to` (tank frame x, z): dents every 6 mm along the stroke, deeper with
 * its speed (m/s), at most eight per stroke; a press without motion (`from` null) makes one drop.
 */
export function pointerDrops(
  from: readonly [number, number] | null,
  to: readonly [number, number],
  speedMPerSecond: number,
): RippleDrop[] {
  const depthMm = -(1.5 + 1.5 * Math.min(1, Math.max(0, speedMPerSecond) / 1.0));
  if (!from) return [{ xMetres: to[0], zMetres: to[1], radiusMetres: 0.01, depthMm: -3 }];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const count = Math.min(8, Math.max(1, Math.round(length / 0.006)));
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / count;
    return {
      xMetres: from[0] + (to[0] - from[0]) * t,
      zMetres: from[1] + (to[1] - from[1]) * t,
      radiusMetres: 0.008,
      depthMm: depthMm / Math.sqrt(count),
    };
  });
}
