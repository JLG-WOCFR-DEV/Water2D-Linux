import { describe, expect, it } from 'vitest';
import {
  LIGHT_PLACE_MIN_EYE,
  LIGHT_PLACE_MISS_HUD,
  clampLightHeight,
  clampLightToVolume,
  dragLightFromRay,
  lightPlaceVolume,
  placeLightFromRay,
  preferredLightHeight,
} from '../src/lightPlacement3d';

const tank = { min: [-220, 0, -220], max: [220, 300, 220] };
const piston = { min: [-220, 0, -220], max: [80, 300, 220] };

function onRay(hit: { point: [number, number, number]; t: number }, eye: number[], rd: number[]) {
  const len = Math.hypot(rd[0], rd[1], rd[2]);
  const d = [rd[0] / len, rd[1] / len, rd[2] / len];
  expect(hit.point[0]).toBeCloseTo(eye[0] + d[0] * hit.t, 5);
  expect(hit.point[1]).toBeCloseTo(eye[1] + d[1] * hit.t, 5);
  expect(hit.point[2]).toBeCloseTo(eye[2] + d[2] * hit.t, 5);
}

describe('placement 3D des lampes', () => {
  it('place près de l’eau, sur le rayon, pas au plafond boxMax+80', () => {
    const eye = [0, 240, -180];
    const rd = [0, 126 - 240, 180];
    const hit = placeLightFromRay(eye, rd, tank, { waterLevel: 90 });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.via).toBe('plane');
    expect(hit.point[1]).toBeCloseTo(preferredLightHeight(tank.min, tank.max, 90), 5);
    expect(hit.point[1]).toBeLessThan(300);
    expect(hit.point[1]).not.toBe(380);
    expect(Math.abs(hit.point[0])).toBeLessThan(20);
    expect(Math.abs(hit.point[2])).toBeLessThan(20);
    onRay(hit, eye, rd);
  });

  it('refuse le ciel, un rayon invalide et une lampe derrière l’œil', () => {
    expect(placeLightFromRay([0, 400, -500], [0, 1, 0], tank).ok).toBe(false);
    expect(placeLightFromRay([0, 400, -500], [0, 1, 0], tank)).toMatchObject({ reason: 'miss' });
    expect(placeLightFromRay([Number.NaN, 0, 0], [0, -1, 0], tank)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(placeLightFromRay([0, 126, 0], [0, 0, 0], tank)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(placeLightFromRay([0, 126, 400], [0, 0, 1], tank)).toMatchObject({ ok: false, reason: 'behind' });
    expect(LIGHT_PLACE_MISS_HUD).toBe('Viser le bassin');
  });

  it('garde le point sur le rayon même presque horizontal, sans clamp XZ silencieux', () => {
    const eye = [0, 126, -400];
    const rd = [0, 0, 1];
    const hit = placeLightFromRay(eye, rd, tank);
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.via).toBe('volume');
    onRay(hit, eye, rd);
    const volume = lightPlaceVolume(tank.min, tank.max);
    expect(hit.point[2]).toBeCloseTo(volume.min[2], 5);
    expect(hit.point[0]).toBe(0);
  });

  it('en nage, avance le long du rayon et refuse un mur trop proche', () => {
    const inside = placeLightFromRay([0, 80, 0], [0, 0, 1], tank);
    expect(inside.ok).toBe(true);
    if (!inside.ok) return;
    expect(inside.t).toBeGreaterThanOrEqual(LIGHT_PLACE_MIN_EYE - 1e-6);
    expect(inside.point[2]).toBeCloseTo(LIGHT_PLACE_MIN_EYE, 5);
    expect(placeLightFromRay([0, 126, 220], [0, 0, 1], tank)).toMatchObject({ ok: false, reason: 'too-close' });
  });

  it('suit un bac rétréci par le piston et une caméra sous le plan', () => {
    const missRight = placeLightFromRay([200, 200, -400], [0, 0, 1], piston);
    expect(missRight.ok).toBe(false);
    const hit = placeLightFromRay([0, 200, -180], [0, 126 - 200, 180], piston, { waterLevel: 90 });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.point[0]).toBeLessThanOrEqual(80 + 12);
    const below = placeLightFromRay([0, 40, 0], [0, 1, 0], tank, { waterLevel: 90 });
    expect(below.ok).toBe(true);
    if (!below.ok) return;
    expect(below.via).toBe('plane');
    expect(below.point[1]).toBeCloseTo(126, 5);
  });

  it('glisse à hauteur constante dans le volume, et borne la hauteur d’inspecteur', () => {
    const eye = [0, 240, -180];
    const rd = [40, 200 - 240, 180];
    const drag = dragLightFromRay(eye, rd, 200, tank);
    expect(drag.ok).toBe(true);
    if (!drag.ok) return;
    const placed = placeLightFromRay(eye, rd, tank, { height: 200 });
    expect(placed.ok).toBe(true);
    if (placed.ok) expect(placed.point[1]).toBeCloseTo(200, 5);
    expect(dragLightFromRay([0, 200, -400], [0, 0, 1], 200, tank).ok).toBe(false);
    expect(clampLightHeight(380, tank)).toBeLessThan(380);
    expect(clampLightHeight(-10, tank)).toBe(lightPlaceVolume(tank.min, tank.max).min[1]);
    const clamped = clampLightToVolume(999, 80, -999, tank);
    const volume = lightPlaceVolume(tank.min, tank.max);
    expect(clamped[0]).toBe(volume.max[0]);
    expect(clamped[2]).toBe(volume.min[2]);
  });
});
