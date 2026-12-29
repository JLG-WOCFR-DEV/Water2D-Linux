// What the solver knows of the objects and of the water's levels, at the instant the picture shows: `behind` seconds before
// its last state (liquid/shownTime.ts). Drawing only; the layouts are the solver's (apic3d.wgsl).
struct Body { posRadius: vec4f, velocity: vec4f, props: vec4f, grabTarget: vec4f, colour: vec4f }
struct Pose { orientation: vec4f, angular: vec4f, rest: array<vec4f, 6> }
@group(0) @binding(0) var<uniform> behind: vec4f; // s, then the share of a quantum it is
@group(0) @binding(1) var<storage, read> bodies: array<Body, 8>;
@group(0) @binding(2) var<storage, read> poses: array<Pose, 8>;
@group(0) @binding(3) var<storage, read_write> shownBodies: array<Body, 8>;
@group(0) @binding(4) var<storage, read_write> shownPoses: array<Pose, 8>;
// The objects, moved back along their velocity and turned back about their spin.
@compute @workgroup_size(8)
fn objects(@builtin(local_invocation_index) i: u32) {
  var body = bodies[i];
  var pose = poses[i];
  body.posRadius = vec4f(body.posRadius.xyz - body.velocity.xyz * behind.x, body.posRadius.w);
  let spin = length(pose.angular.xyz);
  let q = pose.orientation;
  if (spin > 1e-4 && dot(q, q) > 0.5) {
    let half = -0.5 * spin * behind.x;
    let t = vec4f(pose.angular.xyz / spin * sin(half), cos(half));
    pose.orientation = normalize(vec4f(t.w * q.xyz + q.w * t.xyz + cross(t.xyz, q.xyz), t.w * q.w - dot(t.xyz, q.xyz)));
  }
  shownBodies[i] = body;
  shownPoses[i] = pose;
}
@group(0) @binding(5) var<storage, read> last: array<f32>;
@group(0) @binding(6) var<storage, read> before: array<f32>;
@group(0) @binding(7) var<storage, read_write> shownLevels: array<f32>;
// The height of each column of water, between the last two states; -1 where it is dry.
@compute @workgroup_size(64)
fn levels(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&shownLevels)) { return; }
  let now = last[id.x];
  let then = before[id.x];
  shownLevels[id.x] = select(mix(now, then, behind.y), now, now < 0.0 || then < 0.0);
}
