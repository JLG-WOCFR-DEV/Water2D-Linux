import { describe, expect, it } from 'vitest';
import { TILE_TEX_SIZE, TILE_WORLD, buildRgba8MipChain, generateTileMaps } from '../src/tileTex';

describe('textures de carrelage', () => {
  it('génère albedo et normales de la taille attendue', () => {
    const maps = generateTileMaps();
    expect(maps.size).toBe(TILE_TEX_SIZE);
    expect(maps.albedo.length).toBe(TILE_TEX_SIZE * TILE_TEX_SIZE * 4);
    expect(maps.normal.length).toBe(TILE_TEX_SIZE * TILE_TEX_SIZE * 4);
  });

  it('assombrit les joints par rapport au centre de la dalle', () => {
    const maps = generateTileMaps(64);
    const at = (x: number, y: number) => {
      const i = (y * 64 + x) * 4;
      return maps.albedo[i] + maps.albedo[i + 1] + maps.albedo[i + 2];
    };
    expect(at(32, 32)).toBeGreaterThan(at(1, 1));
  });

  it('répète à 96 unités monde, pas 64 px', () => {
    expect(TILE_WORLD).toBe(96);
  });

  it('préfiltre toutes les échelles et renormalise les normales', () => {
    const maps = generateTileMaps(32);
    const albedo = buildRgba8MipChain(maps.albedo, maps.size);
    const normals = buildRgba8MipChain(maps.normal, maps.size, true);
    expect(albedo.map(level => level.size)).toEqual([32, 16, 8, 4, 2, 1]);
    expect(normals).toHaveLength(albedo.length);
    const last = normals.at(-1)!.data;
    const nx = last[0] / 127.5 - 1;
    const ny = last[1] / 127.5 - 1;
    const nz = last[2] / 127.5 - 1;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 1);
  });

  it('garde une matière continue au centre des dalles, sans bruit sel-poivre', () => {
    const maps = generateTileMaps(64);
    let delta = 0;
    let samples = 0;
    for (let y = 10; y < 54; y++) {
      for (let x = 10; x < 53; x++) {
        const a = (y * 64 + x) * 4;
        const b = a + 4;
        delta += Math.abs(maps.albedo[a] - maps.albedo[b]);
        delta += Math.abs(maps.albedo[a + 1] - maps.albedo[b + 1]);
        delta += Math.abs(maps.albedo[a + 2] - maps.albedo[b + 2]);
        samples += 3;
      }
    }
    expect(delta / samples).toBeLessThan(3.5);
  });
});
