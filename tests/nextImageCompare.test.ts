import { describe, expect, it } from 'vitest';
import { compareRgbaImages, type ImageTolerance } from '../scripts/next-image-compare-core.mjs';

const tolerance: ImageTolerance = {
  minSsim: 0.99,
  maxMeanDeltaE: 0.005,
  maxP95DeltaE: 0.005,
  maxChangedRatio: 0.01,
  changedDeltaE: 0.01,
};
const image = (width: number, height: number, color: [number, number, number, number]) =>
  Uint8Array.from({ length: width * height * 4 }, (_, index) => color[index % 4]);

describe('RF-13 image evidence', () => {
  it('accepts identical opaque pixels with exact SSIM and no perceptual difference', () => {
    const pixels = image(8, 8, [55, 160, 210, 255]);
    const result = compareRgbaImages({
      width: 8,
      height: 8,
      reference: pixels,
      candidate: pixels,
      tolerance,
    });
    expect(result.status).toBe('pass');
    if (!result.metrics) throw Error('metrics missing');
    expect(result.metrics.ssim).toBe(1);
    expect(result.metrics.meanDeltaE).toBe(0);
    expect(result.metrics.changedRatio).toBe(0);
  });

  it('detects a changed color and local checkerboard despite equal global luminance', () => {
    const white = image(8, 8, [255, 255, 255, 255]);
    const black = image(8, 8, [0, 0, 0, 255]);
    const color = compareRgbaImages({ width: 8, height: 8, reference: white, candidate: black, tolerance });
    expect(color.status).toBe('fail');
    if (!color.metrics) throw Error('metrics missing');
    expect(color.metrics.meanDeltaE).toBeGreaterThan(0.9);
    const a = image(8, 8, [0, 0, 0, 255]);
    const b = image(8, 8, [0, 0, 0, 255]);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const v = (x + y) % 2 ? 255 : 0;
        a.set([v, v, v, 255], (y * 8 + x) * 4);
        b.set([255 - v, 255 - v, 255 - v, 255], (y * 8 + x) * 4);
      }
    const texture = compareRgbaImages({ width: 8, height: 8, reference: a, candidate: b, tolerance });
    expect(texture.status).toBe('fail');
    if (!texture.metrics) throw Error('metrics missing');
    expect(texture.metrics.ssim).toBeLessThan(0.1);
  });

  it('uses only selected pixels, including for the local SSIM moments', () => {
    const base = image(8, 8, [30, 60, 90, 255]);
    const changed = base.slice();
    changed.set([255, 0, 0, 255], 0);
    const mask = Uint8Array.from({ length: 64 }, (_, index) => (index === 0 ? 0 : 1));
    const result = compareRgbaImages({
      width: 8,
      height: 8,
      reference: base,
      candidate: changed,
      mask,
      tolerance,
    });
    expect(result.status).toBe('pass');
    if (!result.metrics) throw Error('metrics missing');
    expect(result.metrics.includedPixels).toBe(63);
    expect(result.metrics.meanDeltaE).toBe(0);
    expect(
      compareRgbaImages({
        width: 8,
        height: 8,
        reference: base,
        candidate: changed,
        mask: new Uint8Array(64),
        tolerance,
      }).status,
    ).toBe('unassessed');
  });

  it('composites transparency against a declared background before comparison', () => {
    const transparent = image(1, 1, [255, 0, 0, 0]);
    const black = image(1, 1, [0, 0, 0, 255]);
    expect(
      compareRgbaImages({ width: 1, height: 1, reference: transparent, candidate: black, tolerance }).status,
    ).toBe('pass');
    expect(
      compareRgbaImages({
        width: 1,
        height: 1,
        reference: transparent,
        candidate: black,
        background: [255, 255, 255],
        tolerance,
      }).status,
    ).toBe('fail');
  });

  it('refuses wrong dimensions and missing tolerance remains unassessed', () => {
    const pixels = image(1, 1, [0, 0, 0, 255]);
    expect(() => compareRgbaImages({ width: 2, height: 1, reference: pixels, candidate: pixels })).toThrow();
    expect(() =>
      compareRgbaImages({
        width: 1,
        height: 1,
        reference: pixels,
        candidate: pixels,
        tolerance: { ...tolerance, minSsim: NaN },
      }),
    ).toThrow();
    expect(compareRgbaImages({ width: 1, height: 1, reference: pixels, candidate: pixels }).status).toBe(
      'unassessed',
    );
  });
});
