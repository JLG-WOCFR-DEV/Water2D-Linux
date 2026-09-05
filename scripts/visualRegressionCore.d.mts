export const VISUAL_SAMPLE_WIDTH: number;
export const VISUAL_CHANGED_CHANNEL_THRESHOLD: number;
export const VISUAL_REPEATABILITY_LIMITS: Readonly<Record<string, number>>;
export function analyzeRgba(pixels: Uint8Array): Record<string, number>;
export function compareRgba(reference: Uint8Array, candidate: Uint8Array, changedThreshold?: number): Record<string, number>;
export function chooseVisualMedoid(samples: Uint8Array[]): { index: number; scores: number[] };
export function deriveVisualThresholds(metrics: Array<Record<string, number>>): Record<string, any>;
export function evaluateVisualComparison(metrics: Record<string, number>, thresholds: Record<string, number>): Record<string, any>;
export interface RealismArtifactMaskInput {
  width: number;
  height: number;
  waterMask: Uint8Array;
  wallSheetMask: Uint8Array;
  foamCompositeMask: Uint8Array;
  opaqueOverlapMask: Uint8Array;
}
export function analyzeRealismArtifactMasks(input: RealismArtifactMaskInput): Record<string, number>;
export function analyzeTemporalRgba(frames: Uint8Array[], changedThreshold?: number): Record<string, number>;
export function summarizeMetricRepeatability(
  samples: Array<Record<string, number>>,
  keys: string[],
  tolerancePct?: number,
  normalizationFloors?: Record<string, number>,
): Record<string, {
  count: number;
  mean: number | null;
  cvPct: number | null;
  normalizationFloor: number;
  variationPct: number | null;
  tolerancePct: number;
  stable: boolean;
}>;
