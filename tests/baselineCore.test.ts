import { describe, expect, it } from 'vitest';
import { compareRuns, measurementLimits, timingSummary } from '../scripts/baselineCore.mjs';

describe('baseline evidence', () => {
  it('keeps missing and invalid timestamps distinct from zero', () => {
    expect(timingSummary([])).toBeNull();
    expect(timingSummary([0, 2])).toBeNull();
    expect(timingSummary([2, NaN])).toBeNull();
  });
  it('reports a long tail without hiding it in an average', () => {
    const summary = timingSummary([...Array(90).fill(2), ...Array(10).fill(40)]);
    expect(summary).toEqual({ samples: 100, p50: 2, p95: 40, mean: 5.8 });
  });
  it('retains a returned zero duration while refusing absent timing arrays', () => {
    expect(timingSummary([0, 2], { allowZero: true })).toEqual({ samples: 2, p50: 0, p95: 2, mean: 1 });
    expect(timingSummary([], { allowZero: true })).toBeNull();
  });
  it('rejects a missing pass in the second run', () => {
    expect(compareRuns({ liveFrameMs: { p50: 10, p95: 20 }, gpuPassMs: { solve: { p50: 3, p95: 4 } } },
      { liveFrameMs: { p50: 10, p95: 20 }, gpuPassMs: {} }).ok).toBe(false);
  });
  it('checks both tail and median with the declared first-run denominator', () => {
    const first = { liveFrameMs: { p50: 10, p95: 20 }, gpuPassMs: { solve: { p50: 3, p95: 4 } } };
    expect(compareRuns(first, { ...first, liveFrameMs: { p50: 10.5, p95: 25 } }).ok).toBe(false);
    expect(compareRuns(first, { ...first, liveFrameMs: { p50: 10.5, p95: 21 } }).ok).toBe(true);
  });
  it('refuses to qualify a short or concurrent campaign', () => {
    const limits = measurementLimits({ appleMetal: true, isolated: false, liveFrameMs: { samples: 599 },
      profileComplete: true, gpuTimelineComplete: true, gpuPassMs: { solve: { samples: 599 } }, memory: { residentBytes: 1024 } });
    expect(limits).toHaveLength(3);
  });
  it('requires endpoints from a shared device even when every duration is present', () => {
    const scene = { appleMetal: true, isolated: true, liveFrameMs: { samples: 600 },
      profileComplete: true, gpuPassMs: { solve: { samples: 600 } }, memory: { residentBytes: 1024 } };
    expect(measurementLimits(scene)).toEqual(['Bornes temporelles GPU absentes ou appareils distincts']);
    expect(measurementLimits({ ...scene, gpuTimelineComplete: true })).toEqual([]);
  });
});
