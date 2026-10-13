// RF-21 bounded operator: apply a cell pressure to the actual channel-0
// MLS-MPM grid. A separate pass publishes the candidate only after the
// solve and operator status pass. Not yet a product solver or backend contract.
struct Params {
  dimensions: vec4u,
  scalars: vec4f,
  other: vec4f,
  forces: vec4f,
  limits: vec4f,
  wallBounds: vec4f,
}
@group(0) @binding(0) var<storage, read_write> gridVelocity: array<vec2f>;
@group(0) @binding(1) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(2) var<storage, read> pressure: array<f32>;
@group(0) @binding(3) var<uniform> params: Params;
@group(0) @binding(4) var<storage, read_write> reactions: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> candidateVelocity: array<vec2f>;
@group(0) @binding(7) var<storage, read> solverState: array<f32>;

fn cellPressure(x: i32, y: i32) -> f32 {
  let cw = i32(params.dimensions.x) - 1;
  let ch = i32(params.dimensions.y) - 1;
  if (x < 0 || y < 0 || x >= cw || y >= ch) { return 0.0; }
  return pressure[u32(y * cw + x)];
}

@compute @workgroup_size(64)
fn applyPressure(@builtin(global_invocation_id) id: vec3u) {
  let width = params.dimensions.x;
  let height = params.dimensions.y;
  if (id.x >= width * height) { return; }
  let x = i32(id.x % width);
  let y = i32(id.x / width);
  let dx = params.scalars.x;
  let scale = 0.5 / dx;
  let lowerLeft = cellPressure(x - 1, y - 1);
  let lowerRight = cellPressure(x, y - 1);
  let upperLeft = cellPressure(x - 1, y);
  let upperRight = cellPressure(x, y);
  let impulse = vec2f(scale * (lowerLeft + upperLeft - lowerRight - upperRight),
    scale * (lowerLeft + lowerRight - upperLeft - upperRight));
  let nodeSlot = id.x * 2u;
  let mass = f32(atomicLoad(&grid[nodeSlot * 3u])) / params.scalars.w;
  let oldVelocity = gridVelocity[nodeSlot];
  var velocity = oldVelocity;
  var reaction = vec2f(0.0);
  var lockedX = false;
  var lockedY = false;
  if (params.limits.z > 0.5) {
    let position = params.other.yz + vec2f(f32(x), f32(y)) * dx;
    if (position.y <= params.wallBounds.w + dx) {
      lockedX = abs(position.x - params.wallBounds.x) <= dx ||
        abs(position.x - params.wallBounds.z) <= dx;
      lockedY = abs(position.y - params.wallBounds.y) <= dx ||
        (params.limits.w < 0.5 && abs(position.y - params.wallBounds.w) <= dx);
    }
  }
  if (lockedX) {
    reaction.x = -mass * oldVelocity.x - impulse.x;
    velocity.x = 0.0;
  } else if (mass > 1e-12) {
    velocity.x += impulse.x / mass;
  } else if (abs(impulse.x) > 1e-5) {
    atomicOr(&status, 64u);
  }
  if (lockedY) {
    reaction.y = -mass * oldVelocity.y - impulse.y;
    velocity.y = 0.0;
  } else if (mass > 1e-12) {
    velocity.y += impulse.y / mass;
  } else if (abs(impulse.y) > 1e-5) {
    atomicOr(&status, 64u);
  }
  candidateVelocity[nodeSlot] = velocity;
  candidateVelocity[nodeSlot + 1u] = gridVelocity[nodeSlot + 1u];
  reactions[id.x] = reaction;
}

@compute @workgroup_size(64)
fn publishPressure(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.x * params.dimensions.y) { return; }
  // The preceding dispatch is a global synchronization point. Every lane
  // observes the same status and either all nodes publish or none do.
  if (atomicLoad(&status) != 0u || solverState[6] != 1.0 || solverState[7] != 0.0) {
    return;
  }
  gridVelocity[id.x * 2u] = candidateVelocity[id.x * 2u];
}
