export const GPU_QUALIFICATION_PACK_SCHEMA_VERSION: number;
export const GPU_QUALIFICATION_STRESS_DURATION_MS: number;
export const GPU_QUALIFICATION_JEAN_COMMIT: string;
export const GPU_QUALIFICATION_FAMILIES: ReadonlyArray<string>;
export const GPU_QUALIFICATION_BUDGETS: ReadonlyArray<number>;

export function gpuQualificationOptionsFromEnvironment(environment?: Record<string, string | undefined>): {
  family: string | undefined;
  chromiumPath: string | undefined;
  jeanRoot: string | undefined;
  outputDir: string | undefined;
};

export interface GpuQualificationPackOptions {
  family: string;
  chromiumPath: string;
  jeanRoot: string;
  outputDir: string;
  baselineDir?: string;
  billboardBaselineDir?: string;
  heightfieldBaselineDir?: string;
  manifestPath?: string;
  stressDurationMs?: number;
  stressCheckpointMs?: number;
}

export interface NormalizedGpuQualificationPackOptions extends GpuQualificationPackOptions {
  expectedJeanCommit: string;
  baselineDir: string;
  billboardBaselineDir: string;
  heightfieldBaselineDir: string;
  manifestPath: string;
  stressDurationMs: number;
  stressCheckpointMs: number;
}

export function normalizeGpuQualificationOptions(options?: Partial<GpuQualificationPackOptions>): NormalizedGpuQualificationPackOptions;
export function validateJeanQualificationProvenance(input: { commit?: string; status?: string }): {
  commit: string;
  clean: true;
};
export function createGpuQualificationPlan(options: GpuQualificationPackOptions): {
  schemaVersion: number;
  options: NormalizedGpuQualificationPackOptions;
  reports: Record<string, any>;
  steps: ReadonlyArray<{
    id: string;
    npmArgs: ReadonlyArray<string>;
    outputs: ReadonlyArray<string>;
    requiresBrowser: boolean;
  }>;
};
