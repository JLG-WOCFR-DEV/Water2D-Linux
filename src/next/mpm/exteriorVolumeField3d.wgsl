// RF-31 bounded current-volume field from the exact RF-23 MPM candidate.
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
struct Config {
  dimensions: vec4u, // grid xyz, live particle count
  originVoxel: vec4f, // sample-box minimum xyz, voxel size
  kernel: vec4f, // support squared, retained continuous reference, lattice radius, voxel volume
}
@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var field: texture_storage_3d<r32float, write>;
@group(0) @binding(2) var<uniform> config: Config;
@group(0) @binding(3) var<storage, read_write> latticeScales: array<f32>;
// Fixed-point deposition avoids write races and keeps the sum independent of
// GPU invocation order. A wrap or invalid candidate is exposed through status.
@group(0) @binding(4) var<storage, read_write> voxelSums: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> fieldStatus: atomic<u32>;
const fixedScale = 67108864.0;


fn cubicWeight(cell: vec3i, position: vec3f) -> f32 {
  // Both passes use these local coordinates; subtracting two large world
  // coordinates after voxel-centre rounding changes the discrete integral.
  let localPoint = (vec3f(cell) + vec3f(0.5)) * config.originVoxel.w;
  let localParticle = position - config.originVoxel.xyz;
  let delta = localPoint - localParticle;
  let squared = dot(delta, delta);
  if (squared >= config.kernel.x) { return 0.0; }
  let t = 1.0 - squared / config.kernel.x;
  return t * t * t;
}

// Normalize each candidate on the *complete* voxel lattice. The same scale
// is used inside and outside the finite texture, so escaping volume is not
// silently renormalized into the world. This pass runs after the MPM step.
@compute @workgroup_size(64)
fn normalize(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= config.dimensions.w) { return; }
  let particle = particles[index];
  if (particle.properties.w < 0.5) {
    latticeScales[index] = 0.0;
    return;
  }
  let h = config.originVoxel.w;
  let limit = i32(config.kernel.z);
  let relative = (particle.position.xyz - config.originVoxel.xyz) / h - vec3f(0.5);
  // Far outside the finite world there can be no contribution. Avoid an
  // unrepresentable integer conversion for an invalid or distant candidate.
  if (!all(abs(relative) < vec3f(1024.0))) {
    latticeScales[index] = -1.0;
    return;
  }
  let base = vec3i(floor(relative));
  var kernelSum = 0.0;
  for (var z = -limit; z <= limit; z++) {
    for (var y = -limit; y <= limit; y++) {
      for (var x = -limit; x <= limit; x++) {
        let voxel = base + vec3i(x, y, z);
        kernelSum += cubicWeight(voxel, particle.position.xyz);
      }
    }
  }
  let sampledCellVolume = kernelSum * config.kernel.w;
  // A malformed candidate must remain visible to the readback validation.
  latticeScales[index] = select(-1.0,
    1.0 / sampledCellVolume, sampledCellVolume > 0.0 && sampledCellVolume < 3.4e38);
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid >= config.dimensions.xyz)) { return; }
  var density = 0.0;
  for (var index = 0u; index < config.dimensions.w; index++) {
    let particle = particles[index];
    if (particle.properties.w < 0.5) { continue; }
    density += particle.properties.y * particle.properties.z
      * cubicWeight(vec3i(gid), particle.position.xyz) * latticeScales[index];
  }
  textureStore(field, vec3i(gid), vec4f(density, 0.0, 0.0, 0.0));
}

@compute @workgroup_size(64)
fn clearSums(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  let voxelCount = config.dimensions.x * config.dimensions.y * config.dimensions.z;
  if (index >= voxelCount) { return; }
  atomicStore(&voxelSums[index], 0u);
  if (index == 0u) { atomicStore(&fieldStatus, 0u); }
}

@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= config.dimensions.w) { return; }
  let particle = particles[index];
  if (particle.properties.w < 0.5) { return; }
  let volume = particle.properties.y * particle.properties.z;
  let scale = latticeScales[index];
  if (!(volume > 0.0) || !(volume < 1e30)
    || !(scale > 0.0) || !(scale < 1e30)) {
    atomicOr(&fieldStatus, 1u);
    return;
  }
  let h = config.originVoxel.w;
  let limit = i32(config.kernel.z);
  let relative = (particle.position.xyz - config.originVoxel.xyz) / h - vec3f(0.5);
  if (!all(abs(relative) < vec3f(1024.0))) {
    atomicOr(&fieldStatus, 1u);
    return;
  }
  let base = vec3i(floor(relative));
  for (var z = -limit; z <= limit; z++) {
    for (var y = -limit; y <= limit; y++) {
      for (var x = -limit; x <= limit; x++) {
        let voxel = base + vec3i(x, y, z);
        if (any(voxel < vec3i(0)) || any(vec3u(voxel) >= config.dimensions.xyz)) {
          continue;
        }
        let weight = cubicWeight(voxel, particle.position.xyz);
        if (weight <= 0.0) { continue; }
        let density = volume * weight * scale;
        // Each contribution stays below 63, so f32 -> u32 is defined.
        if (!(density >= 0.0) || !(density < 63.0)) {
          atomicOr(&fieldStatus, 2u);
          continue;
        }
        let amount = u32(round(density * fixedScale));
        if (amount == 0u) { continue; }
        let flat = (u32(voxel.z) * config.dimensions.y + u32(voxel.y))
          * config.dimensions.x + u32(voxel.x);
        let previous = atomicAdd(&voxelSums[flat], amount);
        if (previous > 0xffffffffu - amount) { atomicOr(&fieldStatus, 4u); }
      }
    }
  }
}

@compute @workgroup_size(64)
fn resolveSums(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  let voxelCount = config.dimensions.x * config.dimensions.y * config.dimensions.z;
  if (index >= voxelCount) { return; }
  let xy = config.dimensions.x * config.dimensions.y;
  let voxel = vec3i(i32(index % config.dimensions.x),
    i32((index / config.dimensions.x) % config.dimensions.y), i32(index / xy));
  let density = f32(atomicLoad(&voxelSums[index])) / fixedScale;
  // The texture itself carries an unmistakable failure marker for consumers
  // that have not yet read back fieldStatus after the shared submission.
  textureStore(field, voxel, vec4f(select(density, -1.0,
    atomicLoad(&fieldStatus) != 0u), 0.0, 0.0, 0.0));
}
