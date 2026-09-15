import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lightingAmbiance3D } from '../src/lightingAmbiance3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';
import { shade3Program } from '../src/wgsl3d';
import {
  sheetSolarGgxD3D,
  sheetSolarRoughness3D,
  sheetSolarSlope3D,
  sheetSolarSpec3D,
  SHEET_SOLAR_ROUGH_MAX_3D,
  SHEET_SOLAR_ROUGH_MIN_3D,
  SHEET_SOLAR_SPEC_WGSL,
} from '../src/sheetSpecular3d';

const facing = { NoH: 1, NoV: 1, NoL: 1, slope: 0, amount: 1, keyI: 1 };

describe('speculaire solaire de nappe (O2)', () => {
  it('identité à amount 0 et clé 0, fade midi plus fort que nuit', () => {
    const midi = lightingAmbiance3D('midi');
    const nuit = lightingAmbiance3D('nuit');
    expect(sheetSolarSpec3D({ ...facing, amount: 0 })).toBe(0);
    expect(sheetSolarSpec3D({ ...facing, keyI: 0 })).toBe(0);
    expect(sheetSolarSpec3D({ ...facing, amount: Number.NaN })).toBe(0);
    expect(sheetSolarSpec3D({ ...facing, keyI: midi.keyI })).toBeGreaterThan(
      sheetSolarSpec3D({ ...facing, keyI: nuit.keyI }),
    );
    expect(sheetSolarSpec3D({ ...facing, keyI: nuit.keyI })).toBeGreaterThan(0);
  });

  it('nappe plane plus lisse qu’une pente, bornes sous une mer FFT', () => {
    expect(sheetSolarSlope3D(0, 1, 0)).toBe(0);
    expect(sheetSolarSlope3D(0.6, 0.8, 0)).toBeGreaterThan(0.15);
    expect(sheetSolarRoughness3D(0)).toBeCloseTo(SHEET_SOLAR_ROUGH_MIN_3D, 5);
    expect(sheetSolarRoughness3D(1)).toBeCloseTo(SHEET_SOLAR_ROUGH_MAX_3D, 5);
    expect(SHEET_SOLAR_ROUGH_MAX_3D).toBeLessThan(0.3);
    expect(sheetSolarGgxD3D(1, SHEET_SOLAR_ROUGH_MIN_3D)).toBeGreaterThan(
      sheetSolarGgxD3D(1, SHEET_SOLAR_ROUGH_MAX_3D),
    );
  });

  it('shaders : GGX nappe, pas de Blinn 480 ni de hash dans le terme', () => {
    expect(shade3Program).toContain('fn sheetSolarSpecFrom');
    expect(shade3Program).toContain('fn termSpecular(n : vec3f, V : vec3f)');
    expect(shade3Program).toContain('sheetSolarSpecFrom(n, V, sunDir(), slope, S.wSpec, keyI())');
    expect(shade3Program).not.toContain('pow(ndh, 480.0)');
    expect(heightfieldSurfaceProgram).toContain('sheetSolarSpecFrom(faceN, view, sunDir(), solarSlope, params.light.z, params.scene.w)');
    expect(heightfieldSurfaceProgram).not.toContain('pow(max(dot(reflect(-sunDir(), faceN), view), 0.0), 96.0)');
    expect(SHEET_SOLAR_SPEC_WGSL).not.toContain('hash21');
    const term = shade3Program.slice(
      shade3Program.indexOf('fn termSpecular'),
      shade3Program.indexOf('fn termFoam'),
    );
    expect(term).not.toContain('hash21');
  });

  it('main3d branche o_ssfrSpec et o_spec sur wSpec, sans nouveau slider', () => {
    const main = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(main).toContain('bindOpt(\'o_ssfrSpec\'');
    expect(main).toContain('bindOpt(\'o_spec\'');
    expect(main).toContain('ren.ssfr.wSpec');
    expect(main).toContain('#lab_ssfrSpec');
    expect(html).toContain('id="lab_ssfrSpec"');
    expect(main).not.toContain('o_sheetSpec');
    expect(main).not.toContain('o_glitter3');
  });
});
