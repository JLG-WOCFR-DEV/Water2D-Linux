import { parseGlb, type MeshTriangle } from '../assets/glb';
import { fetchBinary } from '../assets/fetchBinary';
import type { Aabb } from '../../../contracts/common';
import type { Mat4, V3 } from '../math';

/** Chrome tap modelled in Blender (artifacts/robinet/robinet_chrome.blend), metres, Y up, spout along +x from the foot. */
const TAP_URL = new URL('../assets/robinet_chrome.glb', import.meta.url).href;
/** Where the water leaves the spout, in the model's frame (legacy `TAP_OUTLET_LOCAL`). */
export const TAP_OUTLET_LOCAL: V3 = [0.21, 0.2091, 0];
/** The model is a full-size kitchen tap (21 cm of reach); scaled down to fit the rim of a 60 cm tank and the view. */
export const TAP_SCALE = 0.5;
/** The scale of the product tank (44 cm wide); a narrower tank shrinks the tap with it, never below a third (P8 Goutte, 12 cm). */
export function tapScale(tank: Aabb): number {
  return TAP_SCALE * Math.min(1, Math.max(0.35, (tank.max[0] - tank.min[0]) / 0.44));
}
/** Vertex: position, normal, colour, metallic, roughness. */
export const TAP_VERTEX_FLOATS = 11;

export interface TapPlacement {
  readonly model: Mat4;
  readonly outletMetres: V3;
}

export function meshBounds(triangles: readonly MeshTriangle[]): { min: V3; max: V3 } {
  const min: number[] = [Infinity, Infinity, Infinity],
    max: number[] = [-Infinity, -Infinity, -Infinity];
  for (const t of triangles)
    for (const p of t.positions)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], p[a]);
        max[a] = Math.max(max[a], p[a]);
      }
  return { min: min as unknown as V3, max: max as unknown as V3 };
}

/**
 * The tap stands on the back rim (−z), spout pointing into the tank (+z), its foot at `fraction` of the tank width.
 * Column-major model matrix: local x → world +z, local y → world y, local z → world −x.
 */
export function tapPlacement(tank: Aabb, glassMetres: number, fraction: number): TapPlacement {
  const x = tank.min[0] + (tank.max[0] - tank.min[0]) * Math.min(0.9, Math.max(0.1, fraction));
  const origin: V3 = [x, tank.max[1], tank.min[2] - glassMetres / 2];
  const s = tapScale(tank),
    model = new Float32Array([0, 0, s, 0, 0, s, 0, 0, -s, 0, 0, 0, origin[0], origin[1], origin[2], 1]);
  const outlet: V3 = [
    origin[0] - s * TAP_OUTLET_LOCAL[2],
    origin[1] + s * TAP_OUTLET_LOCAL[1],
    origin[2] + s * TAP_OUTLET_LOCAL[0],
  ];
  return { model, outletMetres: outlet };
}

export function tapVertices(triangles: readonly MeshTriangle[]): Float32Array {
  const out = new Float32Array(triangles.length * 3 * TAP_VERTEX_FLOATS);
  let o = 0;
  for (const t of triangles)
    for (let v = 0; v < 3; v++) {
      out.set([...t.positions[v], ...t.normals[v], ...t.color, t.metallic, t.roughness], o);
      o += TAP_VERTEX_FLOATS;
    }
  return out;
}

export interface TapMesh {
  readonly vertices: GPUBuffer;
  readonly count: number;
  readonly loaded: boolean;
}

/** A mesh drawing nothing: the tap before its model is fetched, or after a failed fetch (the tap is simply absent). */
export function emptyTapMesh(device: GPUDevice): TapMesh {
  return {
    vertices: device.createBuffer({ label: 'no tap', size: 16, usage: GPUBufferUsage.VERTEX }),
    count: 0,
    loaded: false,
  };
}

/**
 * A4: the model's vertices, fetched once per page and only by scenes that place a tap (`LiquidRuntime.setTap`);
 * null when the fetch or the parse fails.
 */
let pendingVertices: Promise<Float32Array | null> | null = null;
export function fetchTapVertices(): Promise<Float32Array | null> {
  pendingVertices ??= fetchBinary(TAP_URL)
    .then((buffer) => tapVertices(parseGlb(buffer)))
    .catch(() => null);
  return pendingVertices;
}

/** Uploads the tap once fetched; a failure leaves an empty mesh. */
export async function loadTapMesh(device: GPUDevice): Promise<TapMesh> {
  const data = await fetchTapVertices();
  if (!data) return emptyTapMesh(device);
  const vertices = device.createBuffer({
    label: 'tap vertices',
    size: data.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(vertices, 0, data);
  return { vertices, count: data.length / TAP_VERTEX_FLOATS, loaded: true };
}
