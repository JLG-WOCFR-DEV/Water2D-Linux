import { describe, expect, it } from 'vitest';
import {
  LIGHT3_STRIDE, light3AimOf, light3DirDeg, light3KindOf, setLight3DirDeg, writeLight3
} from '../src/light3d';

describe('lampes 3D', () => {
  it('packe pos, kind, intensité, visée et couleur sur 12 floats', () => {
    const buf = new Float32Array(LIGHT3_STRIDE);
    writeLight3(buf, 0, {
      x: 10, y: 80, z: -20, kind: 'point', intensity: 1.4,
      ax: 0, ay: -1, az: 0, cone: 40, r: 1, g: 0.5, b: 0.2
    });
    expect(buf[0]).toBe(10);
    expect(buf[1]).toBe(80);
    expect(buf[2]).toBe(-20);
    expect(light3KindOf(buf, 0)).toBe('point');
    expect(buf[4]).toBeCloseTo(1.4);
    expect(buf[8]).toBe(40);
    expect(buf[9]).toBe(1);
    expect(buf[11]).toBeCloseTo(0.2);
  });

  it('oriente en azimut (0° = +X, 90° = +Z) en conservant l’élévation', () => {
    const buf = new Float32Array(LIGHT3_STRIDE);
    writeLight3(buf, 0, { x: 0, y: 0, z: 0, kind: 'spot', ax: 1, ay: 0, az: 0 });
    setLight3DirDeg(buf, 0, 90);
    expect(light3KindOf(buf, 0)).toBe('spot');
    expect(light3DirDeg(buf, 0)).toBeCloseTo(90, 0);
    const [ax, ay, az] = light3AimOf(buf, 0);
    expect(ax).toBeCloseTo(0, 5);
    expect(ay).toBeCloseTo(0, 5);
    expect(az).toBeCloseTo(1, 5);
  });

  it('normalise la visée nulle vers le bas', () => {
    const buf = new Float32Array(LIGHT3_STRIDE);
    writeLight3(buf, 0, { x: 1, y: 2, z: 3, ax: 0, ay: 0, az: 0 });
    const [, ay] = light3AimOf(buf, 0);
    expect(ay).toBeCloseTo(-1, 5);
  });

  it('encode/décode néon immersible (3) et LED piscine (4) et oriente un néon à l’horizontale', () => {
    const buf = new Float32Array(LIGHT3_STRIDE * 2);
    writeLight3(buf, 0, { x: 0, y: 40, z: 0, kind: 'neon', intensity: 1.8, r: 0, g: 0.9, b: 1 });
    writeLight3(buf, 1, { x: 20, y: 24, z: 20, kind: 'led', intensity: 1.5, r: 1, g: 0.2, b: 0.8 });
    expect(light3KindOf(buf, 0)).toBe('neon');
    expect(light3KindOf(buf, 1)).toBe('led');
    setLight3DirDeg(buf, 0, 90);
    expect(light3KindOf(buf, 0)).toBe('neon');
    const [ax, ay, az] = light3AimOf(buf, 0);
    expect(ax).toBeCloseTo(0, 5);
    expect(ay).toBeCloseTo(0, 5);
    expect(az).toBeCloseTo(1, 5);
  });
});
