import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FLY_BOUNDS } from '../src/camera3d';
import {
  capturePointer3D, clampViewDist3, clampViewTarget3, isTrackedPointer3D,
  releasePointer3D, shouldRenderCameraWhilePaused, spaceResetsFluid3D,
  VIEW3_DIST_MAX, type PointerGesture3D,
} from '../src/cameraInput3d';

describe('capture et libération de pointeur', () => {
  it('est idempotente et ignore un second doigt', () => {
    const held: number[] = [];
    const target = {
      setPointerCapture: (id: number) => { held.push(id); },
      hasPointerCapture: (id: number) => held.includes(id),
      releasePointerCapture: (id: number) => { held.splice(held.indexOf(id), 1); },
    };
    const gesture: PointerGesture3D = { pointerId: null };
    capturePointer3D(target, gesture, 7);
    expect(gesture.pointerId).toBe(7);
    expect(isTrackedPointer3D(gesture, 7)).toBe(true);
    expect(isTrackedPointer3D(gesture, 8)).toBe(false);
    releasePointer3D(target, gesture, 7);
    releasePointer3D(target, gesture, 7);
    expect(gesture.pointerId).toBeNull();
    expect(held).toEqual([]);
    expect(isTrackedPointer3D(gesture, 8)).toBe(true);
  });
});

describe('Espace et pause caméra', () => {
  it('ne reset jamais l’eau avec Espace, y compris un appui bref', () => {
    expect(spaceResetsFluid3D(true, false, 'keyup')).toBe(false);
    expect(spaceResetsFluid3D(true, true, 'keyup')).toBe(false);
    expect(spaceResetsFluid3D(true, false, 'blur')).toBe(false);
    expect(spaceResetsFluid3D(true, false, 'hidden')).toBe(false);
  });

  it('n’envoie une frame caméra en pause que si la pose a changé et le GPU est libre', () => {
    expect(shouldRenderCameraWhilePaused(true, true, false, false)).toBe(true);
    expect(shouldRenderCameraWhilePaused(false, true, false, false)).toBe(false);
    expect(shouldRenderCameraWhilePaused(true, false, false, false)).toBe(false);
    expect(shouldRenderCameraWhilePaused(true, true, true, false)).toBe(false);
    expect(shouldRenderCameraWhilePaused(true, true, false, true)).toBe(false);
  });
});

describe('bornes de vue 3D', () => {
  it('autorise l’exploration mondiale sans NaN', () => {
    expect(clampViewDist3(4000)).toBe(4000);
    expect(clampViewDist3(9)).toBe(36);
    expect(clampViewDist3(Number.NaN)).toBe(820);
    expect(clampViewDist3(9e9)).toBe(VIEW3_DIST_MAX);
    expect(clampViewTarget3(0, 1500, 0)).toBe(1500);
    expect(clampViewTarget3(1, 4, 118)).toBe(FLY_BOUNDS.min[1]);
    expect(clampViewTarget3(2, 1e9, 0)).toBe(8000);
    expect(clampViewTarget3(2, Number.POSITIVE_INFINITY, 0)).toBe(0);
  });
});

describe('intégration main3d', () => {
  it('branche le contrôleur de nage sans téléportation historique', () => {
    const src = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    expect(src).toContain('setCameraMode3D');
    expect(src).toContain('recenterCamera3D');
    expect(src).toContain('new SwimMotion3D');
    expect(src).toContain('moveCameraInTank3D');
    expect(src).toContain('shouldRenderCameraWhilePaused');
    expect(src).toContain('spaceResetsFluid3D');
    expect(src).toContain('frameOnce(99, 99, FRAME_DT, false)');
    expect(src).not.toContain('enterFly');
    expect(src).not.toContain('exitFly');
    expect(src).not.toContain('FLY_SPEED');
    expect(src).toContain("if (e.repeat) return");
  });
});

describe('chrome navigation 3D', () => {
  it('expose meta viewport, caméra et pad tactile dans le document', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<meta name="viewport" content="width=device-width/);
    expect(html).toContain('id="camOrbit"');
    expect(html).toContain('id="camSwim"');
    expect(html).toContain('id="camRecenter"');
    expect(html).toContain('id="panelToggle"');
    expect(html).toMatch(/id="panelToggle"[^>]*aria-label="Options graphiques"/);
    expect(html).toContain('id="swimPad"');
    expect(html).toContain('data-code="KeyW"');
    expect(html).toContain('id="uiSimple"');
    expect(html).toContain('id="o_resetWater"');
    expect(html).toContain('id="playbar"');
    expect(html).toContain('data-expert');
    expect(html).not.toMatch(/Espace : reset eau/);
  });
});
