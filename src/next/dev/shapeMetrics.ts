import type { Vec3 } from '../contracts/common';
import type { BakedBodies } from '../render/core/bodies/visuals';

export interface ShapePose {
  readonly centerMetres: Vec3;
  readonly radiusMetres: number;
  readonly orientation: readonly number[];
  readonly shape: number;
  readonly massOffset: readonly number[];
}

export function rotate(q: readonly number[], v: readonly number[]): Vec3 {
  const [x, y, z, w] = q,
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [
    v[0] + w * t[0] + y * t[2] - z * t[1],
    v[1] + w * t[1] + z * t[0] - x * t[2],
    v[2] + w * t[2] + x * t[1] - y * t[0],
  ];
}

/** Exact planar clipping of a closed triangle surface. The cap lies on the integration origin's plane, so contributes zero. */
export function immersedMeshFraction(
  triangles: readonly {
    a: readonly number[];
    b: readonly number[];
    c: readonly number[];
    normal: readonly number[];
  }[],
  normal: readonly number[],
  offset: number,
) {
  const dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
  const sub = (a: readonly number[], b: readonly number[]) => a.map((v, i) => v - b[i]);
  const cross = (a: readonly number[], b: readonly number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const origin = normal.map((v) => (v * offset) / dot(normal, normal));
  let full = 0,
    submerged = 0;
  for (const t of triangles) {
    const polygon = [t.a, t.b, t.c],
      area = cross(sub(t.b, t.a), sub(t.c, t.a));
    const sign = dot(area, t.normal) < 0 ? -1 : 1;
    full += (sign * dot(t.a, area)) / 6;
    const clipped: (readonly number[])[] = [];
    for (let edge = 0; edge < 3; edge++) {
      const a = polygon[edge],
        b = polygon[(edge + 1) % 3],
        da = dot(normal, a) - offset,
        db = dot(normal, b) - offset;
      if (da <= 0) clipped.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0))
        clipped.push(a.map((v, axis) => v + ((b[axis] - v) * da) / (da - db)));
    }
    for (let j = 1; j + 1 < clipped.length; j++) {
      const [a, b, c] = [clipped[0], clipped[j], clipped[j + 1]];
      submerged += (sign * dot(sub(a, origin), cross(sub(b, a), sub(c, a)))) / 6;
    }
  }
  return Math.min(1, Math.max(0, submerged / full));
}

/** Independent CPU readback oracle: trilinear interpolation of the baked half-float SDF, in radius units. */
export function shapeOracle(baked: BakedBodies) {
  const { n, extent } = baked,
    step = (2 * extent) / n;
  const distances = Float32Array.from(baked.distances, (h) => {
    const sign = h >> 15 ? -1 : 1,
      e = (h >> 10) & 31,
      m = h & 1023;
    return sign * (e ? 2 ** (e - 15) * (1 + m / 1024) : (2 ** -14 * m) / 1024);
  });
  const localDistance = (shape: number, point: readonly number[]) => {
    if (!shape) return Math.hypot(...point) - 1;
    const grid = point.map((p) => Math.min(n - 1, Math.max(0, (p + extent) / step - 0.5))),
      base = grid.map(Math.floor),
      f = grid.map((p, a) => p - base[a]);
    let value = 0;
    for (let z = 0; z < 2; z++)
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          const i =
            Math.min(n - 1, base[0] + x) +
            n * (Math.min(n - 1, base[1] + y) + n * Math.min(n - 1, base[2] + z));
          value +=
            distances[(shape - 1) * n ** 3 + i] *
            (x ? f[0] : 1 - f[0]) *
            (y ? f[1] : 1 - f[1]) *
            (z ? f[2] : 1 - f[2]);
        }
    return value + Math.hypot(...point.map((p) => Math.max(0, Math.abs(p) - extent)));
  };
  const distance = (body: ShapePose, point: readonly number[]) => {
    const q = body.orientation,
      local = rotate(
        [-q[0], -q[1], -q[2], q[3]],
        point.map((p, a) => (p - body.centerMetres[a]) / body.radiusMetres),
      );
    return (
      localDistance(
        body.shape,
        local.map((p, a) => p + body.massOffset[a]),
      ) * body.radiusMetres
    );
  };
  // Dense zero crossings, independent of the solver's 256 traction/contact samples.
  const surfaces: Vec3[][] = [
    Array.from({ length: 2048 }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / 2048,
        r = Math.sqrt(1 - y * y),
        angle = i * Math.PI * (3 - Math.sqrt(5));
      return [r * Math.cos(angle), y, r * Math.sin(angle)] as Vec3;
    }),
  ];
  for (let shape = 1; shape <= baked.count; shape++) {
    const points: Vec3[] = [],
      offset = (shape - 1) * n ** 3;
    for (let z = 0; z < n - 1; z++)
      for (let y = 0; y < n - 1; y++)
        for (let x = 0; x < n - 1; x++) {
          const i = x + n * (y + n * z),
            p = [x, y, z].map((c) => -extent + (c + 0.5) * step),
            d = distances[offset + i];
          for (let a = 0; a < 3; a++) {
            const other = distances[offset + i + n ** a];
            if (d < 0 === other < 0) continue;
            const q = [...p];
            q[a] += (step * d) / (d - other);
            points.push(q as unknown as Vec3);
          }
        }
    surfaces.push(points);
  }
  const surface = (body: ShapePose) =>
    surfaces[body.shape].map((p) => {
      const arm = rotate(
        body.orientation,
        p.map((value, a) => value - body.massOffset[a]),
      );
      return arm.map((v, a) => body.centerMetres[a] + v * body.radiusMetres) as unknown as Vec3;
    });
  const pair = (a: ShapePose, b: ShapePose) => {
    const sa = surface(a),
      sb = surface(b);
    let signedGapMetres = Infinity;
    for (const p of sa) signedGapMetres = Math.min(signedGapMetres, distance(b, p));
    for (const p of sb) signedGapMetres = Math.min(signedGapMetres, distance(a, p));
    return {
      signedGapMetres,
      penetrationMetres: Math.max(0, -signedGapMetres),
      lowerTopMetres: Math.max(...sa.map((p) => p[1])),
      upperBottomMetres: Math.min(...sb.map((p) => p[1])),
    };
  };
  return { localDistance, distance, surface, pair };
}
