export interface GpuSelftestValidation {
  ok: boolean;
  reasons: string[];
}

export function validateGpuSelftestResult(result: unknown): GpuSelftestValidation;
