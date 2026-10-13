// RF-23 bounded 3D MLS-MPM/APIC transfer; pressure uses a volumetric J law.
// One candidate step only. Static tank walls are free-slip; body coupling/publication remain upstream work.
struct Particle {
  position: vec4f,
  velocity: vec4f,
  properties: vec4f, // mass kg, rest volume m3, J, alive
  affine0: vec4f,
  affine1: vec4f,
  affine2: vec4f,
  deformation0: vec4f,
  deformation1: vec4f,
  deformation2: vec4f,
}
struct Params {
  dimensions: vec4u, // grid nx/ny/nz, live particles
  scalars: vec4f, // dx, dt, bulk modulus Pa, mass scale
  other: vec4f, // momentum scale, origin xyz
  tankMin: vec4f,
  tankMax: vec4f,
  limits: vec4f, // J min/max, speed max, affine max
  options: vec4u, // occupancy cap, open top, node slots
}
@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(2) var<uniform> P: Params;
@group(0) @binding(3) var<storage, read_write> nodeVelocity: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> nextParticles: array<Particle>;
@group(0) @binding(5) var<storage, read_write> status: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> occupancy: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> nodeMass: array<f32>;
@group(0) @binding(8) var<storage, read_write> particleWallLedger: array<vec4f>; // impulse xyz, contact count

fn within(position: vec3f, minimum: vec3f, maximum: vec3f) -> bool {
  return all(position >= minimum) && all(position <= maximum);
}
fn channelFor(position: vec3f) -> u32 {
  if (P.options.y == 1u && position.y > P.tankMax.y) { return 0u; }
  if (within(position, P.tankMin.xyz, P.tankMax.xyz)) { return 0u; }
  return 1u;
}
fn weight(fx: f32, offset: u32) -> f32 {
  if (offset == 0u) { return 0.5 * (1.5 - fx) * (1.5 - fx); }
  if (offset == 1u) { return 0.75 - (fx - 1.0) * (fx - 1.0); }
  return 0.5 * (fx - 0.5) * (fx - 0.5);
}
fn validBase(base: vec3i) -> bool {
  return all(base >= vec3i(0)) && all(base + vec3i(2) < vec3i(P.dimensions.xyz));
}
fn nodeSlot(node: vec3u, channel: u32) -> u32 {
  return ((node.z * P.dimensions.y + node.y) * P.dimensions.x + node.x) * 2u + channel;
}
fn wallActiveAt(position: vec3f, axis: u32) -> bool {
  if (axis == 1u) {
    return position.x >= P.tankMin.x && position.x <= P.tankMax.x
      && position.z >= P.tankMin.z && position.z <= P.tankMax.z;
  }
  return position.y >= P.tankMin.y && position.y <= P.tankMax.y;
}
@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index < P.options.z * 4u) { atomicStore(&grid[index], 0); }
  if (index < P.options.z) {
    atomicStore(&occupancy[index], 0u);
    nodeMass[index] = 0.0;
    nodeVelocity[index] = vec4f(0.0);
  }
  if (index < P.dimensions.w) { particleWallLedger[index] = vec4f(0.0); }
  if (index == 0u) { atomicStore(&status, 0u); }
}
@compute @workgroup_size(64)
fn countOccupancy(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= P.dimensions.w) { return; }
  let particle = particles[index];
  if (particle.properties.w < 0.5) { return; }
  let relative = (particle.position.xyz - P.other.yzw) / P.scalars.x;
  let base = vec3i(floor(relative - vec3f(0.5)));
  if (!validBase(base)) { atomicOr(&status, 2u); return; }
  let fx = relative - vec3f(base);
  let channel = channelFor(particle.position.xyz);
  for (var oz = 0u; oz < 3u; oz++) {
    for (var oy = 0u; oy < 3u; oy++) {
      for (var ox = 0u; ox < 3u; ox++) {
        let w = weight(fx.x, ox) * weight(fx.y, oy) * weight(fx.z, oz);
        // A sub-quantum contribution cannot create a node with positive mass.
        if (i32(round(w * particle.properties.x * P.scalars.w)) > 0) {
          let slot = nodeSlot(vec3u(base) + vec3u(ox, oy, oz), channel);
          atomicAdd(&occupancy[slot], 1u);
        }
      }
    }
  }
}
@compute @workgroup_size(64)
fn p2g(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= P.dimensions.w) { return; }
  let particle = particles[index];
  if (particle.properties.w < 0.5) { return; }
  let dx = P.scalars.x;
  let relative = (particle.position.xyz - P.other.yzw) / dx;
  let base = vec3i(floor(relative - vec3f(0.5)));
  if (!validBase(base)) { atomicOr(&status, 2u); return; }
  let fx = relative - vec3f(base);
  let channel = channelFor(particle.position.xyz);
  let mass = particle.properties.x;
  let pressure = -P.scalars.y * 4.0 / (dx * dx) * particle.properties.y
    * P.scalars.z * (particle.properties.z - 1.0);
  for (var oz = 0u; oz < 3u; oz++) {
    for (var oy = 0u; oy < 3u; oy++) {
      for (var ox = 0u; ox < 3u; ox++) {
        let offset = vec3u(ox, oy, oz);
        let slot = nodeSlot(vec3u(base) + offset, channel);
        let w = weight(fx.x, ox) * weight(fx.y, oy) * weight(fx.z, oz);
        let quantizedMass = i32(round(w * mass * P.scalars.w));
        if (quantizedMass <= 0) { continue; }
        if (atomicLoad(&occupancy[slot]) > P.options.x) { atomicOr(&status, 16u); continue; }
        let dpos = (vec3f(offset) - fx) * dx;
        let affine = mass * vec3f(dot(particle.affine0.xyz, dpos),
          dot(particle.affine1.xyz, dpos), dot(particle.affine2.xyz, dpos));
        let momentum = w * (mass * particle.velocity.xyz + affine + pressure * dpos);
        let baseSlot = slot * 4u;
        atomicAdd(&grid[baseSlot], quantizedMass);
        atomicAdd(&grid[baseSlot + 1u], i32(round(momentum.x * P.other.x)));
        atomicAdd(&grid[baseSlot + 2u], i32(round(momentum.y * P.other.x)));
        atomicAdd(&grid[baseSlot + 3u], i32(round(momentum.z * P.other.x)));
      }
    }
  }
}
@compute @workgroup_size(64)
fn normalize(@builtin(global_invocation_id) gid: vec3u) {
  let slot = gid.x;
  if (slot >= P.options.z) { return; }
  let baseSlot = slot * 4u;
  let mass = f32(atomicLoad(&grid[baseSlot])) / P.scalars.w;
  if (atomicLoad(&occupancy[slot]) > 0u && mass <= 0.0) {
    atomicOr(&status, 32u); return;
  }
  nodeMass[slot] = mass;
  if (mass > 0.0) {
    let momentum = vec3f(f32(atomicLoad(&grid[baseSlot + 1u])),
      f32(atomicLoad(&grid[baseSlot + 2u])),
      f32(atomicLoad(&grid[baseSlot + 3u]))) / P.other.x;
    nodeVelocity[slot] = vec4f(momentum / mass, 0.0);
  }
}
fn g2pStep(index: u32, volumetricLiquid: bool) {
  if (index >= P.dimensions.w) { return; }
  let particle = particles[index];
  if (particle.properties.w < 0.5) {
    nextParticles[index] = particle; particleWallLedger[index] = vec4f(0.0); return;
  }
  let dx = P.scalars.x;
  let relative = (particle.position.xyz - P.other.yzw) / dx;
  let base = vec3i(floor(relative - vec3f(0.5)));
  if (!validBase(base)) { atomicOr(&status, 2u); return; }
  let fx = relative - vec3f(base);
  let channel = channelFor(particle.position.xyz);
  var velocity = vec3f(0.0);
  var c0 = vec3f(0.0);
  var c1 = vec3f(0.0);
  var c2 = vec3f(0.0);
  for (var oz = 0u; oz < 3u; oz++) {
    for (var oy = 0u; oy < 3u; oy++) {
      for (var ox = 0u; ox < 3u; ox++) {
        let offset = vec3u(ox, oy, oz);
        let slot = nodeSlot(vec3u(base) + offset, channel);
        let w = weight(fx.x, ox) * weight(fx.y, oy) * weight(fx.z, oz);
        let dpos = (vec3f(offset) - fx) * dx;
        let v = nodeVelocity[slot].xyz;
        velocity += w * v;
        let scale = 4.0 * w / (dx * dx);
        c0 += scale * v.x * dpos;
        c1 += scale * v.y * dpos;
        c2 += scale * v.z * dpos;
      }
    }
  }
  var position = particle.position.xyz + P.scalars.y * velocity;
  var boundedVelocity = velocity;
  var wallImpulse = vec3f(0.0);
  var contacts = 0.0;
  for (var axis = 0u; axis < 3u; axis++) {
    if (!wallActiveAt(particle.position.xyz, axis) || !wallActiveAt(position, axis)) { continue; }
    let previous = particle.position[axis];
    let next = position[axis];
    let lower = P.tankMin[axis];
    let upper = P.tankMax[axis];
    let lowerCrossed = (previous >= lower && next < lower) || (previous < lower && next >= lower);
    let upperCrossed = (axis != 1u || P.options.y == 0u)
      && ((previous <= upper && next > upper) || (previous > upper && next <= upper));
    if (!lowerCrossed && !upperCrossed) { continue; }
    let plane = select(upper, lower, lowerCrossed);
    position[axis] = select(select(plane, plane + dx * 1e-6, previous > plane),
      plane - dx * 1e-6, previous < plane);
    wallImpulse[axis] = -particle.properties.x * boundedVelocity[axis];
    boundedVelocity[axis] = 0.0;
    contacts += 1.0;
  }
  let f0 = particle.deformation0.xyz;
  let f1 = particle.deformation1.xyz;
  let f2 = particle.deformation2.xyz;
  var nextF0 = f0 + P.scalars.y * (c0.x * f0 + c0.y * f1 + c0.z * f2);
  var nextF1 = f1 + P.scalars.y * (c1.x * f0 + c1.y * f1 + c1.z * f2);
  var nextF2 = f2 + P.scalars.y * (c2.x * f0 + c2.y * f1 + c2.z * f2);
  if (volumetricLiquid) {
    // This pilot has only a volumetric liquid law: shear is carried by APIC C,
    // not stored as elastic material memory in F. Liouville gives dJ/dt=J tr(C).
    let volumeRatio = particle.properties.z
      * exp(P.scalars.y * (c0.x + c1.y + c2.z));
    let stretch = pow(volumeRatio, 1.0 / 3.0);
    nextF0 = vec3f(stretch, 0.0, 0.0);
    nextF1 = vec3f(0.0, stretch, 0.0);
    nextF2 = vec3f(0.0, 0.0, stretch);
  }
  // The volume ratio used by pressure is the determinant of this same material state.
  let J = dot(nextF0, cross(nextF1, nextF2));
  if (!(J >= P.limits.x && J <= P.limits.y && J > 0.0)) { atomicOr(&status, 1u); }
  if (!all(abs(velocity) <= vec3f(P.limits.z))
    || !all(abs(c0) <= vec3f(P.limits.w))
    || !all(abs(c1) <= vec3f(P.limits.w))
    || !all(abs(c2) <= vec3f(P.limits.w))) { atomicOr(&status, 4u); }
  let nextRelative = (position - P.other.yzw) / dx;
  let nextBase = vec3i(floor(nextRelative - vec3f(0.5)));
  if (!validBase(nextBase)) { atomicOr(&status, 2u); }
  particleWallLedger[index] = vec4f(wallImpulse, contacts);
  nextParticles[index] = Particle(vec4f(position, 0.0), vec4f(boundedVelocity, 0.0),
    vec4f(particle.properties.xy, J, particle.properties.w),
    vec4f(c0, 0.0), vec4f(c1, 0.0), vec4f(c2, 0.0),
    vec4f(nextF0, 0.0), vec4f(nextF1, 0.0), vec4f(nextF2, 0.0));
}
@compute @workgroup_size(64)
fn g2p(@builtin(global_invocation_id) gid: vec3u) {
  g2pStep(gid.x, false);
}
@compute @workgroup_size(64)
fn g2pVolumetric(@builtin(global_invocation_id) gid: vec3u) {
  g2pStep(gid.x, true);
}
