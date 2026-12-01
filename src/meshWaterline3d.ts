import { SURFBOARD_TYPE } from './floatingBodies3d';
import { bodyContactIso, BODY_CONTACT_ISO_OUTER } from './waterContact3d';

export const WATERLINE_BODY_SLOTS = 8;
export const WATERLINE_MAX_SEGMENTS = 2048;
export const WATERLINE_BUFFER_FLOATS = (WATERLINE_BODY_SLOTS + WATERLINE_MAX_SEGMENTS) * 4;

const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const mul = (a: number[], s: number) => a.map(v => v * s);
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

export function rotateByQuat(q: number[], v: number[]): number[] {
  return add(v, mul(cross(q.slice(0, 3), add(cross(q.slice(0, 3), v), mul(v, q[3]))), 2));
}

export type WaterlineSegment = [number[], number[]];

/** Coupe linéaire triangle/plan. En mode strict, une face coplanaire échoue
 * comme l’oracle R4a ; en production on ignore ces faces. */
export function intersectTrianglesWithPlane(
  triangles: number[][][],
  waterLevel: number,
  { epsilon = 1e-8, strict = false } = {},
): WaterlineSegment[] {
  if (!Number.isFinite(waterLevel) || !(epsilon > 0)) throw new Error('plan waterline invalide');
  const segments = new Map<string, WaterlineSegment>();
  const key = (p: number[]) => p.map(v => Math.round(v / epsilon)).join(',');
  for (const triangle of triangles) {
    const d = triangle.map(p => Math.abs(p[1] - waterLevel) <= epsilon ? 0 : p[1] - waterLevel);
    if (d.every(v => v === 0)) {
      if (strict) throw new Error('face coplanaire : contour indéterminé');
      continue;
    }
    const hits = new Map<string, number[]>();
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = triangle[i], b = triangle[j];
      if (d[i] === 0) hits.set(key([a[0], waterLevel, a[2]]), [a[0], waterLevel, a[2]]);
      if (d[i] * d[j] < 0) {
        const p = add(a, mul(sub(b, a), -d[i] / (d[j] - d[i])));
        p[1] = waterLevel;
        hits.set(key(p), p);
      }
    }
    if (hits.size === 2) {
      const keys = [...hits.keys()].sort();
      segments.set(keys.join('/'), keys.map(k => hits.get(k)!) as WaterlineSegment);
    } else if (hits.size > 2 && strict) throw new Error('intersection triangle/plan indéterminée');
  }
  return [...segments.values()];
}

export function transformUnitTriangles(
  triangles: number[][][],
  position: number[],
  quaternion: number[],
  radius: number,
): number[][][] {
  const norm = Math.hypot(...quaternion);
  if (!(norm > 1e-6) || !(radius > 0)) return [];
  const q = mul(quaternion, 1 / norm);
  return triangles.map(t => t.map(p => add(position, rotateByQuat(q, mul(p, radius)))));
}

export function distanceToSegmentXZ(point: number[], a: number[], b: number[]): number {
  const abx = b[0] - a[0], abz = b[2] - a[2];
  const len2 = abx * abx + abz * abz;
  const t = len2 <= 1e-20 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * abx + (point[2] - a[2]) * abz) / len2));
  return Math.hypot(point[0] - (a[0] + abx * t), point[2] - (a[2] + abz * t));
}

export function distanceToWaterline(point: number[], segments: WaterlineSegment[]): number {
  if (!segments.length) return Infinity;
  let best = Infinity;
  for (const [a, b] of segments) best = Math.min(best, distanceToSegmentXZ(point, a, b));
  return best;
}

export function distanceToWaterline3D(
  point: number[],
  segments: WaterlineSegment[],
  waterLevel: number,
): number {
  return Math.hypot(distanceToWaterline(point, segments), point[1] - waterLevel);
}

export type WaterlineBody = {
  type: number;
  r: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
};

export function waterlineSegmentsForBody(
  body: WaterlineBody,
  waterLevel: number,
  unitTriangles: number[][][],
): WaterlineSegment[] {
  if ((body.type !== 1 && body.type !== SURFBOARD_TYPE) || !(body.r > 0) || !unitTriangles.length) return [];
  const world = transformUnitTriangles(
    unitTriangles, [body.x, body.y, body.z], [body.qx, body.qy, body.qz, body.qw], body.r,
  );
  return intersectTrianglesWithPlane(world, waterLevel, { epsilon: body.r * 1e-8 });
}

/** Méta 8 corps (offset, count) puis segments vec4(ax, az, bx, bz). */
export function packMeshWaterlineBuffer(
  bodies: WaterlineBody[],
  waterLevel: number,
  unitTriangles: number[][][] | null,
  surfboardTriangles: number[][][] | null = null,
): Float32Array {
  const data = new Float32Array(WATERLINE_BUFFER_FLOATS);
  let cursor = WATERLINE_BODY_SLOTS;
  const n = Math.min(bodies.length, WATERLINE_BODY_SLOTS);
  for (let i = 0; i < n; i++) {
    const mesh = bodies[i].type === SURFBOARD_TYPE ? surfboardTriangles : unitTriangles;
    if (!mesh?.length) continue;
    const segs = waterlineSegmentsForBody(bodies[i], waterLevel, mesh);
    const count = Math.min(segs.length, WATERLINE_MAX_SEGMENTS - (cursor - WATERLINE_BODY_SLOTS));
    data[i * 4] = cursor;
    data[i * 4 + 1] = count;
    for (let s = 0; s < count; s++, cursor++) {
      const [a, b] = segs[s];
      const o = cursor * 4;
      data[o] = a[0]; data[o + 1] = a[2]; data[o + 2] = b[0]; data[o + 3] = b[2];
    }
  }
  return data;
}

export function rasterMeshWaterlineMask(
  width: number,
  height: number,
  camera: { eye: number[]; fwd: number[]; right: number[]; up: number[] },
  tanF: number,
  waterLevel: number,
  segments: WaterlineSegment[],
  hitBody?: (eye: number[], rd: number[]) => number,
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  if (!segments.length) return pixels;
  // Conservative geometry bound, independent of the expected oracle/mask.
  // Most pixels cannot reach the finite support of the contact iso. Keeping
  // them black avoids a full segment scan without cropping the comparator.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const segment of segments) for (const p of segment) {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
  }
  const aspect = width / height;
  for (let y = 0; y < height; y++) {
    const ny = 1 - (y + 0.5) / height * 2;
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width * 2 - 1;
      const ray = camera.fwd.map((v, i) => v + camera.right[i] * nx * tanF * aspect + camera.up[i] * ny * tanF);
      const len = Math.hypot(...ray);
      if (!(len > 0)) continue;
      const rd = ray.map(v => v / len);
      const denom = rd[1];
      const tPlane = Math.abs(denom) < 1e-8 ? -1 : (waterLevel - camera.eye[1]) / denom;
      const tBody = hitBody ? hitBody(camera.eye, rd) : -1;
      const useBody = tBody > 0.02 && (tPlane <= 0 || tBody < tPlane);
      const t = useBody ? tBody : tPlane;
      if (!(t > 5) || t >= 6000) continue;
      const world = camera.eye.map((v, i) => v + rd[i] * t);
      const pixelWorld = 2 * t * tanF / height;
      const boundDistance = Math.hypot(
        Math.max(minX - world[0], 0, world[0] - maxX),
        world[1] - waterLevel,
        Math.max(minZ - world[2], 0, world[2] - maxZ),
      );
      if (boundDistance > BODY_CONTACT_ISO_OUTER * Math.max(pixelWorld, 1e-5) + 1e-9) continue;
      const value = bodyContactIso(distanceToWaterline3D(world, segments, waterLevel), pixelWorld);
      if (value <= 0) continue;
      const i = (y * width + x) * 4;
      const byte = Math.round(value * 255);
      pixels[i] = pixels[i + 1] = pixels[i + 2] = byte;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

export const MESH_WATERLINE_WGSL = /* wgsl */`
fn segmentDistanceXZ(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-10), 0.0, 1.0);
  return length(p - (a + ab * t));
}
fn meshWaterlineDistance(world: vec3f, index: u32) -> f32 {
  let header = waterline[index];
  let offset = u32(header.x);
  let count = min(u32(header.y), 2048u);
  if (count == 0u) { return 1e7; }
  var best = 1e7;
  for (var s = 0u; s < count; s++) {
    let seg = waterline[offset + s];
    best = min(best, segmentDistanceXZ(world.xz, seg.xy, seg.zw));
  }
  return length(vec2f(best, world.y - params.grid.y));
}
`;
