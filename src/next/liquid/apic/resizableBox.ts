import type { Aabb, Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/**
 * Live resizable tank box (inspired by shuya-tamaru/fluid-simulation-tsl):
 * - widthFraction moves only the right wall (hi.x), acting as a real-time wave-making piston;
 * - depthFraction moves front & back walls (lo.z, hi.z) symmetrically around the tank centre.
 * Wall speed is capped per step so particles never tunnel past a fast slider sweep.
 */
export const BOX_MIN_FRACTION = 0.42;
export const BOX_MAX_FRACTION = 1.0;
export const BOX_MIN_INTERIOR_CELLS = 6;
export const BOX_MAX_WALL_SPEED_M_PER_S = 0.85;
/** Per 1/60 s, so that the walls go as fast whatever the quantum and the frame rate. */
export const BOX_MAX_STEP_CELLS = 0.85;

export interface BoxFractions {
  readonly widthFraction: number;
  readonly depthFraction: number;
}

export const DEFAULT_BOX_FRACTIONS: BoxFractions = Object.freeze({
  widthFraction: 1,
  depthFraction: 1,
});

export function clampBoxFractions(spec: Partial<BoxFractions>): BoxFractions {
  const clamp = (value: number | undefined) =>
    value === undefined || !Number.isFinite(value)
      ? 1
      : Math.max(BOX_MIN_FRACTION, Math.min(BOX_MAX_FRACTION, value));
  return {
    widthFraction: clamp(spec.widthFraction),
    depthFraction: clamp(spec.depthFraction),
  };
}

/** Share of the closed box's height the water may fill once it is squeezed: room left for waves. */
export const BOX_FILL_LIMIT = 0.9;

/**
 * A closed box never gets smaller than its water (O1, 10 December): squeezed past it, the water had nowhere to go and
 * piled up against the lid. The floor area keeps at least `waterCells / (BOX_FILL_LIMIT * height)`, both fractions
 * raised in proportion (the other one alone once one reaches 1). With an open top the water may go over the rim.
 */
export function fitBoxToWater(
  layout: ApicLayout,
  frac: BoxFractions,
  waterCells: number,
  openTop: boolean,
): BoxFractions {
  if (openTop || !(waterCells > 0)) return frac;
  const span = [0, 1, 2].map((a) => Math.max(layout.hi[a] - layout.lo[a], 1));
  const minArea = Math.min(1, waterCells / (BOX_FILL_LIMIT * span[1] * span[0] * span[2]));
  const area = frac.widthFraction * frac.depthFraction;
  if (area >= minArea) return frac;
  const scale = Math.sqrt(minArea / area);
  let widthFraction = Math.min(1, frac.widthFraction * scale),
    depthFraction = Math.min(1, frac.depthFraction * scale);
  if (widthFraction === 1) depthFraction = Math.min(1, minArea);
  else if (depthFraction === 1) widthFraction = Math.min(1, minArea);
  return { widthFraction, depthFraction };
}

export interface BoxStepOutput {
  readonly current: BoxFractions;
  readonly lo: Vec3;
  readonly hi: Vec3;
  /** Moving wall velocities in cells/s: [hi.x, lo.z, hi.z, active (1/0)]. */
  readonly wallVel: readonly [number, number, number, number];
  readonly tankBounds: Aabb;
  readonly active: boolean;
}

function wallsFor(layout: ApicLayout, frac: BoxFractions): { lo: Vec3; hi: Vec3 } {
  const baseLo = layout.lo;
  const baseHi = layout.hi;
  const spanX = baseHi[0] - baseLo[0];
  const spanZ = baseHi[2] - baseLo[2];
  const minFracX = Math.min(1, Math.max(BOX_MIN_FRACTION, BOX_MIN_INTERIOR_CELLS / Math.max(spanX, 1)));
  const minFracZ = Math.min(1, Math.max(BOX_MIN_FRACTION, BOX_MIN_INTERIOR_CELLS / Math.max(spanZ, 1)));
  const wx = Math.max(minFracX, Math.min(1, frac.widthFraction));
  const wz = Math.max(minFracZ, Math.min(1, frac.depthFraction));
  const hiX = baseLo[0] + wx * spanX;
  const centerZ = 0.5 * (baseLo[2] + baseHi[2]);
  const halfZ = 0.5 * wz * spanZ;
  return {
    lo: [baseLo[0], baseLo[1], centerZ - halfZ],
    hi: [hiX, baseHi[1], centerZ + halfZ],
  };
}

export function tankBoundsFor(layout: ApicLayout, lo: Vec3, hi: Vec3): Aabb {
  const { originMetres, dxMetres } = layout;
  return {
    min: [
      originMetres[0] + lo[0] * dxMetres,
      originMetres[1] + lo[1] * dxMetres,
      originMetres[2] + lo[2] * dxMetres,
    ],
    max: [
      originMetres[0] + hi[0] * dxMetres,
      originMetres[1] + hi[1] * dxMetres,
      originMetres[2] + hi[2] * dxMetres,
    ],
  };
}

/** Advances current box fractions toward target with velocity-capped walls, returning solver bounds and velocities. */
export function stepResizableBox(
  layout: ApicLayout,
  current: BoxFractions,
  target: BoxFractions,
  dtSeconds: number,
): BoxStepOutput {
  const isDefault =
    Math.abs(current.widthFraction - 1) < 1e-6 &&
    Math.abs(current.depthFraction - 1) < 1e-6 &&
    Math.abs(target.widthFraction - 1) < 1e-6 &&
    Math.abs(target.depthFraction - 1) < 1e-6;
  if (isDefault) {
    return {
      current: DEFAULT_BOX_FRACTIONS,
      lo: layout.lo,
      hi: layout.hi,
      wallVel: [0, 0, 0, 0],
      tankBounds: layout.tank,
      active: false,
    };
  }
  const dx = layout.dxMetres;
  const maxStepCells = Math.min(
    BOX_MAX_STEP_CELLS * Math.min(1, dtSeconds * 60),
    (BOX_MAX_WALL_SPEED_M_PER_S * Math.max(dtSeconds, 1e-4)) / dx,
  );
  const spanX = Math.max(layout.hi[0] - layout.lo[0], 1);
  const spanZ = Math.max(layout.hi[2] - layout.lo[2], 1);
  const maxFracX = maxStepCells / spanX;
  const maxFracZ = (2 * maxStepCells) / spanZ; // each Z wall moves half of deltaZ

  const move = (cur: number, dst: number, maxStep: number) => {
    const diff = dst - cur;
    if (Math.abs(diff) <= maxStep) return dst;
    return cur + Math.sign(diff) * maxStep;
  };

  const prevWalls = wallsFor(layout, current);
  const next: BoxFractions = {
    widthFraction: move(current.widthFraction, target.widthFraction, maxFracX),
    depthFraction: move(current.depthFraction, target.depthFraction, maxFracZ),
  };
  const nextWalls = wallsFor(layout, next);
  const invDt = dtSeconds > 1e-6 ? 1 / dtSeconds : 0;
  const vHiX = (nextWalls.hi[0] - prevWalls.hi[0]) * invDt;
  const vLoZ = (nextWalls.lo[2] - prevWalls.lo[2]) * invDt;
  const vHiZ = (nextWalls.hi[2] - prevWalls.hi[2]) * invDt;
  const moving = Math.abs(vHiX) > 1e-4 || Math.abs(vLoZ) > 1e-4 || Math.abs(vHiZ) > 1e-4;
  const shrunk = Math.abs(next.widthFraction - 1) > 1e-5 || Math.abs(next.depthFraction - 1) > 1e-5;
  return {
    current: next,
    lo: nextWalls.lo,
    hi: nextWalls.hi,
    wallVel: [vHiX, vLoZ, vHiZ, moving || shrunk ? 1 : 0],
    tankBounds: tankBoundsFor(layout, nextWalls.lo, nextWalls.hi),
    active: moving || shrunk,
  };
}
