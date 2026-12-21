import type { Vec3 } from '../../contracts/common';
import type { SpillSurface } from './types';

export interface BallisticDrop {
  readonly positionMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly units: number;
  readonly ageSeconds: number;
}

export type BallisticStepOutcome =
  | { readonly kind: 'flying'; readonly drop: BallisticDrop }
  | {
      readonly kind: 'landed';
      readonly hitMetres: readonly [number, number];
      readonly velocityMPerSecond: Vec3;
      readonly timeOfImpactSeconds: number;
      readonly cell: number;
      readonly units: number;
    }
  | { readonly kind: 'blocked'; readonly hitMetres: readonly [number, number]; readonly drop: BallisticDrop }
  | { readonly kind: 'exited'; readonly hitMetres: readonly [number, number]; readonly units: number };

/**
 * Exact quadratic root t in [0, dt] for p0.y + v0.y * t + 0.5 * gy * t^2 = 0 with gy < 0.
 * Matches `stepFlights` in src/next/liquid/apic/spillTransfer.wgsl.
 */
export function landingTimeSeconds(y0: number, vy0: number, gy: number, dt: number): number {
  if (y0 <= 0) return 0;
  if (gy >= 0) return dt;
  const disc = Math.max(0, vy0 * vy0 - 2 * gy * y0);
  const t = (-vy0 - Math.sqrt(disc)) / gy;
  return Math.max(0, Math.min(dt, t));
}

/**
 * Advances one airborne drop by `dt` under constant vertical gravity `gy < 0`, landing on the plane `y = 0`
 * (the wooden desk top) with exact analytical intercept time and position, or marking open-edge exit past the grid.
 */
export function stepBallisticFlight(
  drop: BallisticDrop,
  surface: SpillSurface,
  gy: number,
  dt: number,
): BallisticStepOutcome {
  const [x0, y0, z0] = drop.positionMetres;
  const [vx0, vy0, vz0] = drop.velocityMPerSecond;
  const x1 = x0 + vx0 * dt;
  const y1 = y0 + vy0 * dt + 0.5 * gy * dt * dt;
  const z1 = z0 + vz0 * dt;
  const vy1 = vy0 + gy * dt;

  if (y1 > 0) {
    return {
      kind: 'flying',
      drop: {
        positionMetres: [x1, y1, z1],
        velocityMPerSecond: [vx0, vy1, vz0],
        units: drop.units,
        ageSeconds: drop.ageSeconds + dt,
      },
    };
  }

  const tHit = landingTimeSeconds(y0, vy0, gy, dt);
  const hitX = x0 + vx0 * tHit;
  const hitZ = z0 + vz0 * tHit;
  const hitVy = vy0 + gy * tHit;
  const fx = (hitX - surface.originMetres[0]) / surface.cellMetres;
  const fz = (hitZ - surface.originMetres[2]) / surface.cellMetres;
  if (fx < 0 || fz < 0) {
    return { kind: 'exited', hitMetres: [hitX, hitZ], units: drop.units };
  }
  const u = Math.floor(fx);
  const v = Math.floor(fz);
  if (u >= surface.dims[0] || v >= surface.dims[1]) {
    return { kind: 'exited', hitMetres: [hitX, hitZ], units: drop.units };
  }
  const cell = v * surface.dims[0] + u;
  if (surface.blocked[cell] !== 0) {
    return { kind: 'blocked', hitMetres: [hitX, hitZ], drop };
  }
  return {
    kind: 'landed',
    hitMetres: [hitX, hitZ],
    velocityMPerSecond: [vx0, hitVy, vz0],
    timeOfImpactSeconds: drop.ageSeconds + tHit,
    cell,
    units: drop.units,
  };
}
