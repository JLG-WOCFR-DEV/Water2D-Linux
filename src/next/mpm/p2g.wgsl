// RF-21 bounded spike: quadratic MLS-MPM/APIC with two transfer channels.
// The host must admit every input against fixedPoint.ts before dispatch.
struct Particle {
  posVel: vec4f,
  properties: vec4f, // mass, restVolume, J, reserved
  affine: vec4f, // row-major 2x2
}
struct Params {
  dimensions: vec4u, // grid width, grid height, particle count, node occupancy cap
  scalars: vec4f, // dx, dt, bulk modulus, mass scale
  other: vec4f, // momentum scale, origin x, origin y, reserved
  forces: vec4f, // gravity x/y, J min/max
  limits: vec4f, // speed max, affine max, wall enabled, top open
  wallBounds: vec4f, // basin min x/y, max x/y; world is the grid domain
}
@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> gridVelocity: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> nextParticles: array<Particle>;
@group(0) @binding(5) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> occupancy: array<atomic<u32>>;

fn weight(fx: f32, offset: u32) -> f32 {
  if (offset == 0u) { return 0.5 * (1.5 - fx) * (1.5 - fx); }
  if (offset == 1u) { return 0.75 - (fx - 1.0) * (fx - 1.0); }
  return 0.5 * (fx - 0.5) * (fx - 0.5);
}

fn channelFor(position: vec2f) -> u32 {
  if (params.limits.z < 0.5) { return 0u; }
  if (params.limits.w > 0.5 && position.y > params.wallBounds.w) { return 0u; }
  if (all(position >= params.wallBounds.xy) &&
    all(position <= params.wallBounds.zw)) { return 0u; }
  return 1u;
}

fn slotFor(nodeIndex: u32, channel: u32) -> u32 {
  return nodeIndex * 2u + channel;
}

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < params.dimensions.x * params.dimensions.y * 6u) {
    atomicStore(&grid[id.x], 0);
  }
  if (id.x < params.dimensions.x * params.dimensions.y * 2u) {
    atomicStore(&occupancy[id.x], 0u);
  }
  if (id.x == 0u) { atomicStore(&status, 0u); }
}

@compute @workgroup_size(64)
fn countOccupancy(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.z) { return; }
  let particle = particles[id.x];
  let relative = (particle.posVel.xy - params.other.yz) / params.scalars.x;
  let base = vec2i(floor(relative - vec2f(0.5)));
  let fx = relative - vec2f(base);
  let channel = channelFor(particle.posVel.xy);
  for (var oy = 0u; oy < 3u; oy++) {
    for (var ox = 0u; ox < 3u; ox++) {
      let w = weight(fx.x, ox) * weight(fx.y, oy);
      if (w > 0.0) {
        let node = vec2u(base) + vec2u(ox, oy);
        let slot = slotFor(node.y * params.dimensions.x + node.x, channel);
        atomicAdd(&occupancy[slot], 1u);
      }
    }
  }
}

@compute @workgroup_size(64)
fn p2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.z) { return; }
  let particle = particles[id.x];
  let dx = params.scalars.x;
  let relative = (particle.posVel.xy - params.other.yz) / dx;
  let base = vec2i(floor(relative - vec2f(0.5)));
  let fx = relative - vec2f(base);
  let channel = channelFor(particle.posVel.xy);
  let mass = particle.properties.x;
  let pressure = -params.scalars.y * 4.0 / (dx * dx) * particle.properties.y
    * params.scalars.z * (particle.properties.z - 1.0);
  for (var oy = 0u; oy < 3u; oy++) {
    for (var ox = 0u; ox < 3u; ox++) {
      let offset = vec2u(ox, oy);
      let node = vec2u(base) + offset;
      let nodeIndex = node.y * params.dimensions.x + node.x;
      let nodeSlot = slotFor(nodeIndex, channel);
      let slot = nodeSlot * 3u;
      let w = weight(fx.x, ox) * weight(fx.y, oy);
      if (w <= 0.0) { continue; }
      if (atomicLoad(&occupancy[nodeSlot]) > params.dimensions.w) {
        atomicOr(&status, 16u);
        continue;
      }
      let dpos = (vec2f(offset) - fx) * dx;
      let affineImpulse = mass * vec2f(dot(particle.affine.xy, dpos),
        dot(particle.affine.zw, dpos)) + pressure * dpos;
      let momentum = w * (mass * particle.posVel.zw + affineImpulse);
      atomicAdd(&grid[slot], i32(round(w * mass * params.scalars.w)));
      atomicAdd(&grid[slot + 1u], i32(round(momentum.x * params.other.x)));
      atomicAdd(&grid[slot + 2u], i32(round(momentum.y * params.other.x)));
    }
  }
}

@compute @workgroup_size(64)
fn updateGrid(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.x * params.dimensions.y * 2u) { return; }
  let slot = id.x * 3u;
  let mass = f32(atomicLoad(&grid[slot])) / params.scalars.w;
  if (atomicLoad(&occupancy[id.x]) > 0u && mass <= 0.0 &&
    (atomicLoad(&grid[slot + 1u]) != 0 || atomicLoad(&grid[slot + 2u]) != 0)) {
    atomicOr(&status, 32u);
  }
  var velocity = vec2f(0.0);
  if (mass > 0.0) {
    let momentum = vec2f(f32(atomicLoad(&grid[slot + 1u])),
      f32(atomicLoad(&grid[slot + 2u]))) / params.other.x;
    velocity = momentum / mass + params.scalars.y * params.forces.xy;
  }
  if (params.limits.z > 0.5 && mass > 0.0) {
    let nodeIndex = id.x / 2u;
    let channel = id.x % 2u;
    let coordinate = vec2f(f32(nodeIndex % params.dimensions.x),
      f32(nodeIndex / params.dimensions.x));
    let position = params.other.yz + coordinate * params.scalars.x;
    let dx = params.scalars.x;
    let sideActive = position.y >= params.wallBounds.y &&
      position.y <= params.wallBounds.w;
    let floorActive = position.x >= params.wallBounds.x &&
      position.x <= params.wallBounds.z;
    // The signed distances to the three wall planes are exact for this
    // axis-aligned prototype; corner SDF/CPIC is still open.
    if (sideActive && abs(position.x - params.wallBounds.x) <= dx &&
      ((channel == 0u && velocity.x < 0.0) ||
      (channel == 1u && velocity.x > 0.0))) { velocity.x = 0.0; }
    if (sideActive && abs(position.x - params.wallBounds.z) <= dx &&
      ((channel == 0u && velocity.x > 0.0) ||
      (channel == 1u && velocity.x < 0.0))) { velocity.x = 0.0; }
    if (floorActive && abs(position.y - params.wallBounds.y) <= dx &&
      ((channel == 0u && velocity.y < 0.0) ||
      (channel == 1u && velocity.y > 0.0))) { velocity.y = 0.0; }
    if (floorActive && params.limits.w < 0.5 &&
      abs(position.y - params.wallBounds.w) <= dx &&
      ((channel == 0u && velocity.y > 0.0) ||
      (channel == 1u && velocity.y < 0.0))) { velocity.y = 0.0; }
  }
  gridVelocity[id.x] = velocity;
}

@compute @workgroup_size(64)
fn g2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.dimensions.z) { return; }
  let particle = particles[id.x];
  let dx = params.scalars.x;
  let relative = (particle.posVel.xy - params.other.yz) / dx;
  let base = vec2i(floor(relative - vec2f(0.5)));
  let fx = relative - vec2f(base);
  let channel = channelFor(particle.posVel.xy);
  var velocity = vec2f(0.0);
  var affine = vec4f(0.0);
  for (var oy = 0u; oy < 3u; oy++) {
    for (var ox = 0u; ox < 3u; ox++) {
      let offset = vec2u(ox, oy);
      let node = vec2u(base) + offset;
      let nodeIndex = node.y * params.dimensions.x + node.x;
      let nodeVelocity = gridVelocity[slotFor(nodeIndex, channel)];
      let w = weight(fx.x, ox) * weight(fx.y, oy);
      let dpos = (vec2f(offset) - fx) * dx;
      velocity += w * nodeVelocity;
      affine += 4.0 * w / (dx * dx) * vec4f(nodeVelocity.x * dpos.x,
        nodeVelocity.x * dpos.y, nodeVelocity.y * dpos.x, nodeVelocity.y * dpos.y);
    }
  }
  var position = particle.posVel.xy + params.scalars.y * velocity;
  if (params.limits.z > 0.5) {
    let old = particle.posVel.xy;
    let sideActive = old.y >= params.wallBounds.y && old.y <= params.wallBounds.w &&
      position.y >= params.wallBounds.y && position.y <= params.wallBounds.w;
    let floorActive = old.x >= params.wallBounds.x && old.x <= params.wallBounds.z &&
      position.x >= params.wallBounds.x && position.x <= params.wallBounds.z;
    let epsilon = dx * 1e-6;
    if (sideActive && ((old.x >= params.wallBounds.x && position.x < params.wallBounds.x) ||
      (old.x < params.wallBounds.x && position.x >= params.wallBounds.x))) {
      position.x = select(params.wallBounds.x + epsilon,
        params.wallBounds.x - epsilon, old.x < params.wallBounds.x);
      velocity.x = 0.0;
    }
    if (sideActive && ((old.x <= params.wallBounds.z && position.x > params.wallBounds.z) ||
      (old.x > params.wallBounds.z && position.x <= params.wallBounds.z))) {
      position.x = select(params.wallBounds.z - epsilon,
        params.wallBounds.z + epsilon, old.x > params.wallBounds.z);
      velocity.x = 0.0;
    }
    if (floorActive && ((old.y >= params.wallBounds.y && position.y < params.wallBounds.y) ||
      (old.y < params.wallBounds.y && position.y >= params.wallBounds.y))) {
      position.y = select(params.wallBounds.y + epsilon,
        params.wallBounds.y - epsilon, old.y < params.wallBounds.y);
      velocity.y = 0.0;
    }
    if (floorActive && params.limits.w < 0.5 &&
      ((old.y <= params.wallBounds.w && position.y > params.wallBounds.w) ||
      (old.y > params.wallBounds.w && position.y <= params.wallBounds.w))) {
      position.y = select(params.wallBounds.w - epsilon,
        params.wallBounds.w + epsilon, old.y > params.wallBounds.w);
      velocity.y = 0.0;
    }
  }
  let J = particle.properties.z * (1.0 + params.scalars.y * (affine.x + affine.w));
  if (!(J >= params.forces.z && J <= params.forces.w)) { atomicOr(&status, 1u); }
  if (!all(abs(velocity) <= vec2f(params.limits.x))) { atomicOr(&status, 4u); }
  if (!all(abs(affine) <= vec4f(params.limits.y))) { atomicOr(&status, 8u); }
  let lower = params.other.yz + vec2f(dx);
  let upper = params.other.yz +
    vec2f(vec2u(params.dimensions.xy) - vec2u(2u)) * dx;
  if (!(all(position >= lower) && all(position <= upper))) { atomicOr(&status, 2u); }
  nextParticles[id.x] = Particle(vec4f(position, velocity),
    vec4f(particle.properties.xy, J, 0.0), affine);
}
