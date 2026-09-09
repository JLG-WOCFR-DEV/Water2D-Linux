import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMeshBvh, intersectMesh, parseGlb, type MeshTriangle } from '../src/glbMesh';
import { TAP_MODEL_SCALE, TAP_OUTLET_LOCAL, tapModelOrigin } from '../src/tapAsset3d';

function fixture(change: (g: any) => void = () => {}): ArrayBuffer {
  // Interleaved position/normal, u16 indices, child TRS beneath translated parent.
  const bin = new ArrayBuffer(80),
    floats = new Float32Array(bin);
  floats.set([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1]);
  new Uint16Array(bin, 72, 3).set([0, 1, 2]);
  const g: any = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 80 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 72, byteStride: 24 },
      { buffer: 0, byteOffset: 72, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 0, byteOffset: 12, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.4, 0.5, 0.6, 1],
          metallicFactor: 0.7,
          roughnessFactor: 0.2,
        },
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    nodes: [
      { translation: [2, 3, 4], children: [1] },
      { mesh: 0, scale: [2, 3, 1] },
    ],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  change(g);
  const json = new TextEncoder().encode(JSON.stringify(g)),
    length = Math.ceil(json.length / 4) * 4;
  const out = new ArrayBuffer(12 + 8 + length + 8 + 80),
    view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.byteLength, true);
  view.setUint32(12, length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, length).fill(32);
  new Uint8Array(out, 20, json.length).set(json);
  view.setUint32(20 + length, 80, true);
  view.setUint32(24 + length, 0x004e4942, true);
  new Uint8Array(out, 28 + length).set(new Uint8Array(bin));
  return out;
}
const readAsset = () => {
  const data = readFileSync(new URL('../public/assets/robinet/robinet_chrome.glb', import.meta.url));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
};

describe('Static Blender GLB import', () => {
  it('decodes interleaved attributes, indices, hierarchical transforms and PBR', () => {
    const [t] = parseGlb(fixture());
    expect(t.positions).toEqual([
      [2, 3, 4],
      [4, 3, 4],
      [2, 6, 4],
    ]);
    expect(t.normals).toEqual([
      [0, 0, 1],
      [0, 0, 1],
      [0, 0, 1],
    ]);
    expect(t.color).toEqual([0.4, 0.5, 0.6]);
    expect(t.metallic).toBe(0.7);
    expect(t.roughness).toBe(0.2);
    expect(intersectMesh(buildMeshBvh([t]), [2.25, 3.25, 8], [0, 0, -1])).toBeCloseTo(4);
  });
  it('corrects mirrored winding and transforms normals', () => {
    const [t] = parseGlb(
      fixture((g) => {
        g.nodes[1].scale = [-2, 3, 1];
      }),
    );
    expect(t.positions).toEqual([
      [2, 3, 4],
      [2, 6, 4],
      [0, 3, 4],
    ]);
    expect(t.normals[0][2]).toBeCloseTo(1);
    expect(intersectMesh(buildMeshBvh([t]), [1.75, 3.25, 8], [0, 0, -1])).toBeCloseTo(4);
  });
  it('rejects truncated, out-of-bounds, cyclic and unsupported assets explicitly', () => {
    expect(() => parseGlb(fixture().slice(0, 30))).toThrow(/header/);
    expect(() => parseGlb(fixture((g) => (g.accessors[0].count = 300)))).toThrow(/bounds/);
    expect(() => parseGlb(fixture((g) => (g.nodes[1].children = [0])))).toThrow(/graph/);
    expect(() =>
      parseGlb(fixture((g) => (g.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }))),
    ).toThrow(/PBR/);
    expect(() => parseGlb(fixture((g) => (g.extensionsRequired = ['KHR_draco_mesh_compression'])))).toThrow(
      /unsupported/,
    );
  });
  it('traverses multi-level BVH, rejects the holes and respects nearest distance', () => {
    const source = parseGlb(fixture())[0],
      tris: MeshTriangle[] = [];
    for (let i = 0; i < 40; i++)
      tris.push({ ...source, positions: source.positions.map((p) => [p[0] + i * 3, p[1], p[2]]) });
    const bvh = buildMeshBvh(tris);
    for (let i = 0; i < 40; i++)
      expect(intersectMesh(bvh, [2.25 + i * 3, 3.25, 8], [0, 0, -1])).toBeCloseTo(4);
    expect(intersectMesh(bvh, [4.8, 3.25, 8], [0, 0, -1])).toBe(-1);
    expect(intersectMesh(bvh, [2.25, 3.25, 8], [0, 0, -1], 3)).toBe(-1);
    expect(intersectMesh(bvh, [2.25, 3.25, 8], [0, 1, 0])).toBe(-1);
  });
  it('loads the actual web export at metre scale with smooth finite normals', () => {
    const triangles = parseGlb(readAsset()),
      bvh = buildMeshBvh(triangles);
    expect(triangles.length).toBeGreaterThan(1000);
    expect(triangles.length).toBeLessThan(25000);
    expect(bvh.bounds.max[1]).toBeCloseTo(0.363, 3);
    expect(bvh.bounds.min[1]).toBeCloseTo(0, 3);
    expect(triangles.every((t) => t.normals.every((n) => Math.abs(Math.hypot(...n) - 1) < 1e-5))).toBe(true);
    // Ray through the empty arch must not pick the enclosing box; body must hit.
    expect(intersectMesh(bvh, [0.105, 0.2, 1], [0, 0, -1])).toBe(-1);
    expect(intersectMesh(bvh, [0, 0.05, 1], [0, 0, -1])).toBeGreaterThan(0);
  });
  it('keeps the nearest slanted surface with reversed winding and non-unit rays', () => {
    const source = parseGlb(fixture())[0];
    // Parallel planes z = x/2 + level. The analytic hit does not use the
    // triangle intersection routine or the BVH traversal under test.
    const triangles = Array.from({ length: 20 }, (_, level) => {
      const positions = [[-2, -2, level - 1], [2, -2, level + 1], [0, 2, level]];
      if (level % 2) positions.reverse();
      return { ...source, positions };
    });
    const bvh = buildMeshBvh(triangles);
    for (const x of [-0.5, 0, 0.5]) for (const speed of [0.5, 1, 2]) {
      const expected = (25 - (19 + x / 2)) / speed;
      expect(intersectMesh(bvh, [x, 0, 25], [0, 0, -speed])).toBeCloseTo(expected, 12);
      expect(intersectMesh(bvh, [x, 0, 25], [0, 0, -speed], expected)).toBe(-1);
      expect(intersectMesh(bvh, [x, 0, 25], [0, 0, speed])).toBe(-1);
    }
  });
  it('keeps the outlet precisely on the existing simulated emitter after movement', () => {
    for (const anchor of [
      [0, 0, 0],
      [100, 240, -75],
      [-140, 500, 230],
    ]) {
      const origin = tapModelOrigin(anchor),
        [x, y, z] = TAP_OUTLET_LOCAL;
      const outlet = [
        origin[0] + z * TAP_MODEL_SCALE,
        origin[1] + y * TAP_MODEL_SCALE,
        origin[2] - x * TAP_MODEL_SCALE,
      ];
      expect(outlet[0]).toBeCloseTo(anchor[0]);
      expect(outlet[1]).toBeCloseTo(anchor[1] - 24);
      expect(outlet[2]).toBeCloseTo(anchor[2] - 38);
    }
  });
});
