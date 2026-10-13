// RF-21 prototype: GPU-built fixed-capacity cell lists. Every particle visits
// the 4x4 cells that can receive its 2*dx field support or bilinear mass.
// Lists are sorted by particle ID before accumulation, matching the bounded
// reference's arithmetic order. Overflow refuses the entire step (status 512).
struct Particle {
  posVel: vec4f,
  properties: vec4f,
  affine: vec4f,
}
struct Params {
  dimensions: vec4u,
  scalars: vec4f,
  other: vec4f,
  forces: vec4f,
  limits: vec4f,
  wallBounds: vec4f,
}
const BIN_CAPACITY = 128u;
@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var<storage, read> gridVelocity: array<vec2f>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> fluidMask: array<u32>;
@group(0) @binding(4) var<storage, read_write> rhs: array<f32>;
@group(0) @binding(5) var<storage, read_write> cellMasses: array<f32>;
@group(0) @binding(6) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(7) var<storage, read_write> fieldValues: array<f32>;
// The first cellCount words are counters; the remainder stores fixed-capacity
// lists. One binding keeps this pipeline within the portable 8-buffer limit.
@group(0) @binding(8) var<storage, read_write> binData: array<atomic<u32>>;

fn clampedVelocity(nodeIndex: u32) -> vec2f {
  var velocity = gridVelocity[nodeIndex * 2u];
  if (params.limits.z < 0.5) { return velocity; }
  let width = params.dimensions.x;
  let coordinate = vec2f(f32(nodeIndex % width), f32(nodeIndex / width));
  let position = params.other.yz + coordinate * params.scalars.x;
  let dx = params.scalars.x;
  if (position.y > params.wallBounds.w + dx) { return velocity; }
  if (abs(position.x - params.wallBounds.x) <= dx ||
    abs(position.x - params.wallBounds.z) <= dx) { velocity.x = 0.0; }
  if (abs(position.y - params.wallBounds.y) <= dx ||
    (params.limits.w < 0.5 && abs(position.y - params.wallBounds.w) <= dx)) {
    velocity.y = 0.0;
  }
  return velocity;
}

@compute @workgroup_size(64)
fn clearBins(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < (params.dimensions.x - 1u) * (params.dimensions.y - 1u)) {
    atomicStore(&binData[id.x], 0u);
  }
}

@compute @workgroup_size(64)
fn scatterBins(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.z) { return; }
  let gridCoordinate = (particles[id.x].posVel.xy - params.other.yz) /
    params.scalars.x - vec2f(0.5);
  let base = vec2i(floor(gridCoordinate));
  let cellWidth = i32(params.dimensions.x - 1u);
  let cellHeight = i32(params.dimensions.y - 1u);
  for (var oy = -1; oy <= 2; oy++) {
    for (var ox = -1; ox <= 2; ox++) {
      let cell = base + vec2i(ox, oy);
      if (any(cell < vec2i(0)) || any(cell >= vec2i(cellWidth, cellHeight))) { continue; }
      let key = u32(cell.y) * u32(cellWidth) + u32(cell.x);
      let slot = atomicAdd(&binData[key], 1u);
      if (slot < BIN_CAPACITY) {
        let cellCount = u32(cellWidth * cellHeight);
        atomicStore(&binData[cellCount + key * BIN_CAPACITY + slot], id.x);
      } else {
        atomicOr(&status, 512u);
      }
    }
  }
}

@compute @workgroup_size(64)
fn prepareBinned(@builtin(global_invocation_id) id: vec3u) {
  let width = params.dimensions.x;
  let cellWidth = width - 1u;
  let cellHeight = params.dimensions.y - 1u;
  if (id.x >= cellWidth * cellHeight) { return; }
  let cellCount = cellWidth * cellHeight;
  let count = atomicLoad(&binData[id.x]);
  if (count > BIN_CAPACITY || params.dimensions.z == 0u) {
    atomicOr(&status, 512u);
    fluidMask[id.x] = 0u; rhs[id.x] = 0.0;
    cellMasses[id.x] = 0.0; fieldValues[id.x] = 0.0;
    return;
  }
  var ordered: array<u32, 128>;
  for (var slot = 0u; slot < count; slot++) {
    let particleIndex = atomicLoad(&binData[cellCount + id.x * BIN_CAPACITY + slot]);
    var cursor = slot;
    loop {
      if (cursor == 0u || ordered[cursor - 1u] <= particleIndex) { break; }
      ordered[cursor] = ordered[cursor - 1u];
      cursor--;
    }
    ordered[cursor] = particleIndex;
  }
  let cx = id.x % cellWidth;
  let cy = id.x / cellWidth;
  let dx = params.scalars.x;
  let point = params.other.yz + (vec2f(f32(cx), f32(cy)) + vec2f(0.5)) * dx;
  let support = 2.0 * dx;
  let supportSquared = support * support;
  var sum = 0.0;
  var centered = vec2f(0.0);
  var cellMass = 0.0;
  for (var slot = 0u; slot < count; slot++) {
    let particle = particles[ordered[slot]];
    let offset = point - particle.posVel.xy;
    let distanceSquared = dot(offset, offset);
    if (distanceSquared < supportSquared) {
      let weight = 1.0 - distanceSquared / supportSquared;
      let cubed = weight * weight * weight;
      sum += cubed;
      centered += cubed * offset;
    }
    let gridCoordinate = (particle.posVel.xy - params.other.yz) / dx - vec2f(0.5);
    let base = vec2i(floor(gridCoordinate));
    let difference = vec2i(i32(cx), i32(cy)) - base;
    if (all(difference >= vec2i(0)) && all(difference <= vec2i(1))) {
      let fraction = gridCoordinate - vec2f(base);
      let wx = select(1.0 - fraction.x, fraction.x, difference.x == 1);
      let wy = select(1.0 - fraction.y, fraction.y, difference.y == 1);
      cellMass += particle.properties.x * wx * wy;
    }
  }
  let first = particles[0];
  let radius = sqrt(first.properties.y / 3.141592653589793);
  var field = support;
  if (sum > 0.0) { field = length(centered / sum) - radius; }
  let fluid = field < 0.0;
  let restDensity = first.properties.x / first.properties.y;
  let ratio = cellMass / (restDensity * dx * dx);
  if (fluid && ratio < 1e-5) { atomicOr(&status, 128u); }
  fluidMask[id.x] = select(0u, 1u, fluid);
  cellMasses[id.x] = cellMass;
  fieldValues[id.x] = field;
  if (!fluid) { rhs[id.x] = 0.0; return; }
  let lowerLeft = cy * width + cx;
  let lowerRight = lowerLeft + 1u;
  let upperLeft = lowerLeft + width;
  let upperRight = upperLeft + 1u;
  let ll = clampedVelocity(lowerLeft);
  let lr = clampedVelocity(lowerRight);
  let ul = clampedVelocity(upperLeft);
  let ur = clampedVelocity(upperRight);
  let divergence = 0.5 / dx * (lr.x + ur.x - ll.x - ul.x
    + ul.y + ur.y - ll.y - lr.y);
  rhs[id.x] = -divergence;
}
