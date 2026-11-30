import { describe, expect, it } from 'vitest';
import {
  CAUSTIC_MAP_SIZE_3D,
  CAUSTIC_MESH_CELLS_3D,
  CAUSTIC_VERTEX_COUNT_3D,
  causticMap3Program,
  forwardCausticBrightness,
} from '../src/causticMap3d';

describe('Forward-projected caustic map 3D (threejs-water differential area)', () => {
  it('conserves unit brightness on flat water and focuses brightness when rays converge', () => {
    expect(forwardCausticBrightness(10, 10)).toBeCloseTo(1.0, 6);
    expect(forwardCausticBrightness(10, 2.5)).toBeCloseTo(4.0, 6);
    expect(forwardCausticBrightness(10, 20)).toBeCloseTo(0.5, 6);
    expect(forwardCausticBrightness(10, 0.01)).toBeLessThanOrEqual(4.2);
    expect(forwardCausticBrightness(0, 10)).toBe(0);
  });

  it('defines a valid instanced RGB differential-area WGSL caustic shader', () => {
    expect(CAUSTIC_MAP_SIZE_3D).toBe(512);
    expect(CAUSTIC_VERTEX_COUNT_3D).toBe(CAUSTIC_MESH_CELLS_3D * CAUSTIC_MESH_CELLS_3D * 6);
    expect(causticMap3Program).toContain('dpdx(in.oldPos)');
    expect(causticMap3Program).toContain('dpdy(in.newPos)');
    expect(causticMap3Program).toContain('refract(-L, n, eta)');
    expect(causticMap3Program).toContain('@builtin(instance_index)');
  });
});
