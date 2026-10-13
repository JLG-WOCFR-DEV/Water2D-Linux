import { describe, expect, it } from 'vitest';
import { captureStatus, compareRuns, concurrentPortlyLoads, measurementLimits, sourceDifferences, timingSummary } from '../scripts/baselineCore.mjs';

describe('baseline evidence', () => {
  it('counts other jobs in the same repository and excludes only the measured server and unique capture job', () => {
    const target = { id: 'water', state: 'running', directory: '/repo/.', port: 4186, command: 'npm run dev' };
    const sibling = { id: 'preview', state: 'running', directory: '/repo', port: 4187, command: 'npm run preview' };
    const capture = { id: 'capture', state: 'running', directory: '/repo', command: 'node baseline-capture.mjs' };
    const other = { id: 'other', state: 'running', directory: '/elsewhere', command: 'npm run dev' };
    const status = { projects: [{ servers: [target, sibling, other] }], temporaryServers: [capture] };
    const options = { cwd: '/repo', base: 'http://127.0.0.1:4186', selfCommand: capture.command };
    expect(concurrentPortlyLoads(status, options).map(load => load.id)).toEqual(['other', 'preview']);
    expect(concurrentPortlyLoads({ projects: [{ servers: [target] }], temporaryServers: [capture] }, options)).toEqual([]);
    expect(concurrentPortlyLoads({ projects: [{ servers: [sibling] }], temporaryServers: [capture] }, options)
      .map(load => load.id)).toEqual(['baseline-target-ambiguous', 'preview']);
    expect(concurrentPortlyLoads({ projects: [{ servers: [target] }], temporaryServers: [capture, { ...capture, id: 'capture-2' }] }, options)
      .map(load => load.id)).toEqual(['capture', 'capture-2']);
  });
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
  it('detects source additions and rejects concurrent or incomplete captures', () => {
    expect(sourceDifferences({ 'src/a.ts': 'a' }, { 'src/a.ts': 'a', 'src/new.ts': 'b' })).toEqual(['src/new.ts']);
    const report = { frames: 600, scenes: Array.from({ length: 12 }, (_, index) => ({ id: String(index), status: 'measured' })),
      isolated: true, concurrentBefore: [], concurrentAfter: [], sourceChanges: [],
      concurrentDuring: Array.from({ length: 12 }, (_, index) => ({
        afterScene: String(index), at: '2026-10-13T10:00:00Z', loads: [] })),
      };
    expect(captureStatus(report)).toBe('measured');
    expect(captureStatus({ ...report, concurrentAfter: [{ name: 'other project' }] })).toBe('unqualified');
    expect(captureStatus({ ...report, concurrentDuring: report.concurrentDuring.slice(1) })).toBe('unqualified');
    expect(captureStatus({ ...report, concurrentDuring: report.concurrentDuring.map((sample, index) =>
      index === 6 ? { ...sample, loads: [{ id: 'transient-project' }] } : sample) })).toBe('unqualified');
    expect(captureStatus({ ...report, concurrentDuring: report.concurrentDuring.map((sample, index) =>
      index === 6 ? { ...sample, error: 'Portly unavailable' } : sample) })).toBe('unqualified');
    expect(captureStatus({ ...report, scenes: report.scenes.slice(1) })).toBe('unqualified');
    expect(captureStatus({ ...report, frames: 30 })).toBe('unqualified');
    expect(captureStatus({ ...report, sourceChanges: ['src/new.ts'] })).toBe('unqualified');
  });
});
