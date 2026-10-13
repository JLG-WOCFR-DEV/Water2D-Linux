export interface PerformancePassSamples {
  readonly name: string;
  readonly samplesMs: readonly number[];
}
export interface PerformanceProfile {
  readonly schemaVersion: 1;
  readonly deviceKey: string;
  readonly complete: boolean;
  readonly passes: readonly PerformancePassSamples[];
}
export interface PerformancePassBudget {
  readonly name: string;
  readonly p95Ms: number;
  readonly minimumSamples: number;
}
export interface PerformanceBudgets {
  readonly schemaVersion: 1;
  readonly deviceKey: string;
  readonly passes: readonly PerformancePassBudget[];
}
export interface PerformanceBudgetRow {
  readonly name: string;
  readonly count: number;
  readonly minimumSamples: number;
  readonly p95Ms: number | null;
  readonly budgetP95Ms: number;
  readonly status: 'within-budget' | 'over-budget' | 'unassessed';
  readonly reason: 'device-mismatch' | 'incomplete-profile' | 'insufficient-samples' | null;
}
export interface PerformanceBudgetReport {
  readonly schemaVersion: 1;
  readonly mode: 'L2-gate' | 'report-only';
  readonly deviceKey: string;
  readonly budgetDeviceKey: string;
  readonly profileComplete: boolean;
  readonly assessed: boolean;
  readonly withinBudget: boolean;
  readonly passed: boolean | null;
  readonly rows: readonly PerformanceBudgetRow[];
  readonly unbudgetedPasses: readonly string[];
  readonly note: string;
}
export function percentileNearestRank(values: readonly number[], percentile: number): number;
export function reportPerformanceBudget(
  profile: PerformanceProfile,
  budgets: PerformanceBudgets,
  options?: { gate?: boolean },
): PerformanceBudgetReport;
