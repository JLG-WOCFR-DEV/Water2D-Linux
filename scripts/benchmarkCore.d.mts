export interface BenchmarkScene {
  readonly id: string;
  readonly label: string;
  readonly family: string;
  readonly mode: string;
  readonly frames: number;
  readonly query: Readonly<Record<string, string>>;
}

export const BENCHMARK_SCHEMA_VERSION: number;
export const DEFAULT_WARMUP_FRAMES: number;
export interface ProductPresetContract {
  readonly id: string;
  readonly mode: '2d-gpu' | '3d-pbf' | '3d-flex';
  readonly preset: 'low' | 'med' | 'high' | 'ultra';
  readonly controls: Readonly<Record<string, string | number>>;
  readonly effective: Readonly<Record<string, number>>;
  readonly query: Readonly<Record<string, string>>;
}
export const PRODUCT_PRESET_CONTRACT: readonly ProductPresetContract[];
export const PRODUCT_PRESET_SCENE_IDS: readonly string[];
export const BENCHMARK_SCENES: readonly BenchmarkScene[];
export const DEFAULT_BENCHMARK_SCENE_IDS: readonly string[];
export function summarizeNumbers(samples: readonly number[] | null | undefined): {
  count: number; min: number; p50: number; p95: number; max: number; mean: number;
};
export interface BenchmarkVariation {
  count: number;
  mean: number;
  stddev: number;
  cvPct: number;
  rangePct: number;
  tolerancePct: number;
  stable: boolean | null;
}
export function summarizeVariation(
  samples: readonly number[] | null | undefined,
  tolerancePct?: number,
): BenchmarkVariation;
export function benchmarkSeed(baseSeed: number, sceneId: string, runIndex: number): number;
export function benchmarkScenePath(
  scene: BenchmarkScene,
  forceSoftware?: boolean,
  warmupFrames?: number,
  extraQuery?: Readonly<Record<string, string | number>>,
): string;
export function createBenchmarkReport(input: {
  runs: readonly Record<string, any>[];
  environment?: Record<string, unknown>;
  baseSeed?: number;
  runsPerScene?: number;
  warmupFrames?: number;
}): Record<string, any>;
export function createBenchmarkSummary(
  report: Record<string, any>,
  tolerancePct?: number,
): Record<string, any>;
