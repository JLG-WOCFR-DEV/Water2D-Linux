// Bounded RF-23 GPU experiment: mass-metric APIC divergence projection.
// Dense reference for <=8 particles, bounded Gram/CG prototype for <=64.
// Solve D M^-1 D^T lambda = D u after the box wall pass.
struct Particle {
  position: vec4f,
  velocity: vec4f,
  properties: vec4f,
  affine0: vec4f,
  affine1: vec4f,
  affine2: vec4f,
  deformation0: vec4f,
  deformation1: vec4f,
  deformation2: vec4f,
}
struct TransferParams {
  dimensions: vec4u,
  scalars: vec4f,
  other: vec4f,
  tankMin: vec4f,
  tankMax: vec4f,
  limits: vec4f,
  options: vec4u,
}
struct BoxParams {
  boxMin: vec4f,
  boxMax: vec4f,
  originDx: vec4f,
  dimensions: vec4u,
  counts: vec4u,
  worldMin: vec4f,
  worldMax: vec4f,
}
@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var<storage, read> nodeMass: array<f32>;
@group(0) @binding(2) var<storage, read_write> nodeVelocity: array<vec4f>;
@group(0) @binding(3) var<uniform> T: TransferParams;
@group(0) @binding(4) var<uniform> B: BoxParams;
@group(0) @binding(5) var<storage, read_write> multiplier: array<f32>;
@group(0) @binding(6) var<storage, read_write> wallLedger: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(8) var<storage, read_write> energySamples: array<vec4f>;
@group(0) @binding(9) var<storage, read_write> projectionProof: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> gramMatrix: array<f32>;
@group(0) @binding(11) var<storage, read_write> rhsBuffer: array<f32>;
@group(0) @binding(12) var<storage, read_write> activeMask: array<atomic<u32>>;
var<workgroup> cgX: array<f32, 256>;
var<workgroup> cgR: array<f32, 256>;
var<workgroup> cgZ: array<f32, 256>;
var<workgroup> cgDirection: array<f32, 256>;
var<workgroup> cgImage: array<f32, 256>;
var<workgroup> cgReduction: array<f32, 256>;

fn groupSum(lane: u32, value: f32) -> f32 {
  cgReduction[lane] = value;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) { cgReduction[lane] += cgReduction[lane + stride]; }
    workgroupBarrier();
  }
  let result = cgReduction[0];
  workgroupBarrier();
  return result;
}

@compute @workgroup_size(64)
fn measureBeforeWall(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= T.options.z) { return; }
  let mass = nodeMass[slot];
  let velocity = nodeVelocity[slot].xyz;
  energySamples[slot] = vec4f(0.5 * mass * dot(velocity, velocity), 0.0, 0.0, 0.0);
}
@compute @workgroup_size(64)
fn measureAfterWall(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= T.options.z) { return; }
  let mass = nodeMass[slot];
  let velocity = nodeVelocity[slot].xyz;
  energySamples[slot].y = 0.5 * mass * dot(velocity, velocity);
}

fn weight(fx: f32, offset: i32) -> f32 {
  if (offset == 0) { return 0.5 * (1.5 - fx) * (1.5 - fx); }
  if (offset == 1) { return 0.75 - (fx - 1.0) * (fx - 1.0); }
  return 0.5 * (fx - 0.5) * (fx - 0.5);
}
fn channelFor(position: vec3f) -> u32 {
  if (T.options.y == 1u && position.y > T.tankMax.y) { return 0u; }
  if (all(position >= T.tankMin.xyz) && all(position <= T.tankMax.xyz)) { return 0u; }
  return 1u;
}
fn slotFor(node: vec3i, channel: u32) -> u32 {
  return ((u32(node.z) * T.dimensions.y + u32(node.y)) * T.dimensions.x
    + u32(node.x)) * 2u + channel;
}
fn nodeFor(slot: u32) -> vec3i {
  let index = slot / 2u;
  return vec3i(i32(index % T.dimensions.x),
    i32((index / T.dimensions.x) % T.dimensions.y),
    i32(index / (T.dimensions.x * T.dimensions.y)));
}
fn coefficient(particle: Particle, node: vec3i, channel: u32) -> vec3f {
  if (particle.properties.w < 0.5 || channelFor(particle.position.xyz) != channel) {
    return vec3f(0.0);
  }
  let dx = T.scalars.x;
  let relative = (particle.position.xyz - T.other.yzw) / dx;
  let base = vec3i(floor(relative - vec3f(0.5)));
  let offset = node - base;
  if (any(offset < vec3i(0)) || any(offset > vec3i(2))) { return vec3f(0.0); }
  let fx = relative - vec3f(base);
  let w = weight(fx.x, offset.x) * weight(fx.y, offset.y) * weight(fx.z, offset.z);
  return 4.0 * w / dx * (vec3f(node) - relative);
}
fn locked(position: vec3f, velocity: vec3f, axis: u32) -> bool {
  if (abs(velocity[axis]) > 1e-7) { return false; }
  let reach = B.originDx.w * 1.00001;
  if (abs(position[axis] - B.worldMin[axis]) <= reach
    || abs(position[axis] - B.worldMax[axis]) <= reach) { return true; }
  let otherA = (axis + 1u) % 3u;
  let otherB = (axis + 2u) % 3u;
  if (position[otherA] < B.boxMin[otherA] || position[otherA] > B.boxMax[otherA]
    || position[otherB] < B.boxMin[otherB] || position[otherB] > B.boxMax[otherB]) {
    return false;
  }
  return abs(position[axis] - B.boxMin[axis]) <= reach
    || abs(position[axis] - B.boxMax[axis]) <= reach;
}

fn inwardAt(position: vec3f, velocity: vec3f, axis: u32, reach: f32) -> bool {
  if ((abs(position[axis] - B.worldMin[axis]) <= reach && velocity[axis] < -1e-6)
    || (abs(position[axis] - B.worldMax[axis]) <= reach && velocity[axis] > 1e-6)) {
    return true;
  }
  let otherA = (axis + 1u) % 3u;
  let otherB = (axis + 2u) % 3u;
  if (position[otherA] < B.boxMin[otherA] || position[otherA] > B.boxMax[otherA]
    || position[otherB] < B.boxMin[otherB] || position[otherB] > B.boxMax[otherB]) {
    return false;
  }
  return (abs(position[axis] - B.boxMin[axis]) <= reach && velocity[axis] > 1e-6)
    || (abs(position[axis] - B.boxMax[axis]) <= reach && velocity[axis] < -1e-6);
}

fn freeCoefficient(particle: Particle, node: vec3i, channel: u32,
  position: vec3f, velocity: vec3f) -> vec3f {
  var result = coefficient(particle, node, channel);
  for (var axis = 0u; axis < 3u; axis++) {
    if (locked(position, velocity, axis)) { result[axis] = 0.0; }
  }
  return result;
}

fn activeCoefficient(particle: Particle, node: vec3i, channel: u32,
  position: vec3f, velocity: vec3f) -> vec3f {
  var result = freeCoefficient(particle, node, channel, position, velocity);
  let mask = atomicLoad(&activeMask[slotFor(node, channel)]);
  for (var axis = 0u; axis < 3u; axis++) {
    if ((mask & (1u << axis)) != 0u) { result[axis] = 0.0; }
  }
  return result;
}

@compute @workgroup_size(64)
fn clearMask(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x < T.options.z) { atomicStore(&activeMask[gid.x], 0u); }
}

@compute @workgroup_size(64)
fn assemble(@builtin(global_invocation_id) gid: vec3u) {
  let count = T.dimensions.w;
  let pair = gid.x;
  if (count == 0u || pair >= count * count) { return; }
  let p = pair / count;
  let q = pair % count;
  if (p > q) { return; }
  let particle = particles[p];
  let relative = (particle.position.xyz - T.other.yzw) / T.scalars.x;
  let base = vec3i(floor(relative - vec3f(0.5)));
  let channel = channelFor(particle.position.xyz);
  var gram = 0.0;
  var divergence = 0.0;
  for (var oz = 0i; oz < 3i; oz++) {
    for (var oy = 0i; oy < 3i; oy++) {
      for (var ox = 0i; ox < 3i; ox++) {
        let node = base + vec3i(ox, oy, oz);
        let slot = slotFor(node, channel);
        let mass = nodeMass[slot];
        if (mass <= 0.0) { continue; }
        let position = T.other.yzw + vec3f(node) * T.scalars.x;
        let velocity = nodeVelocity[slot].xyz;
        let dp = activeCoefficient(particle, node, channel, position, velocity);
        let dq = activeCoefficient(particles[q], node, channel, position, velocity);
        gram += dot(dp, dq) / mass;
        if (p == q) { divergence += dot(dp, velocity); }
      }
    }
  }
  gramMatrix[p * count + q] = gram;
  gramMatrix[q * count + p] = gram;
  if (p == q) { rhsBuffer[p] = divergence; }
}

@compute @workgroup_size(1)
fn solve(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x != 0u) { return; }
  let count = T.dimensions.w;
  if (count == 0u || count > 8u) { atomicOr(&status, 256u); return; }
  var gram: array<f32, 64>;
  var rhs: array<f32, 8>;
  var solution: array<f32, 8>;
  var largestDiagonal = 0.0;
  for (var p = 0u; p < count; p++) {
    let particle = particles[p];
    let relative = (particle.position.xyz - T.other.yzw) / T.scalars.x;
    let base = vec3i(floor(relative - vec3f(0.5)));
    let channel = channelFor(particle.position.xyz);
    for (var oz = 0i; oz < 3i; oz++) {
      for (var oy = 0i; oy < 3i; oy++) {
        for (var ox = 0i; ox < 3i; ox++) {
          let node = base + vec3i(ox, oy, oz);
          let slot = slotFor(node, channel);
          let mass = nodeMass[slot];
          if (mass <= 0.0) { continue; }
          let position = T.other.yzw + vec3f(node) * T.scalars.x;
          let velocity = nodeVelocity[slot].xyz;
          let dp = freeCoefficient(particle, node, channel, position, velocity);
          rhs[p] += dot(dp, velocity);
          for (var q = 0u; q < count; q++) {
            let dq = freeCoefficient(particles[q], node, channel, position, velocity);
            gram[p * 8u + q] += dot(dp, dq) / mass;
          }
        }
      }
    }
    largestDiagonal = max(largestDiagonal, gram[p * 8u + p]);
  }
  if (!(largestDiagonal > 0.0)) { atomicOr(&status, 256u); return; }
  // Small dense SPD solve. A near-null constraint is refused, never hidden by damping.
  for (var k = 0u; k < count; k++) {
    var diagonal = gram[k * 8u + k];
    for (var j = 0u; j < k; j++) {
      diagonal -= gram[k * 8u + j] * gram[k * 8u + j];
    }
    if (!(diagonal > largestDiagonal * 1e-8)) { atomicOr(&status, 256u); return; }
    gram[k * 8u + k] = sqrt(diagonal);
    for (var i = k + 1u; i < count; i++) {
      var value = gram[i * 8u + k];
      for (var j = 0u; j < k; j++) {
        value -= gram[i * 8u + j] * gram[k * 8u + j];
      }
      gram[i * 8u + k] = value / gram[k * 8u + k];
    }
  }
  for (var i = 0u; i < count; i++) {
    var value = rhs[i];
    for (var j = 0u; j < i; j++) { value -= gram[i * 8u + j] * solution[j]; }
    solution[i] = value / gram[i * 8u + i];
  }
  for (var j = i32(count) - 1; j >= 0; j--) {
    var value = solution[u32(j)];
    for (var k = u32(j) + 1u; k < count; k++) {
      value -= gram[k * 8u + u32(j)] * solution[k];
    }
    solution[u32(j)] = value / gram[u32(j) * 8u + u32(j)];
  }
  var predictedRemoval = 0.0;
  for (var p = 0u; p < count; p++) {
    multiplier[p] = solution[p];
    predictedRemoval += 0.5 * rhs[p] * solution[p];
  }
  projectionProof[0] = vec4f(predictedRemoval, 0.0, 0.0, 0.0);
}

@compute @workgroup_size(256)
fn solveCg(@builtin(local_invocation_index) lane: u32) {
  let count = T.dimensions.w;
  let isActive = lane < count;
  var diagonal = 1.0;
  var rhs = 0.0;
  if (isActive) {
    diagonal = gramMatrix[lane * count + lane];
    rhs = rhsBuffer[lane];
  }
  let invalid = groupSum(lane, select(0.0, 1.0, isActive
    && (!(diagonal > 0.0) || !(diagonal < 1e30))));
  let safeDiagonal = select(diagonal, 1.0,
    !(diagonal > 0.0) || !(diagonal < 1e30));
  cgX[lane] = 0.0;
  cgR[lane] = rhs;
  cgZ[lane] = cgR[lane] / safeDiagonal;
  cgDirection[lane] = cgZ[lane];
  workgroupBarrier();
  var rho = groupSum(lane, cgR[lane] * cgZ[lane]);
  let initialResidual2 = groupSum(lane, cgR[lane] * cgR[lane]);
  let tolerance2 = max(1e-8, 1e-10 * initialResidual2);
  var residual2 = initialResidual2;
  var iterations = 0u;
  var valid = count > 0u && count <= 64u && invalid == 0.0
    && rho >= 0.0 && rho < 1e30;
  // Every lane crosses every barrier. Completed solves take zero-length steps.
  for (var iteration = 0u; iteration < 128u; iteration++) {
    var image = 0.0;
    if (isActive) {
      for (var column = 0u; column < count; column++) {
        image += gramMatrix[lane * count + column] * cgDirection[column];
      }
    }
    cgImage[lane] = image;
    workgroupBarrier();
    let denominator = groupSum(lane, cgDirection[lane] * cgImage[lane]);
    let needsStep = residual2 > tolerance2 && valid;
    let validDenominator = denominator > 0.0 && denominator < 1e30;
    valid = valid && (!needsStep || validDenominator);
    let alpha = select(0.0, rho / max(denominator, 1e-30),
      needsStep && validDenominator);
    cgX[lane] += alpha * cgDirection[lane];
    cgR[lane] -= alpha * cgImage[lane];
    residual2 = groupSum(lane, cgR[lane] * cgR[lane]);
    if (needsStep && validDenominator) { iterations = iteration + 1u; }
    cgZ[lane] = cgR[lane] / safeDiagonal;
    let nextRho = groupSum(lane, cgR[lane] * cgZ[lane]);
    let needsNext = residual2 > tolerance2 && valid;
    let validRho = nextRho > 0.0 && nextRho < 1e30;
    valid = valid && (!needsNext || validRho);
    let beta = select(0.0, nextRho / max(rho, 1e-30), needsNext && validRho);
    cgDirection[lane] = select(cgDirection[lane], cgZ[lane] + beta * cgDirection[lane],
      needsNext && validRho);
    workgroupBarrier();
    rho = select(rho, nextRho, needsNext && validRho);
  }
  let predictedRemoval = 0.5 * groupSum(lane, rhs * cgX[lane]);
  if (isActive) { multiplier[lane] = cgX[lane]; }
  if (lane == 0u) {
    projectionProof[0] = vec4f(predictedRemoval, sqrt(residual2),
      f32(iterations), sqrt(initialResidual2));
    if (!valid || residual2 > tolerance2) { atomicOr(&status, 256u); }
  }
}

@compute @workgroup_size(64)
fn apply(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= T.options.z) { return; }
  let mass = nodeMass[slot];
  if (mass <= 0.0) { return; }
  let node = nodeFor(slot);
  let position = T.other.yzw + vec3f(node) * T.scalars.x;
  let original = nodeVelocity[slot].xyz;
  var gradient = vec3f(0.0);
  for (var p = 0u; p < T.dimensions.w; p++) {
    gradient += multiplier[p] * freeCoefficient(particles[p], node,
      slot % 2u, position, original);
  }
  let next = original - gradient / mass;
  // The wall pass already imposed a one-sided condition. Reject a correction
  // that would reintroduce inward flow instead of silently clipping it.
  let reach = B.originDx.w * 1.00001;
  var inwardMagnitude = 0.0;
  for (var axis = 0u; axis < 3u; axis++) {
    if (inwardAt(position, next, axis, reach)) {
      inwardMagnitude = max(inwardMagnitude, abs(next[axis]));
      atomicOr(&status, 512u);
    }
  }
  nodeVelocity[slot] = vec4f(next, nodeVelocity[slot].w);
  energySamples[slot].z = 0.5 * mass * dot(next, next);
  energySamples[slot].w = 0.0;
  wallLedger[slot] += vec4f(mass * (next - original), inwardMagnitude);
}

// Add-only active-set prototype: mark projected normal velocities that would
// enter the static solid. The final solve starts from the wall-pass velocity
// with these DOFs fixed to zero, rather than clipping a projected candidate.
@compute @workgroup_size(64)
fn markInward(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= T.options.z || nodeMass[slot] <= 0.0) { return; }
  let node = nodeFor(slot);
  let position = T.other.yzw + vec3f(node) * T.scalars.x;
  let original = nodeVelocity[slot].xyz;
  var gradient = vec3f(0.0);
  for (var p = 0u; p < T.dimensions.w; p++) {
    gradient += multiplier[p] * activeCoefficient(particles[p], node,
      slot % 2u, position, original);
  }
  let proposed = original - gradient / nodeMass[slot];
  let reach = B.originDx.w * 1.00001;
  for (var axis = 0u; axis < 3u; axis++) {
    if (inwardAt(position, proposed, axis, reach)) {
      atomicOr(&activeMask[slot], 1u << axis);
    }
  }
}

@compute @workgroup_size(64)
fn applyActive(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= T.options.z || nodeMass[slot] <= 0.0) { return; }
  let mass = nodeMass[slot];
  let node = nodeFor(slot);
  let position = T.other.yzw + vec3f(node) * T.scalars.x;
  let original = nodeVelocity[slot].xyz;
  var gradient = vec3f(0.0);
  for (var p = 0u; p < T.dimensions.w; p++) {
    gradient += multiplier[p] * activeCoefficient(particles[p], node,
      slot % 2u, position, original);
  }
  var next = original - gradient / mass;
  let mask = atomicLoad(&activeMask[slot]);
  let reach = B.originDx.w * 1.00001;
  var activeWallRemoval = 0.0;
  var inwardMagnitude = 0.0;
  for (var axis = 0u; axis < 3u; axis++) {
    if ((mask & (1u << axis)) != 0u) {
      activeWallRemoval += 0.5 * mass * original[axis] * original[axis];
      next[axis] = 0.0;
    }
    if (inwardAt(position, next, axis, reach)) {
      inwardMagnitude = max(inwardMagnitude, abs(next[axis]));
      atomicOr(&status, 512u);
    }
  }
  nodeVelocity[slot] = vec4f(next, nodeVelocity[slot].w);
  energySamples[slot].z = 0.5 * mass * dot(next, next);
  energySamples[slot].w = activeWallRemoval;
  wallLedger[slot] += vec4f(mass * (next - original), inwardMagnitude);
}
