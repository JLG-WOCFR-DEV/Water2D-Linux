import { expect, it } from 'vitest';
import { PaceGovernor } from '../src/next/liquid/pace';

function fixture(tier: 'low' | 'default' | 'high' = 'default') {
  const governor = new PaceGovernor(tier);
  let nowMs = 0,
    simSeconds = 0;
  const sample = (
    wallMs: number,
    ratio: number,
    options: { paused?: boolean; visible?: boolean; rate?: number } = {},
  ) => {
    nowMs += wallMs;
    simSeconds += (wallMs / 1000) * ratio;
    return governor.sample({ nowMs, simSeconds, paused: false, visible: true, rate: 1, ...options });
  };
  sample(0, 0);
  const run = (seconds: number, ratio: number, options = {}) => {
    for (let i = 0; i < seconds * 20; i++) sample(50, ratio, options);
    return governor.status();
  };
  return { governor, sample, run };
}

it('measures a full sliding window and requires five continuous slow seconds after warmup', () => {
  const f = fixture();
  expect(f.run(1, 0.5).realTimeRatio).toBeNull();
  expect(f.run(1, 0.5)).toMatchObject({ framesPerSecond: 20, suggestedTier: null });
  expect(f.governor.status().realTimeRatio).toBeCloseTo(0.5, 10);
  expect(f.run(4.95, 0.5).suggestedTier).toBeNull();
  expect(f.sample(50, 0.5)).toMatchObject({ tier: 'default', suggestedTier: 'low' });
  expect(f.run(3, 1).realTimeRatio).toBeCloseTo(1, 10);
});
it('resets the pending offer on recovery and uses 0.9 / five seconds to withdraw an existing offer', () => {
  const f = fixture();
  f.run(5, 0.7);
  f.run(3, 1);
  expect(f.run(4, 0.7).suggestedTier).toBeNull();
  expect(f.run(4, 0.7).suggestedTier).toBe('low');
  expect(f.run(8, 0.85).suggestedTier).toBe('low');
  expect(f.run(4, 1).suggestedTier).toBe('low');
  expect(f.run(4, 1).suggestedTier).toBeNull();
});
it('does not count a pause, manual steps or hidden time, including a complete hide/show between frames', () => {
  for (const options of [{ paused: true }, { visible: false }]) {
    const f = fixture();
    f.run(5, 0.5);
    expect(f.sample(60_000, 0.001, options)).toMatchObject({
      realTimeRatio: null,
      framesPerSecond: null,
      suggestedTier: null,
    });
    expect(f.run(6, 0.5).suggestedTier).toBeNull();
    expect(f.run(2, 0.5).suggestedTier).toBe('low');
  }
  const f = fixture();
  f.run(5, 0.5);
  f.governor.reset(); // visibilitychange resets even when there is no hidden animation frame
  expect(f.sample(60_000, 0).realTimeRatio).toBeNull();
  expect(f.run(6, 0.5).suggestedTier).toBeNull();
});
it('reports intentional slow motion without suggesting a lower tier or mixing playback rates', () => {
  for (const rate of [0.5, 0.25, 0.1]) {
    const f = fixture();
    const value = f.run(20, rate, { rate });
    expect(value.realTimeRatio).toBeCloseTo(rate, 10);
    expect(value.suggestedTier).toBeNull();
    expect(f.sample(50, 0.5).realTimeRatio).toBeNull();
    expect(f.run(6, 0.5).suggestedTier).toBeNull();
  }
});
it('offers one tier at a time, never changes capacity, and has no tier below low', () => {
  expect(fixture('high').run(8, 0.5)).toMatchObject({ tier: 'high', suggestedTier: 'default' });
  expect(fixture('default').run(8, 0.5)).toMatchObject({ tier: 'default', suggestedTier: 'low' });
  expect(fixture('low').run(20, 0.2)).toMatchObject({ tier: 'low', suggestedTier: null });
});
it('does not treat the exact 0.8 boundary or a brief dip as sustained underperformance', () => {
  const f = fixture();
  expect(f.run(20, 0.8).suggestedTier).toBeNull();
  f.run(3, 0.4);
  expect(f.run(4, 1).suggestedTier).toBeNull();
  f.run(8, 0.5);
  expect(f.run(10, 0.9).suggestedTier).toBeNull();
});
it('keeps an existing offer through pause and clears the measurement epoch on rewind', () => {
  const f = fixture();
  f.run(8, 0.5);
  expect(f.sample(60_000, 0, { paused: true }).suggestedTier).toBe('low');
  expect(
    f.governor.sample({ nowMs: 100_000, simSeconds: 0, rate: 1, paused: false, visible: true }).realTimeRatio,
  ).toBeNull();
});
it('weights partial window intervals and counts a slow visible frame without clamping its wall time', () => {
  const f = fixture();
  f.sample(750, 1);
  f.sample(1250, 0.5);
  expect(f.governor.status()).toMatchObject({ realTimeRatio: 0.6875, framesPerSecond: 1 });
  expect(f.sample(1000, 0.25).realTimeRatio).toBeCloseTo(0.375, 10);
  expect(f.sample(5000, 0.1).realTimeRatio).toBeCloseTo(0.1, 10);
});
