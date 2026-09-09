/** Small, deliberately strict GLB 2 loader for static Blender meshes with factor-only PBR materials. */
export interface MeshTriangle {
  positions: number[][];
  normals: number[][];
  color: number[];
  roughness: number;
  metallic: number;
}
export interface MeshBvh {
  nodes: ArrayBuffer;
  triangles: Float32Array<ArrayBuffer>;
  triangleCount: number;
  bounds: { min: number[]; max: number[] };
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
interface Material {
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    roughnessFactor?: number;
    metallicFactor?: number;
    baseColorTexture?: unknown;
    metallicRoughnessTexture?: unknown;
  };
  normalTexture?: unknown;
  alphaMode?: string;
}
interface Gltf {
  asset: { version: string };
  extensionsRequired?: string[];
  accessors: Accessor[];
  bufferViews: BufferView[];
  buffers: { byteLength: number; uri?: string }[];
  meshes: {
    primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[];
  }[];
  materials?: Material[];
  nodes: Node[];
  scenes: { nodes: number[] }[];
  scene?: number;
}
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function multiply(a: number[], b: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0),
  );
}
function nodeMatrix(n: Node): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1],
    [sx, sy, sz] = n.scale ?? [1, 1, 1];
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
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const normalize = (a: number[]) => {
  const l = Math.hypot(...a);
  if (l < 1e-12) throw new Error('GLB: zero normal');
  return a.map((v) => v / l);
};

export function parseGlb(data: ArrayBuffer): MeshTriangle[] {
  const view = new DataView(data);
  if (
    data.byteLength < 20 ||
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== data.byteLength
  )
    throw new Error('GLB: invalid header');
  let json: Gltf | undefined, bin: ArrayBuffer | undefined;
  for (let at = 12; at < data.byteLength;) {
    if (at + 8 > data.byteLength) throw new Error('GLB: truncated chunk');
    const size = view.getUint32(at, true),
      type = view.getUint32(at + 4, true);
    at += 8;
    if (at + size > data.byteLength) throw new Error('GLB: truncated data');
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data.slice(at, at + size)));
    if (type === 0x004e4942) bin = data.slice(at, at + size);
    at += size;
  }
  if (!json || !bin || json.asset.version !== '2.0') throw new Error('GLB: missing JSON/BIN');
  const g = json,
    binary = new DataView(bin);
  if (g.extensionsRequired?.length || g.buffers.length !== 1 || g.buffers[0].uri)
    throw new Error('GLB: unsupported extension/external buffer');
  const read = (index: number, components: number): number[][] => {
    const a = g.accessors[index];
    if (!a || a.sparse || a.normalized || a.type !== (components === 1 ? 'SCALAR' : 'VEC3'))
      throw new Error('GLB: unsupported accessor');
    const b = g.bufferViews[a.bufferView],
      bytes = ({ 5121: 1, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType];
    if (!b || b.buffer !== 0 || !bytes) throw new Error('GLB: unsupported buffer view');
    const stride = b.byteStride ?? bytes * components,
      offset = a.byteOffset ?? 0;
    if (
      stride < bytes * components ||
      offset + Math.max(0, a.count - 1) * stride + bytes * components > b.byteLength ||
      (b.byteOffset ?? 0) + b.byteLength > binary.byteLength
    )
      throw new Error('GLB: accessor out of bounds');
    return Array.from({ length: a.count }, (_, i) =>
      Array.from({ length: components }, (_, k) => {
        const p = (b.byteOffset ?? 0) + offset + i * stride + k * bytes;
        const v =
          a.componentType === 5126
            ? binary.getFloat32(p, true)
            : bytes === 1
              ? binary.getUint8(p)
              : bytes === 2
                ? binary.getUint16(p, true)
                : binary.getUint32(p, true);
        if (!Number.isFinite(v)) throw new Error('GLB: non-finite coordinate');
        return v;
      }),
    );
  };
  const triangles: MeshTriangle[] = [],
    visiting = new Set<number>();
  const visit = (index: number, parent: number[]) => {
    if (visiting.has(index) || !g.nodes[index]) throw new Error('GLB: invalid node graph');
    visiting.add(index);
    const node = g.nodes[index],
      m = multiply(parent, nodeMatrix(node));
    const ca = cross(m.slice(4, 7), m.slice(8, 11)),
      cb = cross(m.slice(8, 11), m.slice(0, 3)),
      cc = cross(m.slice(0, 3), m.slice(4, 7));
    const det = dot(m.slice(0, 3), ca);
    if (Math.abs(det) < 1e-12) throw new Error('GLB: singular transform');
    if (node.mesh !== undefined)
      for (const p of g.meshes[node.mesh].primitives) {
        if ((p.mode ?? 4) !== 4) throw new Error('GLB: triangles required');
        const material = g.materials?.[p.material ?? -1] ?? {},
          pbr = material.pbrMetallicRoughness ?? {};
        if (
          pbr.baseColorTexture ||
          pbr.metallicRoughnessTexture ||
          material.normalTexture ||
          (material.alphaMode ?? 'OPAQUE') !== 'OPAQUE'
        )
          throw new Error('GLB: factor-only opaque PBR required');
        const positions = read(p.attributes.POSITION, 3).map((v) =>
          [0, 1, 2].map((k) => m[k] * v[0] + m[k + 4] * v[1] + m[k + 8] * v[2] + m[k + 12]),
        );
        const normals =
          p.attributes.NORMAL === undefined
            ? undefined
            : read(p.attributes.NORMAL, 3).map((v) =>
                normalize([0, 1, 2].map((k) => (ca[k] * v[0] + cb[k] * v[1] + cc[k] * v[2]) / det)),
              );
        const indices =
          p.indices === undefined ? positions.map((_, i) => i) : read(p.indices, 1).map((v) => v[0]);
        if (indices.length % 3) throw new Error('GLB: incomplete triangle');
        for (let i = 0; i < indices.length; i += 3) {
          const ix = indices.slice(i, i + 3);
          if (ix.some((n) => !Number.isInteger(n) || !positions[n] || (normals && !normals[n])))
            throw new Error('GLB: invalid vertex index');
          if (det < 0) [ix[1], ix[2]] = [ix[2], ix[1]];
          const pos = ix.map((n) => positions[n]),
            face = cross(sub(pos[1], pos[0]), sub(pos[2], pos[0]));
          if (Math.hypot(...face) < 1e-14) continue;
          triangles.push({
            positions: pos,
            normals: ix.map((n) => normals?.[n] ?? normalize(face)),
            color: (pbr.baseColorFactor ?? [1, 1, 1, 1]).slice(0, 3),
            roughness: pbr.roughnessFactor ?? 1,
            metallic: pbr.metallicFactor ?? 1,
          });
        }
      }
    for (const child of node.children ?? []) visit(child, m);
    visiting.delete(index);
  };
  for (const node of g.scenes[g.scene ?? 0].nodes) visit(node, identity());
  if (!triangles.length) throw new Error('GLB: empty mesh');
  return triangles;
}

/** Preorder BVH with escape indices: stackless traversal shared by CPU picking and WGSL rays. */
export function buildMeshBvh(input: MeshTriangle[]): MeshBvh {
  if (!input.length) throw new Error('BVH: empty mesh');
  const nodes: { min: number[]; max: number[]; first: number; count: number }[] = [],
    ordered: MeshTriangle[] = [];
  const build = (items: MeshTriangle[]) => {
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const t of items)
      for (const p of t.positions)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], p[k]);
          max[k] = Math.max(max[k], p[k]);
        }
    const node = { min, max, first: 0xffffffff, count: 0 };
    nodes.push(node);
    if (items.length <= 6) {
      node.first = ordered.length;
      node.count = items.length;
      ordered.push(...items);
      return;
    }
    const spans = max.map((v, k) => v - min[k]),
      axis = spans.indexOf(Math.max(...spans));
    items.sort(
      (a, b) => a.positions.reduce((s, p) => s + p[axis], 0) - b.positions.reduce((s, p) => s + p[axis], 0),
    );
    const split = Math.floor(items.length / 2);
    build(items.slice(0, split));
    build(items.slice(split));
    node.count = nodes.length;
  };
  build(input.slice());
  const buffer = new ArrayBuffer(nodes.length * 32),
    f = new Float32Array(buffer),
    u = new Uint32Array(buffer);
  nodes.forEach((n, i) => {
    f.set(n.min, i * 8);
    u[i * 8 + 3] = n.first;
    f.set(n.max, i * 8 + 4);
    u[i * 8 + 7] = n.count;
  });
  const triangles = new Float32Array(ordered.length * 32);
  ordered.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      triangles.set(t.positions[k], i * 32 + k * 4);
      triangles.set(t.normals[k], i * 32 + 12 + k * 4);
    }
    triangles.set(t.color, i * 32 + 24);
    triangles[i * 32 + 27] = t.roughness;
    triangles[i * 32 + 28] = t.metallic;
  });
  return {
    nodes: buffer,
    triangles,
    triangleCount: ordered.length,
    bounds: { min: nodes[0].min, max: nodes[0].max },
  };
}

export function intersectMesh(
  mesh: MeshBvh,
  origin: number[],
  direction: number[],
  maxDistance = Infinity,
): number {
  const f = new Float32Array(mesh.nodes),
    u = new Uint32Array(mesh.nodes),
    t = mesh.triangles;
  let nearest = maxDistance,
    hit = false,
    at = 0;
  while (at * 8 < f.length) {
    const b = at * 8,
      first = u[b + 3],
      count = u[b + 7];
    let near = 0,
      far = nearest;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(direction[k]) < 1e-12) {
        if (origin[k] < f[b + k] || origin[k] > f[b + 4 + k]) far = -1;
      } else {
        const a = (f[b + k] - origin[k]) / direction[k],
          z = (f[b + 4 + k] - origin[k]) / direction[k];
        near = Math.max(near, Math.min(a, z));
        far = Math.min(far, Math.max(a, z));
      }
    }
    if (far < near) {
      at = first === 0xffffffff ? count : at + 1;
      continue;
    }
    if (first === 0xffffffff) {
      at++;
      continue;
    }
    for (let i = first; i < first + count; i++) {
      // The CPU witness casts hundreds of thousands of rays. Reading packed
      // coordinates directly avoids allocating vectors for every triangle.
      const base = i * 32, ax = t[base], ay = t[base + 1], az = t[base + 2];
      const e1x = t[base + 4] - ax, e1y = t[base + 5] - ay, e1z = t[base + 6] - az;
      const e2x = t[base + 8] - ax, e2y = t[base + 9] - ay, e2z = t[base + 10] - az;
      const px = direction[1] * e2z - direction[2] * e2y;
      const py = direction[2] * e2x - direction[0] * e2z;
      const pz = direction[0] * e2y - direction[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const dx = origin[0] - ax, dy = origin[1] - ay, dz = origin[2] - az;
      const w = (dx * px + dy * py + dz * pz) / det;
      const qx = dy * e1z - dz * e1y, qy = dz * e1x - dx * e1z, qz = dx * e1y - dy * e1x;
      const v = (direction[0] * qx + direction[1] * qy + direction[2] * qz) / det;
      const distance = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (w >= 0 && v >= 0 && w + v <= 1 && distance > 0.00001 && distance < nearest) {
        nearest = distance;
        hit = true;
      }
    }
    at++;
  }
  return hit ? nearest : -1;
}

/** Positions unitaires des triangles, sans normales ni PBR. */
export function meshBvhTrianglePositions(mesh: MeshBvh): number[][][] {
  const t = mesh.triangles;
  const out: number[][][] = [];
  for (let i = 0; i < mesh.triangleCount; i++) {
    const base = i * 32;
    out.push([
      [t[base], t[base + 1], t[base + 2]],
      [t[base + 4], t[base + 5], t[base + 6]],
      [t[base + 8], t[base + 9], t[base + 10]],
    ]);
  }
  return out;
}

/** Concatenate independent BVHs without adding storage-buffer bindings. */
export function packMeshBvhs(meshes: MeshBvh[]): {
  nodes: ArrayBuffer;
  triangles: Float32Array<ArrayBuffer>;
  ranges: [number, number][];
} {
  const nodes = new ArrayBuffer(meshes.reduce((n, m) => n + m.nodes.byteLength, 0));
  const triangles = new Float32Array(meshes.reduce((n, m) => n + m.triangles.length, 0));
  const ranges: [number, number][] = [];
  let nodeOffset = 0,
    triangleOffset = 0;
  for (const mesh of meshes) {
    const count = mesh.nodes.byteLength / 32;
    new Uint8Array(nodes, nodeOffset * 32, mesh.nodes.byteLength).set(new Uint8Array(mesh.nodes));
    const view = new DataView(nodes);
    for (let i = nodeOffset; i < nodeOffset + count; i++) {
      const first = view.getUint32(i * 32 + 12, true);
      if (first === 0xffffffff)
        view.setUint32(i * 32 + 28, view.getUint32(i * 32 + 28, true) + nodeOffset, true);
      else view.setUint32(i * 32 + 12, first + triangleOffset, true);
    }
    triangles.set(mesh.triangles, triangleOffset * 32);
    ranges.push([nodeOffset, nodeOffset + count]);
    nodeOffset += count;
    triangleOffset += mesh.triangleCount;
  }
  return { nodes, triangles, ranges };
}
