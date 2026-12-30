import { describe, expect, it } from 'vitest';
import {
  bathFoamLeft,
  DEFAULT_WATER_STYLE,
  foamKindOf,
  isDefaultStyle,
  styledOptics,
  styledWater,
  WATER_STYLE_LIMITS,
} from '../src/next/liquid/waterStyle';
import { hourOf, sunAt } from '../src/next/ui/dayCycle';
import { VIEW_KEYS, viewOfKey } from '../src/next/ui/ViewMenu';

const pool = { absorb: [2, 0.6, 0.4], scatter: [0.02, 0.2, 0.3, 0.2] };

describe('water style', () => {
  it('leaves the look of the experience alone until something is changed', () => {
    expect(styledOptics(pool, DEFAULT_WATER_STYLE)).toBe(pool);
    expect(isDefaultStyle(DEFAULT_WATER_STYLE)).toBe(true);
    expect(isDefaultStyle(styledWater(DEFAULT_WATER_STYLE, { colour: '#1f5fbf' }))).toBe(false);
  });
  it('keeps every amount in its range and ignores what cannot be read', () => {
    for (const [key, { min, max }] of Object.entries(WATER_STYLE_LIMITS)) {
      expect(min).toBeLessThan(1);
      expect(max).toBeGreaterThan(1);
      expect(styledWater(DEFAULT_WATER_STYLE, { [key]: 99 })).toMatchObject({ [key]: max });
      expect(styledWater(DEFAULT_WATER_STYLE, { [key]: -99 })).toMatchObject({ [key]: min });
      expect(styledWater(DEFAULT_WATER_STYLE, { [key]: Number.NaN })).toEqual(DEFAULT_WATER_STYLE);
    }
    expect(styledWater(DEFAULT_WATER_STYLE, { colour: 'red' }).colour).toBeNull();
  });
  it('gives each water its foam: that of the experience until another is picked', () => {
    expect(foamKindOf('grand-splash', 'clear')).toBe('tap');
    expect(foamKindOf('crique', 'clear')).toBe('sea');
    expect(foamKindOf('grand-splash', 'sea')).toBe('sea');
    const bath = styledWater(DEFAULT_WATER_STYLE, { foamKind: 'bath' });
    expect(bath.foamKind).toBe('bath');
    expect(isDefaultStyle(bath)).toBe(false);
    expect(styledWater(bath, { foamKind: 'beer' as 'bath' }).foamKind).toBe('bath');
    expect(styledWater(bath, { foamKind: null })).toEqual(DEFAULT_WATER_STYLE);
  });
  it('keeps the bath foam as high as measured (US 5,336,446, table I, mean of six)', () => {
    const measured: [number, number][] = [
      [5, 79.2 / 88.7],
      [15, 68.8 / 88.7],
      [30, 64.5 / 88.7],
    ];
    for (const [minutes, share] of measured)
      expect(Math.abs(bathFoamLeft(minutes * 60) / bathFoamLeft(60) - share)).toBeLessThan(0.02);
  });
  it('gives finite optics at every extreme, clearer water taking less light', () => {
    for (const colour of [null, '#000000', '#ff0000', '#ffffff'])
      for (const clarity of [0, 1, 2]) {
        const { absorb, scatter } = styledOptics(pool, styledWater(DEFAULT_WATER_STYLE, { colour, clarity }));
        expect([...absorb, ...scatter].every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
        expect(scatter).toHaveLength(4);
      }
    const red = (clarity: number) =>
      styledOptics(pool, styledWater(DEFAULT_WATER_STYLE, { clarity })).absorb[0];
    expect(red(0)).toBeGreaterThan(red(1));
    expect(red(1)).toBeGreaterThan(red(2));
  });
  it('lets through most of the picked colour', () => {
    const { absorb } = styledOptics(pool, styledWater(DEFAULT_WATER_STYLE, { colour: '#2f8f5b' }));
    expect(absorb[1]).toBeLessThan(absorb[2]);
    expect(absorb[2]).toBeLessThan(absorb[0]);
  });
});

describe('the walk of the sun', () => {
  it('rises, culminates at noon and starts again in the dark, without a jump', () => {
    expect(sunAt(0).intensity).toBe(0);
    expect(sunAt(0.999).intensity).toBeLessThan(0.01);
    expect(sunAt(0.5).elevationDeg).toBeCloseTo(60);
    expect(sunAt(0.5).intensity).toBe(1);
    expect(sunAt(0.1).colorTemperatureK).toBeLessThan(sunAt(0.5).colorTemperatureK);
    for (let hour = 0; hour < 1; hour += 0.01) {
      const { azimuthDeg, elevationDeg } = sunAt(hour);
      expect(azimuthDeg).toBeGreaterThanOrEqual(0);
      expect(azimuthDeg).toBeLessThan(360);
      expect(elevationDeg).toBeGreaterThanOrEqual(5);
    }
  });
  it('starts from where the sun stands', () => {
    for (const hour of [0.2, 0.5, 0.8]) expect(hourOf(sunAt(hour))).toBeCloseTo(hour);
  });
});

describe('the keys of the views', () => {
  it('go by the place of the key, 1 being the water', () => {
    expect(VIEW_KEYS).toHaveLength(9);
    expect(viewOfKey('Digit1')).toBe('water');
    expect(viewOfKey('Numpad9')).toBe(VIEW_KEYS[8]);
    for (const code of ['Digit0', 'Numpad0', 'KeyA', '']) expect(viewOfKey(code)).toBeNull();
  });
});
