import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  hybridAirborneSplash3D,
  hybridEffectiveGap3D,
  hybridFoamAlbedoMix3D,
  hybridFoamSilhouette3D,
  hybridOnSheetBand3D,
  hybridParticleInFront3D,
  hybridSheetWeight3D,
  hybridSplashWeight3D,
  HYBRID_SHEET_WGSL,
} from '../src/hybridSheet3d';
import { parseFlags3D } from '../src/flags3d';
import { SSFR_DEFAULTS } from '../src/ssfr';

const nappe = { hybrid: true, sheetGap: 0, ptR: SSFR_DEFAULTS.ptR };
const splash = { hybrid: true, sheetGap: 80, ptR: SSFR_DEFAULTS.ptR };

describe('bande nappe hybride', () => {
  it('couvre le rayon SSFR allongé (15 × 2,2 → 33)', () => {
    expect(SSFR_DEFAULTS.ptR).toBe(15);
    expect(hybridOnSheetBand3D(15)).toBeCloseTo(33, 5);
    expect(hybridOnSheetBand3D(8)).toBe(22);
    expect(hybridOnSheetBand3D(Number.NaN)).toBe(22);
  });
});

describe('poids splash / nappe', () => {
  it('hors mode hybride : SSFR reste la surface, même à plat', () => {
    expect(hybridSplashWeight3D({ ...nappe, hybrid: false })).toBe(1);
    expect(hybridSheetWeight3D({ ...nappe, hybrid: false })).toBe(0);
    expect(parseFlags3D('renderer=ssfr').renderer).toBe('ssfr');
    expect(parseFlags3D('').renderer).toBe('hybrid');
  });

  it('nappe calme : le heightfield est la surface primaire', () => {
    expect(hybridSheetWeight3D(nappe)).toBeCloseTo(1, 5);
    expect(hybridSplashWeight3D(nappe)).toBeCloseTo(0, 5);
    expect(hybridSheetWeight3D({ hybrid: true, sheetGap: 8, ptR: 15 })).toBeGreaterThan(0.85);
  });

  it('jets et gouttes loin de la nappe : SSFR', () => {
    expect(hybridSplashWeight3D(splash)).toBeCloseTo(1, 5);
    expect(hybridSheetWeight3D(splash)).toBeCloseTo(0, 5);
    expect(hybridSplashWeight3D({ hybrid: true, sheetGap: 50, ptR: 15 })).toBeCloseTo(1, 5);
  });

  it('l’écume de reconstruction n’arrache pas la nappe aux particules', () => {
    const withFoam = hybridSheetWeight3D({ ...nappe, foam: 1, wallSheet: 1 });
    expect(withFoam).toBeGreaterThan(0.55);
    expect(hybridSheetWeight3D({ ...nappe, foam: 1 })).toBeGreaterThan(0.7);
  });

  it('sous la nappe ou contre une paroi : heightfield, pas du splash', () => {
    expect(hybridSheetWeight3D({ hybrid: true, sheetGap: -80, ptR: 15 })).toBeCloseTo(1, 5);
    expect(hybridEffectiveGap3D(40, 0)).toBeCloseTo(8, 5);
    expect(hybridSheetWeight3D({ hybrid: true, sheetGap: 40, ptR: 15, wallDistance: 0 })).toBeGreaterThan(0.7);
  });

  it('ignore un écart NaN', () => {
    expect(hybridSheetWeight3D({ hybrid: true, sheetGap: Number.NaN, ptR: 15 })).toBeCloseTo(1, 5);
  });
});

describe('goutte devant la nappe', () => {
  it('garde SSFR seulement si le hit est plus proche que la bande de reconstruction', () => {
    expect(hybridParticleInFront3D(100, 140, 15)).toBe(true);
    expect(hybridParticleInFront3D(120, 140, 15)).toBe(false);
    expect(hybridParticleInFront3D(140, 140, 15)).toBe(false);
    expect(hybridParticleInFront3D(200, 140, 15)).toBe(false);
    expect(hybridParticleInFront3D(Number.NaN, 140, 15)).toBe(false);
  });

  it('n’est du splash que si la goutte est aussi au-dessus de la nappe', () => {
    expect(hybridAirborneSplash3D(100, 140, 200, 150, 15)).toBe(true);
    expect(hybridAirborneSplash3D(100, 140, 150, 150, 15)).toBe(false);
    expect(hybridAirborneSplash3D(120, 140, 200, 150, 15)).toBe(false);
  });
});

describe('mix d’écume', () => {
  it('réduit le blanc sur la nappe, pas sur le splash', () => {
    expect(hybridFoamAlbedoMix3D(0)).toBeCloseTo(0.42, 5);
    expect(hybridFoamAlbedoMix3D(1)).toBeCloseTo(0.42 * 0.28, 5);
  });
});

describe('écume de silhouette', () => {
  it('s’éteint sur la nappe et se réduit contre le verre', () => {
    expect(hybridFoamSilhouette3D(1, 1, 0)).toBeCloseTo(0, 5);
    expect(hybridFoamSilhouette3D(1, 0, 1)).toBeCloseTo(0.15, 5);
    expect(hybridFoamSilhouette3D(1, 0, 0)).toBeCloseTo(1, 5);
  });
});

describe('contrat shader', () => {
  it('injecte les mêmes fonctions dans le shade SSFR', () => {
    expect(HYBRID_SHEET_WGSL).toContain('fn hybridOnSheetBand');
    expect(HYBRID_SHEET_WGSL).toContain('max(22.0, ptR * 2.2)');
    expect(HYBRID_SHEET_WGSL).toContain('fn hybridSheetWeight');
    expect(HYBRID_SHEET_WGSL).toContain('fn hybridFoamSilhouette');
    expect(HYBRID_SHEET_WGSL).toContain('fn hybridParticleInFront');
    expect(HYBRID_SHEET_WGSL).toContain('fn hybridAirborneSplash');
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('value="hybrid" selected');
    const shade = readFileSync(new URL('../src/shaders/3d/shade.ts', import.meta.url), 'utf8');
    expect(shade).toContain('HYBRID_SHEET_WGSL');
    // R30 GPU witnesses cover resolved ownership and the actual air/guide path.
    expect(shade).toContain('fn resolveSurface');
    expect(shade).toContain('hybridAirborneSplash(depth,sheet.w,point.y,sheetY,S.ptR)');
    expect(shade).toContain('point.y-sheetY <= hybridOnSheetBand(S.ptR)');
    expect(shade).toContain('hybridFoamSilhouette(');
    expect(shade).toContain('hybridFoamAlbedoMix(sheetWeight)');
    expect(shade).toContain('meniscusRaw * 0.22 * (1.0 - sheetWeight)');
  });
});
