/** Contrat hybride nappe/splash : le heightfield porte la surface calme. */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (!Number.isFinite(x)) return 0;
  if (!Number.isFinite(edge0) || !Number.isFinite(edge1) || edge1 <= edge0) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Bande au-dessus de la nappe : rayon SSFR × allongement anisotrope (×2,2).
 * `ptR` défaut 15 → 33. Sous la surface n’est pas du splash.
 */
export function hybridOnSheetBand3D(ptR: number): number {
  const radius = Number.isFinite(ptR) ? Math.max(ptR, 0) : 0;
  return Math.max(22, radius * 2.2);
}

/** À la paroi, les noyaux collés ne comptent pas comme du splash. */
export function hybridEffectiveGap3D(aboveSheet: number, wallDistance = Number.POSITIVE_INFINITY): number {
  const above = Math.max(0, Number.isFinite(aboveSheet) ? aboveSheet : 0);
  const wall = Number.isFinite(wallDistance) ? Math.max(0, wallDistance) : 1e9;
  return above * (0.2 + 0.8 * smoothstep(2, 18, wall));
}

export interface HybridSplashInput3D {
  hybrid: boolean;
  sheetGap: number;
  ptR: number;
  foam?: number;
  wallSheet?: number;
  wallDistance?: number;
}

/**
 * 1 = SSFR (splash, jets, gouttes), 0 = heightfield (nappe).
 * `sheetGap` = hauteur au-dessus de la surface libre, pas |y|. Sous la nappe → 0.
 * Hors hybride : toujours 1, le défaut produit reste SSFR.
 * L’écume / paroi ne peuvent qu’ajouter du splash, pas reconstruire des billes.
 */
export function hybridSplashWeight3D(input: HybridSplashInput3D): number {
  if (!input.hybrid) return 1;
  const gap = hybridEffectiveGap3D(input.sheetGap, input.wallDistance ?? Number.POSITIVE_INFINITY);
  const band = hybridOnSheetBand3D(input.ptR);
  const geo = smoothstep(band * 0.45, band, gap);
  return clamp01(geo + clamp01(input.foam ?? 0) * 0.25 + clamp01(input.wallSheet ?? 0) * 0.15);
}

export function hybridSheetWeight3D(input: HybridSplashInput3D): number {
  return 1 - hybridSplashWeight3D(input);
}

/**
 * Goutte / jet : le hit SSFR est plus proche que la nappe d’au moins la bande
 * de reconstruction. Sinon c’est la nappe (y compris paroi et derrière).
 */
export function hybridParticleInFront3D(ssfrDepth: number, sheetDepth: number, ptR: number): boolean {
  if (!Number.isFinite(ssfrDepth) || !Number.isFinite(sheetDepth)) return false;
  return sheetDepth - ssfrDepth > hybridOnSheetBand3D(ptR);
}

/** Splash SSFR : plus proche que la nappe ET au-dessus de la surface libre. */
export function hybridAirborneSplash3D(
  ssfrDepth: number,
  sheetDepth: number,
  particleY: number,
  sheetY: number,
  ptR: number,
): boolean {
  if (!Number.isFinite(particleY) || !Number.isFinite(sheetY)) return false;
  return hybridParticleInFront3D(ssfrDepth, sheetDepth, ptR)
    && particleY - sheetY > hybridOnSheetBand3D(ptR);
}

/** Mix d’écume vers le blanc : 0,42 hors nappe, ~0,12 sur la nappe hybride. */
export function hybridFoamAlbedoMix3D(sheetWeight: number): number {
  return 0.42 * (1 - 0.72 * clamp01(sheetWeight));
}

/**
 * Écume de silhouette (|raw−sm|) : artefact de reconstruction. Éteinte sur la
 * nappe hybride et fortement réduite contre le verre.
 */
export function hybridFoamSilhouette3D(
  rawFoam: number,
  sheetWeight: number,
  wallSheet: number,
): number {
  return clamp01(rawFoam) * (1 - clamp01(sheetWeight)) * (1 - clamp01(wallSheet) * 0.85);
}

/** WGSL partagé avec `shade.ts`. Formules identiques au TypeScript. */
export const HYBRID_SHEET_WGSL = /* wgsl */`
fn hybridOnSheetBand(ptR: f32) -> f32 {
  return max(22.0, ptR * 2.2);
}
fn hybridSplashWeight(hybrid: bool, sheetGap: f32, ptR: f32, foam: f32, wallSheet: f32) -> f32 {
  if (!hybrid) { return 1.0; }
  let band = hybridOnSheetBand(ptR);
  let geo = smoothstep(band * 0.45, band, max(sheetGap, 0.0));
  return clamp(geo + clamp(foam, 0.0, 1.0) * 0.25 + clamp(wallSheet, 0.0, 1.0) * 0.15, 0.0, 1.0);
}
fn hybridSheetWeight(hybrid: bool, sheetGap: f32, ptR: f32, foam: f32, wallSheet: f32) -> f32 {
  return 1.0 - hybridSplashWeight(hybrid, sheetGap, ptR, foam, wallSheet);
}
fn hybridFoamSilhouette(rawFoam: f32, sheetWeight: f32, wallSheet: f32) -> f32 {
  return clamp(rawFoam, 0.0, 1.0) * (1.0 - clamp(sheetWeight, 0.0, 1.0)) * (1.0 - clamp(wallSheet, 0.0, 1.0) * 0.85);
}
fn hybridParticleInFront(ssfrDepth: f32, sheetDepth: f32, ptR: f32) -> bool {
  return (sheetDepth - ssfrDepth) > hybridOnSheetBand(ptR);
}
fn hybridAirborneSplash(ssfrDepth: f32, sheetDepth: f32, particleY: f32, sheetY: f32, ptR: f32) -> bool {
  return hybridParticleInFront(ssfrDepth, sheetDepth, ptR) && (particleY - sheetY) > hybridOnSheetBand(ptR);
}
fn hybridFoamAlbedoMix(sheetWeight: f32) -> f32 {
  return 0.42 * (1.0 - 0.72 * clamp(sheetWeight, 0.0, 1.0));
}
`;
