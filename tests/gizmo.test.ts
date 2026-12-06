import { describe, expect, it } from 'vitest';
import { camBasis } from '../src/render3d';
import {
  compactF32Stride,
  createSmoothAnchor,
  gizmoSize2D,
  gizmoSizePx,
  isDeleteKey,
  lightPreviewEl,
  parseSceneItemKey,
  placeGizmo,
  projectWorldToCss,
  rayAABB,
  raySphere,
  sceneItemKey,
  shiftSelection,
  syncSceneSelect
} from '../src/gizmo';

describe('sélection / gizmo', () => {
  it('encode et parse les clés du menu objets', () => {
    expect(sceneItemKey({ kind: 'body', index: 2 })).toBe('body:2');
    expect(parseSceneItemKey('rock:3')).toEqual({ kind: 'rock', index: 3 });
    expect(parseSceneItemKey('lamp:0')).toBeNull();
    expect(parseSceneItemKey('')).toBeNull();
  });

  it('syncSceneSelect ignore un select absent', () => {
    expect(() => syncSceneSelect(null, [], null)).not.toThrow();
  });

  it('reconnaît Suppr, Delete et Backspace', () => {
    expect(isDeleteKey({ code: 'Delete', key: 'Delete' })).toBe(true);
    expect(isDeleteKey({ code: 'Backspace', key: 'Backspace' })).toBe(true);
    expect(isDeleteKey({ code: 'KeyX', key: 'x' })).toBe(false);
  });

  it('décale l’index après suppression, ou annule si c’était l’objet', () => {
    expect(shiftSelection({ kind: 'rock', index: 2 }, 'rock', 2)).toBeNull();
    expect(shiftSelection({ kind: 'rock', index: 3 }, 'rock', 1)).toEqual({ kind: 'rock', index: 2 });
    expect(shiftSelection({ kind: 'body', index: 0 }, 'rock', 0)).toEqual({ kind: 'body', index: 0 });
    expect(shiftSelection(null, 'light', 0)).toBeNull();
  });

  it('compacte un tableau f32 par stride', () => {
    const a = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(compactF32Stride(a, 4, 2, 1)).toBe(3);
    expect(Array.from(a.subarray(0, 6))).toEqual([1, 2, 5, 6, 7, 8]);
    expect(a[6]).toBe(0);
    expect(a[7]).toBe(0);
    expect(compactF32Stride(a, 3, 2, 9)).toBe(3);
  });

  it('rayon–sphère : hit devant, miss à côté, ignore derrière', () => {
    expect(raySphere([0, 0, 0], [0, 0, 1], 0, 0, 10, 2)).toBeCloseTo(10);
    expect(raySphere([0, 0, 0], [0, 0, 1], 8, 0, 10, 2)).toBe(-1);
    expect(raySphere([0, 0, 0], [0, 0, 1], 0, 0, -10, 2)).toBe(-1);
  });

  it('rayon–AABB : hit, miss, et origin à l’intérieur', () => {
    expect(rayAABB([0, 0, -5], [0, 0, 1], [-1, -1, 0], [1, 1, 2])).toBeCloseTo(5);
    expect(rayAABB([8, 0, 0], [0, 0, 1], [-1, -1, 0], [1, 1, 2])).toBe(-1);
    expect(rayAABB([0, 0, 0.5], [0, 0, 1], [-1, -1, 0], [1, 1, 2])).toBeGreaterThan(0);
  });

  it('décale aussi une sélection robinet', () => {
    expect(shiftSelection({ kind: 'tap', index: 0 }, 'rock', 0)).toEqual({ kind: 'tap', index: 0 });
  });

  it('projette le centre du bac au milieu de l’écran en yaw 0', () => {
    const cam = camBasis(0, 0, 100, [0, 0, 0], null);
    const p = projectWorldToCss([0, 0, 0], cam, { left: 0, top: 0, width: 800, height: 600 });
    expect(p.visible).toBe(true);
    expect(p.x).toBeCloseTo(400, 0);
    expect(p.y).toBeCloseTo(300, 0);
    expect(p.depth).toBeGreaterThan(50);
    const behind = projectWorldToCss([0, 0, 200], cam, { left: 0, top: 0, width: 800, height: 600 });
    expect(behind.visible).toBe(false);
  });

  it('borne la taille écran du gizmo', () => {
    expect(gizmoSize2D(26, 1)).toBeGreaterThan(40);
    expect(gizmoSize2D(400, 4)).toBe(108);
    expect(gizmoSizePx(20, 900, 720)).toBeGreaterThan(27);
    expect(gizmoSizePx(80, 40, 2000)).toBe(108);
    expect(typeof lightPreviewEl).toBe('function');
  });

  it('placeGizmo écrit left/top/taille et masque si invisible', () => {
    const el = {
      hidden: true,
      dataset: {} as Record<string, string>,
      style: { left: '', top: '', width: '', height: '' },
      classList: { n: false, toggle(_n: string, on: boolean) { this.n = on; } }
    } as unknown as HTMLElement;
    placeGizmo(el, 120, 80, 48, { axes: 3 });
    expect(el.hidden).toBe(false);
    expect(el.style.left).toBe('120px');
    expect(el.style.top).toBe('80px');
    expect(el.style.width).toBe('48px');
    placeGizmo(el, 0, 0, 10, { visible: false });
    expect(el.hidden).toBe(true);
  });

  it('createSmoothAnchor colle au premier affichage, amortit ensuite et fige au survol', () => {
    const anchor = createSmoothAnchor(10);
    const first = anchor.step(100, 200, 40, 'body:0', 1 / 60);
    expect(first).toEqual({ x: 100, y: 200, size: 40 });
    const mid = anchor.step(200, 200, 40, 'body:0', 1 / 60);
    expect(mid.x).toBeGreaterThan(100);
    expect(mid.x).toBeLessThan(200);
    const frozen = anchor.step(300, 200, 40, 'body:0', 1 / 60, { freeze: true });
    expect(frozen.x).toBe(mid.x);
    const switched = anchor.step(400, 150, 50, 'light:1', 1 / 60);
    expect(switched).toEqual({ x: 400, y: 150, size: 50 });
  });
});
