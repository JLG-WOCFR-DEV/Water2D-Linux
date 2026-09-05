import { describe, expect, it } from 'vitest';
import {
  BODY_CONTACT_MARGIN_2D,
  BODY_CONTACT_MARGIN_3D,
  DEFAULT_BALL_DISPLACEMENT_RATIO_3D,
  DEFAULT_DUCK_DISPLACEMENT_RATIO_3D,
  buoyancySampleRadius,
  submergedShellFraction2D,
  submergedShellFraction3D,
} from '../src/buoyancy';

describe('flottabilité par coque échantillonnée', () => {
  it('calibre les jouets 3D sur leur volume visuel et leur coque creuse', () => {
    expect(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D).toBeCloseTo(0.34);
    expect(DEFAULT_BALL_DISPLACEMENT_RATIO_3D).toBeCloseTo(0.58);
    expect(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D).toBeLessThan(DEFAULT_BALL_DISPLACEMENT_RATIO_3D);
  });

  it('convertit une occupation 2D en fraction immergée bornée au volume du corps', () => {
    const r = 26, spacing = 11;
    const outer = buoyancySampleRadius(r, spacing);
    const inner = r + BODY_CONTACT_MARGIN_2D;
    const fullCount = Math.PI * (outer * outer - inner * inner) / (spacing * spacing);
    expect(submergedShellFraction2D(0, r, spacing)).toBe(0);
    expect(submergedShellFraction2D(fullCount * 0.5, r, spacing)).toBeCloseTo(0.5, 6);
    expect(submergedShellFraction2D(fullCount, r, spacing)).toBeCloseTo(1, 6);
    expect(submergedShellFraction2D(fullCount * 3, r, spacing)).toBe(1);
  });

  it('convertit une occupation 3D depuis le volume de coque, pas le volume intérieur vide', () => {
    const r = 30, spacing = 16;
    const outer = buoyancySampleRadius(r, spacing);
    const inner = r + BODY_CONTACT_MARGIN_3D;
    const fullCount = 4 / 3 * Math.PI * (outer ** 3 - inner ** 3) / spacing ** 3;
    expect(submergedShellFraction3D(fullCount * 0.52, r, spacing)).toBeCloseTo(0.52, 6);
    expect(submergedShellFraction3D(fullCount * 0.78, r, spacing)).toBeCloseTo(0.78, 6);
    expect(submergedShellFraction3D(fullCount, r, spacing)).toBeCloseTo(1, 6);
  });

  it('neutralise les entrées invalides sans produire NaN', () => {
    for (const value of [
      submergedShellFraction2D(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY),
      submergedShellFraction3D(Number.NEGATIVE_INFINITY, Number.NaN, 0),
    ]) {
      expect(value).toBe(0);
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});
