// RF-24 bounded one-body Jacobi spike: after updateGrid, before G2P.
// Each node acts against the same incoming body state. Contact writes only a
// candidate grid; publication and body resolution require a zero status bit.
struct Params {
  dims: vec4u, // width, height, selected grid channel, max contacts
  geometry: vec4f, // origin x/y, dx, radius
  body: vec4f, // center x/y, velocity x/y
  motion: vec4f, // angular velocity, mass, inertia, contact band
  controls: vec4f, // grid mass scale, impulse scale, tangential drag, max impulse
}
@group(0) @binding(0) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(1) var<storage, read_write> gridVelocity: array<vec2f>;
@group(0) @binding(2) var<uniform> P: Params;
@group(0) @binding(3) var<storage, read_write> ledger: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read_write> bodyNext: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> candidateVelocity: array<vec2f>;

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x < 5u) { atomicStore(&ledger[gid.x], 0); }
}

@compute @workgroup_size(64)
fn prepare(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= P.dims.x * P.dims.y * 2u) { return; }
  candidateVelocity[gid.x] = gridVelocity[gid.x];
}

@compute @workgroup_size(64)
fn contact(@builtin(global_invocation_id) gid: vec3u) {
  let slots = P.dims.x * P.dims.y * 2u;
  if (gid.x >= slots || gid.x % 2u != P.dims.z) { return; }
  let mass = f32(atomicLoad(&grid[gid.x * 3u])) / P.controls.x;
  if (mass <= 0.0) { return; }
  let index = gid.x / 2u;
  let coordinate = vec2f(f32(index % P.dims.x), f32(index / P.dims.x));
  let nodePosition = P.geometry.xy + coordinate * P.geometry.z;
  let offset = nodePosition - P.body.xy;
  let distance = length(offset);
  if (distance <= 0.0 || abs(distance - P.geometry.w) > P.motion.w) { return; }
  let normal = offset / distance;
  let tangent = vec2f(-normal.y, normal.x);
  let velocity = gridVelocity[gid.x];
  let bodyAtNode = P.body.zw + P.motion.x * vec2f(-offset.y, offset.x);
  let relative = velocity - bodyAtNode;
  let inverseMass = 1.0 / mass + 1.0 / P.motion.y;
  let normalLever = offset.x * normal.y - offset.y * normal.x;
  let normalDenominator = inverseMass + normalLever * normalLever / P.motion.z;
  let normalImpulse = min(dot(relative, normal), 0.0) / normalDenominator;
  let tangentLever = offset.x * tangent.y - offset.y * tangent.x;
  let tangentDenominator = inverseMass + tangentLever * tangentLever / P.motion.z;
  let tangentImpulse = P.controls.z * dot(relative, tangent) / tangentDenominator;
  let impulse = normalImpulse * normal + tangentImpulse * tangent;
  let angularImpulse = offset.x * impulse.y - offset.y * impulse.x;
  if (!(all(abs(impulse) <= vec2f(P.controls.w)))
    || !(abs(angularImpulse) <= P.controls.w)) {
    atomicOr(&ledger[4], 2);
    return;
  }
  let scale = P.controls.y;
  let discrete = vec2i(round(impulse * scale));
  if (all(discrete == vec2i(0))) { return; }
  let applied = vec2f(discrete) / scale;
  let appliedAngular = offset.x * applied.y - offset.y * applied.x;
  let previous = atomicAdd(&ledger[3], 1);
  if (previous >= i32(P.dims.w)) {
    atomicOr(&ledger[4], 1);
    return;
  }
  atomicAdd(&ledger[0], discrete.x);
  atomicAdd(&ledger[1], discrete.y);
  atomicAdd(&ledger[2], i32(round(appliedAngular * scale)));
  candidateVelocity[gid.x] = velocity - applied / mass;
}

@compute @workgroup_size(64)
fn publish(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= P.dims.x * P.dims.y * 2u || atomicLoad(&ledger[4]) != 0) { return; }
  gridVelocity[gid.x] = candidateVelocity[gid.x];
}

@compute @workgroup_size(64)
fn resolve(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x != 0u) { return; }
  if (atomicLoad(&ledger[4]) != 0) {
    bodyNext[0] = vec4f(P.body.zw, P.motion.x, 0.0);
    return;
  }
  let impulse = vec2f(f32(atomicLoad(&ledger[0])),
    f32(atomicLoad(&ledger[1]))) / P.controls.y;
  let angularImpulse = f32(atomicLoad(&ledger[2])) / P.controls.y;
  bodyNext[0] = vec4f(P.body.zw + impulse / P.motion.y,
    P.motion.x + angularImpulse / P.motion.z,
    f32(atomicLoad(&ledger[3])));
}
