import { describe, expect, it } from 'vitest';
import {
  pickSurfaceOrFloor,
  surfaceHeightAt,
  textureCopyLayout,
  unpackHeights,
  unpackRgba,
  type HeightSnapshot,
} from '../src/next/liquid/capture';

const bounds = { min: [0, 0, 0], max: [1, 1, 1] } as const;
const surface: HeightSnapshot = {
  dims: [2, 2],
  originMetres: [0, 0, 0],
  dxMetres: 0.5,
  heights: new Float32Array([0.3, 0.5, 0.5, 0.7]),
};
describe('M6 texture capture and world picking, CPU publication', () => {
  it('aligns rows of odd, small and already aligned images to 256 bytes', () => {
    expect(textureCopyLayout(3, 2)).toEqual({ rowBytes: 12, bytesPerRow: 256, size: 512 });
    expect(textureCopyLayout(64, 2)).toEqual({ rowBytes: 256, bytesPerRow: 256, size: 512 });
    expect(textureCopyLayout(65, 1)).toEqual({ rowBytes: 260, bytesPerRow: 512, size: 512 });
    for (const size of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])
      expect(() => textureCopyLayout(size, 2)).toThrow();
  });
  it.each(['rgba8unorm', 'bgra8unorm'] as const)(
    'converts a padded 3×2 reference in %s without flipping rows or changing alpha',
    (format) => {
      const rgba = [
        255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 64, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
      ];
      const padded = new Uint8Array(512).fill(222);
      for (let row = 0; row < 2; row++)
        for (let pixel = 0; pixel < 3; pixel++) {
          const at = row * 12 + pixel * 4,
            p = rgba.slice(at, at + 4);
          if (format === 'bgra8unorm') [p[0], p[2]] = [p[2], p[0]];
          padded.set(p, row * 256 + pixel * 4);
        }
      const original = padded.slice();
      expect([...unpackRgba(padded, 3, 2, format)]).toEqual(rgba);
      expect(padded).toEqual(original);
      expect(unpackRgba(padded, 3, 2, format).buffer).not.toBe(padded.buffer);
    },
  );
  it('rejects truncated data and unknown formats, and preserves float heights including empty markers', () => {
    expect(() => unpackRgba(new Uint8Array(267), 3, 2, 'rgba8unorm')).toThrow();
    expect(() => unpackRgba(new Uint8Array(512), 3, 2, 'other' as never)).toThrow();
    const padded = new Uint8Array(512);
    padded.set(new Uint8Array(new Float32Array([0.2, -1, 0.4]).buffer), 0);
    padded.set(new Uint8Array(new Float32Array([0.5, 0.6, 0.7]).buffer), 256);
    expect([...unpackHeights(padded, 3, 2)]).toEqual([...new Float32Array([0.2, -1, 0.4, 0.5, 0.6, 0.7])]);
  });
  it('interpolates the actual height, ignores empty columns and never inserts the initial water level', () => {
    expect(surfaceHeightAt(surface, 0.5, 0.5)).toBeCloseTo(0.5, 7);
    expect(surfaceHeightAt({ ...surface, heights: new Float32Array([-1, -1, -1, -1]) }, 0.5, 0.5)).toBeNull();
    expect(surfaceHeightAt({ ...surface, heights: new Float32Array([0.25, -1, -1, -1]) }, 0.5, 0.5)).toBe(
      0.25,
    );
    expect(surfaceHeightAt(surface, -2, 0.5)).toBeNull();
    expect(surfaceHeightAt(surface, 0, 0)).toBeCloseTo(0.3, 7);
  });
  it('picks a sloped surface at half-cell steps and resolves the crossing against its analytic height', () => {
    const hit = pickSurfaceOrFloor([0.5, 2, 0.5], [0, -2, 0], bounds, surface)!;
    expect(hit[0]).toBe(0.5);
    expect(hit[2]).toBe(0.5);
    expect(hit[1]).toBeCloseTo(0.5, 3);
    const diagonal = pickSurfaceOrFloor([-0.5, 1, 0.5], [1, -0.5, 0], bounds, surface)!;
    expect(Math.abs(diagonal[1] - surfaceHeightAt(surface, diagonal[0], diagonal[2])!)).toBeLessThan(0.0003);
  });
  it('falls back to the real floor for an empty/missing field, and returns null for sky or outside rays', () => {
    expect(pickSurfaceOrFloor([0.5, 2, 0.5], [0, -1, 0], bounds, null)).toEqual([0.5, 0, 0.5]);
    expect(
      pickSurfaceOrFloor([0.5, 2, 0.5], [0, -1, 0], bounds, {
        ...surface,
        heights: new Float32Array(4).fill(-1),
      }),
    ).toEqual([0.5, 0, 0.5]);
    for (const [o, d] of [
      [
        [2, 2, 2],
        [0, -1, 0],
      ],
      [
        [0.5, 2, 0.5],
        [0, 1, 0],
      ],
      [
        [0.5, 0.8, 0.5],
        [1, 0, 0],
      ],
      [
        [NaN, 0, 0],
        [0, -1, 0],
      ],
    ] as const)
      expect(pickSurfaceOrFloor(o, d, bounds, surface)).toBeNull();
  });
});
