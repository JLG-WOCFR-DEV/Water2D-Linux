import { describe, expect, it } from 'vitest';
import {
  BODY_CONTACT_MARGIN_2D,
  BODY_CONTACT_MARGIN_3D,
  DEFAULT_BALL_DISPLACEMENT_RATIO_3D,
  DEFAULT_DUCK_DISPLACEMENT_RATIO_3D,
  buoyancySampleRadius,
  buoyancyVerticalAcceleration,
  diskVolume2D,
  displacedVolume,
  sphereVolume3D,
  submergedShellFraction2D,
  submergedShellFraction3D,
  verticalWakeDamping,
} from '../src/buoyancy';

describe('flottabilité par coque échantillonnée', () => {
  it('calibre les jouets 3D sur leur volume visuel et leur coque creuse', () => {
    expect(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D).toBeCloseTo(0.34);
    expect(DEFAULT_BALL_DISPLACEMENT_RATIO_3D).toBeCloseTo(0.10);
    expect(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D).toBeGreaterThan(DEFAULT_BALL_DISPLACEMENT_RATIO_3D);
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
      buoyancyVerticalAcceleration(Number.NaN, 1, 1),
      verticalWakeDamping(Number.NaN, -1),
    ]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('sépare Archimède, volume déplacé et sillage', () => {
    expect(displacedVolume(diskVolume2D(10), 0.5)).toBeCloseTo(0.5 * Math.PI * 100, 12);
    expect(sphereVolume3D(2)).toBeCloseTo(4 / 3 * Math.PI * 8, 12);
    expect(buoyancyVerticalAcceleration(1500, 1, 0.5)).toBeCloseTo(-3000, 12);
    expect(buoyancyVerticalAcceleration(1500, 1, 3)).toBeCloseTo(-500, 12);
    const g = 1500, sub = 0.68, ratio = 0.68;
    expect(g + buoyancyVerticalAcceleration(g, sub, ratio)).toBeCloseTo(0, 12);
    expect(verticalWakeDamping(1, 0)).toBe(1);
    expect(verticalWakeDamping(1, 1 / 60)).toBeLessThan(1);
  });
});
