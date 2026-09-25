import { describe, expect, it } from 'vitest';
import { causticAreaRatio3D, causticSplat3D, ssfrCausticTerm3D, ssfrNormalFocus3D, tankCausticTerm3D } from '../src/causticArea3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';
import { lightingAmbiance3D, causticSunFade3D } from '../src/lightingAmbiance3d';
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

  it('termCaustics relie la nappe, plus le vnoise ni le laplacien écran', () => {
    expect(shade3Program).toContain('fn termCaustics(hp : vec3f, n : vec3f) -> f32 {\n  return tankCaustics(hp);\n}');
    expect(shade3Program).toContain('fn tankCaustics');
    expect(shade3Program).not.toContain('hp.xz * 0.038 + w');
    expect(shade3Program).not.toContain('fn projectedCaustics');
    expect(shade3Program).toContain('fn ssfrNormalFocus');
    expect(shade3Program).toContain('mix(1.0, ssfrNormalFocus(n), 1.0 - sheetWeight)');
  });

  it('une eau plane ou un amount nul restent identiques, une pente concentre', () => {
    const midi = lightingAmbiance3D('midi');
    const fade = causticSunFade3D(midi.sunEl, midi.keyI);
    const flat = ssfrNormalFocus3D({
      normal: [0, 1, 0], sunAz: midi.sunAz, sunEl: midi.sunEl, ior: 1.33, amount: 1, fade,
    });
    const off = ssfrNormalFocus3D({
      normal: [0.45, 0.8, 0.1], sunAz: midi.sunAz, sunEl: midi.sunEl, ior: 1.33, amount: 0, fade,
    });
    const slope = ssfrNormalFocus3D({
      normal: [0.45, 0.8, 0.1], sunAz: midi.sunAz, sunEl: midi.sunEl, ior: 1.33, amount: 1, fade,
    });
    const night = ssfrNormalFocus3D({
      normal: [0.45, 0.8, 0.1], sunAz: midi.sunAz, sunEl: midi.sunEl, ior: 1.33, amount: 1, fade: 0,
    });
    expect(flat).toBeCloseTo(1, 5);
    expect(off).toBe(1);
    expect(night).toBe(1);
    expect(slope).not.toBeCloseTo(1, 2);
    expect(slope).toBeGreaterThan(0.55);
    expect(slope).toBeLessThanOrEqual(2.4);
    expect(ssfrNormalFocus3D({
      normal: [Number.NaN, 1, 0], sunAz: 0, sunEl: 45, ior: 1.33, amount: 1, fade: 1,
    })).toBe(1);
  });
});

describe('caustiques du bac (O1)', () => {
  it('identité à amount 0, nappe plane, fade midi / nuit / clé 0', () => {
    const midi = lightingAmbiance3D('midi');
    const nuit = lightingAmbiance3D('nuit');
    expect(causticSunFade3D(midi.sunEl, midi.keyI)).toBeCloseTo(1, 5);
    expect(causticSunFade3D(nuit.sunEl, nuit.keyI)).toBeLessThan(0.08);
    expect(causticSunFade3D(nuit.sunEl, 0)).toBe(0);
    expect(tankCausticTerm3D({ sheetAvailable: true, sheet: 2, amount: 0, sunEl: midi.sunEl, keyI: midi.keyI })).toBe(1);
    expect(tankCausticTerm3D({ sheetAvailable: true, sheet: 1, amount: 1, sunEl: midi.sunEl, keyI: midi.keyI })).toBe(1);
    expect(tankCausticTerm3D({ sheetAvailable: true, sheet: 2, amount: 1, sunEl: midi.sunEl, keyI: midi.keyI })).toBe(2);
    expect(tankCausticTerm3D({ sheetAvailable: false, sheet: 2.4, amount: 1, sunEl: midi.sunEl, keyI: midi.keyI })).toBe(1);
    const night = tankCausticTerm3D({ sheetAvailable: true, sheet: 2, amount: 1, sunEl: nuit.sunEl, keyI: nuit.keyI });
    expect(night).toBeGreaterThan(1);
    expect(night).toBeLessThan(1.08);
  });

  it('le heightfield applique fade et amount au sample, canard mouillé compris', () => {
    expect(heightfieldSurfaceProgram).toContain('tankCausticFromSheet(sheet, params.optics.w, causticSunFadeFrom(params.scene.z, params.scene.w))');
    expect(heightfieldSurfaceProgram).toContain('mix(1.0, cau, wet * 0.58)');
  });
});
