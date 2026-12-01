import { describe, expect, it } from 'vitest';
import { percentileNearestRank, reportPerformanceBudget } from '../scripts/next-performance-budget-core.mjs';

const budgets = {
  schemaVersion: 1 as const,
  deviceKey: 'test-device',
  passes: [
    { name: 'clear', p95Ms: 1, minimumSamples: 3 },
    { name: 'copy', p95Ms: 2, minimumSamples: 3 },
    { name: 'shade', p95Ms: 3, minimumSamples: 3 },
  ],
};
const profile = {
  schemaVersion: 1 as const,
  deviceKey: 'test-device',
  complete: true,
  passes: [
    { name: 'clear', samplesMs: [0, 0.2, 0.4] },
    { name: 'copy', samplesMs: [0.5, 1, 1.5] },
    { name: 'shade', samplesMs: [1, 2, 2.5] },
  ],
};

describe('RF-13 per-pass budget report', () => {
  it('reports three measured cases without asserting a total GPU cost', () => {
    const result = reportPerformanceBudget(profile, budgets);
    expect(result.rows.map((row) => row.status)).toEqual(['within-budget', 'within-budget', 'within-budget']);
    expect(result.assessed).toBe(true);
    expect(result.passed).toBeNull();
    expect(result.rows[0].p95Ms).toBe(0.4);
    expect('totalGpuMs' in result).toBe(false);
  });
  it('makes a failed L2 decision only when explicitly requested', () => {
    const slow = structuredClone(profile);
    slow.passes[1].samplesMs = [1, 2, 3];
    expect(reportPerformanceBudget(slow, budgets).passed).toBeNull();
    const result = reportPerformanceBudget(slow, budgets, { gate: true });
    expect(result.passed).toBe(false);
    expect(result.rows[1].status).toBe('over-budget');
  });
  it('does not compare devices, partial captures, or insufficient samples', () => {
    expect(
      reportPerformanceBudget({ ...profile, deviceKey: 'other' }, budgets, { gate: true }).rows[0].reason,
    ).toBe('device-mismatch');
    expect(
      reportPerformanceBudget({ ...profile, complete: false }, budgets, { gate: true }).rows[0].reason,
    ).toBe('incomplete-profile');
    expect(
      reportPerformanceBudget({ ...profile, passes: [{ name: 'clear', samplesMs: [0] }] }, budgets, {
        gate: true,
      }).rows[0].reason,
    ).toBe('insufficient-samples');
    const additional = reportPerformanceBudget(
      { ...profile, passes: [...profile.passes, { name: 'unbudgeted', samplesMs: [0, 0, 0] }] },
      budgets,
      { gate: true },
    );
    expect(additional.unbudgetedPasses).toEqual(['unbudgeted']);
    expect(additional.passed).toBe(false);
  });
  it('rejects invalid and duplicate data', () => {
    expect(() => percentileNearestRank([0, Number.NaN], 0.95)).toThrow();
    expect(() =>
      reportPerformanceBudget({ ...profile, passes: [profile.passes[0], profile.passes[0]] }, budgets),
    ).toThrow();
  });
});
