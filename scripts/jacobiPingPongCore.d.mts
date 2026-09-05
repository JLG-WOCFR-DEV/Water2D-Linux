export const JACOBI_PING_PONG_THRESHOLDS: Readonly<{
  minimumWallP95GainPct: number;
  maximumDensityDeltaPoints: number;
  requiredSteadyWindows: number;
  requiredLongrunSteps: number;
  requiredCorrections: number;
}>;

export function evaluateJacobiPingPongCandidate(input: {
  baselineCross: Record<string, any>;
  candidateCross: Record<string, any>;
  baselineLongrun: Record<string, any>;
  candidateLongrun: Record<string, any>;
  thresholds?: typeof JACOBI_PING_PONG_THRESHOLDS;
}): Record<string, any>;
