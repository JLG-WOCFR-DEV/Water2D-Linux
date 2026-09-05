import { describe, expect, it } from 'vitest';
import { waterContactCrossing } from '../src/waterContact3d';

describe('contact aux discontinuités de profondeur', () => {
  it('couvre le saut GPU observé de +39 à -21 sans exiger un échantillon nul', () => {
    const left = waterContactCrossing(39, -21), right = waterContactCrossing(-21, 39);
    expect(left).toBeGreaterThan(0.18);
    expect(right).toBeGreaterThan(0.18);
    expect(left + right).toBeCloseTo(1);
  });
  it('ne crée aucune ligne pour des surfaces séparées ou des données invalides', () => {
    for (const gaps of [[39, 21], [-39, -21], [NaN, 1], [1, Infinity]]) {
      expect(waterContactCrossing(...gaps as [number, number])).toBe(0);
    }
  });
  it('préserve la couverture quand la frontière glisse entre les pixels', () => {
    for (let i = 1; i < 100; i++) {
      const a = waterContactCrossing(i, i - 100), b = waterContactCrossing(i - 100, i);
      expect(a + b).toBeCloseTo(1);
      expect(Math.max(a, b)).toBeGreaterThanOrEqual(0.5);
    }
  });
});
