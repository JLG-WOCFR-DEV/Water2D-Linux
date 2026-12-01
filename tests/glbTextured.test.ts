import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { intersectMesh } from '../src/glbMesh';
import { parseTexturedGlb } from '../src/glbTextured';

it.each([
  ['beach-ball', [1, 1, 1]],
  ['surfboard', [0.55, 0.12, 1.6]],
] as const)('ships an opaque textured GLB for %s', (name, halfExtents) => {
  const bytes = readFileSync(new URL(`../public/assets/floating-bodies/${name}.glb`, import.meta.url));
  const asset = parseTexturedGlb(Uint8Array.from(bytes).buffer);
  expect(asset.materials[0]).toMatchObject({ alphaMode: 'OPAQUE', baseColorTextureImage: 0 });
  expect(asset.images[0].mimeType).toBe('image/png');
  expect(new Set(asset.uvBuffer).size).toBeGreaterThan(20);
  halfExtents.forEach((extent, axis) => {
    expect(asset.bvh.bounds.max[axis]).toBeCloseTo(extent, 5);
    expect(asset.bvh.bounds.min[axis]).toBeCloseTo(-extent, 5);
  });
});

function buildTexturedGlbFixture(
  mutate?: (gltf: Record<string, unknown>) => void,
): ArrayBuffer {
  // Binary layout:
  // 0..36  : 3 positions (VEC3 f32)
  // 36..72 : 3 normals (VEC3 f32)
  // 72..96 : 3 UVs (VEC2 f32)
  // 96..102: 3 u16 indices (padded to 104)
  // 104..112: fake 8-byte PNG signature payload
  const bin = new ArrayBuffer(112);
  const f32 = new Float32Array(bin);
  // Positions: right triangle in XY plane at z=0
  f32.set([0, 0, 0, 2, 0, 0, 0, 2, 0], 0);
  // Normals: +Z
  f32.set([0, 0, 1, 0, 0, 1, 0, 0, 1], 9);
  // UVs: (0,0), (1,0), (0,1)
  f32.set([0, 0, 1, 0, 0, 1], 18);
  new Uint16Array(bin, 96, 3).set([0, 1, 2]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new Uint8Array(bin, 104, 8).set(pngBytes);

  const gltf: Record<string, unknown> = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 112 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: 72, byteLength: 24 },
      { buffer: 0, byteOffset: 96, byteLength: 6 },
      { buffer: 0, byteOffset: 104, byteLength: 8 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    images: [{ bufferView: 4, mimeType: 'image/png', name: 'albedo.png' }],
    textures: [{ source: 0 }],
    materials: [
      {
        alphaMode: 'MASK',
        alphaCutoff: 0.4,
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [0.9, 0.8, 0.7, 1],
          roughnessFactor: 0.35,
          metallicFactor: 0.1,
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: 0 },
        },
        normalTexture: { index: 0, scale: 0.85 },
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
            indices: 3,
            material: 0,
          },
        ],
      },
    ],
    nodes: [{ mesh: 0, translation: [1, 2, 3] }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };

  mutate?.(gltf);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLen = Math.ceil(jsonBytes.length / 4) * 4;
  const totalLen = 12 + 8 + jsonLen + 8 + bin.byteLength;
  const out = new ArrayBuffer(totalLen);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, jsonLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonLen).fill(32);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  view.setUint32(20 + jsonLen, bin.byteLength, true);
  view.setUint32(24 + jsonLen, 0x004e4942, true);
  new Uint8Array(out, 28 + jsonLen).set(new Uint8Array(bin));
  return out;
}

describe('Textured PBR GLB 2.0 loader', () => {
  it('extracts TEXCOORD_0, embedded PBR images, alphaMode, tangent frames, and ray-traceable BVH', () => {
    const asset = parseTexturedGlb(buildTexturedGlbFixture());
    expect(asset.images).toHaveLength(1);
    expect(asset.images[0].mimeType).toBe('image/png');
    expect(Array.from(asset.images[0].bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    expect(asset.materials[0].alphaMode).toBe('MASK');
    expect(asset.materials[0].alphaCutoff).toBeCloseTo(0.4, 5);
    expect(asset.materials[0].baseColorTextureImage).toBe(0);
    expect(asset.materials[0].metallicRoughnessTextureImage).toBe(0);
    expect(asset.materials[0].normalTextureImage).toBe(0);
    expect(asset.materials[0].normalScale).toBeCloseTo(0.85, 5);

    expect(asset.triangles).toHaveLength(1);
    const tri = asset.triangles[0];
    expect(tri.uvs).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
    // Tangent aligns with +X for u increasing along +X, normal +Z => handedness +1
    expect(tri.tangents[0][0]).toBeCloseTo(1, 5);
    expect(tri.tangents[0][1]).toBeCloseTo(0, 5);
    expect(tri.tangents[0][2]).toBeCloseTo(0, 5);
    expect(tri.tangents[0][3]).toBe(1);

    // Lockstep UV buffer and BVH ray intersection
    expect(Array.from(asset.uvBuffer)).toEqual([0, 0, 1, 0, 0, 1]);
    expect(intersectMesh(asset.bvh, [1.4, 2.4, 8], [0, 0, -1])).toBeCloseTo(5, 5);
  });

  it('rejects unsupported MIME types and external image URIs explicitly', () => {
    expect(() =>
      parseTexturedGlb(
        buildTexturedGlbFixture((g) => {
          (g.images as { mimeType?: string }[])[0].mimeType = 'image/bmp';
        }),
      ),
    ).toThrow(/mimeType/);

    expect(() =>
      parseTexturedGlb(
        buildTexturedGlbFixture((g) => {
          (g.images as { uri?: string }[])[0].uri = 'external.png';
        }),
      ),
    ).toThrow(/URI/);
  });
});
