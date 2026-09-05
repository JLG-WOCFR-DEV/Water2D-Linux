export interface PresentationSummary {
  count: number;
  min: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

export const CROSS_PROJECT_SCHEMA_VERSION: number;
export const CROSS_PROJECT_COMMON_SCENE: Readonly<Record<string, any>>;
export const CROSS_PROJECT_PARTICLE_COUNT: number;
export const CROSS_PROJECT_VIEWPORT: Readonly<{ width: number; height: number; deviceScaleFactor: number }>;
export const CROSS_PROJECT_WARMUP_FRAMES: number;
export const CROSS_PROJECT_SAMPLE_FRAMES: number;
export function summarizePresentationFrames(samples: number[]): PresentationSummary;
export function summarizeGpuPassSamples(windows: Array<{
  gpuTimestampSupported?: boolean;
  gpuPassTimings?: Array<{ name: string; ms: number }>;
}>): {
  supported: boolean;
  sampledWindows: number;
  totalGpuMs: PresentationSummary;
  passes: Record<string, PresentationSummary>;
};
export function summarizeCommonSceneWindowQuality(qualities: Array<Record<string, any>>): {
  windowCount: number;
  finiteAll: boolean;
  outsideDomain: PresentationSummary;
  escapedOpenTop: PresentationSummary;
  coreAbsoluteRelativeErrorP95: PresentationSummary;
  surfaceAbsoluteRelativeErrorP95: PresentationSummary;
};
export function createCommonSceneState(scene?: Record<string, any>): {
  positions: Float32Array;
  velocities: Float32Array;
  particleCount: number;
};
export function summarizeCommonSceneState(
  state: { positions: ArrayLike<number>; velocities: ArrayLike<number> },
  scene?: Record<string, any>,
): Record<string, any>;
export function compareCommonSceneStates(
  reference: { positions: ArrayLike<number>; velocities: ArrayLike<number> },
  candidate: { positions: ArrayLike<number>; velocities: ArrayLike<number> },
  tolerance?: number,
): { sameShape: boolean; tolerance: number; maxPositionDelta: number; maxVelocityDelta: number; passed: boolean };
export function instrumentJeanTimexModule(url: string, source: string): {
  body: string;
  instrumented: boolean;
  kind: string | null;
};
export function validateCrossProjectRun(run: Record<string, any>): { ok: boolean; reasons: string[] };
export function createCrossProjectReport(input: Record<string, any>): Record<string, any>;
