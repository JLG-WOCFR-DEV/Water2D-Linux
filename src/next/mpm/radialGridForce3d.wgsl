// RF-23 bounded SI prototype: one radial/global force update on a 3D MPM node grid.
// Channel 0 = basin/above open rim; channel 1 = exterior below rim.
struct Params {
  worldMin: vec4f,
  worldMax: vec4f,
  tankMin: vec4f,
  tankMax: vec4f,
  originDx: vec4f,
  dimensions: vec4u,
  timing: vec4f, // dt, global gravity xyz
  counts: vec4u, // node slots, radial fields, open top, impulse commands
}
struct Field {
  centerRange: vec4f,
  dynamics: vec4f, // softening, max acceleration, sign
  flags: vec4f, // fluid, body, affect outside tank, enabled
}
struct Impulse {
  centerRadius: vec4f,
  deltaVelocity: vec4f,
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> nodeMass: array<f32>;
@group(0) @binding(2) var<storage, read_write> nodeVelocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> fields: array<Field>;
@group(0) @binding(4) var<storage, read_write> ledger: array<vec4f>; // external impulse xyz, work J
@group(0) @binding(5) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> wallLedger: array<vec4f>; // wall impulse xyz
@group(0) @binding(7) var<storage, read> impulses: array<Impulse>;

fn within(position: vec3f, minimum: vec3f, maximum: vec3f) -> bool {
  return all(position >= minimum) && all(position <= maximum);
}
fn fieldAcceleration(field: Field, position: vec3f, exteriorChannel: bool) -> vec3f {
  if (field.flags.w < 0.5 || field.flags.x < 0.5
    || !within(position, P.worldMin.xyz, P.worldMax.xyz)) { return vec3f(0.0); }
  let tankOnly = field.flags.z < 0.5;
  if (tankOnly && (exteriorChannel || !within(position, P.tankMin.xyz, P.tankMax.xyz))) {
    return vec3f(0.0);
  }
  let delta = position - field.centerRange.xyz;
  let radius = length(delta);
  if (radius <= 0.0 || radius >= field.centerRange.w) { return vec3f(0.0); }
  let distance = min(min(min(position.x - P.tankMin.x, P.tankMax.x - position.x),
    min(position.y - P.tankMin.y, P.tankMax.y - position.y)),
    min(position.z - P.tankMin.z, P.tankMax.z - position.z));
  let fade = select(1.0, clamp(distance / field.dynamics.x, 0.0, 1.0), tankOnly);
  let reach = 1.0 - radius / field.centerRange.w;
  return delta * (field.dynamics.z * field.dynamics.y * fade * reach * reach
    / max(radius, field.dynamics.x));
}
@compute @workgroup_size(64)
fn apply(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= P.counts.x) { return; }
  let mass = nodeMass[slot];
  if (!(mass >= 0.0 && mass < 1000000.0)) {
    atomicOr(&status, 1u); ledger[slot] = vec4f(0.0); wallLedger[slot] = vec4f(0.0); return;
  }
  if (mass == 0.0) { ledger[slot] = vec4f(0.0); wallLedger[slot] = vec4f(0.0); return; }
  let old = nodeVelocity[slot].xyz;
  if (!all(abs(old) < vec3f(100000.0))) {
    atomicOr(&status, 2u); ledger[slot] = vec4f(0.0); wallLedger[slot] = vec4f(0.0); return;
  }
  let node = slot / 2u;
  let channel = slot % 2u;
  let nx = P.dimensions.x;
  let ny = P.dimensions.y;
  let coordinate = vec3f(f32(node % nx), f32((node / nx) % ny), f32(node / (nx * ny)));
  let position = P.originDx.xyz + coordinate * P.originDx.w;
  var radial = vec3f(0.0);
  for (var i = 0u; i < P.counts.y; i++) {
    radial += fieldAcceleration(fields[i], position, channel == 1u);
  }
  var commandDelta = vec3f(0.0);
  for (var i = 0u; i < P.counts.w; i++) {
    let command = impulses[i];
    let distance = length(position - command.centerRadius.xyz);
    if (distance < command.centerRadius.w) {
      let reach = 1.0 - distance / command.centerRadius.w;
      commandDelta += reach * reach * command.deltaVelocity.xyz;
    }
  }
  let deltaVelocity = P.timing.x * (P.timing.yzw + radial) + commandDelta;
  let unbounded = old + deltaVelocity;
  if (!all(abs(unbounded) < vec3f(100000.0))) {
    atomicOr(&status, 4u); ledger[slot] = vec4f(0.0); wallLedger[slot] = vec4f(0.0); return;
  }
  var next = unbounded;
  let inside = channel == 0u;
  let reach = P.originDx.w * 1.00001;
  let belowRim = select(position.y <= P.tankMax.y,
    position.y < P.tankMax.y, P.counts.z == 1u);
  if (position.y >= P.tankMin.y && belowRim) {
    if (abs(position.x - P.tankMin.x) <= reach
      && select((next.x > 0.0), (next.x < 0.0), inside)) { next.x = 0.0; }
    if (abs(position.x - P.tankMax.x) <= reach
      && select((next.x < 0.0), (next.x > 0.0), inside)) { next.x = 0.0; }
    if (abs(position.z - P.tankMin.z) <= reach
      && select((next.z > 0.0), (next.z < 0.0), inside)) { next.z = 0.0; }
    if (abs(position.z - P.tankMax.z) <= reach
      && select((next.z < 0.0), (next.z > 0.0), inside)) { next.z = 0.0; }
  }
  if (position.x >= P.tankMin.x && position.x <= P.tankMax.x
    && position.z >= P.tankMin.z && position.z <= P.tankMax.z) {
    if (abs(position.y - P.tankMin.y) <= reach
      && select((next.y > 0.0), (next.y < 0.0), inside)) { next.y = 0.0; }
    if (P.counts.z == 0u && abs(position.y - P.tankMax.y) <= reach
      && select((next.y < 0.0), (next.y > 0.0), inside)) { next.y = 0.0; }
  }
  nodeVelocity[slot] = vec4f(next, nodeVelocity[slot].w);
  let impulse = mass * (P.timing.x * radial + commandDelta);
  let work = dot(impulse, old + 0.5 * deltaVelocity);
  ledger[slot] = vec4f(impulse, work);
  wallLedger[slot] = vec4f(mass * (next - unbounded), 0.0);
}
