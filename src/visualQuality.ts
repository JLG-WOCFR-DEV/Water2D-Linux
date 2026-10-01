import type { QualityPresetControls, QualityPresetId } from './presets';

/** User-facing rendering choices. Historical URL experience presets stay in presets.ts. */
export const VISUAL_QUALITY_2D: Readonly<Record<QualityPresetId, QualityPresetControls>> = {
  low: { o_blur: 2, o_res: 60, o_qual: '1' },
  med: { o_blur: 4, o_res: 100, o_qual: '1' },
  high: { o_blur: 5, o_res: 100, o_qual: '1.5' },
  ultra: { o_blur: 6, o_res: 100, o_qual: '2' },
};
export const VISUAL_QUALITY_3D: Readonly<Record<QualityPresetId, QualityPresetControls>> = {
  low: { o_blur: 1, o_cf: 2, o_res: 50, o_qual: '1', o_taa3: 0.48 },
  med: { o_blur: 2, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.68 },
  high: { o_blur: 3, o_cf: 3, o_res: 100, o_qual: '1.5', o_taa3: 0.74 },
  ultra: { o_blur: 3, o_cf: 4, o_res: 100, o_qual: '2', o_taa3: 0.78 },
};

export interface QualitySnapshot {
  mode: '2d' | '3d';
  preset: string;
  automatic: boolean;
  automaticScale: number;
  pending: boolean;
  limited: boolean;
  resizeError?: string | null;
  targetFps: number;
  requested: { scale: number; dprCap: number; blur: number; cf?: number; taa?: number };
  effective: {
    scale: number;
    dpr: number;
    blur: number;
    cf?: number;
    taa?: number;
    width: number;
    height: number;
    fieldWidth?: number;
    fieldHeight?: number;
  };
}

const PRESET_FR: Record<string, string> = {
  low: 'Fluidité',
  med: 'Équilibré',
  high: 'Détail',
  ultra: 'Détail maximal',
};

export function formatQualityStatus(snapshot: QualitySnapshot): { label: string; detail: string | null } {
  if (snapshot.pending) return { label: 'Application de la qualité…', detail: null };
  if (snapshot.resizeError) return { label: 'Résolution non appliquée', detail: snapshot.resizeError };

  const name = PRESET_FR[snapshot.preset] ?? snapshot.preset;
  const adjusted =
    Math.abs(snapshot.requested.scale - snapshot.effective.scale) > 0.001 ||
    snapshot.requested.blur !== snapshot.effective.blur ||
    snapshot.requested.cf !== snapshot.effective.cf;
  const label = snapshot.limited && snapshot.automaticScale === 1
    ? `${name} · résolution bornée par le GPU`
    : adjusted
      ? snapshot.automatic
        ? `${name} · adapté automatiquement`
        : `${name} · qualité effective`
      : name;
  if (!adjusted) return { label, detail: null };

  const asked = Math.max(snapshot.requested.scale, 1e-6);
  const pct = Math.round((100 * snapshot.effective.scale) / asked);
  return {
    label,
    detail: `Résolution ${pct} % de la demande ; lissage ${snapshot.effective.blur}/${snapshot.requested.blur}`,
  };
}

export function publishQuality(snapshot: QualitySnapshot): void {
  const element = document.getElementById('qualityStatus');
  if (!element) return;
  const { label, detail: detailText } = formatQualityStatus(snapshot);
  if (element.textContent !== label) element.textContent = label;
  const detail = document.getElementById('qualityEffective');
  if (!detail) return;
  detail.hidden = detailText === null;
  const nextDetail = detailText ?? '';
  if (detail.textContent !== nextDetail) detail.textContent = nextDetail;
}
