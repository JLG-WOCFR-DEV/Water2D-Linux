import { describe, expect, it } from 'vitest';
import { causticAreaRatio3D, causticSplat3D, ssfrCausticTerm3D } from '../src/causticArea3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';
import { shade3Program } from '../src/wgsl3d';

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

describe('caustiques SSFR sans bruit', () => {
  it('identité sans nappe, clamp du foyer avec nappe', () => {
    expect(ssfrCausticTerm3D(false)).toBe(1);
    expect(ssfrCausticTerm3D(false, 2.4)).toBe(1);
    expect(ssfrCausticTerm3D(true, 1)).toBe(1);
    expect(ssfrCausticTerm3D(true, 0.1)).toBeCloseTo(0.38, 5);
    expect(ssfrCausticTerm3D(true, 10)).toBeCloseTo(2.6, 5);
    expect(ssfrCausticTerm3D(true, Number.NaN)).toBe(1);
  });

  it('termCaustics relie la nappe, plus le vnoise', () => {
    expect(shade3Program).toContain('fn termCaustics(hp : vec3f, n : vec3f) -> f32 {\n  return sheetCaustics(hp);\n}');
    expect(shade3Program).not.toContain('hp.xz * 0.038 + w');
  });
});
