import { describe, expect, it } from 'vitest';
import {
  AUTO_QUALITY_SCALE_MIN_3D,
  AutoQualityWindow3D,
  frameBudgetProfile3D,
  frameBudgetTarget3D,
  automaticSsfrBudget3D,
  stepAutoQuality3D,
  type AutoQualityInput3D,
} from '../src/autoQuality3d';
import { ssfrFieldSize } from '../src/render3d';

const med: AutoQualityInput3D = {
  enabled: true,
  fps: 60,
  profile: 60,
  fpsCap: 60,
  autoScale: 1,
  cf: 3,
  blur: 2,
  requestedScale: 1,
  requestedCf: 3,
  requestedBlur: 2,
  poorStreak: 0,
  goodStreak: 0,
};

function pump(fps: number, windows: number, start: AutoQualityInput3D): AutoQualityInput3D {
  let cur = { ...start };
  for (let i = 0; i < windows; i++) {
    const next = stepAutoQuality3D({ ...cur, fps });
    cur = {
      ...cur,
      autoScale: next.autoScale,
      cf: next.cf,
      blur: next.blur,
      poorStreak: next.poorStreak,
      goodStreak: next.goodStreak,
    };
  }
  return cur;
}

describe('régulation auto-qualité 3D', () => {
  const windowInput = { enabled: true, profile: 60 as const, fpsCap: 60,
    autoScale: 1, cf: 3, blur: 2, requestedScale: 1, requestedCf: 3, requestedBlur: 2 };

  it('annule la fenêtre et les streaks à une interruption, puis ignore les anciennes complétions', () => {
    const quality = new AutoQualityWindow3D();
    quality.sample(0, true, windowInput);
    const oldFrame = quality.token();
    expect(quality.sample(500, true, windowInput)?.poorStreak).toBe(1);
    quality.invalidate();
    quality.frameCompleted(oldFrame);
    expect(quality.sample(900, true, windowInput)).toBeNull();
    expect(quality.sample(1400, true, windowInput)?.poorStreak).toBe(1);
    expect(quality.sample(1900, true, windowInput)?.transition).toBe('degrade-scale');
  });

  it('une période inadmissible réinitialise une fenêtre pauvre avant reprise', () => {
    const quality = new AutoQualityWindow3D();
    quality.sample(0, true, windowInput);
    expect(quality.sample(500, true, windowInput)?.poorStreak).toBe(1);
    expect(quality.sample(750, false, windowInput)).toBeNull();
    expect(quality.sample(1000, true, windowInput)).toBeNull();
    expect(quality.sample(1500, true, windowInput)?.poorStreak).toBe(1);
    expect(quality.sample(2000, true, windowInput)?.transition).toBe('degrade-scale');
  });

  it('restaure après trois fenêtres fraîches, et compte un GPU lent sans exclure frame pending', () => {
    const quality = new AutoQualityWindow3D();
    quality.sample(0, true, windowInput);
    const token = quality.token();
    quality.frameCompleted(token);
    expect(quality.sample(500, true, windowInput)?.transition).toBeNull();
    quality.frameCompleted(token);
    const degraded = quality.sample(1000, true, windowInput);
    expect(degraded?.transition).toBe('degrade-scale');
    quality.invalidate(); // resize caused by the automatic transition
    const low = { ...windowInput, autoScale: degraded!.autoScale };
    quality.sample(1100, true, low);
    for (const end of [1600, 2100]) {
      const fresh = quality.token();
      for (let i = 0; i < 30; i++) quality.frameCompleted(fresh);
      expect(quality.sample(end, true, low)?.transition).toBeNull();
    }
    const fresh = quality.token();
    for (let i = 0; i < 30; i++) quality.frameCompleted(fresh);
    expect(quality.sample(2600, true, low)?.transition).toBe('restore-scale');
  });

  it('does not promote the SSFR field when auto crosses the output-resolution threshold', () => {
    const scales = [1, .92, .8464, .778688, .71639296, .7];
    let previous = Infinity;
    for (const scale of scales) {
      const field = ssfrFieldSize(1280 * scale, 720 * scale, automaticSsfrBudget3D(1280 * 720, 500000, scale));
      const pixels = field.fw * field.fh;
      expect(pixels).toBeLessThanOrEqual(previous);
      previous = pixels;
    }
    expect(automaticSsfrBudget3D(1280 * 720, 500000, 1)).toBe(500000);
    expect(automaticSsfrBudget3D(1280 * 720, Infinity, .7)).toBe(Infinity);
    expect(automaticSsfrBudget3D(640 * 360, 500000, .7)).toBe(500000);
  });
  it('choisit 60 sur GPU matériel et 30 si le plafond est bas', () => {
    expect(frameBudgetProfile3D({ softwareAdapter: false, fpsCap: 60 })).toBe(60);
    expect(frameBudgetProfile3D({ softwareAdapter: false, fpsCap: 30 })).toBe(30);
    expect(frameBudgetProfile3D({ softwareAdapter: true, fpsCap: 15 })).toBe(30);
    expect(frameBudgetTarget3D(30, 15)).toBe(15);
    expect(frameBudgetTarget3D(60, 60)).toBe(60);
  });

  it('une fenêtre pauvre ne dégrade pas ; deux fenêtres baissent l’échelle', () => {
    const one = stepAutoQuality3D({ ...med, fps: 20, poorStreak: 0 });
    expect(one.transition).toBeNull();
    expect(one.autoScale).toBe(1);
    expect(one.poorStreak).toBe(1);
    const two = stepAutoQuality3D({ ...med, fps: 20, poorStreak: 1 });
    expect(two.transition).toBe('degrade-scale');
    expect(two.autoScale).toBeLessThan(1);
    expect(two.autoScale).toBeGreaterThanOrEqual(AUTO_QUALITY_SCALE_MIN_3D);
  });

  it('après le plancher d’échelle, CF puis blur descendent, jamais les particules', () => {
    const scaled = pump(10, 20, { ...med, autoScale: AUTO_QUALITY_SCALE_MIN_3D });
    expect(scaled.autoScale).toBe(AUTO_QUALITY_SCALE_MIN_3D);
    expect(scaled.cf).toBe(2);
    expect(scaled.blur).toBe(1);
    const src = stepAutoQuality3D.toString();
    expect(src).not.toMatch(/pcount|maxN|substeps|PHYSICS_TICK/);
  });

  it('trois fenêtres riches restaurent blur, puis CF, puis l’échelle', () => {
    const low: AutoQualityInput3D = {
      ...med, autoScale: AUTO_QUALITY_SCALE_MIN_3D, cf: 2, blur: 1,
    };
    const blur = stepAutoQuality3D({ ...low, fps: 60, goodStreak: 2 });
    expect(blur.transition).toBe('restore-blur');
    expect(blur.blur).toBe(2);
    const cf = stepAutoQuality3D({ ...low, fps: 60, blur: 2, goodStreak: 2 });
    expect(cf.transition).toBe('restore-cf');
    expect(cf.cf).toBe(3);
    const scale = stepAutoQuality3D({ ...low, fps: 60, cf: 3, blur: 2, goodStreak: 2 });
    expect(scale.transition).toBe('restore-scale');
    expect(scale.applyScale).toBe(true);
    expect(scale.autoScale).toBeGreaterThan(AUTO_QUALITY_SCALE_MIN_3D);
  });

  it('à 28 fps le profil 30 ne dégrade pas, le profil 60 si', () => {
    const p30 = stepAutoQuality3D({ ...med, profile: 30, fpsCap: 30, fps: 28, poorStreak: 1 });
    expect(p30.transition).toBeNull();
    const p60 = stepAutoQuality3D({ ...med, fps: 28, poorStreak: 1 });
    expect(p60.transition).toBe('degrade-scale');
  });

  it('pause ou auto off : aucun levier', () => {
    expect(stepAutoQuality3D({ ...med, enabled: false, fps: 8, poorStreak: 8 }).transition).toBeNull();
  });

});
