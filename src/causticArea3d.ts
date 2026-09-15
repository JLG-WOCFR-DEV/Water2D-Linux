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
