/** Deux looks d’éclairage 3D. Pas de nouvel HDR ni d’exposition séparée. */

export const LIGHTING_AMBIANCE_IDS_3D = ['midi', 'nuit'] as const;
export type LightingAmbiance3D = (typeof LIGHTING_AMBIANCE_IDS_3D)[number];

export type LightingAmbianceLights3D = {
  sunAz: number;
  sunEl: number;
  keyI: number;
  fillI: number;
};

export const LIGHTING_AMBIANCES_3D: Readonly<Record<LightingAmbiance3D, LightingAmbianceLights3D>> = Object.freeze({
  midi: Object.freeze({ sunAz: 129, sunEl: 59, keyI: 1, fillI: 0.42 }),
  nuit: Object.freeze({ sunAz: 210, sunEl: 12, keyI: 0.2, fillI: 0.15 }),
});

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(e1 - e0, 1e-8));
  return t * t * (3 - 2 * t);
}

/** Intensité du ciel/sol IBL, dérivée de l’élévation et de la clé.
 * Midi (59°, clé 1) = 1 : le bake diurne reste identique. La nuit assombrit
 * l’environnement sans toucher aux lampes locales ni à ACES. */
export function lightingSkyScale3D(sunEl: number, keyI: number): number {
  const el = Number.isFinite(sunEl) ? sunEl : 0;
  const key = Math.max(0, Number.isFinite(keyI) ? keyI : 0);
  const height = clamp01(Math.sin((el * Math.PI) / 180));
  const day = smoothstep(0.12, 0.55, height);
  const sky = 0.035 + 0.965 * day;
  return sky * (0.22 + 0.78 * Math.min(1.15, key));
}

/** Fade des caustiques du bac. Midi (59°, 1) = 1. Clé 0 → 0 (pas lightingSkyScale3D). */
export function causticSunFade3D(sunEl: number, keyI: number): number {
  const key = Math.max(0, Number.isFinite(keyI) ? keyI : 0);
  if (key <= 0) return 0;
  return lightingSkyScale3D(sunEl, key);
}

/** WGSL aligné sur causticSunFade3D + Lundin `1 + (sheet − 1) × amount × fade`. */
export const CAUSTIC_SUN_FADE_WGSL = /* wgsl */`
fn causticSunFadeFrom(elDeg : f32, keyI : f32) -> f32 {
  let key = max(keyI, 0.0);
  if (key <= 0.0) { return 0.0; }
  let height = clamp(sin(elDeg * 0.01745329252), 0.0, 1.0);
  let t = clamp((height - 0.12) / 0.43, 0.0, 1.0);
  let day = t * t * (3.0 - 2.0 * t);
  let sky = 0.035 + 0.965 * day;
  return sky * (0.22 + 0.78 * min(1.15, key));
}
fn tankCausticFromSheet(sheet : f32, amount : f32, fade : f32) -> f32 {
  let amt = clamp(amount, 0.0, 3.0);
  if (amt <= 0.0 || fade <= 0.0) { return 1.0; }
  return 1.0 + (sheet - 1.0) * amt * fade;
}
`;

export function parseLightingAmbiance3D(qs: URLSearchParams): LightingAmbiance3D | null {
  if (!qs.has('ambiance')) return null;
  const raw = String(qs.get('ambiance') ?? '').trim().toLowerCase();
  if (raw === 'nuit' || raw === 'night') return 'nuit';
  return 'midi';
}

export function lightingAmbiance3D(id: LightingAmbiance3D): LightingAmbianceLights3D {
  return LIGHTING_AMBIANCES_3D[id];
}
