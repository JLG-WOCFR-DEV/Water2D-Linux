import type { Aabb, Vec3 } from '../../../contracts/common';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** One physical profile envelope outside the glass. Painting a second frame on the inner pane duplicates it. */
export function frameBounds(tank: Aabb, glassMetres: number): Aabb {
  return {
    min: [tank.min[0] - glassMetres, tank.min[1] - glassMetres, tank.min[2] - glassMetres],
    max: [tank.max[0] + glassMetres, tank.max[1], tank.max[2] + glassMetres],
  };
}

/** Half length and width (m) of the desk's top, centred on the origin: 1.6 by 0.9 m, longer under a channel that would
 * hang over its end. */
export function tableHalfSize(tank: Aabb, glassMetres: number): readonly [number, number] {
  const reach = Math.max(-tank.min[0], tank.max[0]) + glassMetres;
  return [Math.max(0.8, reach + 0.15), 0.45];
}

/** Rounded-box gradient on an outer pane. An exact face stays planar; an edge blends its two face normals. */
export function bevelNormal(point: Vec3, bounds: Aabb, radiusMetres: number): Vec3 {
  if (!(radiusMetres > 0) || !Number.isFinite(radiusMetres))
    throw new Error('A positive bevel radius is required');
  const gradient = point.map(
    (value, axis) =>
      value - Math.min(bounds.max[axis] - radiusMetres, Math.max(bounds.min[axis] + radiusMetres, value)),
  ) as unknown as Vec3;
  if (Math.hypot(...gradient) === 0) throw new Error('The bevel normal needs a point on the outer box');
  return unit(gradient);
}

/** The visible pane starts inside the frame; its one-millimetre bevel remains visible beside the profile. */
export function paneBevelNormal(
  point: Vec3,
  bounds: Aabb,
  radiusMetres: number,
  frameWidthMetres: number,
): Vec3 {
  const distances = point.map((value, axis) =>
    Math.min(Math.abs(value - bounds.min[axis]), Math.abs(bounds.max[axis] - value)),
  );
  const face = distances.indexOf(Math.min(...distances));
  const pane = {
    min: bounds.min.map((value, axis) => value + (axis === face ? 0 : frameWidthMetres)) as unknown as Vec3,
    max: bounds.max.map((value, axis) => value - (axis === face ? 0 : frameWidthMetres)) as unknown as Vec3,
  };
  return bevelNormal(point, pane, radiusMetres);
}

/** Square profile along the box edges. Its specified width extends inward on each adjacent face. */
export function frameAt(point: Vec3, bounds: Aabb, widthMetres: number): boolean {
  return (
    [0, 1, 2].filter(
      (axis) =>
        Math.min(Math.abs(point[axis] - bounds.min[axis]), Math.abs(bounds.max[axis] - point[axis])) <=
        widthMetres,
    ).length >= 2
  );
}

// Outward winding, vertex index = xBit + 2*yBit + 4*zBit. All vertices lie above the receiving table.
const FACES = [
  { vertices: [0, 4, 6, 2], normal: [-1, 0, 0] },
  { vertices: [1, 3, 7, 5], normal: [1, 0, 0] },
  { vertices: [0, 1, 5, 4], normal: [0, -1, 0] },
  { vertices: [2, 6, 7, 3], normal: [0, 1, 0] },
  { vertices: [0, 2, 3, 1], normal: [0, 0, -1] },
  { vertices: [4, 5, 7, 6], normal: [0, 0, 1] },
] as const;

/**
 * Cosine-weighted solid-angle integral of the visible faces of an opaque convex box, on the plane below it.
 * Each spherical edge contributes angle * dot(unit cross, up)/(2π); internal edges cancel.
 * The glass tank uses this enclosing-box occluder with a separate artistic attenuation, not an opaque-glass claim.
 */
export function boxPlaneOcclusion(point: Vec3, bounds: Aabb): number {
  if (!point.every(Number.isFinite) || point[1] >= bounds.min[1])
    throw new Error('The receiver must be below the occluding box');
  const corners: Vec3[] = Array.from({ length: 8 }, (_, index) => [
    index & 1 ? bounds.max[0] : bounds.min[0],
    index & 2 ? bounds.max[1] : bounds.min[1],
    index & 4 ? bounds.max[2] : bounds.min[2],
  ]);
  const directions = corners.map((corner) => unit(sub(corner, point)));
  let integral = 0;
  for (const face of FACES) {
    if (dot(sub(point, corners[face.vertices[0]]), face.normal) <= 0) continue;
    for (let edge = 0; edge < 4; edge++) {
      const a = directions[face.vertices[edge]],
        b = directions[face.vertices[(edge + 1) % 4]],
        area = cross(a, b),
        sine = Math.hypot(...area);
      if (sine > 1e-12) integral += (Math.atan2(sine, dot(a, b)) * area[1]) / sine;
    }
  }
  return Math.min(1, Math.max(0, -integral / (2 * Math.PI)));
}
