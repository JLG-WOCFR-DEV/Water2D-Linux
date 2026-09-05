import { describe, expect, it } from 'vitest';
import {
  QUALITY_PRESETS_2D,
  QUALITY_PRESETS_3D,
  QUALITY_PRESET_IDS,
  qualityPresetId,
  readPresetControls,
} from '../src/presets';
import { PRODUCT_PRESET_CONTRACT } from '../scripts/benchmarkCore.mjs';

describe('contrat des presets produit', () => {
  it('accepte exclusivement les quatre identifiants documentés', () => {
    expect(QUALITY_PRESET_IDS.map(qualityPresetId)).toEqual(QUALITY_PRESET_IDS);
    expect(qualityPresetId('')).toBeNull();
    expect(qualityPresetId('medium')).toBeNull();
  });

  it('garde le contrat navigateur synchronisé avec les valeurs runtime', () => {
    for (const expected of PRODUCT_PRESET_CONTRACT) {
      const runtime = expected.mode === '2d-gpu'
        ? QUALITY_PRESETS_2D[expected.preset as keyof typeof QUALITY_PRESETS_2D]
        : QUALITY_PRESETS_3D[expected.preset as keyof typeof QUALITY_PRESETS_3D];
      expect(expected.controls).toEqual(runtime);
    }
  });

  it('relit les valeurs réellement exposées par les contrôles', () => {
    const values = new Map(Object.entries(QUALITY_PRESETS_3D.med).map(([id, value]) => [id, String(value)]));
    const root = {
      getElementById(id: string) {
        return values.has(id) ? { value: values.get(id) } : null;
      },
    } as unknown as Pick<Document, 'getElementById'>;
    expect(readPresetControls(QUALITY_PRESETS_3D.med, root)).toEqual(Object.fromEntries(values));
  });
});
