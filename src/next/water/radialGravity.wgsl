struct Params {
  worldMin: vec4f,
  worldMax: vec4f,
  tankMin: vec4f,
  tankMax: vec4f,
  scalars: vec4f, // dt s, m/world-unit, particle mass kg, reference density kg/m3
  counts: vec4u, // particles, bodies, fields, ledger slot
}
struct Field {
  centerRange: vec4f, // center and range in legacy world units
  dynamics: vec4f, // softening, maximum acceleration, sign, unused
  flags: vec4f, // fluid, bodies, outside tank, enabled
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> positions: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velocities: array<vec4f>;
@group(0) @binding(3) var<storage, read> alive: array<u32>;
@group(0) @binding(4) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(5) var<storage, read> controls: array<vec4f>;
@group(0) @binding(6) var<storage, read> fields: array<Field>;
@group(0) @binding(7) var<storage, read_write> ledger: array<atomic<i32>>;
const LEDGER_GROUPS = 188u; // ceil(12000 / 64); one fixed-point accumulator per workgroup

fn within(position: vec3f, minimum: vec3f, maximum: vec3f) -> bool {
  return all(position >= minimum) && all(position <= maximum);
}
fn fieldAcceleration(field: Field, position: vec3f, isBody: bool) -> vec3f {
  if (field.flags.w < 0.5 || select(field.flags.x, field.flags.y, isBody) < 0.5
    || !within(position, P.worldMin.xyz, P.worldMax.xyz)) { return vec3f(0.0); }
  let tankOnly = field.flags.z < 0.5;
  if (tankOnly && !within(position, P.tankMin.xyz, P.tankMax.xyz)) { return vec3f(0.0); }
  let delta = position - field.centerRange.xyz;
  let radius = length(delta);
  if (radius <= 0.0 || radius >= field.centerRange.w) { return vec3f(0.0); }
  let fade = select(1.0, clamp(min(min(min(position.x - P.tankMin.x,
    P.tankMax.x - position.x), min(position.y - P.tankMin.y,
    P.tankMax.y - position.y)), min(position.z - P.tankMin.z,
    P.tankMax.z - position.z)) / field.dynamics.x, 0.0, 1.0), tankOnly);
  let reach = 1.0 - radius / field.centerRange.w;
  return delta * (field.dynamics.z * field.dynamics.y * fade * reach * reach
    / max(radius, field.dynamics.x));
}
fn acceleration(position: vec3f, isBody: bool) -> vec3f {
  var total = vec3f(0.0);
  for (var fieldIndex = 0u; fieldIndex < P.counts.z; fieldIndex++) {
    total += fieldAcceleration(fields[fieldIndex], position, isBody);
  }
  return total;
}
fn recordExternal(group: u32, massKg: f32, oldVelocity: vec3f, deltaVelocity: vec3f) {
  let scale = P.scalars.y;
  let impulse = massKg * deltaVelocity * scale;
  let work = massKg * dot(oldVelocity + 0.5 * deltaVelocity, deltaVelocity) * scale * scale;
  let base = (P.counts.w * LEDGER_GROUPS + group) * 4u;
  atomicAdd(&ledger[base], i32(round(impulse.x * 1000000.0)));
  atomicAdd(&ledger[base + 1u], i32(round(impulse.y * 1000000.0)));
  atomicAdd(&ledger[base + 2u], i32(round(impulse.z * 1000000.0)));
  atomicAdd(&ledger[base + 3u], i32(round(work * 10000.0)));
}
@compute @workgroup_size(64)
fn apply(@builtin(global_invocation_id) gid: vec3u, @builtin(workgroup_id) workgroup: vec3u) {
  let i = gid.x;
  if (i < P.counts.x && alive[i] != 0u) {
    let old = velocities[i];
    let dv = acceleration(positions[i].xyz, false) * P.scalars.x;
    velocities[i] = vec4f(old.xyz + dv, old.w);
    recordExternal(workgroup.x, P.scalars.z, old.xyz, dv);
  }
  if (i < P.counts.y && controls[i].w <= 0.5) {
    let pose = bodies[i * 4u];
    let old = bodies[i * 4u + 1u];
    let dv = acceleration(pose.xyz, true) * P.scalars.x;
    bodies[i * 4u + 1u] = vec4f(old.xyz + dv, old.w);
    let radiusMetres = abs(pose.w) * P.scalars.y;
    let massKg = max(old.w, 0.08) * P.scalars.w
      * 4.1887902047863905 * radiusMetres * radiusMetres * radiusMetres;
    recordExternal(workgroup.x, massKg, old.xyz, dv);
  }
}
