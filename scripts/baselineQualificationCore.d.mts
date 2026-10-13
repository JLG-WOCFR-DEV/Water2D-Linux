export const RF03_SCENES: readonly string[];
export interface QualificationReport {
  schema: number;
  status: 'pass' | 'fail';
  scope: string;
  rf03Closed: boolean;
  frames: number;
  tolerance: number;
  failures: string[];
  scenes: Array<{ id: string; status: string; failures: string[]; repeatability: {
    tolerance: number; ok: boolean; comparisons: Array<{ metric: string; first: number | null; second: number | null; relativeDifference: number | null; ok: boolean }>;
  } }>;
  remainingReview: string[];
}
export function validateBaselineRaw(scene: unknown, packet: unknown): string[];
export function qualifyBaselineRuns(first: unknown, second: unknown, rawByRun?: Array<Record<string, unknown>>): QualificationReport;
