import { shouldRenderWhilePaused } from '../src/renderInvalidation';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FLY_BOUNDS } from '../src/camera3d';
import {
  BodyThrow3D, capturePointer3D, clampViewDist3, clampViewTarget3, isTrackedPointer3D,
  releasePointer3D, spaceResetsFluid3D,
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

describe('lancer au relâchement', () => {
  it('uses the recent world-space gesture and releases at rest after a pause', () => {
    const gesture = new BodyThrow3D();
    gesture.sample(200, 0, 0, 10);
    gesture.sample(3, 10, -2, 200);
    gesture.sample(8, 9, -4, 250);
    expect(gesture.release(250)).toEqual([100, -20, -40]);
    expect(gesture.release(370)).toEqual([0, 0, 0]);
  });

  it('limits speed without changing the direction of the throw', () => {
    const gesture = new BodyThrow3D();
    gesture.sample(0, 0, 0, 0);
    gesture.sample(-30, 0, 40, 16);
    expect(gesture.release(16)).toEqual([-210, 0, 280]);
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
    expect(shouldRenderWhilePaused(true, true, false, false)).toBe(true);
    expect(shouldRenderWhilePaused(false, true, false, false)).toBe(false);
    expect(shouldRenderWhilePaused(true, false, false, false)).toBe(false);
    expect(shouldRenderWhilePaused(true, true, true, false)).toBe(false);
    expect(shouldRenderWhilePaused(true, true, false, true)).toBe(false);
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
    expect(src).toContain('aimUnderwaterSnell3D');
    expect(src).toContain('helpHud()');
    expect(src).toContain('contextHud3D');
    expect(src).not.toContain('ren.flyEye ? sceneHud() : toolHudMessage');
    expect(src).toContain('new SwimMotion3D');
    expect(src).toContain('moveCameraInTank3D');
    expect(src).toContain('shouldRenderWhilePaused');
    expect(src).toContain('spaceResetsFluid3D');
    expect(src).toContain('frameOnce(99, 99, FRAME_DT, false)');
    expect(src).not.toContain('enterFly');
    expect(src).not.toContain('exitFly');
    expect(src).not.toContain('FLY_SPEED');
    expect(src).toContain("if (e.repeat) return");
    expect(src).toContain('setRendererSummaryTitle');
    expect(src).not.toMatch(/rendererSummary\.textContent\s*=/);
  });
});

describe('chrome navigation 3D', () => {
  it('expose meta viewport, caméra et pad tactile dans le document', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const tokensCss = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    expect(html).toMatch(/<meta name="viewport" content="width=device-width/);
    expect(html).toContain('id="camOrbit"');
    expect(html).toContain('id="camSwim"');
    expect(html).toMatch(/fenêtre/);
    expect(html).toContain('id="camRecenter"');
    expect(html).toContain('id="panelToggle"');
    expect(html).toMatch(/id="panelToggle"[^>]*aria-label="Réglages"/);
    expect(html).toContain('id="panelTitle">Réglages');
    expect(html).toContain('data-reset-group="Son"');
    expect(html).toContain('id="swimPad"');
    expect(html).toContain('data-code="KeyW"');
    expect(html).toContain('id="uiSimple"');
    expect(html).toContain('id="uiExpert"');
    expect(html).toContain('Laboratoire');
    expect(html).toContain('Qualité visuelle');
    expect(html).toContain('Composer le bassin');
    expect(html).toContain('id="addBtn"');
    expect(html).toContain('id="addMenu"');
    expect(html).toContain('id="toolStatus"');
    expect(html).toMatch(/data-tool="interact"[^>]*>[\s\S]*Agiter/);
    expect(html).toContain('id="o_resetWater"');
    expect(html).toContain('id="o_exportScene"');
    expect(html).toContain('id="o_importScene"');
    expect(html).toContain('id="o_library"');
    expect(html).toContain('id="o_capturePng"');
    expect(html).toContain('id="libraryDialog"');
    expect(html).toContain('id="o_undo"');
    expect(html).toContain('id="o_redo"');
    expect(html).toContain('id="insp_dup"');
    expect(html).toContain('Ctrl+Z ou Cmd+Z');
    expect(html).toContain('id="sceneFile"');
    expect(html).toContain('id="sceneFileStatus"');
    expect(html).toContain('Exporter enregistre les objets et la caméra');
    expect(html).toContain('id="playbar"');
    expect(html).toContain('id="modebarMore"');
    expect(html).toContain('id="waterReset"');
    expect(html).toContain('data-expert');
    expect(html).toContain('id="renderer3d_title"');
    expect(html).toMatch(/id="c"[^>]*aria-label="Bassin aquatique interactif"/);
    expect(html).toMatch(/id="o_qual"[^>]*aria-label="Netteté"/);
    expect(html).toMatch(/id="o_tapOn"[^>]*aria-label="Activer le robinet"/);
    expect(html).toContain('id="camRecenter"');
    expect(html).toMatch(/id="o_tapOn"/);
    expect(html).toContain('Bassin 3D');
    expect(html).toContain('Eau + objets');
    expect((html.match(/id="o_tapOn"/g) || []).length).toBe(1);
    expect((html.match(/id="o_pcount"/g) || []).length).toBe(1);
    expect(tokensCss).toContain('--ui-panel:#14242e');
    expect(tokensCss).toContain('--ui-surface:#1c3340');
    expect(tokensCss).toContain('--ui-text:#e8f4f8');
    expect(html).toContain('id="helpBtn"');
    expect(html).toContain('id="chooseExperience"');
    expect(html).toContain('id="actionStatus"');
    expect(html).toContain('id="loadTech"');
    expect(html).not.toMatch(/id="retryLoad"[^>]*>Reprendre/);
    expect(tokensCss).toContain('--ui-hit:44px');
    expect(html).toContain('Reconstruction et stabilité');
    expect(html).toContain('Surface, couleur et absorption');
    expect(html).not.toContain('<summary>Rendu eau</summary>');
    expect(html).toContain('id="qualityEffective"');
    expect(html.indexOf('id="o_liquidSurface"')).toBeGreaterThan(html.indexOf('id="sec_perf"'));
    expect(html.indexOf('id="o_pcount"')).toBeGreaterThan(html.indexOf('data-reset-group="Physique"'));
    expect(html).not.toMatch(/Espace : reset eau/);
  });
});
