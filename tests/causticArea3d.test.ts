import { describe, expect, it } from 'vitest';
import { causticAreaRatio3D, causticSplat3D } from '../src/causticArea3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';

describe('caustiques d’aire heightfield', () => {
  it('concentre quand le fond est plus petit que la surface', () => {
    expect(causticAreaRatio3D(2, 2)).toBeCloseTo(1, 5);
    expect(causticAreaRatio3D(2, 1)).toBeCloseTo(2, 5);
    expect(causticAreaRatio3D(2, 4)).toBeCloseTo(0.5, 5);
    expect(causticSplat3D(2, 2)).toBeCloseTo(0.22, 5);
    expect(causticSplat3D(2, 1)).toBeCloseTo(0.44, 5);
    expect(causticAreaRatio3D(0, 1)).toBe(0);
    expect(causticAreaRatio3D(1, 0)).toBe(0);
    expect(causticAreaRatio3D(Number.NaN, 1)).toBe(0);
    expect(causticAreaRatio3D(1, Number.POSITIVE_INFINITY)).toBe(0);
    expect(causticAreaRatio3D(100, 1)).toBe(8);
  });

  it('fsCaustic utilise le jacobien, plus une constante', () => {
    expect(heightfieldSurfaceProgram).toContain('length(cross(dpdx(in.surface), dpdy(in.surface)))');
    expect(heightfieldSurfaceProgram).toContain('length(cross(dpdx(in.hit), dpdy(in.hit)))');
    expect(heightfieldSurfaceProgram).toContain('oldArea / max(newArea, 1e-8)');
    expect(heightfieldSurfaceProgram).not.toContain('fn fsCaustic() -> @location(0) vec4f { return vec4f(0.22, 0.22, 0.22, 1.0); }');
  });
});
