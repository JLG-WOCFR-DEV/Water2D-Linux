import type { BakedBodies } from '../../render/core/bodies/visuals';

/** P5: denser traction samples from the existing SDF; the 256 baked samples remain the contact surface. */
export const SHAPE_TRACTION_SAMPLES = 2048;
const cache = new WeakMap<BakedBodies, Float32Array>();
const meshCache = new WeakMap<BakedBodies, Triangle[][]>();
type Point = number[];
type Triangle = { a: Point; b: Point; c: Point; normal: Point; area: number };
const dot = (a: Point, b: Point) => a.reduce((s, v, i) => s + v * b[i], 0);
const sub = (a: Point, b: Point) => a.map((v, i) => v - b[i]);
const cross = (a: Point, b: Point) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Value of a half float's bits, by its exponent: the powers of two are not worked out again for each voxel. */
const HALF_SCALES = Float64Array.from({ length: 32 }, (_, e) => 2 ** (Math.max(e, 1) - 15));
const half = (h: number) => {
  const e = (h >> 10) & 31;
  return (h >> 15 ? -1 : 1) * HALF_SCALES[e] * ((e ? 1 : 0) + (h & 1023) / 1024);
};

function radicalInverse(index: number, base: number) {
  let value = 0,
    factor = 1 / base;
  while (index) {
    value += (index % base) * factor;
    index = Math.floor(index / base);
    factor /= base;
  }
  return value;
}

/** Twelve divergence-theorem constraints, as in the S2 Blender bake: sum nA=0, sum x_a n_b A=V delta_ab. */
function correctLinearMoments(samples: number[][], volume: number) {
  const columns = samples.map((s) =>
    [...s.slice(4, 7), ...s.slice(0, 3).flatMap((x) => s.slice(4, 7).map((n) => x * n))].map((v) => v * s[3]),
  );
  const target = [0, 0, 0, volume, 0, 0, 0, volume, 0, 0, 0, volume];
  const matrix = target.map((value, r) => [
    ...target.map((_, c) => columns.reduce((sum, v) => sum + v[r] * v[c], 0)),
    value - columns.reduce((sum, v) => sum + v[r], 0),
  ]);
  for (let k = 0; k < 12; k++) {
    let pivot = k;
    for (let r = k + 1; r < 12; r++) if (Math.abs(matrix[r][k]) > Math.abs(matrix[pivot][k])) pivot = r;
    [matrix[k], matrix[pivot]] = [matrix[pivot], matrix[k]];
    const diagonal = matrix[k][k];
    if (Math.abs(diagonal) < 1e-15) throw new Error('Singular shape quadrature');
    for (let c = k; c <= 12; c++) matrix[k][c] /= diagonal;
    for (let r = 0; r < 12; r++)
      if (r !== k) {
        const scale = matrix[r][k];
        for (let c = k; c <= 12; c++) matrix[r][c] -= scale * matrix[k][c];
      }
  }
  samples.forEach((s, k) => {
    s[3] *= 1 + columns[k].reduce((sum, v, r) => sum + v * matrix[r][12], 0);
    if (!(s[3] > 0)) throw new Error('Non-positive shape quadrature area');
  });
}

export function shapeTractionQuadrature(baked: BakedBodies): Float32Array {
  const previous = cache.get(baked);
  if (previous) return previous;
  const { n, count, extent } = baked,
    cells = n ** 3,
    step = (2 * extent) / n;
  const output = new Float32Array(count * SHAPE_TRACTION_SAMPLES * 8);
  const meshes: Triangle[][] = [];
  const tetrahedra = [
    [0, 1, 3, 7],
    [0, 3, 2, 7],
    [0, 2, 6, 7],
    [0, 6, 4, 7],
    [0, 4, 5, 7],
    [0, 5, 1, 7],
  ];
  for (let shape = 0; shape < count; shape++) {
    const field = Float32Array.from(baked.distances.slice(shape * cells, (shape + 1) * cells), half),
      triangles: Triangle[] = [];
    for (let z = 0; z < n - 1; z++)
      for (let y = 0; y < n - 1; y++)
        for (let x = 0; x < n - 1; x++) {
          // Nearly every cell is wholly inside or outside: seen before any array is made for it.
          const at = x + n * (y + n * z);
          let insideCorners = 0;
          for (let c = 0; c < 8; c++)
            if (field[at + (c & 1) + n * (((c >> 1) & 1) + n * (c >> 2))] < 0) insideCorners++;
          if (insideCorners === 0 || insideCorners === 8) continue;
          const coords = Array.from({ length: 8 }, (_, c) => [
            x + (c & 1),
            y + ((c >> 1) & 1),
            z + ((c >> 2) & 1),
          ]);
          const values = coords.map((p) => field[p[0] + n * (p[1] + n * p[2])]);
          const points = coords.map((p) => p.map((c) => -extent + (c + 0.5) * step));
          const edge = (a: number, b: number) =>
            points[a].map((v, axis) => v + ((points[b][axis] - v) * values[a]) / (values[a] - values[b]));
          for (const tet of tetrahedra) {
            const inside = tet.filter((c) => values[c] < 0),
              outside = tet.filter((c) => values[c] >= 0);
            if (!inside.length || !outside.length) continue;
            const outward = sub(points[outside[0]], points[inside[0]]);
            const add = (a: Point, b: Point, c: Point) => {
              let normal = cross(sub(b, a), sub(c, a));
              const length = Math.hypot(...normal);
              if (length < 1e-15) return;
              normal = normal.map((v) => (v / length) * (dot(normal, outward) < 0 ? -1 : 1));
              triangles.push({ a, b, c, normal, area: 0.5 * length });
            };
            if (inside.length === 1)
              add(...(outside.map((c) => edge(inside[0], c)) as [Point, Point, Point]));
            else if (outside.length === 1)
              add(...(inside.map((c) => edge(outside[0], c)) as [Point, Point, Point]));
            else {
              const ac = edge(inside[0], outside[0]),
                ad = edge(inside[0], outside[1]),
                bc = edge(inside[1], outside[0]),
                bd = edge(inside[1], outside[1]);
              add(ac, ad, bc);
              add(ad, bd, bc);
            }
          }
        }
    meshes.push(triangles);
    const totalArea = triangles.reduce((sum, t) => sum + t.area, 0),
      samples: number[][] = [];
    let triangle = 0,
      cumulative = triangles[0].area;
    for (let k = 0; k < SHAPE_TRACTION_SAMPLES; k++) {
      const area = ((k + 0.5) * totalArea) / SHAPE_TRACTION_SAMPLES;
      while (cumulative < area && triangle + 1 < triangles.length) cumulative += triangles[++triangle].area;
      const t = triangles[triangle],
        u = Math.sqrt(radicalInverse(k + 1, 2)),
        v = radicalInverse(k + 1, 3);
      const p = t.a.map((a, axis) => (1 - u) * a + u * (1 - v) * t.b[axis] + u * v * t.c[axis]);
      samples.push([...p, totalArea / SHAPE_TRACTION_SAMPLES, ...t.normal, 0]);
    }
    // Keep S2's volume normalization; increasing the quadrature must not alter a fully submerged body's force.
    let volume = 0;
    for (let k = 0; k < baked.samplesPerShape; k++) {
      const o = (shape * baked.samplesPerShape + k) * 8;
      for (let a = 0; a < 3; a++)
        volume += (baked.samples[o + a] * baked.samples[o + 4 + a] * baked.samples[o + 3]) / 3;
    }
    correctLinearMoments(samples, volume);
    for (let k = 0; k < samples.length; k++) output.set(samples[k], (shape * SHAPE_TRACTION_SAMPLES + k) * 8);
  }
  cache.set(baked, output);
  meshCache.set(baked, meshes);
  return output;
}

/** Full piecewise-planar SDF zero surface, for independent volume diagnostics rather than traction sampling. */
export function shapeSurfaceTriangles(baked: BakedBodies, shapeIndex: number) {
  shapeTractionQuadrature(baked);
  return meshCache.get(baked)![shapeIndex];
}
