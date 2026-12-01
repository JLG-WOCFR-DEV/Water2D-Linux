import { describe, expect, it } from 'vitest';
import {
  DYNAMIC_SCALE_FLOOR,
  DYNAMIC_SCALE_STEP,
  DynamicRenderScale,
  WINDOW_FRAMES,
} from '../src/next/liquid/dynamicScale';

/** Feeds `windows` windows of display intervals from `ms(scale)`; returns the scale after each window. */
function run(controller: DynamicRenderScale, windows: number, ms: (scale: number) => number): number[] {
  const scales: number[] = [];
  for (let w = 0; w < windows; w++) {
    for (let f = 0; f < WINDOW_FRAMES; f++) controller.sample(ms(controller.scale));
    scales.push(controller.scale);
  }
  return scales;
}
const VSYNC = 1000 / 60;
/** A frame paid in pixels: GPU time grows with the traced area, rounded up to the next vsync. */
const fillBound = (msAtHalf: number) => (scale: number) =>
  Math.ceil((msAtHalf * (scale / 0.5) ** 2) / VSYNC - 1e-9) * VSYNC;

describe('F1b dynamic render scale', () => {
  it('stays at the ceiling while the frames keep 60 i/s, at 60 Hz and at 120 Hz', () => {
    expect(run(new DynamicRenderScale(0.5), 40, () => VSYNC).every((scale) => scale === 0.5)).toBe(true);
    expect(run(new DynamicRenderScale(0.5), 40, () => VSYNC / 2).every((scale) => scale === 0.5)).toBe(true);
  });

  it('lowers the scale one step per slow window, skipping the window right after a change, never below the floor', () => {
    const scales = run(new DynamicRenderScale(0.5), 6, () => 20);
    expect(scales.slice(0, 3)).toEqual([
      0.5 - DYNAMIC_SCALE_STEP,
      0.5 - DYNAMIC_SCALE_STEP,
      0.5 - 2 * DYNAMIC_SCALE_STEP,
    ]);
    expect(Math.min(...scales)).toBe(DYNAMIC_SCALE_FLOOR);
  });

  it('settles where a fill-bound frame fits the budget, without oscillating for ever', () => {
    // 20 ms at 0.5 (50 i/s, as Canard at DPR 2): the budget holds below about 0.45.
    const controller = new DynamicRenderScale(0.5);
    const scales = run(controller, 400, fillBound(18.5));
    const late = scales.slice(-200);
    expect(Math.max(...late)).toBeLessThanOrEqual(0.5);
    expect(Math.min(...late)).toBeGreaterThanOrEqual(DYNAMIC_SCALE_FLOOR);
    // Raises are tried less and less often: over the last 200 windows (100 s) at most a few slow windows.
    const slowWindows = late.filter((scale) => fillBound(18.5)(scale) > VSYNC).length;
    expect(slowWindows).toBeLessThanOrEqual(8);
  });

  it('returns to the ceiling when the floor saves nothing (the frame is not paid in pixels)', () => {
    const controller = new DynamicRenderScale(0.5);
    const scales = run(controller, 16, () => 25);
    expect(scales).toContain(DYNAMIC_SCALE_FLOOR);
    expect(scales.at(-1)).toBe(0.5);
    // And it holds there instead of sliding down again at once.
    expect(run(controller, 20, () => 25).every((scale) => scale === 0.5)).toBe(true);
  });

  it('stays low when the floor fits the budget even if a window there is slow now and then', () => {
    // Canard at DPR 2: 50 i/s at 0.5, 59 i/s at 0.4 (one slow window in four), as measured.
    let window = 0;
    const ms = (scale: number) =>
      scale > 0.42 ? 20 : Math.floor(window++ / WINDOW_FRAMES) % 4 === 0 ? 17.8 : VSYNC;
    const scales = run(new DynamicRenderScale(0.5), 200, ms);
    expect(scales.filter((scale) => scale === 0.5).length).toBeLessThan(20);
  });

  it('climbs back to the ceiling once the load is gone', () => {
    const controller = new DynamicRenderScale(0.5);
    run(controller, 3, () => 20);
    expect(controller.scale).toBeLessThan(0.5);
    run(controller, 30, () => VSYNC);
    expect(controller.scale).toBe(0.5);
  });

  it('ignores gaps (hidden tab, main-thread stall) and restarts at a new ceiling', () => {
    const controller = new DynamicRenderScale(0.5);
    for (let f = 0; f < 5 * WINDOW_FRAMES; f++) controller.sample(f % 2 ? 1000 : VSYNC);
    expect(controller.scale).toBe(0.5);
    run(controller, 2, () => 20);
    controller.reset(1);
    expect(controller.scale).toBe(1);
    expect(controller.floor).toBe(DYNAMIC_SCALE_FLOOR);
  });
});
