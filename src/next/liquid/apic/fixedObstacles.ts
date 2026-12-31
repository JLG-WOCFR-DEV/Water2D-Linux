import { refusal, success, type Result, type Vec3 } from '../../contracts/common';
import type { Collider } from '../../contracts/scene';
import { fluidBoxes, type ApicLayout } from './layout';
import type { SceneDoc4 } from '../../scene-v2/types';
import { freeVolume } from '../rock';
import { bakeRock, rockDistance, type RockField } from './rockField';

export interface FixedBox {
  readonly center: Vec3;
  readonly half: Vec3;
  readonly axes: readonly Vec3[];
  /** Bocal rond: not a box but the outside of a sphere (centre `center`, radius `half[0]`, cells): the water is inside. */
  readonly cavity?: true;
  /** Round vessel (K4, K5): the outside of an upright cylinder (axis through `center`, radius `half[0]`, cells) up to its
   * rim, `half[1]` above the centre. The solid goes on outwards under the rim's height: nothing of the solver's lives
   * there, the water that has crossed the glass leaves as drops. The floor is the grid's own. */
  readonly vessel?: true;
  /** La crique: a rock of any shape, read from its lattice of distances (rockField.ts). */
  readonly rock?: () => RockField;
}
/** Fontaine: eight boxes (two wall basins of four); four until 11 November 2026. Same limit in fixedObstacles.wgsl. */
export const MAX_FIXED_BOXES = 8;
export const FIXED_BOX_HEADER_BYTES = 16;
export const FIXED_BOX_STRIDE_BYTES = 80;
export const FIXED_BOX_BYTES = FIXED_BOX_HEADER_BYTES + MAX_FIXED_BOXES * FIXED_BOX_STRIDE_BYTES;
const dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const sub = (a: readonly number[], b: readonly number[]) => a.map((v, i) => v - b[i]);

/** Scene geometry is SI, right-handed Y-up, quaternion xyzw, scale along the box's local axes.
 * Free-slip only: no friction closure has been qualified for this feature.
 */
export function fixedBoxes(
  colliders: readonly Collider[],
  layout: ApicLayout,
  checkThickness = true,
): Result<readonly FixedBox[]> {
  if (colliders.length > MAX_FIXED_BOXES)
    return refusal('unsupported', `APIC supports at most ${MAX_FIXED_BOXES} fixed box colliders`);
  const boxes: FixedBox[] = [];
  for (const c of colliders) {
    if (c.shape.kind !== 'box')
      return refusal('unsupported', `Fixed collider ${c.id}: only box geometry is supported`);
    if (c.friction !== 0)
      return refusal('unsupported', `Fixed collider ${c.id}: only friction=0 (free slip) is supported`);
    const { position, orientation: q, scale } = c.transform;
    if (
      ![...position, ...q, ...scale, ...c.shape.halfExtentMetres].every(Number.isFinite) ||
      scale.some((v) => v <= 0) ||
      c.shape.halfExtentMetres.some((v) => v <= 0) ||
      Math.abs(Math.hypot(...q) - 1) > 1e-5
    ) {
      return refusal(
        'invalid-input',
        `Fixed collider ${c.id}: finite positive extents/scale and a unit xyzw quaternion required`,
      );
    }
    const [x, y, z, w] = q,
      half = c.shape.halfExtentMetres.map((v, i) => (v * scale[i]) / layout.dxMetres) as unknown as Vec3;
    // Thinner obstacles cannot be represented by corner SDF cuts, even with swept particle contacts.
    if (checkThickness && half.some((v) => v < 1))
      return refusal(
        'unsupported',
        `Fixed collider ${c.id}: every full thickness must span at least two grid cells`,
      );
    boxes.push({
      center: position.map((v, i) => (v - layout.originMetres[i]) / layout.dxMetres) as unknown as Vec3,
      half,
      axes: [
        [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
        [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
        [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
      ],
    });
  }
  return success(boxes.map((box) => seatedOnGrid(box, layout)));
}
/** A cell a box leaves open by less than this, in cells, is closed: its face moves out to the plane of the grid. */
export const SLIVER_CELLS = 0.1;
/** How far beyond that plane, in cells: the 0.2 mm the scenes give their own boxes, on their 7 mm grid. */
const SEAT_CELLS = 0.03;
/**
 * 29 December, seen in the debug views: water stuck to a face lies in the sliver of a cell the box leaves open, which the
 * density correction skips and the pressure hardly sees. « L'écluse » gathered 341 particles where eight belong, in two
 * thousandths of a cell: its boxes are laid on a 7 mm grid, but what they take from the water makes the cell 6.992 mm,
 * and the other qualities have cells of their own. The faces of upright boxes move by a tenth of a cell at most (0.7 mm).
 *
 * A box laid against the far glass goes on to the next plane of the grid. In High quality that glass cuts a cell, and what
 * the box left of it, behind the glass, counted as open water all along the box: the pressure drove the upper reach of
 * « L'écluse » into it, 14 643 particles in one cell after nine seconds.
 */
export function seatedOnGrid(box: FixedBox, layout: Pick<ApicLayout, 'lo' | 'hi'>): FixedBox {
  if (box.cavity || box.vessel || box.rock || box.axes.some((axis, a) => axis[a] < 1 - 1e-9)) return box;
  const faces = box.center.map((c, a) => {
    let from = c - box.half[a],
      to = c + box.half[a];
    const under = from - Math.floor(from),
      over = Math.ceil(to) - to;
    if (from > layout.lo[a] && under > 1e-6 && under < SLIVER_CELLS) from = Math.floor(from) - SEAT_CELLS;
    if (to < layout.hi[a] && over > 1e-6 && over < SLIVER_CELLS) to = Math.ceil(to) + SEAT_CELLS;
    if (a !== 1 && to >= layout.hi[a]) to = Math.max(to, Math.ceil(layout.hi[a]) + SEAT_CELLS);
    return [from, to];
  });
  if (
    faces.every(([from, to], a) => from === box.center[a] - box.half[a] && to === box.center[a] + box.half[a])
  )
    return box;
  return {
    ...box,
    center: faces.map(([from, to]) => (from + to) / 2) as unknown as Vec3,
    half: faces.map(([from, to]) => (to - from) / 2) as unknown as Vec3,
  };
}
/**
 * S1: between glass panes, water slower than a quarter of this keeps a FLIP share of 0.1 at most (SLOW_FLIP, g2p), and
 * gets the tier's own share back at this speed. With Standard's 0.7 everywhere the density projection keeps the surface
 * stirring at 3 cm/s along the glass, and water at rest 3 mm under the brim lost 0.25 mL/s over it; with 0.2 everywhere
 * a dropped pebble threw out 21 % less water (journal/opus-eau-surfaces.md, S1).
 */
export const LIVELY_METRES_PER_SECOND = 0.3;
/** S3: viscosity of the same water once nearly still, against waves a few cells long (SLOW_VISCOSITY, apic3d.wgsl). */
export const SLOW_VISCOSITY_M2_PER_SECOND = 3e-4;
/**
 * Water against a curved wall, per second (24 December). The density correction holds the level but moves water without
 * slowing it: in the round bowl a wave 1.5 mm high grew to 4.9 mm in six seconds, then turned into a swirl; in the round
 * vessel a slosh of 60 mm/s stood at 150 forty seconds later. Corrected less at the surface, it died in two seconds
 * instead. This takes that energy back at every speed; at 0.35 the smallest waves still gained some.
 */
export const ROUND_DAMPING_PER_SECOND = 0.5;
/** S1: which of a scene's fixed boxes are upright glass panes, one bit per box (GLASS_BOXES, fixedObstacles.wgsl). */
export function glassBoxMask(
  scene: Pick<SceneDoc4, 'world' | 'colliders'>,
  boxes: readonly FixedBox[],
): number {
  const glass = new Set(scene.world.glassColliderIds ?? []);
  return boxes.reduce(
    (mask, box, i) =>
      !box.cavity && !box.vessel && glass.has(scene.colliders[i]?.id) && box.axes[1][1] > 0.9999
        ? mask | (1 << i)
        : mask,
    0,
  );
}
/**
 * Bocal rond: the fixed boxes of the scene, and after them the spherical wall of a `tankShape: 'sphere'` world, the
 * sphere inscribed in the tank bounds. Same cut cells, ghosts and contacts as a box, with a radial distance and normal.
 * The initial water must be a level fill (each region spans the sphere sideways and from below): its volume is then a
 * spherical cap, exact, and the particle tier is kept.
 */
export function fixedGeometry(
  scene: SceneDoc4,
  layout: ApicLayout,
  checkThickness = true,
): Result<readonly FixedBox[]> {
  const boxes = fixedBoxes(scene.colliders, layout, checkThickness);
  if (boxes.ok && scene.world.rock) return rockGeometry(scene, layout, boxes.value);
  if (!boxes.ok || !scene.world.tankShape) return boxes;
  if (scene.world.tankShape === 'cylinder') return vesselGeometry(scene, layout, boxes.value);
  if (boxes.value.length) return refusal('unsupported', 'A spherical tank takes no fixed box collider');
  const { min, max } = scene.tank.bounds,
    size = max.map((v, a) => v - min[a]);
  if (size.some((v) => Math.abs(v - size[0]) > 1e-9))
    return refusal('invalid-input', 'A spherical tank needs cubic bounds');
  const radius = size[0] / 2,
    centre = min.map((v) => v + radius);
  for (const box of fluidBoxes(scene)) {
    if (
      [0, 1, 2].some((a) => box.min[a] > centre[a] - radius + 1e-9) ||
      [0, 2].some((a) => box.max[a] < centre[a] + radius - 1e-9)
    ) {
      return refusal(
        'unsupported',
        'In a spherical tank the initial water is a level fill across the whole sphere',
      );
    }
  }
  if (scene.drains.some((drain) => drain.enabled) || scene.emitters.length)
    return refusal('unsupported', 'A spherical tank has no emitter or drain');
  return success([
    {
      center: centre.map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres) as unknown as Vec3,
      half: [radius / layout.dxMetres, radius / layout.dxMetres, radius / layout.dxMetres],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      cavity: true,
    },
  ]);
}
/**
 * K4: the round open vessel, the upright cylinder inscribed in the tank bounds (square seen from above). Its floor is the
 * grid's own; the side wall, up to the rim, is a fixed obstacle. The initial water is made of level layers.
 */
function vesselGeometry(
  scene: SceneDoc4,
  layout: ApicLayout,
  boxes: readonly FixedBox[],
): Result<readonly FixedBox[]> {
  if (boxes.length) return refusal('unsupported', 'A round vessel takes no fixed box collider');
  const { min, max } = scene.tank.bounds,
    radius = (max[0] - min[0]) / 2,
    centre = [min[0] + radius, (min[1] + max[1]) / 2, min[2] + radius];
  if (Math.abs(max[2] - min[2] - 2 * radius) > 1e-9)
    return refusal('invalid-input', 'A round vessel needs bounds as wide as they are deep');
  for (const box of fluidBoxes(scene))
    if ([0, 2].some((a) => box.min[a] > min[a] + 1e-9 || box.max[a] < max[a] - 1e-9))
      return refusal('unsupported', 'In a round vessel the initial water spans the whole vessel');
  if (scene.drains.some((drain) => drain.enabled))
    return refusal('unsupported', 'A round vessel has no drain');
  if (scene.emitters.length && !scene.world.pouredLitres)
    return refusal('unsupported', 'The taps of a round vessel need a measured amount of water');
  return success([
    {
      center: centre.map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres) as unknown as Vec3,
      half: [radius / layout.dxMetres, (max[1] - min[1]) / 2 / layout.dxMetres, radius / layout.dxMetres],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      vessel: true,
    },
  ]);
}
/** The last rock measured: a restart or a second read of the same scene does not measure it again. */
let lastRock: { readonly key: string; readonly field: RockField } | null = null;
/** La crique: the rock, before the boxes. Its lattice is measured when it is first read. */
function rockGeometry(
  scene: SceneDoc4,
  layout: ApicLayout,
  boxes: readonly FixedBox[],
): Result<readonly FixedBox[]> {
  const rock = scene.world.rock!;
  if (scene.world.tankShape) return refusal('unsupported', 'A round tank takes no rock');
  if (scene.world.valves?.length) return refusal('unsupported', 'A rock takes no sluice gate');
  if (boxes.length >= MAX_FIXED_BOXES)
    return refusal('unsupported', `A rock leaves room for ${MAX_FIXED_BOXES - 1} fixed box colliders`);
  const key = JSON.stringify([rock, layout.dims, layout.originMetres, layout.dxMetres]);
  return success([
    {
      center: [0, 0, 0],
      half: [0, 0, 0],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      rock: () =>
        (lastRock?.key === key ? lastRock : (lastRock = { key, field: bakeRock(rock, layout) })).field,
    },
    ...boxes,
  ]);
}
/** K5: signed distance to the wall of a round vessel, a solid ring without outer face, cut level at the rim. */
export function vesselDistance(toGlass: number, aboveRim: number): number {
  if (aboveRim <= 0) return toGlass >= 0 ? toGlass : Math.max(toGlass, aboveRim);
  return toGlass > 0 ? Math.hypot(toGlass, aboveRim) : aboveRim;
}
/** Volume (m³) of a level fill of a sphere up to `height` above its lowest point: the spherical cap, pi h² (3R - h) / 3. */
export const sphericalCapVolume = (radius: number, height: number): number => {
  const h = Math.min(Math.max(height, 0), 2 * radius);
  return (Math.PI * h * h * (3 * radius - h)) / 3;
};
export function boxDistance(box: FixedBox, p: ArrayLike<number>): number {
  if (box.rock) return rockDistance(box.rock(), p);
  if (box.cavity)
    return box.half[0] - Math.hypot(p[0] - box.center[0], p[1] - box.center[1], p[2] - box.center[2]);
  if (box.vessel)
    return vesselDistance(
      box.half[0] - Math.hypot(p[0] - box.center[0], p[2] - box.center[2]),
      p[1] - box.center[1] - box.half[1],
    );
  // No array here, nor Math.hypot: it is asked for every particle of the first water and every node of the cut cells.
  const dx = p[0] - box.center[0],
    dy = p[1] - box.center[1],
    dz = p[2] - box.center[2],
    [a, b, c] = box.axes,
    x = Math.abs(dx * a[0] + dy * a[1] + dz * a[2]) - box.half[0],
    y = Math.abs(dx * b[0] + dy * b[1] + dz * b[2]) - box.half[1],
    z = Math.abs(dx * c[0] + dy * c[1] + dz * c[2]) - box.half[2],
    ox = Math.max(x, 0),
    oy = Math.max(y, 0),
    oz = Math.max(z, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(x, y, z), 0);
}
export function fixedDistance(boxes: readonly FixedBox[], p: ArrayLike<number>): number {
  let d = Infinity;
  for (const box of boxes) d = Math.min(d, boxDistance(box, p));
  return d;
}

/** Exact convex clipping + inclusion/exclusion (at most 2^boxes − 1 intersections, most of them empty and left at their first clip) for the initial free fluid volume.
 * This keeps the requested particle tier after removing submerged solid volume. It never runs without a collider.
 */
export function fixedFluidVolume(scene: SceneDoc4, boxes: readonly FixedBox[], layout: ApicLayout): number {
  const cavity = boxes.find((box) => box.cavity);
  if (cavity) {
    // fixedGeometry checked that every region is a level fill of the sphere, and that it stands alone
    const radius = cavity.half[0] * layout.dxMetres,
      bottom = layout.originMetres[1] + cavity.center[1] * layout.dxMetres - radius;
    return fluidBoxes(scene).reduce((sum, box) => sum + sphericalCapVolume(radius, box.max[1] - bottom), 0);
  }
  const vessel = boxes.find((box) => box.vessel);
  if (vessel) {
    // vesselGeometry checked that every region is a layer across the whole vessel
    const floor = scene.tank.bounds.min[1],
      area = Math.PI * (vessel.half[0] * layout.dxMetres) ** 2;
    return fluidBoxes(scene).reduce((sum, box) => sum + area * (box.max[1] - Math.max(box.min[1], floor)), 0);
  }
  if (scene.world.rock)
    return fluidBoxes(scene).reduce(
      (sum, region) => sum + freeVolume(scene.world.rock!, region.min, region.max),
      0,
    );
  let total = 0;
  for (const bounds of fluidBoxes(scene)) {
    const corners = Array.from({ length: 8 }, (_, i) =>
      [0, 1, 2].map(
        (a) => ((i & (1 << a) ? bounds.max[a] : bounds.min[a]) - layout.originMetres[a]) / layout.dxMetres,
      ),
    );
    const initial = [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
    ].map((f) => f.map((i) => corners[i]));
    for (let mask = 0; mask < 1 << boxes.length; mask++) {
      let faces = initial,
        parity = 1;
      for (let b = 0; b < boxes.length && faces.length; b++)
        if (mask & (1 << b)) {
          parity = -parity;
          for (let a = 0; a < 3 && faces.length; a++)
            for (const sign of [-1, 1]) {
              const box = boxes[b],
                normal = box.axes[a].map((v) => sign * v),
                limit = dot(box.center, normal) + box.half[a];
              const hits: number[][] = [],
                next: number[][][] = [];
              for (const face of faces) {
                const polygon: number[][] = [];
                for (let k = 0; k < face.length; k++) {
                  const p = face[k],
                    q = face[(k + 1) % face.length],
                    d = limit - dot(p, normal),
                    e = limit - dot(q, normal);
                  if (d >= 0) polygon.push(p);
                  if (d < 0 !== e < 0) {
                    const t = d / (d - e),
                      v = p.map((x, i) => x + t * (q[i] - x));
                    polygon.push(v);
                    hits.push(v);
                  }
                }
                if (polygon.length >= 3) next.push(polygon);
              }
              const cap = hits.filter((p, i) => hits.findIndex((q) => Math.hypot(...sub(p, q)) < 1e-9) === i);
              if (cap.length >= 3) {
                const center = cap[0].map((_, i) => cap.reduce((s, p) => s + p[i], 0) / cap.length),
                  u = sub(cap[0], center),
                  v = cross(normal, u);
                cap.sort(
                  (p, q) =>
                    Math.atan2(dot(sub(p, center), v), dot(sub(p, center), u)) -
                    Math.atan2(dot(sub(q, center), v), dot(sub(q, center), u)),
                );
                next.push(cap);
              }
              faces = next;
            }
        }
      if (!faces.length) continue;
      const points = faces.flat(),
        center = points[0].map((_, a) => points.reduce((s, p) => s + p[a], 0) / points.length);
      let volume = 0;
      for (const f of faces)
        for (let k = 1; k + 1 < f.length; k++)
          volume += Math.abs(dot(sub(f[0], center), cross(sub(f[k], center), sub(f[k + 1], center)))) / 6;
      total += parity * volume * layout.dxMetres ** 3;
    }
  }
  return Math.max(0, total);
}
export function encodeFixedBoxes(boxes: readonly FixedBox[]): ArrayBuffer {
  const out = new ArrayBuffer(FIXED_BOX_BYTES),
    u = new Uint32Array(out),
    f = new Float32Array(out);
  u[0] = boxes.length;
  boxes.forEach((b, i) => {
    const k = 4 + i * 20;
    f.set(b.center, k);
    f.set(b.half, k + 4);
    f[k + 7] = b.cavity ? 1 : b.vessel ? 2 : b.rock ? 3 : 0;
    b.axes.forEach((a, j) => f.set(a, k + 8 + j * 4));
  });
  return out;
}

type Point = readonly number[];
const cross = (a: Point, b: Point) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Clip a triangle/tetrahedron by the linear zero of the sampled SDF. Exact for a plane, bounded [0,1].
 * Batty, Bertails & Bridson, A Fast Variational Framework for Accurate Solid-Fluid Coupling,
 * ACM TOG 26(3), 2007, https://doi.org/10.1145/1276377.1276502 (consulted 2026-10-23).
 * The tetrahedral SDF reconstruction is our numerical geometric approximation, not an exact OBB union volume.
 */
export function simplexOpenFraction(vertices: readonly Point[], distances: readonly number[]): number {
  if (distances.every((v) => v <= 0)) return 0;
  if (distances.every((v) => v >= 0)) return 1;
  const hits: number[][] = [];
  const clip = (face: number[]) => {
    const out: Point[] = [];
    for (let k = 0; k < face.length; k++) {
      const i = face[k],
        j = face[(k + 1) % face.length],
        a = distances[i],
        b = distances[j];
      if (a >= 0) out.push(vertices[i]);
      if (a < 0 !== b < 0) {
        const t = a / (a - b),
          p = vertices[i].map((v, l) => v + t * (vertices[j][l] - v));
        out.push(p);
        hits.push(p);
      }
    }
    return out;
  };
  const area = (polygon: readonly Point[]) => {
    let sum = 0;
    for (let k = 1; k + 1 < polygon.length; k++)
      sum += Math.hypot(...cross(sub(polygon[k], polygon[0]), sub(polygon[k + 1], polygon[0]))) / 2;
    return sum;
  };
  if (vertices.length === 3) return area(clip([0, 1, 2])) / area(vertices);
  const faces = [
    [0, 2, 1],
    [0, 1, 3],
    [1, 2, 3],
    [2, 0, 3],
  ]
    .map(clip)
    .filter((f) => f.length >= 3);
  const unique = hits.filter((p, i) => hits.findIndex((q) => Math.hypot(...sub(p, q)) < 1e-9) === i);
  if (unique.length >= 3) {
    const center = unique[0].map((_, a) => unique.reduce((s, p) => s + p[a], 0) / unique.length),
      u = sub(unique[0], center);
    const n = cross(sub(unique[1], unique[0]), sub(unique[2], unique[0])),
      v = cross(n, u);
    const ul = Math.hypot(...u),
      vl = Math.hypot(...v);
    unique.sort(
      (a, b) =>
        Math.atan2(dot(sub(a, center), v) / vl, dot(sub(a, center), u) / ul) -
        Math.atan2(dot(sub(b, center), v) / vl, dot(sub(b, center), u) / ul),
    );
    faces.push(unique);
  }
  const all = faces.flat(),
    center = all[0].map((_, a) => all.reduce((s, p) => s + p[a], 0) / all.length);
  let volume = 0;
  for (const face of faces)
    for (let i = 1; i + 1 < face.length; i++)
      volume +=
        Math.abs(dot(sub(face[0], center), cross(sub(face[i], center), sub(face[i + 1], center)))) / 6;
  const full =
    Math.abs(
      dot(sub(vertices[1], vertices[0]), cross(sub(vertices[2], vertices[0]), sub(vertices[3], vertices[0]))),
    ) / 6;
  return Math.max(0, Math.min(1, volume / full));
}

/** Face nodes from `origin`, `size` of them along each axis: a part of the grid whose cut cells are worked out apart. */
export interface FixedRegion {
  readonly origin: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}
/** Immutable vec4 per face node: xyz open areas, w open volume of the cell at that node; of the whole grid, or a region.
 * Six tetrahedra around the 000–111 diagonal; two triangles per face share the same diagonal.
 */
export function fixedFractions(
  boxes: readonly FixedBox[],
  layout: ApicLayout,
  region?: FixedRegion,
): Float32Array {
  const d = layout.dims.map((v) => v + 1),
    from = region?.origin ?? [0, 0, 0],
    n = region?.size ?? d,
    // One node more than the region where the grid goes on: a cell needs its far corners.
    m = n.map((v, a) => Math.min(v + 1, d[a] - from[a])),
    index = (x: number, y: number, z: number) => x - from[0] + m[0] * (y - from[1] + m[1] * (z - from[2]));
  const sdf = new Float32Array(m[0] * m[1] * m[2]),
    out = new Float32Array(n[0] * n[1] * n[2] * 4);
  const node = [0, 0, 0];
  for (let z = from[2]; z < from[2] + m[2]; z++)
    for (let y = from[1]; y < from[1] + m[1]; y++)
      for (let x = from[0]; x < from[0] + m[0]; x++) {
        node[0] = x;
        node[1] = y;
        node[2] = z;
        sdf[index(x, y, z)] = fixedDistance(boxes, node);
      }
  const cube = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2]),
    tets = [
      [0, 1, 3, 7],
      [0, 3, 2, 7],
      [0, 2, 6, 7],
      [0, 6, 4, 7],
      [0, 4, 5, 7],
      [0, 5, 1, 7],
    ];
  const faceCorners = [
    [0, 2, 6, 4],
    [0, 4, 5, 1],
    [0, 1, 3, 2],
  ];
  const values = new Float64Array(8);
  /** Open share of a triangle or tetrahedron of the cell, by its corners. Most lie on one side: no array for those. */
  const share = (corners: readonly number[]) => {
    let solid = true,
      open = true;
    for (const k of corners) {
      if (!(values[k] <= 0)) solid = false;
      if (!(values[k] >= 0)) open = false;
    }
    if (solid || open) return solid ? 0 : 1;
    return simplexOpenFraction(
      corners.map((k) => cube[k]),
      corners.map((k) => values[k]),
    );
  };
  for (let z = from[2]; z < from[2] + n[2]; z++)
    for (let y = from[1]; y < from[1] + n[1]; y++)
      for (let x = from[0]; x < from[0] + n[0]; x++) {
        const i = x - from[0] + n[0] * (y - from[1] + n[1] * (z - from[2]));
        // Nearly every cell is wholly open or wholly solid: answered before any array is made for it.
        if (x + 1 < d[0] && y + 1 < d[1] && z + 1 < d[2]) {
          let open = 0,
            solid = 0;
          for (let c = 0; c < 8; c++) {
            const v = sdf[index(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))];
            if (v > 0) open++;
            else solid++;
          }
          if (open === 8 || solid === 8) {
            out.fill(open === 8 ? 1 : 0, i * 4, i * 4 + 4);
            continue;
          }
        }
        let whole = true;
        for (let c = 0; c < 8; c++) {
          const [p, q, r] = cube[c],
            there = x + p < d[0] && y + q < d[1] && z + r < d[2];
          values[c] = there ? sdf[index(x + p, y + q, z + r)] : Infinity;
          whole &&= Number.isFinite(values[c]);
        }
        for (let a = 0; a < 3; a++) {
          const [p, q, r, s] = faceCorners[a];
          out[i * 4 + a] = [p, q, r, s].every((k) => Number.isFinite(values[k]))
            ? (share([p, q, r]) + share([p, r, s])) / 2
            : 1;
        }
        let volume = 0;
        if (whole) for (const tet of tets) volume += share(tet);
        out[i * 4 + 3] = whole ? volume / 6 : 1;
      }
  return out;
}
