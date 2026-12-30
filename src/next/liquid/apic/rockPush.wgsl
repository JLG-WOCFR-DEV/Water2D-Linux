// Le canal d'essai: how hard the water pushes on the rock. Each wet cell beside it presses on the shut part of its faces:
// between its two faces across an axis the push along that axis is p (w_low - w_high), with the open fractions the solver
// itself uses (fixedCuts). Summed over the cells around the rock, that is the force the solve exerts on it; nothing here
// acts on the water. The mean over a quantum's substeps goes into a ring the page reads now and then.
struct Region {
  lo: vec4u,   // first cell; w = cells along x in the grid
  size: vec4u, // cells; w = cells along y in the grid
}
const SLOTS = 512u; // more than four seconds at 120 quanta per second
const LANES = 64u;
struct Push {
  written: u32,  // quanta since the last clear
  substeps: u32, // of the quantum under way
  sum: vec2f,
  ring: array<vec2f, SLOTS>, // solver units: times rho dx^4, newtons
}
@group(0) @binding(0) var<uniform> R: Region;
@group(0) @binding(1) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(2) var<storage, read_write> cellType: array<u32>; // 1 = water
@group(0) @binding(3) var cuts: texture_3d<f32>;
@group(0) @binding(4) var<storage, read_write> push: Push;
var<workgroup> lanes: array<vec2f, LANES>;

fn pushOf(lane: u32) -> vec2f {
  var sum = vec2f(0.0);
  let count = R.size.x * R.size.y * R.size.z;
  for (var i = lane; i < count; i += LANES) {
    let c = R.lo.xyz + vec3u(i % R.size.x, (i / R.size.x) % R.size.y, i / (R.size.x * R.size.y));
    let at = c.x + R.lo.w * (c.y + R.size.w * c.z);
    if (cellType[at] != 1u) { continue; }
    let low = textureLoad(cuts, c, 0).xy;
    let high = vec2f(textureLoad(cuts, c + vec3u(1u, 0u, 0u), 0).x, textureLoad(cuts, c + vec3u(0u, 1u, 0u), 0).y);
    sum += pressure[at] * (low - high);
  }
  return sum;
}
fn total() -> vec2f {
  var sum = vec2f(0.0);
  for (var i = 0u; i < LANES; i++) { sum += lanes[i]; }
  return sum;
}
@compute @workgroup_size(64)
fn add(@builtin(local_invocation_index) lane: u32) {
  lanes[lane] = pushOf(lane);
  workgroupBarrier();
  if (lane != 0u) { return; }
  push.sum += total();
  push.substeps++;
}
// The quantum's last substep: its mean takes a place in the ring.
@compute @workgroup_size(64)
fn close(@builtin(local_invocation_index) lane: u32) {
  lanes[lane] = pushOf(lane);
  workgroupBarrier();
  if (lane != 0u) { return; }
  push.ring[push.written % SLOTS] = (push.sum + total()) / f32(push.substeps + 1u);
  push.written++;
  push.sum = vec2f(0.0);
  push.substeps = 0u;
}
