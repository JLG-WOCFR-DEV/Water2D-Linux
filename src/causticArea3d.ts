import { causticSunFade3D } from './lightingAmbiance3d';

/** Rapport d’aires Wallace : concentration des caustiques sur le fond. */

export const CAUSTIC_RATIO_MIN_3D = 0.05;
export const CAUSTIC_RATIO_MAX_3D = 8;
export const CAUSTIC_SPLAT_SCALE_3D = 0.22;

export function causticAreaRatio3D(surfaceArea: number, floorArea: number): number {
  if (!Number.isFinite(surfaceArea) || !Number.isFinite(floorArea)) return 0;
  if (!(surfaceArea > 0) || !(floorArea > 0)) return 0;
  return Math.min(CAUSTIC_RATIO_MAX_3D, Math.max(CAUSTIC_RATIO_MIN_3D, surfaceArea / floorArea));
}

export function causticSplat3D(surfaceArea: number, floorArea: number): number {
  return causticAreaRatio3D(surfaceArea, floorArea) * CAUSTIC_SPLAT_SCALE_3D;
}

const SHEET_CAUSTIC_MIN_3D = 0.38;
const SHEET_CAUSTIC_MAX_3D = 2.6;

/** SSFR : la nappe fournit le foyer ; sans nappe, identité. Jamais du bruit. */
export function ssfrCausticTerm3D(sheetAvailable: boolean, sheet = 1): number {
  if (!sheetAvailable) return 1;
  if (!Number.isFinite(sheet)) return 1;
  return Math.min(SHEET_CAUSTIC_MAX_3D, Math.max(SHEET_CAUSTIC_MIN_3D, sheet));
}

const SSFR_FOCUS_MIN_3D = 0.55;
const SSFR_FOCUS_MAX_3D = 2.4;

function refract3(
  incident: readonly [number, number, number],
  normal: readonly [number, number, number],
  eta: number,
): [number, number, number] | null {
  const dotNI = normal[0] * incident[0] + normal[1] * incident[1] + normal[2] * incident[2];
  const k = 1 - eta * eta * (1 - dotNI * dotNI);
  if (!(k > 0)) return null;
  const scale = eta * dotNI + Math.sqrt(k);
  return [
    eta * incident[0] - scale * normal[0],
    eta * incident[1] - scale * normal[1],
    eta * incident[2] - scale * normal[2],
  ];
}

function sunDirection3D(azDeg: number, elDeg: number): [number, number, number] {
  const az = azDeg * Math.PI / 180;
  const el = elDeg * Math.PI / 180;
  const ce = Math.cos(el);
  const x = ce * Math.cos(az);
  const y = Math.sin(el);
  const z = ce * Math.sin(az);
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

/**
 * Foyer de la surface visible, relatif à une eau plane.
 * Une normale horizontale, amount 0 ou un fade nul restent à 1.
 */
export function ssfrNormalFocus3D(opts: {
  normal: readonly [number, number, number];
  sunAz: number;
  sunEl: number;
  ior: number;
  amount: number;
  fade: number;
}): number {
  const amt = Number.isFinite(opts.amount) ? Math.min(3, Math.max(0, opts.amount)) : 0;
  const fade = Number.isFinite(opts.fade) ? Math.max(0, opts.fade) : 0;
  if (amt <= 0 || fade <= 0) return 1;
  const n = opts.normal;
  if (!n.every(Number.isFinite)) return 1;
  let nx = n[0];
  let ny = n[1];
  let nz = n[2];
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-6)) return 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const ior = Number.isFinite(opts.ior) ? Math.max(opts.ior, 1.01) : 1.33;
  const eta = 1 / ior;
  const L = sunDirection3D(opts.sunAz, opts.sunEl);
  const incident: [number, number, number] = [-L[0], -L[1], -L[2]];
  const bent = refract3(incident, [nx, ny, nz], eta);
  const flat = refract3(incident, [0, 1, 0], eta);
  if (!bent || !flat) return 1;
  const focus = Math.max(nx * L[0] + ny * L[1] + nz * L[2], 0) / Math.max(Math.abs(bent[1]), 0.12);
  const focus0 = Math.max(L[1], 0) / Math.max(Math.abs(flat[1]), 0.12);
  const gain = Math.min(SSFR_FOCUS_MAX_3D, Math.max(SSFR_FOCUS_MIN_3D, focus / Math.max(focus0, 0.05)));
  return tankCausticFactor3D(gain, amt, fade);
}

/** Lundin : `1 + (sheet − 1) × amount × fade`. Amount 0 ou fade 0 → 1. */
export function tankCausticFactor3D(sheet: number, amount: number, fade: number): number {
  const amt = Number.isFinite(amount) ? Math.min(3, Math.max(0, amount)) : 0;
  const f = Number.isFinite(fade) ? Math.max(0, fade) : 0;
  if (amt <= 0 || f <= 0) return 1;
  return 1 + (sheet - 1) * amt * f;
}

export function tankCausticTerm3D(opts: {
  sheetAvailable: boolean;
  sheet?: number;
  amount: number;
  sunEl: number;
  keyI: number;
}): number {
  const sheet = ssfrCausticTerm3D(opts.sheetAvailable, opts.sheet ?? 1);
  return tankCausticFactor3D(sheet, opts.amount, causticSunFade3D(opts.sunEl, opts.keyI));
}
