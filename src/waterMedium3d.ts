/** Contrat optique commun : volume d’eau, IOR, absorption linéaire. */

export const WATER_IOR_3D = 1.33;
export const WATER_ABSORPTION_3D = [0.010, 0.0048, 0.0022] as const;
export const WATER_SCATTER_3D = [0.018, 0.085, 0.145] as const;

export interface WaterBox3D {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/** Liquide : intérieur du bac, du fond jusqu’à la surface libre. Dessus ouvert. */
export function waterVolume3D(
  tankMin: readonly number[],
  tankMax: readonly number[],
  waterY: number,
): WaterBox3D {
  const floor = Number.isFinite(tankMin[1]) ? tankMin[1] : 0;
  const top = Math.min(
    Number.isFinite(tankMax[1]) ? tankMax[1] : floor + 1,
    Number.isFinite(waterY) ? waterY : tankMax[1] ?? floor + 1,
  );
  return {
    min: [
      Number.isFinite(tankMin[0]) ? tankMin[0] : 0,
      floor,
      Number.isFinite(tankMin[2]) ? tankMin[2] : 0,
    ],
    max: [
      Number.isFinite(tankMax[0]) ? tankMax[0] : 0,
      Math.max(floor + 1e-4, top),
      Number.isFinite(tankMax[2]) ? tankMax[2] : 0,
    ],
  };
}

export function rayAabbInterval3D(
  origin: readonly number[],
  dir: readonly number[],
  box: WaterBox3D,
): { enter: number; leave: number } | null {
  let enter = Number.NEGATIVE_INFINITY;
  let leave = Number.POSITIVE_INFINITY;
  for (let axis = 0; axis < 3; axis++) {
    const d = dir[axis];
    const o = origin[axis];
    const min = box.min[axis];
    const max = box.max[axis];
    if (!Number.isFinite(d) || Math.abs(d) < 1e-10) {
      if (!(o >= min && o <= max)) return null;
      continue;
    }
    const t0 = (min - o) / d;
    const t1 = (max - o) / d;
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
    if (enter > leave) return null;
  }
  if (!(leave >= 0)) return null;
  return { enter, leave };
}

/** Longueur du segment œil→hit réellement dans l’eau, y compris à travers une paroi. */
export function immersedPathLength3D(
  eye: readonly number[],
  hit: readonly number[],
  tankMin: readonly number[],
  tankMax: readonly number[],
  waterY: number,
): number {
  const dx = hit[0] - eye[0], dy = hit[1] - eye[1], dz = hit[2] - eye[2];
  const tmax = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(tmax) || tmax < 1e-6) return 0;
  const dir = [dx / tmax, dy / tmax, dz / tmax];
  const interval = rayAabbInterval3D(eye, dir, waterVolume3D(tankMin, tankMax, waterY));
  if (!interval) return 0;
  const t0 = Math.max(interval.enter, 0);
  const t1 = Math.min(interval.leave, tmax);
  return Math.max(0, t1 - t0);
}

/** Trajet R5a-1 : œil dans l’air, hit dans l’eau. Une seule intégration linéaire. */
export function airToImmersedRadiance3D(
  radiance: readonly number[],
  eye: readonly number[],
  hit: readonly number[],
  tankMin: readonly number[],
  tankMax: readonly number[],
  waterY: number,
  opticsScale = 1,
): [number, number, number] {
  return waterRadianceLinear3D(
    radiance,
    immersedPathLength3D(eye, hit, tankMin, tankMax, waterY),
    opticsScale,
  );
}

/** Cosinus de l’angle critique eau→air : TIR si N·V est plus petit. */
export function waterToAirCriticalCos3D(ior = WATER_IOR_3D): number {
  const eta = Number.isFinite(ior) ? ior : WATER_IOR_3D;
  if (!(eta > 1)) return 0;
  const sine = 1 / eta;
  return Math.sqrt(Math.max(0, 1 - sine * sine));
}

/** TIR eau→air. `cosIncident` = N·V, N vers le milieu incident (l’eau). */
export function waterToAirTir3D(cosIncident: number, ior = WATER_IOR_3D): boolean {
  if (!Number.isFinite(cosIncident) || cosIncident <= 0) return true;
  return cosIncident < waterToAirCriticalCos3D(ior);
}

export function cameraInTankXz3D(
  eye: readonly number[],
  tankMin: readonly number[],
  tankMax: readonly number[],
): boolean {
  return eye[0] >= tankMin[0] && eye[0] <= tankMax[0]
    && eye[2] >= tankMin[2] && eye[2] <= tankMax[2];
}

/** Œil sous la nappe, dans le bac. Le plan lui-même reste du côté air. */
export function cameraUnderwater3D(
  eye: readonly number[],
  tankMin: readonly number[],
  tankMax: readonly number[],
  waterY: number,
): boolean {
  if (!cameraInTankXz3D(eye, tankMin, tankMax)) return false;
  const y = eye[1];
  const floor = tankMin[1];
  return Number.isFinite(y) && y > floor && y < waterY;
}

/** Fondu F0 des parois seulement : 10 unités autour de la nappe. */
export function cameraWaterBlend3D(
  eye: readonly number[],
  tankMin: readonly number[],
  tankMax: readonly number[],
  waterY: number,
): number {
  if (!cameraInTankXz3D(eye, tankMin, tankMax) || !Number.isFinite(eye[1])) return 0;
  const t = (eye[1] - (waterY - 6)) / 10;
  if (!(t > 0)) return 1;
  if (!(t < 1)) return 0;
  const u = t * t * (3 - 2 * t);
  return 1 - u;
}

/** Absorption + in-scattering en RGB linéaire, avant tonemapping. */
export function waterRadianceLinear3D(
  radiance: readonly number[],
  distance: number,
  opticsScale = 1,
): [number, number, number] {
  const path = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const scale = Number.isFinite(opticsScale) ? Math.max(0, opticsScale) : 1;
  return WATER_ABSORPTION_3D.map((sigma, i) => {
    const attenuation = Math.exp(-sigma * path * scale);
    return radiance[i] * attenuation + WATER_SCATTER_3D[i] * (1 - attenuation);
  }) as [number, number, number];
}

/** WGSL partagé heightfield / SSFR : mêmes intervalles que le TS. */
export const WATER_MEDIUM_WGSL = /* wgsl */`
fn rayAabbInterval(ro: vec3f, rd: vec3f, bmin: vec3f, bmax: vec3f) -> vec2f {
  var enter = -1e30;
  var leave = 1e30;
  let t0x = (bmin.x - ro.x) / rd.x; let t1x = (bmax.x - ro.x) / rd.x;
  let t0y = (bmin.y - ro.y) / rd.y; let t1y = (bmax.y - ro.y) / rd.y;
  let t0z = (bmin.z - ro.z) / rd.z; let t1z = (bmax.z - ro.z) / rd.z;
  if (abs(rd.x) < 1e-8) { if (ro.x < bmin.x || ro.x > bmax.x) { return vec2f(1.0, 0.0); } }
  else { enter = max(enter, min(t0x, t1x)); leave = min(leave, max(t0x, t1x)); }
  if (abs(rd.y) < 1e-8) { if (ro.y < bmin.y || ro.y > bmax.y) { return vec2f(1.0, 0.0); } }
  else { enter = max(enter, min(t0y, t1y)); leave = min(leave, max(t0y, t1y)); }
  if (abs(rd.z) < 1e-8) { if (ro.z < bmin.z || ro.z > bmax.z) { return vec2f(1.0, 0.0); } }
  else { enter = max(enter, min(t0z, t1z)); leave = min(leave, max(t0z, t1z)); }
  return vec2f(enter, leave);
}
fn immersedPathLength(ro: vec3f, hit: vec3f, bmin: vec3f, waterY: f32, bmax: vec3f) -> f32 {
  let delta = hit - ro;
  let tmax = length(delta);
  if (tmax < 1e-5) { return 0.0; }
  let rd = delta / tmax;
  let vmax = vec3f(bmax.x, waterY, bmax.z);
  let it = rayAabbInterval(ro, rd, bmin, vmax);
  let t0 = max(it.x, 0.0);
  let t1 = min(it.y, tmax);
  return max(t1 - t0, 0.0);
}
fn waterRadianceLinear(radiance: vec3f, distance: f32) -> vec3f {
  let att = exp(-vec3f(0.010, 0.0048, 0.0022) * max(distance, 0.0));
  return radiance * att + vec3f(0.018, 0.085, 0.145) * (1.0 - att);
}
fn waterToAirCriticalCos(ior: f32) -> f32 {
  if (ior <= 1.0) { return 0.0; }
  let sine = 1.0 / ior;
  return sqrt(max(1.0 - sine * sine, 0.0));
}
fn waterToAirTir(cosIncident: f32, ior: f32) -> bool {
  return max(cosIncident, 0.0) < waterToAirCriticalCos(ior);
}
`;
