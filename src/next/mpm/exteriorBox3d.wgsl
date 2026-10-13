// RF-23 bounded static exterior box. Run projectNodes after radial force,
// then collideParticles after G2P. A nonzero status rejects the candidate.
struct Params {
  boxMin: vec4f,
  boxMax: vec4f,
  originDx: vec4f,
  dimensions: vec4u, // nx, ny, nz, live particles
  counts: vec4u, // two-channel node slots
  worldMin: vec4f,
  worldMax: vec4f,
}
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
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> nodeMass: array<f32>;
@group(0) @binding(2) var<storage, read_write> nodeVelocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> particles: array<Particle>;
@group(0) @binding(4) var<storage, read_write> candidates: array<Particle>;
@group(0) @binding(5) var<storage, read_write> nodeWallLedger: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> particleWallLedger: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> status: atomic<u32>;

@compute @workgroup_size(64)
fn projectNodes(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= P.counts.x) { return; }
  let mass = nodeMass[slot];
  if (mass == 0.0) { return; }
  if (!(mass > 0.0 && mass < 1000000.0)) { atomicOr(&status, 64u); return; }
  let node = slot / 2u;
  let coordinate = vec3f(f32(node % P.dimensions.x),
    f32((node / P.dimensions.x) % P.dimensions.y),
    f32(node / (P.dimensions.x * P.dimensions.y)));
  let position = P.originDx.xyz + coordinate * P.originDx.w;
  let old = nodeVelocity[slot].xyz;
  var next = old;
  let reach = P.originDx.w * 1.00001;
  for (var axis = 0u; axis < 3u; axis++) {
    let otherA = (axis + 1u) % 3u;
    let otherB = (axis + 2u) % 3u;
    if (position[otherA] < P.boxMin[otherA] || position[otherA] > P.boxMax[otherA]
      || position[otherB] < P.boxMin[otherB] || position[otherB] > P.boxMax[otherB]) { continue; }
    if (abs(position[axis] - P.boxMin[axis]) <= reach && next[axis] > 0.0) { next[axis] = 0.0; }
    if (abs(position[axis] - P.boxMax[axis]) <= reach && next[axis] < 0.0) { next[axis] = 0.0; }
  }
  // Closed world: project outward normal velocity on all six faces.
  // Guard nodes one cell outside the world still enter the particle stencil.
  for (var axis = 0u; axis < 3u; axis++) {
    if (abs(position[axis] - P.worldMin[axis]) <= reach && next[axis] < 0.0) {
      next[axis] = 0.0;
    }
    if (abs(position[axis] - P.worldMax[axis]) <= reach && next[axis] > 0.0) {
      next[axis] = 0.0;
    }
  }
  nodeVelocity[slot] = vec4f(next, nodeVelocity[slot].w);
  nodeWallLedger[slot] += vec4f(mass * (next - old), 0.0);
}

fn strictlyInside(position: vec3f) -> bool {
  return all(position > P.boxMin.xyz) && all(position < P.boxMax.xyz);
}

@compute @workgroup_size(64)
fn collideParticles(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= P.dimensions.w) { return; }
  let source = particles[index];
  if (source.properties.w < 0.5) { return; }
  let previous = source.position.xyz;
  if (strictlyInside(previous)) { atomicOr(&status, 64u); return; }
  var candidate = candidates[index];
  let proposed = candidate.position.xyz;
  let delta = proposed - previous;
  var enter = -1e20;
  var leave = 1e20;
  var entryAxis = -1i;
  var entrySign = 0.0;
  var simultaneousFaces = false;
  for (var axis = 0u; axis < 3u; axis++) {
    if (delta[axis] == 0.0) {
      if (previous[axis] < P.boxMin[axis] || previous[axis] > P.boxMax[axis]) { return; }
      continue;
    }
    var nearTime = 0.0;
    var farTime = 0.0;
    if (delta[axis] > 0.0) {
      nearTime = (P.boxMin[axis] - previous[axis]) / delta[axis];
      farTime = (P.boxMax[axis] - previous[axis]) / delta[axis];
    } else {
      nearTime = (P.boxMax[axis] - previous[axis]) / delta[axis];
      farTime = (P.boxMin[axis] - previous[axis]) / delta[axis];
    }
    if (nearTime > enter + 1e-6) {
      enter = nearTime;
      entryAxis = i32(axis);
      entrySign = select(1.0, -1.0, delta[axis] > 0.0);
      simultaneousFaces = false;
    } else if (abs(nearTime - enter) <= 1e-6) {
      simultaneousFaces = true;
    }
    leave = min(leave, farTime);
  }
  if (entryAxis < 0 || enter < 0.0 || enter > 1.0 || leave <= 0.0 || enter > leave) { return; }
  if (simultaneousFaces) { atomicOr(&status, 128u); return; }
  let axis = u32(entryAxis);
  var position = proposed;
  position[axis] = select(P.boxMax[axis] + P.originDx.w * 1e-6,
    P.boxMin[axis] - P.originDx.w * 1e-6, entrySign < 0.0);
  var velocity = candidate.velocity.xyz;
  var impulse = vec3f(0.0);
  if (velocity[axis] * entrySign < 0.0) {
    impulse[axis] = -source.properties.x * velocity[axis];
    velocity[axis] = 0.0;
  }
  candidate.position = vec4f(position, candidate.position.w);
  candidate.velocity = vec4f(velocity, candidate.velocity.w);
  candidates[index] = candidate;
  particleWallLedger[index] += vec4f(impulse, 1.0);
}

// The finite world is a closed container around the tank and exterior floor.
// Projection precedes this sweep; corrections are written into the same wall
// impulse ledger and all crossed axes are handled, including corners.
@compute @workgroup_size(64)
fn collideWorldParticles(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= P.dimensions.w) { return; }
  let source = particles[index];
  if (source.properties.w < 0.5) { return; }
  if (any(source.position.xyz < P.worldMin.xyz)
    || any(source.position.xyz > P.worldMax.xyz)) {
    atomicOr(&status, 1024u); return;
  }
  var candidate = candidates[index];
  var position = candidate.position.xyz;
  var velocity = candidate.velocity.xyz;
  var impulse = vec3f(0.0);
  var contacts = 0.0;
  // More than one f32 ULP at the declared world edge; the CPU admission
  // compares decoded f32 centers against the original scene bounds.
  let epsilon = P.originDx.w * 1e-4;
  for (var axis = 0u; axis < 3u; axis++) {
    if (position[axis] < P.worldMin[axis]) {
      position[axis] = P.worldMin[axis] + epsilon;
      if (velocity[axis] < 0.0) {
        impulse[axis] = -source.properties.x * velocity[axis];
        velocity[axis] = 0.0;
      }
      contacts += 1.0;
    }
    if (position[axis] > P.worldMax[axis]) {
      position[axis] = P.worldMax[axis] - epsilon;
      if (velocity[axis] > 0.0) {
        impulse[axis] = -source.properties.x * velocity[axis];
        velocity[axis] = 0.0;
      }
      contacts += 1.0;
    }
  }
  candidate.position = vec4f(position, candidate.position.w);
  candidate.velocity = vec4f(velocity, candidate.velocity.w);
  candidates[index] = candidate;
  particleWallLedger[index] += vec4f(impulse, contacts);
}
