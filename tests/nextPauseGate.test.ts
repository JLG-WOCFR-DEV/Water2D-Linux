import { describe, expect, it } from 'vitest';
import {
  PAUSE_TAA_STABLE_FRAMES,
  shouldSkipPausedRender,
  type PauseGateState,
} from '../src/next/liquid/runtime';

const settled = (patch: Partial<PauseGateState> = {}): PauseGateState => ({
  paused: true,
  quanta: 0,
  dirty: false,
  stableFrames: PAUSE_TAA_STABLE_FRAMES,
  taa: true,
  probeNeedsRead: false,
  surfaceNeedsRead: false,
  bodyPolling: false,
  ...patch,
});

describe('N5 paused idle-submission gate (shouldSkipPausedRender)', () => {
  it('skips GPU submissions once paused and temporally converged', () => {
    expect(shouldSkipPausedRender(settled())).toBe(true);
    expect(shouldSkipPausedRender(settled({ taa: false, stableFrames: 1 }))).toBe(true);
  });

  it('keeps rendering until TAA/TAAU converges (16 frames with TAA, 1 frame without)', () => {
    expect(shouldSkipPausedRender(settled({ stableFrames: 0 }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ stableFrames: PAUSE_TAA_STABLE_FRAMES - 1 }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ taa: false, stableFrames: 0 }))).toBe(false);
  });

  it('never skips while running, stepping, dirty, or awaiting probe/surface/body readbacks', () => {
    expect(shouldSkipPausedRender(settled({ paused: false }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ quanta: 1 }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ dirty: true }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ probeNeedsRead: true }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ surfaceNeedsRead: true }))).toBe(false);
    expect(shouldSkipPausedRender(settled({ bodyPolling: true }))).toBe(false);
  });
});
