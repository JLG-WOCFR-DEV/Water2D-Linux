export const QUALITY_PRESET_IDS = ['low', 'med', 'high', 'ultra'] as const;

export type QualityPresetId = typeof QUALITY_PRESET_IDS[number];
export type QualityPresetControls = Readonly<Record<string, string | number>>;

/** Historical experience/URL contract, preserved for reproducible benchmarks.
 * User-facing rendering choices are defined separately in visualQuality.ts. */
export const QUALITY_PRESETS_2D: Readonly<Record<QualityPresetId, QualityPresetControls>> = Object.freeze({
  low: Object.freeze({
    o_pcount: 1200, o_sub: 1, o_blur: 2, o_res: 60,
    o_qual: '0.6', o_vort: 2, o_caustics: 0.5, o_bloom: 0.6,
  }),
  med: Object.freeze({
    o_pcount: 3200, o_sub: 2, o_blur: 4, o_res: 100,
    o_qual: '1', o_vort: 4, o_caustics: 1, o_bloom: 1.1,
  }),
  high: Object.freeze({
    o_pcount: 6000, o_sub: 2, o_blur: 5, o_res: 100,
    o_qual: '1.5', o_vort: 4, o_caustics: 1.5, o_bloom: 1.3,
  }),
  ultra: Object.freeze({
    o_pcount: 7000, o_sub: 2, o_blur: 6, o_res: 100,
    o_qual: '1.5', o_vort: 4, o_caustics: 1.5, o_bloom: 1.3,
  }),
});

export const QUALITY_PRESETS_3D: Readonly<Record<QualityPresetId, QualityPresetControls>> = Object.freeze({
  low: Object.freeze({ o_pcount: 3000, o_sub: 1, o_blur: 2, o_cf: 2, o_res: 80, o_qual: '1', o_taa3: 0.48 }),
  med: Object.freeze({ o_pcount: 6000, o_sub: 2, o_blur: 2, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.68 }),
  high: Object.freeze({ o_pcount: 7000, o_sub: 2, o_blur: 3, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.74 }),
  ultra: Object.freeze({ o_pcount: 8000, o_sub: 2, o_blur: 3, o_cf: 4, o_res: 100, o_qual: '1.5', o_taa3: 0.78 }),
});

export function qualityPresetId(value: unknown): QualityPresetId | null {
  const text = String(value ?? '');
  return QUALITY_PRESET_IDS.includes(text as QualityPresetId) ? text as QualityPresetId : null;
}

export function readPresetControls(
  preset: QualityPresetControls,
  root: Pick<Document, 'getElementById'> = document,
): Record<string, string> {
  return Object.fromEntries(Object.keys(preset).map(id => {
    const control = root.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    return [id, control?.value ?? ''];
  }));
}
