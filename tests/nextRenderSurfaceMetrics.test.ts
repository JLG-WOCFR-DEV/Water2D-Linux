import { describe, expect, it } from 'vitest';
import {
  centralHalfPolygon,
  createSurfaceHeightSourceFake,
  heightSurfaceSupported,
  luminanceProfile,
  luminanceTransition,
  normalAngleMetrics,
  pixelLuminance,
  waterlineTransition,
  type RgbaImage,
} from '../src/next/render/core/surfaceMetrics';

const image = (rgb: readonly number[], width = 4, height = 4): RgbaImage => ({
  width,
  height,
  data: Uint8Array.from(Array.from({ length: width * height }, () => [...rgb, 255]).flat()),
});
const square = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
] as const;

describe('surface diagnostic measurements (M4)', () => {
  it('publishes an allocation-free surface source contract with stable texture identity and copied SI metadata', () => {
    const texture = Object.freeze({ label: 'opaque CPU fixture, never bound to a GPU' }) as GPUTexture;
    const dims: [number, number] = [4, 6],
      originMetres: [number, number, number] = [-0.3, -0.02, -0.2];
    const source = createSurfaceHeightSourceFake({ texture, dims, originMetres, dxMetres: 0.02 });
    dims[0] = 9;
    originMetres[1] = 2;
    const view = source.surfaceView();
    expect(view).toEqual({ texture, dims: [4, 6], originMetres: [-0.3, -0.02, -0.2], dxMetres: 0.02 });
    expect(source.surfaceView().texture).toBe(texture);
    expect(source.surfaceView().dims).not.toBe(view.dims);
    expect(source.surfaceView().originMetres).not.toBe(view.originMetres);
  });
  it('rejects malformed metadata in the CPU view fixture', () => {
    const view = {
      texture: {} as GPUTexture,
      dims: [4, 6] as const,
      originMetres: [0, 0, 0] as const,
      dxMetres: 0.02,
    };
    expect(() => createSurfaceHeightSourceFake({ ...view, dxMetres: NaN })).toThrow();
    expect(() => createSurfaceHeightSourceFake({ ...view, dims: [0, 6] })).toThrow();
    expect(() => createSurfaceHeightSourceFake({ ...view, originMetres: [0, Infinity, 0] })).toThrow();
  });
  it('allows only sufficiently strong downward vertical gravity, including the lunar case', () => {
    for (const gravity of [
      [0, -9.81, 0],
      [0, -1.62, 0],
      [0, -0.5, 0],
    ] as const)
      expect(heightSurfaceSupported(gravity)).toBe(true);
    for (const gravity of [
      [0, 0, 0],
      [0, 9.81, 0],
      [0, -0.499, 0],
      [0.1, -9.81, 0],
      [0, -9.81, 0.1],
      [0, NaN, 0],
    ] as const)
      expect(heightSurfaceSupported(gravity)).toBe(false);
  });
  it('chooses a central half-area region from geometry alone', () => {
    const region = centralHalfPolygon(square);
    const area = (region[1][0] - region[0][0]) * (region[2][1] - region[1][1]);
    expect(area).toBeCloseTo(8, 12);
    expect((region[0][0] + region[2][0]) / 2).toBe(2);
    expect(() => centralHalfPolygon([])).toThrow();
    expect(() =>
      centralHalfPolygon([
        [0, 0],
        [NaN, 1],
        [1, 0],
      ]),
    ).toThrow();
  });
  it('decodes world normals and keeps tilted normals in the angular mean', () => {
    const upright = normalAngleMetrics(image([128, 255, 128]), square);
    expect(upright.samples).toBe(16);
    expect(upright.excluded).toBe(0);
    expect(upright.meanDegrees).toBeGreaterThan(0);
    expect(upright.meanDegrees).toBeLessThan(0.4); // RGB8 quantization
    const tilted = normalAngleMetrics(image([218, 218, 128]), square);
    expect(tilted.meanDegrees).toBeCloseTo(45, 2);
    expect(normalAngleMetrics(image([255, 128, 128]), square).meanDegrees).toBeGreaterThan(89);
    expect(() => normalAngleMetrics(image([0, 0, 0]), square)).toThrow('No valid normal');
    expect(() => normalAngleMetrics({ width: 2, height: 2, data: [] }, square)).toThrow();
  });
  it('uses linear-light luminance and samples along a specified pixel direction', () => {
    expect(pixelLuminance(image([255, 255, 255]), [1, 1])).toBeCloseTo(1, 12);
    expect(pixelLuminance(image([0, 0, 0]), [1, 1])).toBe(0);
    expect(pixelLuminance(image([255, 0, 0]), [1, 1])).toBe(0.2126);
    const sample = image([128, 128, 128], 5, 5);
    expect(luminanceProfile(sample, [2, 2], [0, 2], 2)).toHaveLength(5);
    expect(() => luminanceProfile(sample, [0, 0], [1, 0], 3)).toThrow();
    expect(() => luminanceProfile(sample, [2, 2], [0, 0], 2)).toThrow();
  });
  it('measures a sharp one-pixel edge and a broad ramp equally in either direction', () => {
    for (const values of [
      [0, 0, 0, 1, 1, 1],
      [1, 1, 1, 0, 0, 0],
    ])
      expect(luminanceTransition(values).widthPixels).toBeCloseTo(0.9, 12);
    const ramp = [0, 0, 0, 0.2, 0.4, 0.6, 0.8, 1, 1, 1];
    expect(luminanceTransition(ramp).widthPixels).toBeCloseTo(4.5, 12);
    expect(luminanceTransition(ramp, 0.1, 0.9).widthPixels).toBeCloseTo(4, 12);
    expect(() => luminanceTransition([0, 0, 0, 0, 0])).toThrow('contrast');
    expect(() => luminanceTransition([0, 0, NaN, 1, 1])).toThrow();
  });
  it('separates the prescribed waterline from a distant grout edge without making broad waterlines pass', () => {
    const sharp = Array.from({ length: 25 }, (_, index) => (index < 12 ? 1 : 0));
    sharp[6] = 0;
    sharp[7] = 0; // An unrelated dark grout line before the actual interface.
    const result = waterlineTransition(sharp, 12);
    expect(result.widthPixels).toBeCloseTo(0.9, 12);
    expect(result.distanceFromExpected).toBeLessThan(1);
    expect(
      waterlineTransition(
        sharp.map((value) => 1 - value),
        12,
      ).widthPixels,
    ).toBeCloseTo(0.9, 12);
    const broad = Array.from({ length: 25 }, (_, index) => Math.max(0, Math.min(1, (16 - index) / 8)));
    expect(waterlineTransition(broad, 12).widthPixels).toBeGreaterThan(3);
    expect(() => waterlineTransition(Array(25).fill(0.5), 12)).toThrow('contrast');
    expect(() => waterlineTransition(sharp, 1)).toThrow();
  });
});
