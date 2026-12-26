import { describe, expect, it } from 'vitest';
import {
  CONTEMPLATIVE_MAX_PITCH,
  CONTEMPLATIVE_MIN_PITCH,
  CONTEMPLATIVE_YAW_PERIOD_S,
  CONTEMPLATIVE_YAW_RAD,
  ContemplativeDrift,
} from '../src/next/liquid/contemplative';

describe('ContemplativeDrift (feat/contemplatif)', () => {
  it('starts from the exact current camera angle with zero jump and sweeps smoothly', () => {
    const drift = new ContemplativeDrift(0.55, 0.38);
    expect(drift.step(0)).toEqual({ yaw: 0.55, pitch: 0.38 });

    // Step a quarter yaw period (12 s in 0.05 s increments): reaches baseYaw + CONTEMPLATIVE_YAW_RAD.
    let pose = { yaw: 0.55, pitch: 0.38 };
    const steps = Math.round((CONTEMPLATIVE_YAW_PERIOD_S / 4) / 0.05);
    for (let i = 0; i < steps; i++) pose = drift.step(0.05);
    expect(pose.yaw).toBeCloseTo(0.55 + CONTEMPLATIVE_YAW_RAD, 3);
    expect(pose.pitch).toBeGreaterThanOrEqual(CONTEMPLATIVE_MIN_PITCH);
    expect(pose.pitch).toBeLessThanOrEqual(CONTEMPLATIVE_MAX_PITCH);
  });

  it('clamps huge frame gaps and pitch bounds cleanly', () => {
    const low = new ContemplativeDrift(0, 0.02);
    expect(low.step(5.0).pitch).toBeGreaterThanOrEqual(CONTEMPLATIVE_MIN_PITCH);
    expect(low.seconds).toBeCloseTo(0.1, 6);

    const high = new ContemplativeDrift(0, 1.5);
    expect(high.step(0.05).pitch).toBeLessThanOrEqual(CONTEMPLATIVE_MAX_PITCH);
  });

  it('reanchors seamlessly without jumping when the user moves the camera', () => {
    const drift = new ContemplativeDrift(0.2, 0.4);
    for (let i = 0; i < 60; i++) drift.step(0.05);
    expect(drift.seconds).toBeGreaterThan(2);

    drift.reanchor(1.25, 0.6);
    expect(drift.seconds).toBe(0);
    expect(drift.step(0)).toEqual({ yaw: 1.25, pitch: 0.6 });
  });
});
