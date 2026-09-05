export interface SolverIterationEvidenceSet {
  cross: unknown;
  longrun: unknown;
  tractionPbf: unknown;
  tractionClamped: unknown;
  scale: unknown;
}

export const SOLVER_ITERATION_MATRIX_SCHEMA_VERSION: number;
export const SOLVER_ITERATION_THRESHOLDS: Readonly<Record<string, unknown>>;
export function createSolverIterationMatrix(options: {
  evidence: Record<2 | 3 | 4, SolverIterationEvidenceSet>;
  thresholds?: typeof SOLVER_ITERATION_THRESHOLDS;
  generatedAt?: string;
  sources?: unknown;
}): any;
