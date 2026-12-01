import { describe, expect, it } from 'vitest';
import { MIN_RENDER_SCALE, sceneSize, taaJitter } from '../src/next/render/core/WaterRenderer';
import { renderScaleFor } from '../src/next/liquid/runtime';

describe('F1 render scale', () => {
  it('traces one pixel per CSS pixel: full size at DPR 1, a quarter of the pixels at DPR 2', () => {
    expect(renderScaleFor(1, null)).toBe(1);
    expect(renderScaleFor(2, null)).toBe(0.5);
    expect(renderScaleFor(1.5, null)).toBeCloseTo(2 / 3, 12);
    // The canvas itself is clamped to DPR 2, so a DPR 3 phone traces a quarter of its canvas, not a ninth.
    expect(renderScaleFor(3, null)).toBe(0.5);
    expect(renderScaleFor(0.5, null)).toBe(1);
  });

  it('accepts a comparison override in (0, 1] only', () => {
    expect(renderScaleFor(2, '1')).toBe(1);
    expect(renderScaleFor(2, '0.75')).toBe(0.75);
    for (const bad of ['0', '-1', '1.5', 'abc', '']) expect(renderScaleFor(2, bad)).toBe(0.5);
  });

  it('sizes the traced scene within [MIN_RENDER_SCALE, 1] of the display, never below one pixel', () => {
    expect(sceneSize(2560, 1600, 1)).toEqual([2560, 1600]);
    expect(sceneSize(2560, 1600, 0.5)).toEqual([1280, 800]);
    expect(sceneSize(2560, 1600, 0.01)).toEqual([2560 * MIN_RENDER_SCALE, 1600 * MIN_RENDER_SCALE]);
    expect(sceneSize(2560, 1600, 4)).toEqual([2560, 1600]);
    expect(sceneSize(2560, 1600, Number.NaN)).toEqual([2560, 1600]);
    expect(sceneSize(1, 1, 0.25)).toEqual([1, 1]);
  });

  it('keeps the eight-point Halton jitter at full size and extends it to sixteen when upsampling', () => {
    const full = Array.from({ length: 16 }, (_, i) => taaJitter(i, false));
    const up = Array.from({ length: 16 }, (_, i) => taaJitter(i, true));
    expect(full.slice(8)).toEqual(full.slice(0, 8));
    expect(up.slice(0, 8)).toEqual(full.slice(0, 8));
    expect(new Set(up.map((point) => point.join())).size).toBe(16);
    for (const [x, y] of up) {
      expect(Math.abs(x)).toBeLessThan(0.5);
      expect(Math.abs(y)).toBeLessThan(0.5);
    }
    expect(taaJitter(0, false)).toEqual([0, 1 / 3 - 0.5]);
  });
});
