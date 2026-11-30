import { describe, expect, it } from 'vitest';
import { dirToOctUV, octUVToDir, octWrapIndex, PLANET_GRID_N, PLANET_OCT_WGSL } from '../src/planetWaves';

describe('Octahedral spherical wave mapping (Mini-Planet & Water Ball)', () => {
  it('round-trips arbitrary 3D unit directions across both hemispheres seamlessly', () => {
    const dirs: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0.5, 0.5, 0.70710678],
      [-0.6, -0.5, 0.6244998],
      [0.35, -0.82, -0.45299007],
    ];
    for (const [x, y, z] of dirs) {
      const len = Math.hypot(x, y, z);
      const nx = x / len, ny = y / len, nz = z / len;
      const [u, v] = dirToOctUV(nx, ny, nz);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      const [rx, ry, rz] = octUVToDir(u, v);
      expect(rx).toBeCloseTo(nx, 5);
      expect(ry).toBeCloseTo(ny, 5);
      expect(rz).toBeCloseTo(nz, 5);
    }
  });

  it('wraps octahedral border neighbors symmetrically into valid grid indices', () => {
    const n = PLANET_GRID_N;
    expect(octWrapIndex(-1, 10, n)).toEqual([0, n - 1 - 10]);
    expect(octWrapIndex(n, 10, n)).toEqual([n - 1, n - 1 - 10]);
    expect(octWrapIndex(25, -1, n)).toEqual([n - 1 - 25, 0]);
    expect(octWrapIndex(25, n, n)).toEqual([n - 1 - 25, n - 1]);
    expect(PLANET_OCT_WGSL).toContain('fn dirToOct');
    expect(PLANET_OCT_WGSL).toContain('fn octToDir');
    expect(PLANET_OCT_WGSL).toContain('fn planetElevation');
  });
});
