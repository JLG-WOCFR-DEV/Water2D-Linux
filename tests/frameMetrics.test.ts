import { expect, it } from 'vitest';
import { FrameMetrics } from '../src/frameMetrics';

it('counts completed work independently of rAF and retains bounded, detached samples', () => {
  const metrics = new FrameMetrics(2);
  for (let i = 1; i <= 3; i++) {
    metrics.animationFrame(i * 16, 16);
    metrics.completed({
      startedAt: i * 20,
      completedAt: i * 20 + 8,
      physicsWallMs: 4,
      cpuEncodeMs: 2,
      telemetryWaitMs: 1,
      ticks: i,
    });
  }
  const state = metrics.read();
  expect(state.frames.map((f) => [f.id, f.totalMs, f.ticks])).toEqual([
    [2, 8, 2],
    [3, 8, 3],
  ]);
  expect(state.firstRetainedId).toBe(2);
  expect(state.raf).toHaveLength(2);
  state.frames[0].totalMs = 999;
  expect(metrics.read(2).frames).toHaveLength(1);
  expect(metrics.read().frames[0].totalMs).toBe(8);
  metrics.completed({
    startedAt: 10,
    completedAt: 9,
    physicsWallMs: 0,
    cpuEncodeMs: 0,
    telemetryWaitMs: 0,
    ticks: 0,
  });
  expect(metrics.read().lastId).toBe(3);
});
