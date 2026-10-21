// Read-only side pipeline. Integer tree counts + max: deterministic, no floating additions/atomics.
// Each variant only binds the buffers it uses. No pass is added to the APIC timestep.
struct Params { lo: vec4f, hi: vec4f, origin: vec4f, sizes: vec4u }
struct Particle { pos: vec4f, rest: array<vec4f, 3> }
struct Body { pos: vec4f, velocity: vec4f, rest: array<vec4f, 3> }
struct Partial { count: u32, height: f32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> codes: array<u32>;
@group(0) @binding(3) var<storage, read_write> partials: array<Partial>;
@group(0) @binding(4) var<storage, read_write> result: Partial;
@group(0) @binding(5) var<storage, read> overflow: array<u32>;
@group(0) @binding(6) var<storage, read> bodies: array<Body>;
override KIND: u32 = 0u; // 0 volume, 1 height, 2 spill
var<workgroup> counts: array<u32, 256>;
var<workgroup> heights: array<f32, 256>;
fn inside(p: vec3f) -> bool { return all(p >= P.lo.xyz) && all(p <= P.hi.xyz); }
@compute @workgroup_size(256)
fn gather(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var n = 0u; var h = -3.402823e38;
  if (id.x < P.sizes.x) {
    let code = codes[id.x]; let pos = particles[id.x].pos;
    if (code != 0u && pos.w >= 0.0 && (P.sizes.y == 0u || code == P.sizes.y)) {
      let point = P.origin.xyz + pos.xyz * P.origin.w;
      if (select(inside(point), !inside(point), KIND == 2u)) { n = 1u; h = point.y; }
    }
  }
  counts[lane] = n; heights[lane] = h; workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) { counts[lane] += counts[lane + stride]; heights[lane] = max(heights[lane], heights[lane + stride]); }
    workgroupBarrier();
  }
  if (lane == 0u) { partials[group.x] = Partial(counts[0], heights[0]); }
}
@compute @workgroup_size(1)
fn finish() {
  var n = 0u; var h = -3.402823e38;
  for (var i = 0u; i < P.sizes.z; i++) { n += partials[i].count; h = max(h, partials[i].height); }
  if (KIND == 2u && P.sizes.w == 1u) {
    for (var i = 0u; i < 4u; i++) { if (P.sizes.y == 0u || P.sizes.y == i + 1u) { n += overflow[i]; } }
  }
  result = Partial(n, h);
}
@compute @workgroup_size(1)
fn body() {
  // sizes.x is a validated slot, or 8 for a missing body (closed API: missing -> false).
  var n = 0u;
  if (P.sizes.x < 8u) {
    let b = bodies[P.sizes.x];
    if (b.velocity.w > 0.5 && inside(P.origin.xyz + b.pos.xyz * P.origin.w)) { n = 1u; }
  }
  result = Partial(n, 0.0);
}
