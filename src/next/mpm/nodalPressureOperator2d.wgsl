// Matrix-free A = D M^-1 D^T for the RF-21 nodal pressure candidate.
// Source is either CG direction or pressure; the same operator verifies
// the final true residual. Wall-normal components are constrained.
struct Params {
  dimensions: vec4u,
  scalars: vec4f,
  other: vec4f,
  forces: vec4f,
  limits: vec4f,
  wallBounds: vec4f,
}
@group(0) @binding(0) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(1) var<storage, read> fluidMask: array<u32>;
@group(0) @binding(2) var<storage, read> source: array<f32>;
@group(0) @binding(3) var<uniform> params: Params;
@group(0) @binding(4) var<storage, read_write> result: array<f32>;
@group(0) @binding(5) var<storage, read_write> status: atomic<u32>;

fn cellValue(x: i32, y: i32) -> f32 {
  let width = i32(params.dimensions.x) - 1;
  let height = i32(params.dimensions.y) - 1;
  if (x < 0 || y < 0 || x >= width || y >= height) { return 0.0; }
  let index = u32(y * width + x);
  if (fluidMask[index] == 0u) { return 0.0; }
  return source[index];
}

fn nodeCorrection(nodeIndex: u32) -> vec2f {
  let width = params.dimensions.x;
  let x = i32(nodeIndex % width);
  let y = i32(nodeIndex / width);
  let scale = 0.5 / params.scalars.x;
  let lowerLeft = cellValue(x - 1, y - 1);
  let lowerRight = cellValue(x, y - 1);
  let upperLeft = cellValue(x - 1, y);
  let upperRight = cellValue(x, y);
  let impulse = scale * vec2f(lowerLeft + upperLeft - lowerRight - upperRight,
    lowerLeft + lowerRight - upperLeft - upperRight);
  let mass = f32(atomicLoad(&grid[nodeIndex * 6u])) / params.scalars.w;
  var lockedX = false;
  var lockedY = false;
  if (params.limits.z > 0.5) {
    let position = params.other.yz + vec2f(f32(x), f32(y)) * params.scalars.x;
    if (position.y <= params.wallBounds.w + params.scalars.x) {
      lockedX = abs(position.x - params.wallBounds.x) <= params.scalars.x ||
        abs(position.x - params.wallBounds.z) <= params.scalars.x;
      lockedY = abs(position.y - params.wallBounds.y) <= params.scalars.x ||
        (params.limits.w < 0.5 &&
        abs(position.y - params.wallBounds.w) <= params.scalars.x);
    }
  }
  var correction = vec2f(0.0);
  if (!lockedX) {
    if (mass > 1e-12) { correction.x = impulse.x / mass; }
    else if (abs(impulse.x) > 1e-5) { atomicOr(&status, 64u); }
  }
  if (!lockedY) {
    if (mass > 1e-12) { correction.y = impulse.y / mass; }
    else if (abs(impulse.y) > 1e-5) { atomicOr(&status, 64u); }
  }
  return correction;
}

@compute @workgroup_size(64)
fn applyOperator(@builtin(global_invocation_id) id: vec3u) {
  let width = params.dimensions.x;
  let cellWidth = width - 1u;
  let cellHeight = params.dimensions.y - 1u;
  if (id.x >= cellWidth * cellHeight) { return; }
  if (fluidMask[id.x] == 0u) { result[id.x] = 0.0; return; }
  let x = id.x % cellWidth;
  let y = id.x / cellWidth;
  let lowerLeft = y * width + x;
  let ll = nodeCorrection(lowerLeft);
  let lr = nodeCorrection(lowerLeft + 1u);
  let ul = nodeCorrection(lowerLeft + width);
  let ur = nodeCorrection(lowerLeft + width + 1u);
  result[id.x] = 0.5 / params.scalars.x *
    (lr.x + ur.x - ll.x - ul.x + ul.y + ur.y - ll.y - lr.y);
}
