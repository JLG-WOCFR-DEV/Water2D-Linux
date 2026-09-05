import { describe, expect, it } from 'vitest';
import {
  AIM_LEN, LIGHT_STRIDE, coneWings, hexToRgb, lightAimOf, lightDirDeg,
  lightKindOf, resolveLightLevels, rgbToHex, setLightDirDeg, writeLight
} from '../src/light2d';

describe('lampes 2D', () => {
  it('packe kind, intensité, cône et couleur sur 12 floats', () => {
    const buf = new Float32Array(LIGHT_STRIDE);
    writeLight(buf, 0, { x: 10, y: 20, kind: 'spot', intensity: 1.5, cone: 40, r: 1, g: 0, b: 0.25 });
    expect(buf.length).toBe(12);
    expect(buf[0]).toBe(10);
    expect(buf[1]).toBe(20);
    expect(lightKindOf(buf, 0)).toBe('spot');
    expect(buf[3]).toBeCloseTo(1.5);
    expect(buf[6]).toBe(40);
    expect(buf[8]).toBe(1);
    expect(buf[10]).toBeCloseTo(0.25);
  });

  it('oriente en degrés (0° = +X, 90° = +Y)', () => {
    const buf = new Float32Array(LIGHT_STRIDE);
    writeLight(buf, 0, { x: 0, y: 0, kind: 'point' });
    setLightDirDeg(buf, 0, 90);
    expect(lightKindOf(buf, 0)).toBe('spot');
    expect(lightDirDeg(buf, 0)).toBeCloseTo(90, 0);
    const [ax, ay] = lightAimOf(buf, 0);
    expect(ax).toBeCloseTo(0, 5);
    expect(ay).toBeCloseTo(1, 5);
  });

  it('remplace une visée nulle par la direction par défaut', () => {
    const buf = new Float32Array(LIGHT_STRIDE);
    writeLight(buf, 0, { x: 0, y: 0, ax: 0, ay: 0 });
    expect(lightAimOf(buf, 0)).toEqual([0, 1]);
  });

  it('coupe à la fois la lumière globale et les lampes locales', () => {
    expect(resolveLightLevels(false, 1.2, 2)).toEqual([0, 0]);
    expect(resolveLightLevels(true, 1.2, 2)).toEqual([1.2, 2]);
  });

  it('convertit hex ↔ rgb', () => {
    expect(rgbToHex(1, 0, 0)).toBe('#ff0000');
    expect(hexToRgb('#0f0')[1]).toBeCloseTo(1);
    const rgb = hexToRgb('#fff4d0');
    expect(rgb[0]).toBeGreaterThan(0.9);
    expect(rgb[2]).toBeLessThan(0.9);
  });

  it('ailes du cône s’écartent avec l’ouverture', () => {
    const narrow = coneWings(0, 1, 10, AIM_LEN);
    const wide = coneWings(0, 1, 70, AIM_LEN);
    const nSpread = Math.hypot(narrow[0][0] - narrow[1][0], narrow[0][1] - narrow[1][1]);
    const wSpread = Math.hypot(wide[0][0] - wide[1][0], wide[0][1] - wide[1][1]);
    expect(wSpread).toBeGreaterThan(nSpread);
  });
});
