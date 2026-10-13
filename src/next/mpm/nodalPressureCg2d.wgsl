// RF-21 bounded GPU conjugate-gradient orchestration. Fixed host dispatch
// count, no synchronous readback in the solve, with a true residual check.
// Partial groups are reduced by 256 lanes with bounded striding; the host
// admits at most 4,096 partials. Correctness candidate, not a performance gate.
struct Config {
  dimensions: vec4u, // cell count, partial count, iteration limit, unused
  controls: vec4f, // recurrence tolerance, true-residual tolerance, unused
}
@group(0) @binding(0) var<storage, read> fluidMask: array<u32>;
@group(0) @binding(1) var<storage, read> rhs: array<f32>;
@group(0) @binding(2) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(3) var<storage, read_write> residual: array<f32>;
@group(0) @binding(4) var<storage, read_write> direction: array<f32>;
@group(0) @binding(5) var<storage, read_write> product: array<f32>;
@group(0) @binding(6) var<storage, read_write> partial: array<f32>;
@group(0) @binding(7) var<storage, read_write> scalars: array<f32>;
@group(0) @binding(8) var<uniform> config: Config;
var<workgroup> sums: array<f32, 256>;

// scalars: initial rr, current rr, d·Ad, new rr, alpha, beta,
// converged, failure (512 denominator; 1024 true residual), iterations,
// true rr.
fn blockSum(value: f32, lane: u32) -> f32 {
  sums[lane] = value;
  workgroupBarrier();
  var stride = 128u;
  loop {
    if (stride == 0u) { break; }
    if (lane < stride) { sums[lane] += sums[lane + stride]; }
    workgroupBarrier();
    stride = stride / 2u;
  }
  return sums[0];
}

fn reducedPartials(lane: u32) -> f32 {
  var value = 0.0;
  for (var index = lane; index < config.dimensions.y; index += 256u) {
    value += partial[index];
  }
  return blockSum(value, lane);
}

@compute @workgroup_size(256)
fn initialize(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) lane: u32,
  @builtin(workgroup_id) group: vec3u) {
  var value = 0.0;
  if (id.x < config.dimensions.x) {
    if (fluidMask[id.x] != 0u) { value = rhs[id.x]; }
    pressure[id.x] = 0.0;
    residual[id.x] = value;
    direction[id.x] = value;
    product[id.x] = 0.0;
  }
  let sum = blockSum(value * value, lane);
  if (lane == 0u) { partial[group.x] = sum; }
  if (id.x == 0u) {
    for (var i = 0u; i < 10u; i++) { scalars[i] = 0.0; }
  }
}

@compute @workgroup_size(256)
fn finishInitial(@builtin(local_invocation_index) lane: u32) {
  let sum = reducedPartials(lane);
  if (lane == 0u) {
    scalars[0] = sum;
    scalars[1] = sum;
    if (sum == 0.0) { scalars[6] = 1.0; }
    if (!(sum >= 0.0) || sum > 1e30) { scalars[7] = 512.0; }
  }
}

@compute @workgroup_size(256)
fn partialDq(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) lane: u32,
  @builtin(workgroup_id) group: vec3u) {
  var value = 0.0;
  if (id.x < config.dimensions.x && fluidMask[id.x] != 0u) {
    value = direction[id.x] * product[id.x];
  }
  let sum = blockSum(value, lane);
  if (lane == 0u) { partial[group.x] = sum; }
}

@compute @workgroup_size(256)
fn finishDqBegin(@builtin(local_invocation_index) lane: u32) {
  let sum = reducedPartials(lane);
  if (lane == 0u && scalars[6] == 0.0 && scalars[7] == 0.0) {
    scalars[2] = sum;
    if (!(sum > 0.0) || sum > 1e30) { scalars[7] = 512.0; return; }
    let alpha = scalars[1] / sum;
    if (!(abs(alpha) < 1e30)) { scalars[7] = 512.0; return; }
    scalars[4] = alpha;
  }
}

@compute @workgroup_size(256)
fn updatePrPartial(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) lane: u32,
  @builtin(workgroup_id) group: vec3u) {
  var value = 0.0;
  if (scalars[6] == 0.0 && scalars[7] == 0.0 &&
    id.x < config.dimensions.x && fluidMask[id.x] != 0u) {
    pressure[id.x] += scalars[4] * direction[id.x];
    let next = residual[id.x] - scalars[4] * product[id.x];
    residual[id.x] = next;
    value = next * next;
  }
  let sum = blockSum(value, lane);
  if (lane == 0u) { partial[group.x] = sum; }
}

@compute @workgroup_size(256)
fn finishNewRr(@builtin(local_invocation_index) lane: u32) {
  let sum = reducedPartials(lane);
  if (lane == 0u && scalars[6] == 0.0 && scalars[7] == 0.0) {
    scalars[3] = sum;
    if (!(sum >= 0.0) || sum > 1e30) { scalars[7] = 512.0; return; }
    let old = scalars[1];
    var beta = 0.0;
    if (old > 0.0) { beta = sum / old; }
    scalars[5] = beta;
    scalars[1] = sum;
    scalars[8] += 1.0;
    let tolerance = config.controls.x;
    if (sum <= scalars[0] * tolerance * tolerance) { scalars[6] = 1.0; }
  }
}

@compute @workgroup_size(256)
fn updateDirection(@builtin(global_invocation_id) id: vec3u) {
  if (scalars[6] != 0.0 || scalars[7] != 0.0 ||
    id.x >= config.dimensions.x || fluidMask[id.x] == 0u) { return; }
  direction[id.x] = residual[id.x] + scalars[5] * direction[id.x];
}

@compute @workgroup_size(256)
fn partialActual(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) lane: u32,
  @builtin(workgroup_id) group: vec3u) {
  var value = 0.0;
  if (id.x < config.dimensions.x && fluidMask[id.x] != 0u) {
    let difference = rhs[id.x] - product[id.x];
    value = difference * difference;
  }
  let sum = blockSum(value, lane);
  if (lane == 0u) { partial[group.x] = sum; }
}

@compute @workgroup_size(256)
fn finishActual(@builtin(local_invocation_index) lane: u32) {
  let sum = reducedPartials(lane);
  if (lane == 0u) {
    scalars[9] = sum;
    let tolerance = config.controls.y;
    if (scalars[7] == 0.0 && (scalars[6] == 0.0 || !(sum >= 0.0) ||
      sum > scalars[0] * tolerance * tolerance)) { scalars[7] = 1024.0; }
  }
}
