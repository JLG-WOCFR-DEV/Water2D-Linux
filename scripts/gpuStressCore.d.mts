export const GPU_STRESS_SCHEMA_VERSION: number;
export const GPU_STRESS_SCENE_ID: string;
export const GPU_STRESS_MINIMUM_DURATION_MS: number;
export const GPU_STRESS_MINIMUM_FRAMES: number;

export type GpuStressHealth = {
  frameCount: number;
  particleCount: number;
  paused: boolean;
  hidden: boolean;
  fatalGpuError: string | null;
  rendererError: string | null;
  simulationError: string | null;
  [key: string]: unknown;
};

export type GpuStressCheckpoint = {
  elapsedMs: number;
  capturedAt?: string;
  health: GpuStressHealth;
};

export type GpuStressReport = {
  schemaVersion: number;
  kind: string;
  generatedAt: string;
  environment: Record<string, unknown>;
  scene: {
    id: string;
    particleCount: number;
    targetDurationMs: number;
    durationMs: number | null;
    frames: number;
    averageFps: number | null;
    deviceLosses: number;
    checkpoints: GpuStressCheckpoint[];
    finalHealth: GpuStressHealth | null;
    pageErrors: string[];
    consoleErrors: string[];
    failedRequests: string[];
    pageCrashes: string[];
    failures: string[];
    screenshot: Record<string, unknown> | null;
  };
  decision: {
    passed: boolean;
    gates: Record<string, boolean>;
    reasons: string[];
  };
};

export function createGpuStressReport(input: {
  generatedAt?: string;
  startedAt: number;
  endedAt: number;
  targetDurationMs: number;
  environment: Record<string, unknown>;
  particleCount: number;
  checkpoints?: GpuStressCheckpoint[];
  pageErrors?: string[];
  consoleErrors?: string[];
  failedRequests?: string[];
  pageCrashes?: string[];
  screenshot?: Record<string, unknown> | null;
}): GpuStressReport;
