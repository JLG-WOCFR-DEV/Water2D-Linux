import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PBR_TEXTURES_WGSL } from '../src/pbrTextures3d';
import {
  ceramicTilesAlong3D,
  DEFAULT_DUCK_RADIUS_3D,
  defaultDuckPose3D,
  SCENE_TILE_COUNT_3D,
  SCENE_TILE_MAP_WORLD_3D,
  SCENE_TILE_WORLD_3D,
  sceneTileMapUv3D,
  shouldSeedDefaultDuck3D,
  tilesCoveredByRadius3D,
} from '../src/sceneVisible3d';
import { shade3Program } from '../src/wgsl3d';

describe('scène visible 3D', () => {
  it('le 1K Tiles036 fait 10 dalles de 16 u, pas 320 u le scan', () => {
    expect(SCENE_TILE_COUNT_3D).toBe(10);
    expect(SCENE_TILE_WORLD_3D).toBe(16);
    expect(SCENE_TILE_MAP_WORLD_3D).toBe(160);
    expect(sceneTileMapUv3D(160, 0)).toEqual([1, 0]);
    expect(sceneTileMapUv3D(0, 80)).toEqual([0, 0.5]);
  });

  it('le canard couvre plus de 3 dalles, le bac plus de 20', () => {
    expect(DEFAULT_DUCK_RADIUS_3D).toBe(30);
    expect(tilesCoveredByRadius3D()).toBeGreaterThan(3);
    expect(ceramicTilesAlong3D(440)).toBeGreaterThan(20);
  });

  it('SSFR et heightfield échantillonnent la même période, parois comprises', () => {
    expect(PBR_TEXTURES_WGSL).toContain('let uv = p.xz / 160.0');
    expect(PBR_TEXTURES_WGSL).not.toContain('p.xz / 320.0');
    expect(shade3Program).toContain('hp.xz / 160.0');
    expect(shade3Program).toContain('wallTileUV(hp, wn)');
    expect(shade3Program).not.toContain('96.0 / 320.0');
  });

  it('un canard au froid seulement sans URL ni scène sauvée', () => {
    expect(shouldSeedDefaultDuck3D({ explicitScene: false, savedScene: null })).toBe(true);
    expect(shouldSeedDefaultDuck3D({ explicitScene: true, savedScene: null })).toBe(false);
    expect(shouldSeedDefaultDuck3D({ explicitScene: false, savedScene: { bodies: [] } })).toBe(false);
    const pose = defaultDuckPose3D([-220, 0, -220], [220, 300, 220]);
    expect(pose).toEqual({ x: 0, y: 174, z: 0 });
  });

  it('main3d pose le canard après la persistance, sans toucher à TILE_WORLD 2D', () => {
    const main = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    const tiles = readFileSync(new URL('../src/tileTex.ts', import.meta.url), 'utf8');
    expect(main).toContain('shouldSeedDefaultDuck3D');
    expect(main).toContain('defaultDuckPose3D');
    expect(main).toContain('attachSceneDocumentPersist');
    expect(main).toContain('localSceneKeyPresent');
    expect(tiles).toContain('export const TILE_WORLD = 96');
    const seedAt = main.indexOf('if (shouldSeedDefaultDuck3D({');
    expect(seedAt).toBeGreaterThan(0);
    const seed = main.slice(seedAt, main.indexOf('bindSceneFileControls({', seedAt));
    const drop = seed.indexOf('sim.dropBody(1, pose.x, pose.y, pose.z)');
    expect(drop).toBeGreaterThan(0);
    expect(seed.indexOf('publishScene()', drop)).toBeGreaterThan(drop);
    expect(seed.indexOf('refreshSceneList()', drop)).toBeGreaterThan(drop);
  });
});
