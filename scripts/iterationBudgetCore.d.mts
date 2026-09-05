export const ITERATION_BUDGET_THRESHOLDS: Readonly<{
  minimumWallP95GainPct: number;
  maximumDensityDeltaPoints: number;
  requiredSteadyWindows: number;
  requiredLongrunSteps: number;
}>;

export function evaluateIterationBudgetCandidate(input: {
  baselineCross: Record<string, any>;
  candidateCross: Record<string, any>;
  baselineLongrun: Record<string, any>;
  candidateLongrun: Record<string, any>;
  thresholds?: typeof ITERATION_BUDGET_THRESHOLDS;
}): Record<string, any>;
