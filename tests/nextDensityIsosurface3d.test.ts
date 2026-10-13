import { describe, expect, it } from 'vitest';
import { extractDensityIsosurface3d } from '../src/next/mpm/densityIsosurface3d';

const grid = { originMetres: [0, 0, 0] as const,
  dimensions: [9, 9, 9] as const, voxelSizeMetres: 0.25,
  supportRadiusMetres: 0.5 };
const gaussian = () => {
  const values = new Float32Array(9 ** 3);
  for (let z = 0; z < 9; z++) for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const squared = [x, y, z].reduce((sum, cell) => sum + ((cell - 4) * 0.25) ** 2, 0);
    values[(z * 9 + y) * 9 + x] = Math.exp(-squared / (2 * 0.28 ** 2));
  }
  return values;
};

describe('bounded density isosurface from physical volume', () => {
  it('calibrates the interpolated enclosed volume and returns a closed outward mesh', () => {
    const target = 0.2;
    const result = extractDensityIsosurface3d(grid, gaussian(), target);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.isoDensity).toBeGreaterThan(0);
    expect(result.value.triangleCount).toBeGreaterThan(100);
    expect(Math.abs(result.value.enclosedVolumeCubicMetres - target) / target).toBeLessThan(1e-5);
    expect(Math.abs(result.value.meshVolumeCubicMetres - target) / target).toBeLessThan(1e-3);
    expect(result.value.triangles.length).toBe(result.value.triangleCount * 9);
    const radius = Math.cbrt(3 * target / (4 * Math.PI));
    let maximumRadialError = 0;
    for (let index = 0; index < result.value.triangles.length; index += 3) {
      const actualRadius = Math.hypot(result.value.triangles[index] - 1.125,
        result.value.triangles[index + 1] - 1.125,
        result.value.triangles[index + 2] - 1.125);
      maximumRadialError = Math.max(maximumRadialError, Math.abs(actualRadius - radius));
    }
    expect(maximumRadialError / radius).toBeLessThan(0.2);
  });

  it('refuses an unrepresented volume and a surface touching the finite domain', () => {
    expect(extractDensityIsosurface3d(grid, gaussian(), 10))
      .toMatchObject({ ok: false, code: 'unresolved' });
    const boundary = new Float32Array(9 ** 3);
    for (let z = 0; z < 9; z++) for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      boundary[(z * 9 + y) * 9 + x] = 1 - 0.05 * x;
    }
    expect(extractDensityIsosurface3d(grid, boundary, 1))
      .toMatchObject({ ok: false, code: 'unresolved' });
  });

  it('rejects invalid density instead of manufacturing a surface', () => {
    const invalid = gaussian(); invalid[0] = NaN;
    expect(extractDensityIsosurface3d(grid, invalid, 0.2))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(extractDensityIsosurface3d(grid, new Float32Array(9 ** 3), 0.2))
      .toMatchObject({ ok: false, code: 'unresolved' });
    expect(extractDensityIsosurface3d({ ...grid, voxelSizeMetres: 1e200 }, gaussian(), 0.2))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(extractDensityIsosurface3d({ ...grid,
      originMetres: [2 ** 23, 2 ** 23, 2 ** 23], voxelSizeMetres: 0.25 }, gaussian(), 0.2))
      .toMatchObject({ ok: false, code: 'invalid-input' });
  });
});
