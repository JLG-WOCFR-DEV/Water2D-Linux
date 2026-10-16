export interface CompareOptions {
  base: string; chromium: string; settleSeconds: number; legacyRoute: string; out: string; only: string[]; help?: boolean;
}
export interface CaptureTarget {
  kind: 'next' | 'legacy'; id: string; title: string; route: string; file: string;
}
export interface CaptureResult extends Omit<CaptureTarget, 'file'> {
  file: string | null; ready: boolean; errors: string[]; error?: string; visibility?: string;
  visibilityBefore?: string; readyMs?: number; settleActualMs?: number; capturedAt?: string;
  clip?: { x: number; y: number; width: number; height: number };
}
export interface ComparisonMetadata {
  base: string; settleSeconds: number; startedAt: string; finishedAt?: string;
  browserVersion?: string; commandCommit?: string | null; adapter?: Record<string, string> | null;
}
export interface ComparisonReport extends ComparisonMetadata {
  schemaVersion: number; viewport: { width: number; height: number }; legacyEquivalent: false;
  plan: readonly CaptureTarget[]; captures: readonly CaptureResult[]; exitCode: number;
}
export const DEFAULT_COMPARE_OPTIONS: Readonly<Omit<CompareOptions, 'only' | 'help'>>;
export class CompareUsageError extends Error {}
export const COMPARE_READY_TIMEOUT_MS: number;
export function parseCompareArgs(args: readonly string[]): CompareOptions;
export function gateSceneIdsFromSource(source: string): string[];
export function capturePlan(options: CompareOptions, ids: readonly string[], experiences: readonly { id: string; title: { fr: string } }[]): CaptureTarget[];
export function comparisonExitCode(plan: readonly CaptureTarget[], captures: readonly CaptureResult[]): number;
export function createComparisonReport(metadata: ComparisonMetadata, plan: readonly CaptureTarget[], captures: readonly CaptureResult[]): ComparisonReport;
export function comparisonJson(report: ComparisonReport): string;
export function createComparisonHtml(report: ComparisonReport): string;
