/** Deux looks d’éclairage 3D. Pas de nouvel HDR. */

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

export function parseLightingAmbiance3D(qs: URLSearchParams): LightingAmbiance3D | null {
  if (!qs.has('ambiance')) return null;
  const raw = String(qs.get('ambiance') ?? '').trim().toLowerCase();
  if (raw === 'nuit' || raw === 'night') return 'nuit';
  return 'midi';
}

export function lightingAmbiance3D(id: LightingAmbiance3D): LightingAmbianceLights3D {
  return LIGHTING_AMBIANCES_3D[id];
}
