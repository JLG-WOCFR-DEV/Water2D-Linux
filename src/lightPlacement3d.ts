/** Placement 3D des lampes : rayon, volume du bac, plan proche de l'eau. */

export type LightPlaceBox = {
  min: ArrayLike<number>;
  max: ArrayLike<number>;
};

export type LightPlaceHit = {
  ok: true;
  point: [number, number, number];
  t: number;
  via: 'plane' | 'volume';
};

export type LightPlaceMiss = {
  ok: false;
  reason: 'miss' | 'behind' | 'too-close' | 'invalid';
};

export type LightPlaceResult = LightPlaceHit | LightPlaceMiss;

export const LIGHT_PLACE_XZ_MARGIN = 12;
export const LIGHT_PLACE_Y_FLOOR = 16;
export const LIGHT_PLACE_Y_ABOVE = 72;
export const LIGHT_PLACE_HOVER = 36;
export const LIGHT_PLACE_FRACTION = 0.42;
export const LIGHT_PLACE_MIN_EYE = 28;
export const LIGHT_PLACE_MAX_T = 3000;
export const LIGHT_PLACE_HORIZONTAL = 0.02;
export const LIGHT_PLACE_MISS_HUD = 'Viser le bassin';

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function finite3(value: ArrayLike<number>): boolean {
  return Number.isFinite(v(value, 0)) && Number.isFinite(v(value, 1)) && Number.isFinite(v(value, 2));
}

function v(value: ArrayLike<number>, i: number): number {
  const n = value[i];
  return typeof n === 'number' ? n : Number.NaN;
}

function onRay(eye: ArrayLike<number>, rd: readonly number[], t: number): [number, number, number] {
  return [v(eye, 0) + rd[0] * t, v(eye, 1) + rd[1] * t, v(eye, 2) + rd[2] * t];
}

export function lightPlaceVolume(boxMin: ArrayLike<number>, boxMax: ArrayLike<number>): {
  min: [number, number, number];
  max: [number, number, number];
} {
  return {
    min: [
      v(boxMin, 0) - LIGHT_PLACE_XZ_MARGIN,
      v(boxMin, 1) + LIGHT_PLACE_Y_FLOOR,
      v(boxMin, 2) - LIGHT_PLACE_XZ_MARGIN,
    ],
    max: [
      v(boxMax, 0) + LIGHT_PLACE_XZ_MARGIN,
      v(boxMax, 1) + LIGHT_PLACE_Y_ABOVE,
      v(boxMax, 2) + LIGHT_PLACE_XZ_MARGIN,
    ],
  };
}

export function preferredLightHeight(
  boxMin: ArrayLike<number>,
  boxMax: ArrayLike<number>,
  waterLevel?: number | null,
): number {
  const volume = lightPlaceVolume(boxMin, boxMax);
  const fallback = v(boxMin, 1) + (v(boxMax, 1) - v(boxMin, 1)) * LIGHT_PLACE_FRACTION;
  const y = Number.isFinite(waterLevel) ? (waterLevel as number) + LIGHT_PLACE_HOVER : fallback;
  return clamp(y, volume.min[1], volume.max[1]);
}

export function clampLightHeight(y: number, box: LightPlaceBox): number {
  const volume = lightPlaceVolume(box.min, box.max);
  return clamp(Number.isFinite(y) ? y : volume.min[1], volume.min[1], volume.max[1]);
}

export function clampLightToVolume(
  x: number,
  y: number,
  z: number,
  box: LightPlaceBox,
): [number, number, number] {
  const volume = lightPlaceVolume(box.min, box.max);
  return [
    clamp(x, volume.min[0], volume.max[0]),
    clampLightHeight(y, box),
    clamp(z, volume.min[2], volume.max[2]),
  ];
}

/** Intervalle [tEnter, tExit] du rayon avec l'AABB ; tEnter peut être négatif si l'œil est dedans. */
export function rayAabbInterval(
  origin: readonly number[],
  dir: readonly number[],
  bmin: readonly number[],
  bmax: readonly number[],
): { tEnter: number; tExit: number } | null {
  let tEnter = -1e9;
  let tExit = 1e9;
  for (let i = 0; i < 3; i++) {
    const d = dir[i] ?? 0;
    const o = origin[i] ?? 0;
    const lo = bmin[i] ?? 0;
    const hi = bmax[i] ?? 0;
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t0 = (lo - o) / d;
    let t1 = (hi - o) / d;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    tEnter = Math.max(tEnter, t0);
    tExit = Math.min(tExit, t1);
    if (tExit < tEnter) return null;
  }
  return { tEnter, tExit };
}

export function placeLightFromRay(
  eye: ArrayLike<number>,
  rd: ArrayLike<number>,
  box: LightPlaceBox,
  opts?: { waterLevel?: number | null; height?: number; minEyeDistance?: number },
): LightPlaceResult {
  if (!finite3(eye) || !finite3(rd)) return { ok: false, reason: 'invalid' };
  const len = Math.hypot(v(rd, 0), v(rd, 1), v(rd, 2));
  if (!(len > 1e-12)) return { ok: false, reason: 'invalid' };
  const d: [number, number, number] = [v(rd, 0) / len, v(rd, 1) / len, v(rd, 2) / len];
  const volume = lightPlaceVolume(box.min, box.max);
  if (!(volume.max[0] > volume.min[0] && volume.max[1] > volume.min[1] && volume.max[2] > volume.min[2])) {
    return { ok: false, reason: 'invalid' };
  }
  const interval = rayAabbInterval(
    [v(eye, 0), v(eye, 1), v(eye, 2)],
    d,
    volume.min,
    volume.max,
  );
  if (!interval) return { ok: false, reason: 'miss' };
  if (interval.tExit < 0) return { ok: false, reason: 'behind' };
  const minEye = opts?.minEyeDistance ?? LIGHT_PLACE_MIN_EYE;
  const tMin = Math.max(interval.tEnter, minEye, 1e-4);
  const tMax = Math.min(interval.tExit, LIGHT_PLACE_MAX_T);
  if (!(tMax >= tMin)) return { ok: false, reason: tMax < minEye ? 'too-close' : 'behind' };

  const height = clampLightHeight(
    opts?.height ?? preferredLightHeight(box.min, box.max, opts?.waterLevel),
    box,
  );
  if (Math.abs(d[1]) > LIGHT_PLACE_HORIZONTAL) {
    const tPlane = (height - v(eye, 1)) / d[1];
    if (tPlane >= tMin && tPlane <= tMax) {
      return { ok: true, point: onRay(eye, d, tPlane), t: tPlane, via: 'plane' };
    }
  }
  return { ok: true, point: onRay(eye, d, tMin), t: tMin, via: 'volume' };
}

/** Glisser une lampe : même rayon, hauteur courante conservée. Pas de clamp XZ hors rayon. */
export function dragLightFromRay(
  eye: ArrayLike<number>,
  rd: ArrayLike<number>,
  y: number,
  box: LightPlaceBox,
  opts?: { minEyeDistance?: number },
): { ok: true; x: number; z: number; t: number } | { ok: false } {
  const placed = placeLightFromRay(eye, rd, box, { height: y, minEyeDistance: opts?.minEyeDistance });
  if (!placed.ok || placed.via !== 'plane') return { ok: false };
  return { ok: true, x: placed.point[0], z: placed.point[2], t: placed.t };
}
