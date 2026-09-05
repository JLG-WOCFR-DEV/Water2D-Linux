export const IPBF_TRACTION_THRESHOLDS: Readonly<Record<string, number>>;
export function evaluateIpbfTractionCandidate(input: {
  pbfReport: Record<string, any>;
  clampedReport: Record<string, any>;
  interiorReport: Record<string, any>;
  thresholds?: Readonly<Record<string, number>>;
}): Record<string, any>;
