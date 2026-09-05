/** Proxy physique indépendant du SDF de rendu : six ellipsoïdes orientés,
 * sans bec ni détail de surface. Les chevauchements ne comptent qu'une fois. */
export const DUCK_PROXY_ELLIPSOIDS = [
  { center: [0, -0.06, -0.08], radii: [0.78, 0.56, 1.08] },
  { center: [0, 0.62, 0.42], radii: [0.42, 0.42, 0.42] },
  { center: [0, 0.4112, 0.13], radii: [0.20, 0.20, 0.20] },
  { center: [-0.70, -0.02, -0.14], radii: [0.40, 0.16, 0.52] },
  { center: [0.70, -0.02, -0.14], radii: [0.40, 0.16, 0.52] },
  { center: [0, 0.14, -1.06], radii: [0.10, 0.22, 0.36] },
] as const;

export function insideDuckProxy(point: readonly number[]): boolean {
  return DUCK_PROXY_ELLIPSOIDS.some(({ center, radii }) => point.reduce(
    (sum, value, axis) => sum + ((value - center[axis]) / radii[axis]) ** 2, 0,
  ) <= 1);
}

export function duckProxyExtent(localDirection: readonly number[], radius = 1): number {
  return Math.max(...DUCK_PROXY_ELLIPSOIDS.map(({ center, radii }) =>
    center.reduce<number>((sum, value, axis) => sum + value * localDirection[axis], 0)
    + Math.hypot(...radii.map((value, axis) => value * localDirection[axis])),
  )) * radius;
}

const lower = [-1.10, -0.62, -1.42];
const upper = [1.10, 1.04, 1.00];
const grid = [12, 10, 14];
const cell = grid.map((count, axis) => (upper[axis] - lower[axis]) / count);
const voxelRatio = cell[0] * cell[1] * cell[2] / (4 * Math.PI / 3);
export const DUCK_PROXY_VOLUME_POINTS: number[][] = [];
for (let z = 0; z < grid[2]; z++) for (let y = 0; y < grid[1]; y++) for (let x = 0; x < grid[0]; x++) {
  const point = [x, y, z].map((index, axis) => lower[axis] + (index + 0.5) * cell[axis]);
  if (insideDuckProxy(point)) DUCK_PROXY_VOLUME_POINTS.push(point);
}
export const DUCK_PROXY_VOLUME_RATIO = DUCK_PROXY_VOLUME_POINTS.length * voxelRatio;

/** Volume immergé rapporté à 4/3 π r³, comme la masse historique `ratio`.
 * Le lissage est borné à la taille d'une cellule d'intégration. */
export function duckProxySubmergedRatio(waterOffset: number, localUp: readonly number[] = [0, 1, 0]): number {
  const width = 0.5 * cell.reduce((sum, size, axis) => sum + size * Math.abs(localUp[axis]), 0);
  return DUCK_PROXY_VOLUME_POINTS.reduce((sum, point) => {
    const y = point.reduce((dot, value, axis) => dot + value * localUp[axis], 0);
    const t = Math.max(0, Math.min(1, (waterOffset - y + width) / (2 * width)));
    return sum + t * t * (3 - 2 * t) * voxelRatio;
  }, 0);
}

const f = (value: number) => value.toFixed(7);
const v = (values: readonly number[]) => `vec3f(${values.map(f).join(', ')})`;
export const DUCK_PROXY_GEOMETRY_WGSL = /* wgsl */`
const DUCK_PROXY_C = array<vec3f, 6>(${DUCK_PROXY_ELLIPSOIDS.map(e => v(e.center)).join(',')});
const DUCK_PROXY_R = array<vec3f, 6>(${DUCK_PROXY_ELLIPSOIDS.map(e => v(e.radii)).join(',')});
fn duckProxyExtent(localDirection: vec3f, radius: f32) -> f32 {
  var extent = -1e6;
  for (var e = 0u; e < 6u; e++) {
    extent = max(extent, dot(DUCK_PROXY_C[e], localDirection) + length(DUCK_PROXY_R[e] * localDirection));
  }
  return extent * radius;
}
struct DuckProxyContact { position: vec3f, normal: vec3f, touched: bool }
fn duckProxyProject(point: vec3f, radius: f32, margin: f32) -> DuckProxyContact {
  var out = DuckProxyContact(point, vec3f(0.0, 1.0, 0.0), false);
  for (var sweep = 0u; sweep < 4u; sweep++) {
    var changed = false;
    for (var e = 0u; e < 6u; e++) {
      let center = DUCK_PROXY_C[e] * radius;
      let axes = DUCK_PROXY_R[e] * radius + vec3f(margin);
      let delta = out.position - center;
      let distance = length(delta / axes);
      if (distance < 1.0) {
        let projected = select(vec3f(0.0, axes.y, 0.0), delta / max(distance, 1e-6), distance > 1e-6);
        out.position = center + projected;
        out.normal = normalize(projected / (axes * axes));
        out.touched = true;
        changed = true;
      }
    }
    if (!changed) { break; }
  }
  return out;
}
`;

export const DUCK_PROXY_VOLUME_WGSL = /* wgsl */`
const DUCK_VOLUME_POINTS = array<vec3f, ${DUCK_PROXY_VOLUME_POINTS.length}>(
  ${DUCK_PROXY_VOLUME_POINTS.map(point => v(point)).join(',\n  ')}
);
fn duckProxyDisplacement(waterOffset: f32, localUp: vec3f) -> f32 {
  let width = dot(abs(localUp), ${v(cell)}) * 0.5;
  var volume = 0.0;
  for (var i = 0u; i < ${DUCK_PROXY_VOLUME_POINTS.length}u; i++) {
    volume += smoothstep(-width, width, waterOffset - dot(DUCK_VOLUME_POINTS[i], localUp));
  }
  return volume * ${f(voxelRatio)};
}
`;
