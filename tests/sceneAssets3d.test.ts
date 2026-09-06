import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMeshBvh, intersectMesh, packMeshBvhs, parseGlb } from '../src/glbMesh';
import { tapAnchorOnRim, tapModelOrigin, TAP_OUTLET_LOCAL, TAP_MODEL_SCALE } from '../src/tapPlacement3d';
import { srgbToLinearByte } from '../src/pbrTextures3d';
function load(path: string) {
  const bytes = readFileSync(new URL(`../public/assets/${path}`, import.meta.url));
  return buildMeshBvh(parseGlb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
}
const tank = load('bassin/bassin_frame.glb');
const duck = load('canard/canard_vinyle.glb');
describe('Blender scene assets', () => {
  it.each([0.5, 1, 1.8])('seats the tap on actual coping triangles at tank scale %s', (scale) => {
    const min = [-220 * scale, 0, -220 * scale],
      max = [220 * scale, 300 * scale, 220 * scale];
    for (const fraction of [-1, 0.3, 0.7, 2, NaN]) {
      const anchor = tapAnchorOnRim(min, max, fraction),
        base = tapModelOrigin(anchor);
      const start = base.map((v) => v / scale);
      start[1] += 10;
      expect(intersectMesh(tank, start, [0, -1, 0])).toBeCloseTo(10, 3);
      const nozzle = [
        base[0],
        base[1] + TAP_OUTLET_LOCAL[1] * TAP_MODEL_SCALE,
        base[2] - TAP_OUTLET_LOCAL[0] * TAP_MODEL_SCALE,
      ];
      expect(nozzle).toEqual([anchor[0], anchor[1] - 24, anchor[2] - 38]);
      expect(nozzle[2]).toBeLessThan(max[2]);
      expect(nozzle[2]).toBeGreaterThan(min[2]);
      expect(base[0]).toBeGreaterThan(min[0]);
      expect(base[0]).toBeLessThan(max[0]);
    }
  });
  it('keeps the tank open and the frame compact', () => {
    expect(tank.triangleCount).toBeLessThan(5000);
    expect(intersectMesh(tank, [0, 500, 0], [0, -1, 0])).toBe(-1);
  });
  it('has actual duck body, wings, head and beak geometry, with no stray studio plane', () => {
    expect(duck.triangleCount).toBeGreaterThan(4000);
    expect(duck.triangleCount).toBeLessThan(24000);
    for (const [x, y, z] of [
      [0, -0.06, 0],
      [0, 0.62, 0.42],
      [0.84, -0.02, -0.14],
      [0, 0.55, 1.08],
    ]) {
      expect(intersectMesh(duck, [x, y + 4, z], [0, -1, 0])).toBeGreaterThan(0);
    }
    expect(intersectMesh(duck, [2, 4, 2], [0, -1, 0])).toBe(-1);
    for (let i = 0; i < duck.triangles.length; i += 32) {
      for (let v = 0; v < 3; v++) {
        expect(Math.hypot(...duck.triangles.slice(i + v * 4, i + v * 4 + 3))).toBeLessThan(1.56);
        expect(Math.hypot(...duck.triangles.slice(i + 12 + v * 4, i + 15 + v * 4))).toBeCloseTo(1, 4);
      }
    }
  });
  it('rebases every internal escape and leaf index when packing the GPU atlas', () => {
    const atlas = packMeshBvhs([tank, duck]),
      view = new DataView(atlas.nodes);
    expect(atlas.ranges[0][1]).toBe(atlas.ranges[1][0]);
    expect(atlas.ranges[1][1] * 32).toBe(atlas.nodes.byteLength);
    let offset = 0;
    for (const [index, source] of [tank, duck].entries()) {
      const original = new DataView(source.nodes),
        start = atlas.ranges[index][0];
      for (let i = 0; i < source.nodes.byteLength / 32; i++) {
        const first = original.getUint32(i * 32 + 12, true);
        if (first === 0xffffffff) {
          expect(view.getUint32((i + start) * 32 + 28, true)).toBe(
            original.getUint32(i * 32 + 28, true) + start,
          );
        } else expect(view.getUint32((i + start) * 32 + 12, true)).toBe(first + offset);
      }
      expect(atlas.triangles.slice(offset * 32, (offset + source.triangleCount) * 32)).toEqual(
        source.triangles,
      );
      offset += source.triangleCount;
    }
  });
  it('decodes PBR base color from sRGB before lighting and mip filtering', () => {
    expect(srgbToLinearByte(0)).toBe(0);
    expect(srgbToLinearByte(255)).toBe(255);
    expect(srgbToLinearByte(128)).toBe(55);
  });
});
