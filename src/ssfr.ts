import { clampInt } from './renderSafety';
import type { UniformViews } from './gpuParams';

/**
 * SSFR 3D — contrat des passes et des termes.
 *
 * Chaque formule du rendu (Fresnel, Beer-Lambert, speculaire, …) a :
 *   - un identifiant de vue debug pour l'afficher seul
 *   - un poids d'uniforme pour l'amplifier ou l'éteindre
 *
 * Les passes GPU, dans l'ordre :
 *   1. profondeur sphérique (front depth)
 *   2. profondeur arrière maximale (back depth)
 *   3. épaisseur additive de secours (corde des sphères) + gaussienne
 *   4. filtre narrow-range H/V (Truong & Yuksel i3D 2018)
 *   5. curvature flow (van der Laan 2009)
 *   6. shade : épaisseur avant/arrière, normales depuis depth, termes ci-dessous
 *   7. whitewater (vue finale ; profondeur logicielle vs champ SSFR)
 *
 * Optique (water-optics / spectral-ocean, adaptés au bac SSFR, pas un FFT) :
 * Fresnel IOR + TIR, mix réfract/réfl à énergie bornée, fwidth des normales,
 * écume de crête (laplacien), ACES en sortie. Les vues debug restent linéaires.
 */

export const SSFR_VIEW = {
  final: 0,
  rawDepth: 1,
  filteredDepth: 2,
  thickness: 3,
  normals: 4,
  fresnel: 5,
  beer: 6,
  specular: 7,
  refraction: 8,
  absorption: 9,
  foamEdge: 10,
  waterMask: 11,
  opaqueDepth: 12,
  foamSilhouette: 13,
  foamCrest: 14,
  foamWake: 15,
  foamMeniscus: 16,
  foamCutPlane: 17,
  foamTap: 18,
  wallSheet: 19,
  opaqueOverlap: 20,
  ssr: 21,
  underwaterFog: 22,
  hybridMask: 23,
  backDepth: 24,
  bodyContact: 25,
  bodyContactSources: 26,
} as const;

export type SsfrView = (typeof SSFR_VIEW)[keyof typeof SSFR_VIEW];

export const SSFR_VIEW_MAX = 26;

export const SSFR_VIEW_OPTIONS: { value: string; id: SsfrView; label: string }[] = [
  { value: 'final', id: 0, label: 'Liquide (rendu final)' },
  { value: 'rawDepth', id: 1, label: 'Profondeur brute' },
  { value: 'filteredDepth', id: 2, label: 'Profondeur filtrée (NR)' },
  { value: 'thickness', id: 3, label: 'Épaisseur' },
  { value: 'normals', id: 4, label: 'Normales (depuis depth)' },
  { value: 'fresnel', id: 5, label: 'Fresnel' },
  { value: 'beer', id: 6, label: 'Beer-Lambert' },
  { value: 'specular', id: 7, label: 'Speculaire' },
  { value: 'refraction', id: 8, label: 'Réfraction' },
  { value: 'absorption', id: 9, label: 'Absorption (corps)' },
  { value: 'foamEdge', id: 10, label: 'Écume combinée' },
  { value: 'waterMask', id: 11, label: 'Diagnostic — masque eau valide' },
  { value: 'opaqueDepth', id: 12, label: 'Diagnostic — profondeur opaque' },
  { value: 'foamSilhouette', id: 13, label: 'Diagnostic — écume silhouette' },
  { value: 'foamCrest', id: 14, label: 'Diagnostic — écume crête' },
  { value: 'foamWake', id: 15, label: 'Diagnostic — écume sillage' },
  { value: 'foamMeniscus', id: 16, label: 'Diagnostic — ménisque paroi' },
  { value: 'foamCutPlane', id: 17, label: 'Diagnostic — écume plan de coupe' },
  { value: 'foamTap', id: 18, label: 'Diagnostic — écume robinet' },
  { value: 'wallSheet', id: 19, label: 'Diagnostic — nappe verticale de paroi' },
  { value: 'opaqueOverlap', id: 20, label: 'Diagnostic — eau derrière opaque' },
  { value: 'ssr', id: 21, label: 'Diagnostic — reflets de scène' },
  { value: 'underwaterFog', id: 22, label: 'Diagnostic — fog sous-marin' },
  { value: 'hybridMask', id: 23, label: 'Diagnostic — masque hybride nappe/splash' },
  { value: 'backDepth', id: 24, label: 'Diagnostic — profondeur arrière' },
  { value: 'bodyContact', id: 25, label: 'Diagnostic — ligne d’eau des flotteurs' },
  { value: 'bodyContactSources', id: 26, label: 'Diagnostic — contact corps (rouge) / eau (vert)' },
];

export const SSFR_VIEW_BY_NAME: Record<string, SsfrView> = Object.fromEntries(
  SSFR_VIEW_OPTIONS.map(o => [o.value, o.id])
) as Record<string, SsfrView>;

export function ssfrViewId(name: string): SsfrView {
  return SSFR_VIEW_BY_NAME[name] ?? SSFR_VIEW.final;
}

/** Bytes of the Ssfr uniform (must stay a multiple of 16). */
export const SSFR_SIZE = 64;

/** 32-bit word offsets into the Ssfr uniform. `view` is u32, the rest are f32. */
export const SSFR_SLOT = {
  view: 0,
  wCaustics: 1,
  range: 2,
  ptR: 3,
  wFresnel: 4,
  wBeer: 5,
  wSpec: 6,
  wRefr: 7,
  wAbsorb: 8,
  wFoam: 9,
  wThick: 10,
  sigmaR: 11,
  sigmaG: 12,
  sigmaB: 13,
  ior: 14,
  renderLod: 15
} as const;

export interface SsfrTerms {
  view: number;
  wCaustics: number;
  range: number;
  ptR: number;
  wFresnel: number;
  wBeer: number;
  wSpec: number;
  wRefr: number;
  wAbsorb: number;
  wFoam: number;
  wThick: number;
  sigmaR: number;
  sigmaG: number;
  sigmaB: number;
  ior: number;
  renderLod: number;
}

export const SSFR_DEFAULTS: SsfrTerms = {
  view: SSFR_VIEW.final,
  wCaustics: 1,
  range: 40,
  ptR: 15,
  wFresnel: 1,
  wBeer: 1,
  wSpec: 1,
  wRefr: 1,
  wAbsorb: 1,
  wFoam: 0.45,
  wThick: 1,
  sigmaR: 0.008,
  sigmaG: 0.004,
  sigmaB: 0.002,
  ior: 1.333,
  renderLod: 0
};

function clampF(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

export function writeSsfr(views: UniformViews, t: Partial<SsfrTerms> = {}): void {
  if (views.f32.length < SSFR_SIZE / 4) {
    throw new RangeError('Ssfr uniform too small');
  }
  const d: SsfrTerms = { ...SSFR_DEFAULTS, ...t };
  views.u32[SSFR_SLOT.view] = clampInt(d.view, 0, SSFR_VIEW_MAX);
  views.f32[SSFR_SLOT.wCaustics] = clampF(d.wCaustics, 0, 3);
  views.f32[SSFR_SLOT.range] = clampF(d.range, 0.5, 200);
  views.f32[SSFR_SLOT.ptR] = clampF(d.ptR, 1, 80);
  views.f32[SSFR_SLOT.wFresnel] = clampF(d.wFresnel, 0, 4);
  views.f32[SSFR_SLOT.wBeer] = clampF(d.wBeer, 0, 4);
  views.f32[SSFR_SLOT.wSpec] = clampF(d.wSpec, 0, 4);
  views.f32[SSFR_SLOT.wRefr] = clampF(d.wRefr, 0, 4);
  views.f32[SSFR_SLOT.wAbsorb] = clampF(d.wAbsorb, 0, 4);
  views.f32[SSFR_SLOT.wFoam] = clampF(d.wFoam, 0, 4);
  views.f32[SSFR_SLOT.wThick] = clampF(d.wThick, 0, 4);
  views.f32[SSFR_SLOT.sigmaR] = clampF(d.sigmaR, 0, 0.2);
  views.f32[SSFR_SLOT.sigmaG] = clampF(d.sigmaG, 0, 0.2);
  views.f32[SSFR_SLOT.sigmaB] = clampF(d.sigmaB, 0, 0.2);
  views.f32[SSFR_SLOT.ior] = clampF(d.ior, 1.01, 2.5);
  views.f32[SSFR_SLOT.renderLod] = clampF(d.renderLod, 0, 1);
}
