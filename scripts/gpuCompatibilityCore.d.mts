export type GpuCompatibilityGate = {
  state: 'pass' | 'fail' | 'missing';
  reason: string;
  metrics: Record<string, unknown>;
};

export type GpuCompatibilityRecord = {
  family: 'nvidia' | 'amd' | 'intel' | 'apple';
  label?: string;
  status: 'qualified' | 'partial' | 'failed' | 'unavailable';
  probe: Record<string, unknown> | null;
  adapter: Record<string, unknown> | null;
  browser: string | null;
  sources: Record<string, string>;
  gates: Record<string, GpuCompatibilityGate>;
  missing: string[];
  failures: string[];
};

export const GPU_COMPATIBILITY_SCHEMA_VERSION: number;
export const GPU_FAMILIES: ReadonlyArray<Readonly<{ id: GpuCompatibilityRecord['family']; label: string }>>;
export const GPU_COMPATIBILITY_GATE_IDS: ReadonlyArray<string>;
export const GPU_COMPATIBILITY_REQUIREMENTS: Readonly<{
  selftestSceneIds: ReadonlyArray<string>;
  presetSceneIds: ReadonlyArray<string>;
  visualSceneIds: ReadonlyArray<string>;
  minimumVisualRunsPerScene: number;
  scaleSceneId: string;
  minimumScaleRuns: number;
  maximumScaleFrameP95Ms: number;
  longrunScenes: ReadonlyArray<string>;
  minimumLongrunSteps: number;
  stressSceneId: string;
  minimumStressDurationMs: number;
  minimumStressFrames: number;
  solverIterationBudgets: ReadonlyArray<number>;
  rendererSwitchSceneId: string;
  rendererSwitchFrom: string;
  rendererSwitchTo: string;
  heightfieldResolution: number;
  maximumHeightfieldCombinedGpuP95Ms: number;
}>;

export function normalizeGpuFamily(value: unknown): GpuCompatibilityRecord['family'] | null;
export function familyFromEnvironment(environment: unknown): GpuCompatibilityRecord['family'] | null;
export function evaluatePresetSmoke(report: unknown): GpuCompatibilityGate;
export function normalizeImportedGpuCompatibilityRecord(record: GpuCompatibilityRecord): GpuCompatibilityRecord;
export function evaluateGpuCompatibilityRecord(input: {
  family?: string | null;
  probe?: Record<string, unknown> | null;
  evidence?: Record<string, unknown>;
  sources?: Record<string, string>;
}): GpuCompatibilityRecord;
export function createGpuCompatibilityMatrix(input?: {
  records?: GpuCompatibilityRecord[];
  generatedAt?: string;
}): {
  schemaVersion: number;
  kind: string;
  generatedAt: string;
  requirements: typeof GPU_COMPATIBILITY_REQUIREMENTS;
  families: GpuCompatibilityRecord[];
  totals: Record<string, number>;
  decision: {
    passed: boolean;
    reasons: string[];
    qualified: string[];
    partial: string[];
    failed: string[];
    unavailable: string[];
    solverIterationRecommendations: Record<string, string | null>;
    solverIterationConsensus: string | null;
  };
};
