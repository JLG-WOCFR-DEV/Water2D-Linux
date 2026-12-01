import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BODY_VISUAL,
  invert3,
  parseBakedBodies,
  visualForMaterial,
} from '../src/next/render/core/bodies/visuals';

const halfToFloat = (h: number) => {
  const sign = h >> 15 ? -1 : 1,
    exponent = (h >> 10) & 31,
    mantissa = h & 1023;
  return sign * (exponent ? 2 ** (exponent - 15) * (1 + mantissa / 1024) : (2 ** -14 * mantissa) / 1024);
};

describe('baked body shapes', () => {
  it('draws the duck, wooden and ice cubes and the granite pebble, and keeps everything else a sphere', () => {
    expect(visualForMaterial('canard')).toBe(BODY_VISUAL.duck);
    expect(visualForMaterial('chene')).toBe(BODY_VISUAL.cube);
    expect(visualForMaterial('glace')).toBe(BODY_VISUAL.sphere); // balls are pine, ice, balsa: spheres (phase 5)
    expect(visualForMaterial('pin')).toBe(BODY_VISUAL.sphere);
    expect(visualForMaterial('granite')).toBe(BODY_VISUAL.pebble);
    for (const id of ['acier', 'verre', undefined, null, '__proto__', 'toString'])
      expect(visualForMaterial(id)).toBe(BODY_VISUAL.sphere);
  });
  it('ships four closed shapes (duck, cube, pebble, M4 cylinder) with about the volume of the unit sphere proxy', () => {
    const file = readFileSync(new URL('../src/next/render/core/bodies/assets/bodies.sdf', import.meta.url));
    const baked = parseBakedBodies(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    expect(baked.count).toBe(4);
    const cells = baked.n ** 3,
      voxel = ((2 * baked.extent) / baked.n) ** 3;
    for (let shape = 0; shape < baked.count; shape++) {
      let inside = 0;
      for (let i = 0; i < cells; i++) if (halfToFloat(baked.distances[shape * cells + i]) < 0) inside++;
      expect(inside * voxel).toBeGreaterThan((4 / 3) * Math.PI * 0.85);
      expect(inside * voxel).toBeLessThan((4 / 3) * Math.PI * 1.2);
      const corner = halfToFloat(baked.distances[shape * cells]);
      expect(corner).toBeGreaterThan(0);
    }
    expect(new Set(baked.materials.slice(0, cells))).toEqual(new Set([0, 1, 2])); // duck body, beak, eyes
    expect(new Set(baked.materials.slice(3 * cells, 4 * cells))).toEqual(new Set([0])); // the cylinder takes its object's look
    // The exact cylinder's quadrature integrates any linear pressure exactly: sum n A = 0, sum x_a n_b A = V delta_ab.
    const cylinder = Array.from({ length: baked.samplesPerShape }, (_, k) =>
      baked.samples.slice((3 * baked.samplesPerShape + k) * 8, (3 * baked.samplesPerShape + k + 1) * 8),
    );
    for (let b = 0; b < 3; b++) {
      expect(cylinder.reduce((sum, s) => sum + s[4 + b] * s[3], 0)).toBeCloseTo(0, 5);
      for (let a = 0; a < 3; a++)
        expect(cylinder.reduce((sum, s) => sum + s[a] * s[4 + b] * s[3], 0)).toBeCloseTo(
          a === b ? (4 / 3) * Math.PI : 0,
          4,
        );
    }
    // Outer-surface samples: positive areas, unit normals pointing away from the centroid on average; inertia SPD.
    for (let shape = 0; shape < baked.count; shape++) {
      let area = 0,
        outward = 0;
      for (let k = 0; k < baked.samplesPerShape; k++) {
        const o = (shape * baked.samplesPerShape + k) * 8,
          p = baked.samples.slice(o, o + 3),
          nrm = baked.samples.slice(o + 4, o + 7);
        expect(baked.samples[o + 3]).toBeGreaterThan(0);
        expect(Math.hypot(...nrm)).toBeCloseTo(1, 3);
        area += baked.samples[o + 3];
        outward += p[0] * nrm[0] + p[1] * nrm[1] + p[2] * nrm[2];
      }
      expect(area).toBeGreaterThan(4 * Math.PI * 0.95);
      expect(area).toBeLessThan(4 * Math.PI * 1.35);
      expect(outward).toBeGreaterThan(0);
      const inertia = baked.inertia.slice(shape * 9, shape * 9 + 9);
      for (const k of [0, 4, 8]) {
        expect(inertia[k]).toBeGreaterThan(0.25);
        expect(inertia[k]).toBeLessThan(0.7);
      }
      const inverse = invert3(inertia);
      const product = [0, 1, 2].map((r) =>
        [0, 1, 2].map(
          (c) =>
            inertia[r * 3] * inverse[c] +
            inertia[r * 3 + 1] * inverse[3 + c] +
            inertia[r * 3 + 2] * inverse[6 + c],
        ),
      );
      product.forEach((row, r) => row.forEach((value, c) => expect(value).toBeCloseTo(r === c ? 1 : 0, 5)));
    }
  });
  it('refuses foreign or truncated files', () => {
    expect(() => parseBakedBodies(new ArrayBuffer(8))).toThrow();
    const header = new Uint8Array(20);
    header.set([83, 68, 70, 50]);
    new DataView(header.buffer).setUint32(4, 8, true);
    new DataView(header.buffer).setUint32(8, 1, true);
    new DataView(header.buffer).setFloat32(12, 1.7, true);
    expect(() => parseBakedBodies(header.buffer)).toThrow();
  });
});
