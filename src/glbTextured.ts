/**
 * Extended GLB 2.0 loader with full PBR texture extraction (`TEXCOORD_0` VEC2,
 * embedded `baseColorTexture`, `metallicRoughnessTexture`, `normalTexture`,
 * `alphaMode` OPAQUE/MASK/BLEND) and MikkTSpace-style triangle tangent frames.
 *
 * Kept distinct from `src/glbMesh.ts` (`parseGlb`) so strict factor-only asset
 * contracts remain untouched while enabling rich textured assets (surfboard,
 * painted buoys, corals, textured fixtures).
 */

import { type MeshBvh, type MeshTriangle } from './glbMesh';

export type GlbAlphaMode = 'OPAQUE' | 'MASK' | 'BLEND';

export interface EmbeddedGlbImage {
  index: number;
  mimeType: string;
  name?: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface TexturedGlbMaterial {
  index: number;
  baseColorFactor: [number, number, number, number];
  roughnessFactor: number;
  metallicFactor: number;
  alphaMode: GlbAlphaMode;
  alphaCutoff: number;
  doubleSided: boolean;
  baseColorTextureImage?: number;
  metallicRoughnessTextureImage?: number;
  normalTextureImage?: number;
  normalScale: number;
}

export interface TexturedMeshTriangle extends MeshTriangle {
  uvs: [[number, number], [number, number], [number, number]];
  /** Tangent vector [tx, ty, tz, handedness (+1/-1)] per vertex. */
  tangents: [[number, number, number, number], [number, number, number, number], [number, number, number, number]];
  materialIndex: number;
}

export interface TexturedGlbAsset {
  triangles: TexturedMeshTriangle[];
  materials: TexturedGlbMaterial[];
  images: EmbeddedGlbImage[];
  /** Standard geometry BVH compatible with existing CPU picking & WGSL ray traversal. */
  bvh: MeshBvh;
  /** Packed per-triangle UVs (6 floats/tri) in exact `bvh.triangles` order. */
  uvBuffer: Float32Array<ArrayBuffer>;
  /** Packed per-triangle tangents (12 floats/tri: 3×vec4) in exact `bvh.triangles` order. */
  tangentBuffer: Float32Array<ArrayBuffer>;
}

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  sparse?: unknown;
  normalized?: boolean;
}

interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface Node {
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  mesh?: number;
  children?: number[];
}

interface TextureInfo {
  index: number;
  texCoord?: number;
  scale?: number;
}

interface MaterialJson {
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    roughnessFactor?: number;
    metallicFactor?: number;
    baseColorTexture?: TextureInfo;
    metallicRoughnessTexture?: TextureInfo;
  };
  normalTexture?: TextureInfo;
  alphaMode?: string;
  alphaCutoff?: number;
  doubleSided?: boolean;
}

interface GltfJson {
  asset: { version: string };
  extensionsRequired?: string[];
  accessors: Accessor[];
  bufferViews: BufferView[];
  buffers: { byteLength: number; uri?: string }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string; name?: string }[];
  textures?: { source?: number; sampler?: number }[];
  materials?: MaterialJson[];
  meshes: {
    primitives: {
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }[];
  }[];
  nodes: Node[];
  scenes: { nodes: number[] }[];
  scene?: number;
}

const IDENTITY = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul4(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0),
  );
}

function nodeMat(n: Node): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * y * y - 2 * z * z) * sx,
    (2 * x * y + 2 * z * w) * sx,
    (2 * x * z - 2 * y * w) * sx,
    0,
    (2 * x * y - 2 * z * w) * sy,
    (1 - 2 * x * x - 2 * z * z) * sy,
    (2 * y * z + 2 * x * w) * sy,
    0,
    (2 * x * z + 2 * y * w) * sz,
    (2 * y * z - 2 * x * w) * sz,
    (1 - 2 * x * x - 2 * y * y) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

const cross3 = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm3 = (a: number[]): [number, number, number] => {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (!(l > 1e-12)) return [0, 1, 0];
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Computes orthonormal tangent + handedness per triangle from positions, UVs, and vertex normal. */
export function computeTriangleTangent(
  p0: number[],
  p1: number[],
  p2: number[],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  normal: number[],
): [number, number, number, number] {
  const e1 = sub3(p1, p0);
  const e2 = sub3(p2, p0);
  const du1 = uv1[0] - uv0[0];
  const dv1 = uv1[1] - uv0[1];
  const du2 = uv2[0] - uv0[0];
  const dv2 = uv2[1] - uv0[1];
  const det = du1 * dv2 - du2 * dv1;

  const n = norm3(normal);
  if (Math.abs(det) < 1e-10) {
    // Fallback orthonormal basis from normal
    const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const t = norm3(cross3(ref, n));
    return [t[0], t[1], t[2], 1];
  }

  const invDet = 1 / det;
  const tx = (e1[0] * dv2 - e2[0] * dv1) * invDet;
  const ty = (e1[1] * dv2 - e2[1] * dv1) * invDet;
  const tz = (e1[2] * dv2 - e2[2] * dv1) * invDet;
  const bx = (e2[0] * du1 - e1[0] * du2) * invDet;
  const by = (e2[1] * du1 - e1[1] * du2) * invDet;
  const bz = (e2[2] * du1 - e1[2] * du2) * invDet;

  // Gram-Schmidt orthogonalize tangent against vertex normal
  const ndt = dot3(n, [tx, ty, tz]);
  const ortho = norm3([tx - n[0] * ndt, ty - n[1] * ndt, tz - n[2] * ndt]);
  const handedness = dot3(cross3(n, ortho), [bx, by, bz]) < 0 ? -1 : 1;
  return [ortho[0], ortho[1], ortho[2], handedness];
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Parses a GLB 2.0 binary file including `TEXCOORD_0` (VEC2), embedded PBR
 * textures (`baseColorTexture`, `metallicRoughnessTexture`, `normalTexture`),
 * `alphaMode`, tangent frames, and a ray-traceable BVH.
 */
export function parseTexturedGlb(data: ArrayBuffer): TexturedGlbAsset {
  const view = new DataView(data);
  if (
    data.byteLength < 20 ||
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== data.byteLength
  ) {
    throw new Error('GLB: invalid header');
  }

  let json: GltfJson | undefined;
  let bin: ArrayBuffer | undefined;
  for (let at = 12; at < data.byteLength; ) {
    if (at + 8 > data.byteLength) throw new Error('GLB: truncated chunk');
    const size = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    at += 8;
    if (at + size > data.byteLength) throw new Error('GLB: truncated data');
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data.slice(at, at + size)));
    if (type === 0x004e4942) bin = data.slice(at, at + size);
    at += size;
  }
  if (!json || !bin || json.asset.version !== '2.0') throw new Error('GLB: missing JSON/BIN');
  if (json.extensionsRequired?.length || json.buffers.length !== 1 || json.buffers[0].uri) {
    throw new Error('GLB: unsupported extension/external buffer');
  }

  const g = json;
  const binary = new DataView(bin);

  // Extract embedded images from bufferViews (strict bounds & MIME check)
  const images: EmbeddedGlbImage[] = (g.images ?? []).map((img, index) => {
    if (img.uri || img.bufferView === undefined) {
      throw new Error('GLB: external image URI unsupported');
    }
    const mimeType = img.mimeType ?? '';
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      throw new Error(`GLB: unsupported image mimeType "${mimeType}"`);
    }
    const bv = g.bufferViews[img.bufferView];
    if (!bv || bv.buffer !== 0) throw new Error('GLB: invalid image bufferView');
    const start = bv.byteOffset ?? 0;
    if (start + bv.byteLength > bin.byteLength) throw new Error('GLB: image out of bounds');
    const copy = new Uint8Array(new ArrayBuffer(bv.byteLength));
    copy.set(new Uint8Array(bin, start, bv.byteLength));
    return { index, mimeType, name: img.name, bytes: copy };
  });

  const resolveTexImage = (info?: TextureInfo): number | undefined => {
    if (!info) return undefined;
    const tex = g.textures?.[info.index];
    if (!tex || tex.source === undefined || !images[tex.source]) {
      throw new Error('GLB: invalid texture reference');
    }
    return tex.source;
  };

  const materials: TexturedGlbMaterial[] = (g.materials ?? []).map((m, index) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const rawAlpha = m.alphaMode ?? 'OPAQUE';
    if (rawAlpha !== 'OPAQUE' && rawAlpha !== 'MASK' && rawAlpha !== 'BLEND') {
      throw new Error(`GLB: unsupported alphaMode "${rawAlpha}"`);
    }
    const bf = pbr.baseColorFactor ?? [1, 1, 1, 1];
    return {
      index,
      baseColorFactor: [bf[0] ?? 1, bf[1] ?? 1, bf[2] ?? 1, bf[3] ?? 1],
      roughnessFactor: pbr.roughnessFactor ?? 1,
      metallicFactor: pbr.metallicFactor ?? 1,
      alphaMode: rawAlpha,
      alphaCutoff: m.alphaCutoff ?? 0.5,
      doubleSided: Boolean(m.doubleSided),
      baseColorTextureImage: resolveTexImage(pbr.baseColorTexture),
      metallicRoughnessTextureImage: resolveTexImage(pbr.metallicRoughnessTexture),
      normalTextureImage: resolveTexImage(m.normalTexture),
      normalScale: m.normalTexture?.scale ?? 1,
    };
  });

  if (materials.length === 0) {
    materials.push({
      index: 0,
      baseColorFactor: [1, 1, 1, 1],
      roughnessFactor: 1,
      metallicFactor: 1,
      alphaMode: 'OPAQUE',
      alphaCutoff: 0.5,
      doubleSided: false,
      normalScale: 1,
    });
  }

  const readAccessor = (index: number, components: 1 | 2 | 3): number[][] => {
    const a = g.accessors[index];
    const expectedType = components === 1 ? 'SCALAR' : components === 2 ? 'VEC2' : 'VEC3';
    if (!a || a.sparse || a.type !== expectedType) {
      throw new Error('GLB: unsupported accessor');
    }
    const b = g.bufferViews[a.bufferView];
    const bytes = ({ 5121: 1, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType];
    if (!b || b.buffer !== 0 || !bytes) throw new Error('GLB: unsupported buffer view');
    const stride = b.byteStride ?? bytes * components;
    const offset = a.byteOffset ?? 0;
    if (
      stride < bytes * components ||
      offset + Math.max(0, a.count - 1) * stride + bytes * components > b.byteLength ||
      (b.byteOffset ?? 0) + b.byteLength > binary.byteLength
    ) {
      throw new Error('GLB: accessor out of bounds');
    }
    return Array.from({ length: a.count }, (_, i) =>
      Array.from({ length: components }, (_, k) => {
        const p = (b.byteOffset ?? 0) + offset + i * stride + k * bytes;
        let v: number;
        if (a.componentType === 5126) {
          v = binary.getFloat32(p, true);
        } else if (bytes === 1) {
          v = binary.getUint8(p);
          if (a.normalized) v /= 255;
        } else if (bytes === 2) {
          v = binary.getUint16(p, true);
          if (a.normalized) v /= 65535;
        } else {
          v = binary.getUint32(p, true);
        }
        if (!Number.isFinite(v)) throw new Error('GLB: non-finite coordinate');
        return v;
      }),
    );
  };

  const triangles: TexturedMeshTriangle[] = [];
  const visiting = new Set<number>();

  const visit = (index: number, parent: number[]) => {
    if (visiting.has(index) || !g.nodes[index]) throw new Error('GLB: invalid node graph');
    visiting.add(index);
    const node = g.nodes[index];
    const m = mul4(parent, nodeMat(node));
    const ca = cross3(m.slice(4, 7), m.slice(8, 11));
    const cb = cross3(m.slice(8, 11), m.slice(0, 3));
    const cc = cross3(m.slice(0, 3), m.slice(4, 7));
    const det = dot3(m.slice(0, 3), ca);
    if (Math.abs(det) < 1e-12) throw new Error('GLB: singular transform');

    if (node.mesh !== undefined) {
      for (const p of g.meshes[node.mesh].primitives) {
        if ((p.mode ?? 4) !== 4) throw new Error('GLB: triangles required');
        const matIndex = p.material !== undefined && materials[p.material] ? p.material : 0;
        const mat = materials[matIndex];
        const positions = readAccessor(p.attributes.POSITION, 3).map((v) =>
          [0, 1, 2].map((k) => m[k] * v[0] + m[k + 4] * v[1] + m[k + 8] * v[2] + m[k + 12]),
        );
        const normals =
          p.attributes.NORMAL === undefined
            ? undefined
            : readAccessor(p.attributes.NORMAL, 3).map((v) =>
                norm3([0, 1, 2].map((k) => (ca[k] * v[0] + cb[k] * v[1] + cc[k] * v[2]) / det)),
              );
        const uvs =
          p.attributes.TEXCOORD_0 === undefined
            ? undefined
            : readAccessor(p.attributes.TEXCOORD_0, 2).map((v): [number, number] => [v[0], v[1]]);
        const indices =
          p.indices === undefined
            ? positions.map((_, i) => i)
            : readAccessor(p.indices, 1).map((v) => v[0]);
        if (indices.length % 3) throw new Error('GLB: incomplete triangle');

        for (let i = 0; i < indices.length; i += 3) {
          const ix = indices.slice(i, i + 3);
          if (ix.some((n) => !Number.isInteger(n) || !positions[n] || (normals && !normals[n]))) {
            throw new Error('GLB: invalid vertex index');
          }
          if (det < 0) [ix[1], ix[2]] = [ix[2], ix[1]];
          const pos = ix.map((n) => positions[n]);
          const face = cross3(sub3(pos[1], pos[0]), sub3(pos[2], pos[0]));
          if (Math.hypot(face[0], face[1], face[2]) < 1e-14) continue;
          const triNormals = ix.map((n) => normals?.[n] ?? norm3(face));
          const triUvs: [[number, number], [number, number], [number, number]] = [
            uvs?.[ix[0]] ?? [0, 0],
            uvs?.[ix[1]] ?? [0, 0],
            uvs?.[ix[2]] ?? [0, 0],
          ];
          const triTangents: [
            [number, number, number, number],
            [number, number, number, number],
            [number, number, number, number],
          ] = [
            computeTriangleTangent(pos[0], pos[1], pos[2], triUvs[0], triUvs[1], triUvs[2], triNormals[0]),
            computeTriangleTangent(pos[0], pos[1], pos[2], triUvs[0], triUvs[1], triUvs[2], triNormals[1]),
            computeTriangleTangent(pos[0], pos[1], pos[2], triUvs[0], triUvs[1], triUvs[2], triNormals[2]),
          ];
          triangles.push({
            positions: pos,
            normals: triNormals,
            color: mat.baseColorFactor.slice(0, 3),
            roughness: mat.roughnessFactor,
            metallic: mat.metallicFactor,
            uvs: triUvs,
            tangents: triTangents,
            materialIndex: matIndex,
          });
        }
      }
    }
    for (const child of node.children ?? []) visit(child, m);
    visiting.delete(index);
  };

  for (const node of g.scenes[g.scene ?? 0].nodes) visit(node, IDENTITY());
  if (!triangles.length) throw new Error('GLB: empty mesh');

  // Build BVH and pack UVs/tangents in identical spatial leaf order
  const ordered: TexturedMeshTriangle[] = [];
  const bvhNodes: { min: number[]; max: number[]; first: number; count: number }[] = [];
  const buildOrdered = (items: TexturedMeshTriangle[]) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const t of items) {
      for (const p of t.positions) {
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], p[k]);
          max[k] = Math.max(max[k], p[k]);
        }
      }
    }
    const node = { min, max, first: 0xffffffff, count: 0 };
    bvhNodes.push(node);
    if (items.length <= 6) {
      node.first = ordered.length;
      node.count = items.length;
      ordered.push(...items);
      return;
    }
    const spans = max.map((v, k) => v - min[k]);
    const axis = spans.indexOf(Math.max(...spans));
    items.sort(
      (a, b) =>
        a.positions.reduce((s, p) => s + p[axis], 0) - b.positions.reduce((s, p) => s + p[axis], 0),
    );
    const split = Math.floor(items.length / 2);
    buildOrdered(items.slice(0, split));
    buildOrdered(items.slice(split));
    node.count = bvhNodes.length;
  };
  buildOrdered(triangles.slice());

  // Pack BVH buffers directly from `bvhNodes` & `ordered` so UVs/tangents are 100% lockstep
  const nodeBuf = new ArrayBuffer(bvhNodes.length * 32);
  const nf = new Float32Array(nodeBuf);
  const nu = new Uint32Array(nodeBuf);
  bvhNodes.forEach((n, i) => {
    nf.set(n.min, i * 8);
    nu[i * 8 + 3] = n.first;
    nf.set(n.max, i * 8 + 4);
    nu[i * 8 + 7] = n.count;
  });
  const triBuf = new Float32Array(new ArrayBuffer(ordered.length * 32 * 4));
  const uvBuffer = new Float32Array(new ArrayBuffer(ordered.length * 6 * 4));
  const tangentBuffer = new Float32Array(new ArrayBuffer(ordered.length * 12 * 4));
  ordered.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      triBuf.set(t.positions[k], i * 32 + k * 4);
      triBuf.set(t.normals[k], i * 32 + 12 + k * 4);
      tangentBuffer.set(t.tangents[k], i * 12 + k * 4);
    }
    triBuf.set(t.color, i * 32 + 24);
    triBuf[i * 32 + 27] = t.roughness;
    triBuf[i * 32 + 28] = t.metallic;
    uvBuffer[i * 6 + 0] = t.uvs[0][0];
    uvBuffer[i * 6 + 1] = t.uvs[0][1];
    uvBuffer[i * 6 + 2] = t.uvs[1][0];
    uvBuffer[i * 6 + 3] = t.uvs[1][1];
    uvBuffer[i * 6 + 4] = t.uvs[2][0];
    uvBuffer[i * 6 + 5] = t.uvs[2][1];
  });
  const bvh: MeshBvh = {
    nodes: nodeBuf,
    triangles: triBuf,
    triangleCount: ordered.length,
    bounds: { min: bvhNodes[0].min, max: bvhNodes[0].max },
  };

  return { triangles: ordered, materials, images, bvh, uvBuffer, tangentBuffer };
}
