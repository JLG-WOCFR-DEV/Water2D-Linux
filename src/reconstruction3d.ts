/** Render-only controls. Defaults reproduce the original SSFR filter. */
export const RECONSTRUCTION_DEFAULTS = {
  depthRadiusScale: 1,
  depthMaxRadiusPx: 16,
  thicknessBlurIterations: 1,
} as const;

export interface Reconstruction3D {
  depthRadiusScale: number;
  depthMaxRadiusPx: number;
  thicknessBlurIterations: number;
}

export function normalizeReconstruction3D(value: Partial<Reconstruction3D>): Reconstruction3D {
  const bounded = (n: number | undefined, fallback: number, min: number, max: number) =>
    Number.isFinite(n) ? Math.min(max, Math.max(min, n!)) : fallback;
  return {
    depthRadiusScale: bounded(value.depthRadiusScale, 1, 0.5, 1),
    depthMaxRadiusPx: bounded(value.depthMaxRadiusPx, 16, 2, 16),
    thicknessBlurIterations: Math.trunc(bounded(value.thicknessBlurIterations, 1, 0, 3)),
  };
}
