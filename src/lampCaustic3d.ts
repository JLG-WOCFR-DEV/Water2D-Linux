/**
 * Caustiques colorées des lampes (point/spot) :
 * - `lampCausticRgb3D` : profil analytique direct (fallback hors-nappe / sous-marin).
 * - `lampRefractedCausticRgb3D` : contrat optique AQ25-2 relié à la surface libre
 *   (résolution itérative de Fermat/Snell du point d'entrée surface, focalisation
 *   Jacobienne 2×2 par les vagues, dispersion chromatique RGB et occlusion).
 */

import { MAX_LIGHTS } from './renderSafety';
import { waterDispersionIor } from './ssfrOptics3d';

export const LAMP_CAUSTIC_MIN_3D = 0.55;
export const LAMP_CAUSTIC_MAX_3D = 3.2;
export const LAMP_CAUSTIC_GAIN_3D = 1.15;

export type LampCausticInput3D = {
  x: number;
  y: number;
  z: number;
  intensity: number;
  r: number;
  g: number;
  b: number;
  ax: number;
  ay: number;
  az: number;
  cone: number;
  kind: 'spot' | 'point';
};

export interface LampSurfaceField3D {
  waterY: number;
  cellSize: number;
  ior?: number;
  /** Spatial limits of a finite heightfield. Analytic unbounded fields may omit them. */
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** At render LOD 0.5 and above the renderer uses green focusing for all channels. */
  renderLod?: number;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number): readonly [number, number, number];
  blockedAt?(
    point: readonly [number, number, number],
    direction: readonly [number, number, number],
  ): number;
}

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(LAMP_CAUSTIC_MAX_3D, Math.max(LAMP_CAUSTIC_MIN_3D, value));
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (!(len > 1e-8)) return [0, -1, 0];
  return [x / len, y / len, z / len];
}

function refractVec(
  inc: readonly [number, number, number],
  n: readonly [number, number, number],
  eta: number,
): [number, number, number] | null {
  const dotNI = n[0] * inc[0] + n[1] * inc[1] + n[2] * inc[2];
  const k = 1 - eta * eta * (1 - dotNI * dotNI);
  if (k < 0) return null;
  const s = eta * dotNI + Math.sqrt(k);
  return [eta * inc[0] - s * n[0], eta * inc[1] - s * n[1], eta * inc[2] - s * n[2]];
}

function spotWeight(toHit: [number, number, number], aim: [number, number, number], cone: number): number {
  const tl = Math.hypot(toHit[0], toHit[1], toHit[2]) || 1;
  const al = Math.hypot(aim[0], aim[1], aim[2]) || 1;
  const dot = (toHit[0] / tl) * (aim[0] / al) + (toHit[1] / tl) * (aim[1] / al) + (toHit[2] / tl) * (aim[2] / al);
  const ang = Math.acos(Math.min(1, Math.max(-1, dot))) * (180 / Math.PI);
  const inner = cone * 0.55;
  if (ang <= inner) return 1;
  if (ang >= cone) return 0;
  const t = (ang - inner) / Math.max(cone - inner, 1e-6);
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Solves the Fermat/Snell entry point `(xs, ys, zs)` on the water plane where
 * a ray from `lampPos` refracts into water (`ior`) to reach underwater `hp`.
 */
export function solveFermatSurfaceEntry3D(
  lampPos: readonly [number, number, number],
  hp: readonly [number, number, number],
  waterY: number,
  ior = 1.333,
): [number, number] {
  const hAir = Math.max(lampPos[1] - waterY, 1e-4);
  const hWater = Math.max(waterY - hp[1], 1e-4);
  const dx = hp[0] - lampPos[0];
  const dz = hp[2] - lampPos[2];
  const rHoriz = Math.hypot(dx, dz);
  if (rHoriz < 1e-4) return [hp[0], hp[2]];

  // Start from linear intersection, then run 3 Newton steps on Fermat's equation:
  // f(u) = u / sqrt(u^2 + hAir^2) - n * (R - u) / sqrt((R - u)^2 + hWater^2) = 0
  let u = rHoriz * (hAir / (hAir + hWater));
  for (let it = 0; it < 3; it++) {
    const d1 = Math.hypot(u, hAir);
    const v = rHoriz - u;
    const d2 = Math.hypot(v, hWater);
    const f = u / d1 - (ior * v) / d2;
    const df = hAir * hAir / Math.max(d1 * d1 * d1, 1e-8) + ior * hWater * hWater / Math.max(d2 * d2 * d2, 1e-8);
    if (!(df > 1e-8)) break;
    u = Math.min(rHoriz, Math.max(0, u - f / df));
  }
  const frac = u / rHoriz;
  return [lampPos[0] + dx * frac, lampPos[2] + dz * frac];
}

function projectFlatLampRayToFloor(
  lampPos: readonly [number, number, number],
  sx: number,
  sz: number,
  waterY: number,
  floorY: number,
  ior: number,
): [number, number] {
  const inc = normalize3(sx - lampPos[0], waterY - lampPos[1], sz - lampPos[2]);
  const r = refractVec(inc, [0, 1, 0], 1 / ior);
  if (!r || r[1] >= -0.06) return [sx, sz];
  const t = Math.max(0, (waterY - floorY) / -r[1]);
  return [sx + r[0] * t, sz + r[2] * t];
}

function area2d(
  pPosX: readonly [number, number],
  pNegX: readonly [number, number],
  pPosZ: readonly [number, number],
  pNegZ: readonly [number, number],
): number {
  const ex0 = pPosX[0] - pNegX[0];
  const ex1 = pPosX[1] - pNegX[1];
  const ez0 = pPosZ[0] - pNegZ[0];
  const ez1 = pPosZ[1] - pNegZ[1];
  return Math.abs(ex0 * ez1 - ex1 * ez0);
}

function projectLampRayToFloor(
  lampPos: readonly [number, number, number],
  sx: number,
  sz: number,
  floorY: number,
  field: LampSurfaceField3D,
  ior: number,
): [number, number] {
  const sy = field.waterY + field.heightAt(sx, sz);
  const inc = normalize3(sx - lampPos[0], sy - lampPos[1], sz - lampPos[2]);
  const n = field.normalAt(sx, sz);
  const r = refractVec(inc, n, 1 / ior);
  if (!r || r[1] >= -0.06) return [sx, sz];
  const t = Math.max(0, (sy - floorY) / -r[1]);
  return [sx + r[0] * t, sz + r[2] * t];
}

function lampAim(lamp: LampCausticInput3D): [number, number, number] {
  return lamp.ax * lamp.ax + lamp.ay * lamp.ay + lamp.az * lamp.az < 1e-6
    ? [0, -1, 0] : normalize3(lamp.ax, lamp.ay, lamp.az);
}

function directLampWeight(
  hp: readonly [number, number, number], lamp: LampCausticInput3D,
  aim: [number, number, number], height: number,
): number {
  const t = height / Math.max(-aim[1], 0.04);
  const dx = lamp.x + aim[0] * t - hp[0];
  const dz = lamp.z + aim[2] * t - hp[2];
  const radius = Math.max(height * 0.42, 18);
  const pool = Math.exp(-(dx * dx + dz * dz) / (radius * radius));
  const toHit: [number, number, number] = [hp[0] - lamp.x, hp[1] - lamp.y, hp[2] - lamp.z];
  const distance = Math.hypot(...toHit);
  const attenuation = lamp.intensity / (1 + (distance / 140) ** 2);
  const spot = lamp.kind === 'spot' ? spotWeight(toHit, aim, lamp.cone) : 1;
  return attenuation * spot * pool * LAMP_CAUSTIC_GAIN_3D;
}

/** Identité sans lampe ; foyer RGB le long de la visée. */
export function lampCausticRgb3D(
  hp: readonly [number, number, number],
  lamps: readonly LampCausticInput3D[],
): [number, number, number] {
  let r = 1, g = 1, b = 1;
  for (const lamp of lamps.slice(0, MAX_LIGHTS)) {
    if (!Number.isFinite(lamp.intensity) || lamp.intensity < 0.04) continue;
    const height = lamp.y - hp[1];
    const aim = lampAim(lamp);
    if (height < 4 || aim[1] > -0.04) continue;
    const weight = directLampWeight(hp, lamp, aim, height);
    r += lamp.r * weight;
    g += lamp.g * weight;
    b += lamp.b * weight;
  }
  return [clampChannel(r), clampChannel(g), clampChannel(b)];
}

function fieldContains(
  field: LampSurfaceField3D, x: number, z: number, margin = 0,
): boolean {
  const b = field.bounds;
  return !b || (x - margin >= b.minX && x + margin <= b.maxX
    && z - margin >= b.minZ && z + margin <= b.maxZ);
}

/**
 * Wave-refracted, occluded, chromatically dispersed lamp caustics (AQ25-2).
 * Evaluates Fermat/Snell surface entry, 2x2 Jacobian wave focusing, spotlight
 * cone, and dual-segment occlusion (air leg + water leg).
 */
export function lampRefractedCausticRgb3D(
  hp: readonly [number, number, number],
  lamps: readonly LampCausticInput3D[],
  field: LampSurfaceField3D,
): [number, number, number] {
  if (lamps.length === 0) return [1, 1, 1];
  const baseIor = field.ior ?? 1.333;
  const [iorR, iorG, iorB] = waterDispersionIor(baseIor);
  const eps = Math.max(field.cellSize, 1.0);

  let outR = 1, outG = 1, outB = 1;
  for (const lamp of lamps.slice(0, MAX_LIGHTS)) {
    if (!Number.isFinite(lamp.intensity) || lamp.intensity < 0.04) continue;
    const height = lamp.y - hp[1];
    if (height < 4) continue;
    const aim = lampAim(lamp);
    if (aim[1] > -0.04) continue;

    const lampPos: [number, number, number] = [lamp.x, lamp.y, lamp.z];
    const entryXZ = lamp.y > field.waterY + 1 && hp[1] < field.waterY - 0.5 && fieldContains(field, hp[0], hp[2])
      ? solveFermatSurfaceEntry3D(lampPos, hp, field.waterY, iorG) : null;
    // Each Jacobian endpoint samples a centered heightfield normal one cell
    // farther out. Only a complete two-cell footprint supports wave focusing.
    if (!entryXZ || !fieldContains(field, entryXZ[0], entryXZ[1], 2 * eps)) {
      const w = directLampWeight(hp, lamp, aim, height);
      outR += lamp.r * w;
      outG += lamp.g * w;
      outB += lamp.b * w;
      continue;
    }
    const [sx, sz] = entryXZ;
    const sy = field.waterY + field.heightAt(sx, sz);
    const entry: [number, number, number] = [sx, sy, sz];

    const spot = lamp.kind === 'spot'
      ? spotWeight([sx - lamp.x, sy - lamp.y, sz - lamp.z], aim, lamp.cone)
      : 1;
    if (spot <= 0.001) continue;

    let occlusion = 0;
    if (field.blockedAt) {
      const toLamp = normalize3(lamp.x - sx, lamp.y - sy, lamp.z - sz);
      const toEntry = normalize3(sx - hp[0], sy - hp[1], sz - hp[2]);
      occlusion = Math.min(
        1,
        Math.max(0, Math.max(field.blockedAt(entry, toLamp), field.blockedAt(hp, toEntry))),
      );
    }
    const vis = 1 - occlusion * 0.85;

    const evalFocus = (ior: number): number => {
      const flatArea = area2d(
        projectFlatLampRayToFloor(lampPos, sx + eps, sz, field.waterY, hp[1], ior),
        projectFlatLampRayToFloor(lampPos, sx - eps, sz, field.waterY, hp[1], ior),
        projectFlatLampRayToFloor(lampPos, sx, sz + eps, field.waterY, hp[1], ior),
        projectFlatLampRayToFloor(lampPos, sx, sz - eps, field.waterY, hp[1], ior),
      );
      const waveArea = area2d(
        projectLampRayToFloor(lampPos, sx + eps, sz, hp[1], field, ior),
        projectLampRayToFloor(lampPos, sx - eps, sz, hp[1], field, ior),
        projectLampRayToFloor(lampPos, sx, sz + eps, hp[1], field, ior),
        projectLampRayToFloor(lampPos, sx, sz - eps, hp[1], field, ior),
      );
      if (!(flatArea > 1e-6)) return 1;
      const ratio = flatArea / Math.max(waveArea, flatArea * 0.12);
      return Math.min(3.0, Math.max(0.45, ratio));
    };

    const focusG = evalFocus(iorG);
    const chromatic = (field.renderLod ?? 0) < 0.5;
    const focusR = chromatic ? evalFocus(iorR) : focusG;
    const focusB = chromatic ? evalFocus(iorB) : focusG;

    const dist = Math.hypot(lamp.x - sx, lamp.y - sy, lamp.z - sz) +
      Math.hypot(sx - hp[0], sy - hp[1], sz - hp[2]);
    const att = lamp.intensity / (1 + (dist / 140) * (dist / 140));
    const baseW = att * spot * vis * LAMP_CAUSTIC_GAIN_3D;

    outR += lamp.r * baseW * focusR;
    outG += lamp.g * baseW * focusG;
    outB += lamp.b * baseW * focusB;
  }

  return [clampChannel(outR), clampChannel(outG), clampChannel(outB)];
}
