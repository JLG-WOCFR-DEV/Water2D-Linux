import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CAMERA_COLLIDES_WITH_BODIES,
  PICK_GLASS_OCCLUDES,
  PICK_WATER_OCCLUDES,
  pickRadiusForScreen,
  pickScene3D,
  pointerMayDisturbHeightfield3D,
  type PickBody3D,
} from '../src/pick3d';

const ball = (x: number, z: number, r = 30): PickBody3D => ({
  type: 0, x, y: 80, z, r, qx: 0, qy: 0, qz: 0, qw: 1,
});

describe('picking 3D', () => {
  it('prend l’objet opaque le plus proche, pas celui derrière', () => {
    const hit = pickScene3D({
      eye: [0, 80, -200],
      rd: [0, 0, 1],
      bodies: [ball(0, 80), ball(0, 180)],
    });
    expect(hit).toMatchObject({ kind: 'body', index: 0 });
    const behind = pickScene3D({
      eye: [0, 80, -200],
      rd: [0, 0, 1],
      bodies: [ball(0, 180)],
    });
    expect(behind?.index).toBe(0);
    expect(hit && behind ? hit.t < behind.t : false).toBe(true);
  });

  it('ne traite ni la vitre ni l’eau comme occludeurs', () => {
    expect(PICK_GLASS_OCCLUDES).toBe(false);
    expect(PICK_WATER_OCCLUDES).toBe(false);
    const hit = pickScene3D({
      eye: [0, 80, -400],
      rd: [0, 0, 1],
      bodies: [ball(0, 0)],
    });
    expect(hit?.kind).toBe('body');
  });

  it('préfère le mesh du canard tourné au proxy, et retombe sur la sphère si le mesh rate', () => {
    const duck: PickBody3D = {
      type: 1, x: 0, y: 80, z: 0, r: 30,
      qx: 0, qy: 0.3826834323650898, qz: 0, qw: 0.9238795325112867,
    };
    const meshHit = pickScene3D({
      eye: [0, 80, -120],
      rd: [0, 0, 1],
      bodies: [duck],
      pickDuckMesh: () => 42,
    });
    expect(meshHit).toMatchObject({ kind: 'body', via: 'mesh', t: 42 });
    const fallback = pickScene3D({
      eye: [0, 80, -120],
      rd: [0, 0, 1],
      bodies: [duck],
      pickDuckMesh: () => -1,
    });
    expect(fallback?.via === 'sphere' || fallback?.via === 'padded-sphere').toBe(true);
    expect(fallback && fallback.t).toBeGreaterThan(0);
  });

  it('élargit un petit objet distant à au moins 12 px', () => {
    const padded = pickRadiusForScreen(2, 800, 720, 12, 50);
    expect(padded).toBeGreaterThan(2);
    const missTight = pickScene3D({
      eye: [0, 80, 0],
      rd: [3.5, 0, 800],
      bodies: [ball(0, 800, 2)],
      viewportHeight: 720,
      minPickPixels: 0.01,
    });
    const hitPad = pickScene3D({
      eye: [0, 80, 0],
      rd: [3.5, 0, 800],
      bodies: [ball(0, 800, 2)],
      viewportHeight: 720,
      minPickPixels: 12,
    });
    expect(missTight).toBeNull();
    expect(hitPad?.via).toBe('padded-sphere');
  });

  it('n’ajoute pas de collision caméra/objet', () => {
    expect(CAMERA_COLLIDES_WITH_BODIES).toBe(false);
  });

  it('n’agite la nappe que dans le vide, hors pause', () => {
    expect(pointerMayDisturbHeightfield3D({
      paused: false, tool: 'interact', button: 0, shiftKey: false, hitPickable: false,
    })).toBe(true);
    expect(pointerMayDisturbHeightfield3D({
      paused: true, tool: 'interact', button: 0, shiftKey: false, hitPickable: false,
    })).toBe(false);
    expect(pointerMayDisturbHeightfield3D({
      paused: false, tool: 'interact', button: 0, shiftKey: false, hitPickable: true,
    })).toBe(false);
    expect(pointerMayDisturbHeightfield3D({
      paused: false, tool: 'select', button: 0, shiftKey: false, hitPickable: false,
    })).toBe(false);
  });

  it('chrome : pause et objet gagnent sur l’onde', () => {
    const main3d = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    expect(main3d).toContain('pointerMayDisturbHeightfield3D');
    expect(main3d).toContain('__pickAudit');
    expect(main3d).toContain('__placePickPair');
  });
});
