import { createBodyBuoyancyProfile } from './buoyancyVolumetric3d';
import { WATER_LEVEL_GRID_3D, WATER_LEVEL_SCALE_3D } from './waterLevel3d';

export const SURFBOARD_TYPE = 2;
export const SURFBOARD_SCALE = 24;
export const SURFBOARD_HALF_EXTENTS = [0.55, 0.12, 1.6] as const;

const PROFILE_SCALE = 10;
export const surfboardProfile = createBodyBuoyancyProfile('surfboard', PROFILE_SCALE, 0.34);
const ballProfile = createBodyBuoyancyProfile('ball', PROFILE_SCALE);

function inertiaPerMassAndScale(profile: typeof ballProfile): number[] {
  const mass = profile.volume * profile.densityRatio;
  return profile.inertiaDiag.map(moment => moment / (mass * PROFILE_SCALE ** 2));
}

export function surfboardExtent(direction: readonly number[], scale: number): number {
  return scale * Math.hypot(...SURFBOARD_HALF_EXTENTS.map((extent, i) => extent * direction[i]));
}

const f32 = (v: number) => v.toFixed(9);
const vec3 = (v: readonly number[]) => `vec3f(${v.map(f32).join(', ')})`;
const halfExtents = vec3(SURFBOARD_HALF_EXTENTS);

export const SURFBOARD_GEOMETRY_WGSL = /* wgsl */ `
const SURFBOARD_EXTENTS = ${halfExtents};

fn surfboardSd(point: vec3f, scale: f32) -> f32 {
  let extents = SURFBOARD_EXTENTS * scale;
  let k0 = length(point / extents);
  let k1 = length(point / (extents * extents));
  return select(-extents.y, k0 * (k0 - 1.0) / max(k1, 1e-8), k1 > 1e-8);
}

fn surfboardNormal(point: vec3f) -> vec3f {
  let grad = point / (SURFBOARD_EXTENTS * SURFBOARD_EXTENTS);
  if (dot(grad, grad) < 1e-10) { return vec3f(0.0, 1.0, 0.0); }
  return normalize(grad);
}
`;

const n = WATER_LEVEL_GRID_3D;
const columnScale = WATER_LEVEL_SCALE_3D;
export const BODY_SURFACE_COLUMNS_WGSL = /* wgsl */ `
fn bodyColumnUv(xz: vec2f) -> vec2f {
  return clamp((xz - vec2f(P.minX, P.minZ)) /
    max(vec2f(P.maxX - P.minX, P.maxZ - P.minZ), vec2f(1.0)), vec2f(0.0), vec2f(0.99999));
}
`;

export const BODY_WATER_HEIGHT_WGSL = BODY_SURFACE_COLUMNS_WGSL + /* wgsl */ `
fn bodyWaterHeight(xz: vec2f) -> f32 {
  let grid = clamp(bodyColumnUv(xz) * ${n}.0 - 0.5, vec2f(0.0), vec2f(${n - 1}.0));
  let origin = vec2u(floor(grid));
  let fraction = fract(grid);
  var weight = 0.0;
  var height = 0.0;
  // Empty columns can be carved out by the body. Interpolate the occupied
  // neighbours, with no buoyancy when the footprint has no water sample.
  for (var i = 0u; i < 4u; i++) {
    let offset = vec2u(i & 1u, i >> 1u);
    let cell = min(origin + offset, vec2u(${n - 1}u));
    let packed = bodyColumns[cell.y * ${n}u + cell.x];
    if (packed == 0u) { continue; }
    let axisWeight = mix(1.0 - fraction, fraction, vec2f(offset));
    let w = axisWeight.x * axisWeight.y;
    var waterY = P.minY + f32(packed - 1u) / ${columnScale}.0 + S * 0.5;
    // The basin median limits the influence of isolated high spray/jet samples.
    if (P.surfaceValid > 0.5) { waterY = min(waterY, P.surfaceY + S); }
    height += w * min(waterY, P.maxY);
    weight += w;
  }
  if (weight <= 1e-6) { return -1e6; }
  return height / weight;
}

// A plane through paired samples outside the hull spans the cavity it carves.
fn bodyRimPlane(center: vec2f, along: vec2f, span: vec2f) -> vec3f {
  let across = vec2f(along.y, -along.x);
  let left = bodyWaterHeight(center - across * span.x);
  let right = bodyWaterHeight(center + across * span.x);
  let back = bodyWaterHeight(center - along * span.y);
  let front = bodyWaterHeight(center + along * span.y);
  if (min(min(left, right), min(back, front)) < -1e5) { return vec3f(0.0, 0.0, -1e6); }
  let slope = across * ((right - left) / (2.0 * span.x)) + along * ((front - back) / (2.0 * span.y));
  return vec3f(slope, (left + right + back + front) * 0.25);
}
`;

export const VOLUMETRIC_BUOYANCY_WGSL = BODY_WATER_HEIGHT_WGSL + /* wgsl */ `
@group(0) @binding(4) var<storage, read> bodyColumns: array<u32>;

const boardVoxels = array<vec4f, ${surfboardProfile.voxels.length}>(
  ${surfboardProfile.voxels.map(voxel => `vec4f(${[
    ...voxel.localPos.map(v => v / PROFILE_SCALE), voxel.radius / PROFILE_SCALE,
  ].map(f32).join(', ')})`).join(',\n  ')}
);
const boardWeights = array<f32, ${surfboardProfile.voxels.length}>(
  ${surfboardProfile.voxels.map(voxel => f32(voxel.volume / surfboardProfile.volume)).join(', ')}
);

struct BodyHydrodynamics { linear: vec3f, angular: vec3f, sub: f32 }

// GPU equivalent of the profile wrench, divided by mass / principal inertia.
fn bodyHydrodynamics(center: vec3f, q: vec4f, velocity: vec3f, omega: vec3f, flow: vec3f,
                     r: f32, ratio: f32, board: bool) -> BodyHydrodynamics {
  let count = select(1u, ${surfboardProfile.voxels.length}u, board);
  let g = P.grav * BODY_G;
  let dampingRatio = select(${f32(ballProfile.waterlineDamping)}, ${f32(surfboardProfile.waterlineDamping)}, board);
  let linearDrag = select(${f32(ballProfile.linearDrag)}, ${f32(surfboardProfile.linearDrag)}, board);
  let quadraticDrag = select(${f32(ballProfile.quadraticDrag)}, ${f32(surfboardProfile.quadraticDrag)}, board);
  let angularDrag = select(${f32(ballProfile.angularDrag)}, ${f32(surfboardProfile.angularDrag)}, board);
  let inertia = select(${vec3(inertiaPerMassAndScale(ballProfile))},
    ${vec3(inertiaPerMassAndScale(surfboardProfile))}, board) * r * r;
  var acceleration = vec3f(0.0);
  var torquePerMass = vec3f(0.0);
  var sub = 0.0;
  // Estimate the undisturbed surface just outside the hull. Sampling under
  // its centre alone follows the cavity carved by the moving collider.
  let forward = qRotate(q, vec3f(0, 0, 1)).xz;
  var along = vec2f(0, 1);
  if (board && length(forward) > 1e-3) { along = normalize(forward); }
  let span = r * select(vec2f(1.0), SURFBOARD_EXTENTS.xz, board) + select(BODY_CONTACT_MARGIN, S, board);
  let plane = bodyRimPlane(center.xz, along, span);
  let inverseQ = vec4f(-q.xyz, q.w);
  for (var i = 0u; i < count; i++) {
    let voxel = select(vec4f(0.0, 0.0, 0.0, 1.0), boardVoxels[i], board);
    let weight = select(1.0, boardWeights[i], board);
    let arm = qRotate(q, voxel.xyz * r);
    let p = center + arm;
    let radius = voxel.w * r;
    var waterY = plane.z + dot(plane.xy, arm.xz);
    if (plane.z < -1e5) { waterY = bodyWaterHeight(p.xz); }
    let u = clamp((waterY - p.y + radius) / radius, 0.0, 2.0);
    let fraction = weight * u * u * (3.0 - u) * 0.25;
    if (fraction <= 0.0) { continue; }
    sub += fraction;
    let capOffset = radius * (-1.0 + u * (8.0 - 3.0 * u) / (4.0 * (3.0 - u)));
    let lever = arm + vec3f(0.0, capOffset, 0.0);
    let relativeVelocity = velocity + cross(omega, lever) - flow;
    let drag = relativeVelocity * ((linearDrag + quadraticDrag * length(relativeVelocity) * 0.015) * fraction);
    let stiffness = g * 0.75 * u * (2.0-u) / (ratio * radius);
    let criticalRate = 2.0 * dampingRatio * sqrt(max(0.0, stiffness));
    // The shell flow includes the body's own wake. Reference the wave plane
    // for heave damping; keep relative-flow drag for advection and towing.
    let momentArm = qRotate(inverseQ, cross(lever, vec3f(0, 1, 0)));
    let inverseEffectiveMass = 1.0 + dot(momentArm, momentArm / inertia);
    let waterlineRate = min(criticalRate, 1.0 / max(P.dt * inverseEffectiveMass, 1e-6));
    let heave = (velocity + cross(omega, lever)).y;
    let forcePerMass = vec3f(0.0, g * fraction / ratio - weight * waterlineRate * heave, 0.0) - drag;
    acceleration += forcePerMass;
    torquePerMass += cross(lever, forcePerMass);
  }
  let angular = qRotate(q, qRotate(inverseQ, torquePerMass) / inertia) - omega * angularDrag * sub;
  return BodyHydrodynamics(acceleration, angular, sub);
}
`;
