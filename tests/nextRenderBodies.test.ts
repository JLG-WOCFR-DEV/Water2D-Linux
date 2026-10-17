import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY_VISUAL, parseBakedBodies, visualForMaterial } from '../src/next/render/core/bodies/visuals';

const halfToFloat = (h: number) => {
  const sign = h >> 15 ? -1 : 1, exponent = (h >> 10) & 31, mantissa = h & 1023;
  return sign * (exponent ? 2 ** (exponent - 15) * (1 + mantissa / 1024) : 2 ** -14 * mantissa / 1024);
};

describe('baked body shapes', () => {
  it('draws the duck, wooden and ice cubes and the granite pebble, and keeps everything else a sphere', () => {
    expect(visualForMaterial('canard')).toBe(BODY_VISUAL.duck);
    expect(visualForMaterial('chene')).toBe(BODY_VISUAL.cube);
    expect(visualForMaterial('glace')).toBe(BODY_VISUAL.cube);
    expect(visualForMaterial('granite')).toBe(BODY_VISUAL.pebble);
    for (const id of ['acier', 'verre', undefined, null, '__proto__', 'toString']) expect(visualForMaterial(id)).toBe(BODY_VISUAL.sphere);
  });
  it('ships three closed shapes with about the volume of the unit sphere proxy', () => {
    const file = readFileSync(new URL('../src/next/render/core/bodies/assets/bodies.sdf', import.meta.url));
    const baked = parseBakedBodies(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    expect(baked.count).toBe(3);
    const cells = baked.n ** 3, voxel = (2 * baked.extent / baked.n) ** 3;
    for (let shape = 0; shape < baked.count; shape++) {
      let inside = 0;
      for (let i = 0; i < cells; i++) if (halfToFloat(baked.distances[shape * cells + i]) < 0) inside++;
      expect(inside * voxel).toBeGreaterThan(4 / 3 * Math.PI * 0.85);
      expect(inside * voxel).toBeLessThan(4 / 3 * Math.PI * 1.2);
      const corner = halfToFloat(baked.distances[shape * cells]);
      expect(corner).toBeGreaterThan(0);
    }
    expect(new Set(baked.materials.slice(0, cells))).toEqual(new Set([0, 1, 2])); // duck body, beak, eyes
  });
  it('refuses foreign or truncated files', () => {
    expect(() => parseBakedBodies(new ArrayBuffer(8))).toThrow();
    const header = new Uint8Array(16); header.set([83, 68, 70, 49]); new DataView(header.buffer).setUint32(4, 8, true);
    new DataView(header.buffer).setUint32(8, 1, true); new DataView(header.buffer).setFloat32(12, 1.7, true);
    expect(() => parseBakedBodies(header.buffer)).toThrow();
  });
});
