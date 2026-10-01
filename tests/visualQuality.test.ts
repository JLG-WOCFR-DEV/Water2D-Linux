import { expect, it } from 'vitest';
import {
  formatQualityStatus,
  publishQuality,
  VISUAL_QUALITY_2D,
  VISUAL_QUALITY_3D,
  type QualitySnapshot,
} from '../src/visualQuality';

const baseSnapshot: QualitySnapshot = {
  mode: '3d',
  preset: 'med',
  automatic: true,
  automaticScale: 1,
  pending: false,
  limited: false,
  targetFps: 30,
  requested: { scale: 1, dprCap: 2, blur: 2, cf: 3 },
  effective: { scale: 1, dpr: 1, blur: 2, cf: 3, width: 800, height: 600 },
};

it('allows only reconstruction and pixel-density controls in visual presets', () => {
  const allowed = new Set(['o_blur', 'o_cf', 'o_res', 'o_qual', 'o_taa3']);
  for (const mode of [VISUAL_QUALITY_2D, VISUAL_QUALITY_3D]) {
    for (const preset of Object.values(mode)) {
      expect(Object.keys(preset).every((id) => allowed.has(id))).toBe(true);
      expect(Number(preset.o_res)).toBeGreaterThanOrEqual(50);
    }
  }
});

it('prioritizes pending, resize failure, GPU limit, and effective adaptation', () => {
  const adjusted: QualitySnapshot = {
    ...baseSnapshot,
    limited: true,
    resizeError: 'Surface refusée',
    effective: { ...baseSnapshot.effective, scale: 0.5, blur: 1, cf: 2 },
  };
  expect(formatQualityStatus({ ...adjusted, pending: true })).toEqual({
    label: 'Application de la qualité…', detail: null,
  });
  expect(formatQualityStatus(adjusted)).toEqual({
    label: 'Résolution non appliquée', detail: 'Surface refusée',
  });
  expect(formatQualityStatus({ ...adjusted, resizeError: null, preset: 'ultra' })).toEqual({
    label: 'Détail maximal · résolution bornée par le GPU',
    detail: 'Résolution 50 % de la demande ; lissage 1/2',
  });
  expect(formatQualityStatus({ ...adjusted, resizeError: '', limited: false })).toEqual({
    label: 'Équilibré · adapté automatiquement',
    detail: 'Résolution 50 % de la demande ; lissage 1/2',
  });
  expect(formatQualityStatus({ ...adjusted, resizeError: null, limited: false, automatic: false })).toEqual({
    label: 'Équilibré · qualité effective',
    detail: 'Résolution 50 % de la demande ; lissage 1/2',
  });
});

it('uses measured differences rather than the automatic checkbox alone', () => {
  expect(formatQualityStatus({ ...baseSnapshot, mode: '2d', automaticScale: 0.8 })).toEqual({
    label: 'Équilibré', detail: null,
  });
  expect(formatQualityStatus({
    ...baseSnapshot,
    mode: '2d',
    effective: { ...baseSnapshot.effective, scale: 1.0005 },
  })).toEqual({ label: 'Équilibré', detail: null });
  expect(formatQualityStatus({
    ...baseSnapshot,
    preset: 'low',
    effective: { ...baseSnapshot.effective, cf: 2 },
  })).toEqual({ label: 'Fluidité · adapté automatiquement', detail: 'Résolution 100 % de la demande ; lissage 2/2' });
  expect(formatQualityStatus({ ...baseSnapshot, preset: 'custom' })).toEqual({ label: 'custom', detail: null });
});

it('replaces a resize error and clears its detail after a successful publication', () => {
  const status = { textContent: '' };
  const detail = { textContent: '', hidden: true };
  const previous = globalThis.document;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { getElementById: (id: string) => id === 'qualityStatus' ? status : id === 'qualityEffective' ? detail : null },
  });
  try {
    publishQuality({ ...baseSnapshot, resizeError: 'Surface refusée' });
    expect(status.textContent).toBe('Résolution non appliquée');
    expect(detail).toEqual({ textContent: 'Surface refusée', hidden: false });
    publishQuality({ ...baseSnapshot, mode: '2d', resizeError: null });
    expect(status.textContent).toBe('Équilibré');
    expect(detail).toEqual({ textContent: '', hidden: true });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', { configurable: true, value: previous });
    else delete (globalThis as { document?: unknown }).document;
  }
});
