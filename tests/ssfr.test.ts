import { describe, expect, it } from 'vitest';
import { createUniformViews } from '../src/gpuParams';
import {
  SSFR_DEFAULTS,
  SSFR_SIZE,
  SSFR_SLOT,
  SSFR_VIEW,
  SSFR_VIEW_MAX,
  SSFR_VIEW_OPTIONS,
  ssfrViewId,
  writeSsfr
} from '../src/ssfr';

describe('contrat SSFR (passes / termes isolables)', () => {
  it('aligne uniforme, enum et options de vue', () => {
    expect(SSFR_SIZE).toBe(64);
    expect(SSFR_SIZE % 16).toBe(0);
    expect(Object.keys(SSFR_SLOT).length).toBe(SSFR_SIZE / 4);
    expect(SSFR_VIEW_OPTIONS).toHaveLength(SSFR_VIEW_MAX + 1);
    for (const opt of SSFR_VIEW_OPTIONS) {
      expect(opt.id).toBe(SSFR_VIEW[opt.value as keyof typeof SSFR_VIEW]);
    }
    expect(ssfrViewId('normals')).toBe(SSFR_VIEW.normals);
    expect(ssfrViewId('wallSheet')).toBe(SSFR_VIEW.wallSheet);
    expect(ssfrViewId('opaqueOverlap')).toBe(SSFR_VIEW.opaqueOverlap);
    expect(ssfrViewId('ssr')).toBe(SSFR_VIEW.ssr);
    expect(ssfrViewId('hybridMask')).toBe(SSFR_VIEW.hybridMask);
    expect(ssfrViewId('bodyContact')).toBe(25);
    expect(SSFR_DEFAULTS.range).toBe(40);
    expect(SSFR_DEFAULTS.wFoam).toBeCloseTo(0.45);
    expect(SSFR_DEFAULTS.wCaustics).toBe(1);
    expect(ssfrViewId('inconnu')).toBe(SSFR_VIEW.final);
  });

  it('écrit view en u32 et les poids en f32, sans bitcast', () => {
    const views = createUniformViews(SSFR_SIZE);
    writeSsfr(views, { view: 4, wFresnel: 1.5, range: 22, ior: 1.333 });

    expect(views.u32[SSFR_SLOT.view]).toBe(4);
    expect(views.f32[SSFR_SLOT.view]).not.toBe(4);
    expect(views.f32[SSFR_SLOT.wFresnel]).toBeCloseTo(1.5);
    expect(views.f32[SSFR_SLOT.range]).toBeCloseTo(22);
    expect(views.f32[SSFR_SLOT.ior]).toBeCloseTo(1.333);
    expect(views.f32[SSFR_SLOT.wBeer]).toBeCloseTo(SSFR_DEFAULTS.wBeer);
    expect(views.f32[SSFR_SLOT.wCaustics]).toBe(1);
    expect(views.f32[SSFR_SLOT.renderLod]).toBe(0);
  });

  it('borne les termes invalides pour que le GPU ne lise pas un NaN', () => {
    const views = createUniformViews(SSFR_SIZE);
    writeSsfr(views, {
      view: 99,
      range: Number.NaN,
      wFresnel: -2,
      wSpec: 40,
      sigmaR: 8,
      ior: 0.2
    });
    expect(views.u32[SSFR_SLOT.view]).toBe(SSFR_VIEW_MAX);
    expect(views.f32[SSFR_SLOT.range]).toBeCloseTo(0.5);
    expect(views.f32[SSFR_SLOT.wFresnel]).toBe(0);
    expect(views.f32[SSFR_SLOT.wSpec]).toBe(4);
    expect(views.f32[SSFR_SLOT.sigmaR]).toBeCloseTo(0.2);
    expect(views.f32[SSFR_SLOT.ior]).toBeCloseTo(1.01);
    writeSsfr(views, { wCaustics: 9 });
    expect(views.f32[SSFR_SLOT.wCaustics]).toBe(3);
    writeSsfr(views, { wCaustics: 0 });
    expect(views.f32[SSFR_SLOT.wCaustics]).toBe(0);
  });
});
