/** Plafond de volume déplacé. Le proxy canard n’est fourni qu’en 3D. */
export function displacementCeiling(mode: '2d' | '3d', duck: boolean, duckVolumeRatio = 1): number {
  return mode === '3d' && duck ? duckVolumeRatio : 1;
}

/** Surface moyenne en 2D, y vers le bas : le volume posé sur le fond. */
export function estimateWaterSurfaceYDown(
  particleCount: number,
  spacing: number,
  left: number,
  right: number,
  floor: number,
): number {
  const width = Math.max(right - left, 1);
  const count = Math.max(0, Number.isFinite(particleCount) ? particleCount : 0);
  const step = Math.max(Number.isFinite(spacing) ? spacing : 0, 1e-3);
  return floor - count * step * step / width;
}

export type FloatTendency = 'flotte' | 'neutre' | 'coule';

export type FloatReadout = {
  tendency: FloatTendency;
  immersion: number;
  label: string;
};

const TENDENCY_LABEL: Record<FloatTendency, string> = {
  flotte: 'Flotte',
  neutre: 'Neutre',
  coule: 'Coule',
};

function tendencyOf(ratio: number, maxDisplacement: number): FloatTendency {
  const band = Math.max(maxDisplacement * 0.02, 0.01);
  if (ratio < maxDisplacement - band) return 'flotte';
  if (ratio > maxDisplacement + band) return 'coule';
  return 'neutre';
}

/** Part de la hauteur du corps sous la surface. 0 = entièrement au-dessus. */
export function verticalImmersion(
  centerY: number,
  radius: number,
  waterY: number,
  yDown: boolean,
): number {
  if (!(radius > 0) || !Number.isFinite(centerY) || !Number.isFinite(waterY)) return 0;
  const submerged = yDown ? centerY + radius - waterY : waterY - (centerY - radius);
  return Math.min(1, Math.max(0, submerged / (2 * radius)));
}

function placeLabel(immersion: number): string {
  if (immersion <= 0.02) return 'hors de l’eau';
  if (immersion >= 0.98) return 'sous l’eau';
  return `hauteur immergée ≈ ${Math.round(immersion * 100)} %`;
}

export function floatReadout(input: {
  ratio: number;
  centerY: number;
  radius: number;
  waterY: number;
  yDown: boolean;
  maxDisplacement: number;
}): FloatReadout | null {
  const { ratio, centerY, radius, waterY, yDown, maxDisplacement } = input;
  if (!(ratio > 0) || !(radius > 0) || !(maxDisplacement > 0)) return null;
  if (!Number.isFinite(centerY) || !Number.isFinite(waterY)) return null;
  const tendency = tendencyOf(ratio, maxDisplacement);
  const immersion = verticalImmersion(centerY, radius, waterY, yDown);
  return {
    tendency,
    immersion,
    label: `${TENDENCY_LABEL[tendency]} · ${placeLabel(immersion)}`,
  };
}

export function applyFloatReadout(
  root: HTMLElement | null,
  mark: HTMLElement | null,
  text: HTMLElement | null,
  readout: FloatReadout | null,
): void {
  if (!root) return;
  if (!readout) {
    root.hidden = true;
    if (text) text.textContent = '';
    return;
  }
  root.hidden = false;
  if (text) text.textContent = readout.label;
  mark?.style.setProperty('--float-span', `${Math.round(readout.immersion * 100)}%`);
}
