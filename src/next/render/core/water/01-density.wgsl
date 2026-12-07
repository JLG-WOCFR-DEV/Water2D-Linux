// ---------- density volume ----------
@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let world = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let velocity = particles[id.x * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  // Images across the high x and z walls (both in that corner), velocity mirrored.
  let near = F.tankMax.xz - world.xz < vec2f(GHOST_VOXELS * F.volumeMin.w);
  let image = 2.0 * F.tankMax.xz - world.xz;
  for (var m = 0u; m < 4u; m++) {
    let flip = vec2<bool>((m & 1u) != 0u, (m & 2u) != 0u);
    if (any(flip & !near)) { continue; }
    let xz = select(world.xz, image, flip); let vxz = select(velocity.xz, -velocity.xz, flip);
    splatAt(vec3f(xz.x, world.y, xz.y), vec3f(vxz.x, velocity.y, vxz.y));
  }
}
fn splatAt(world: vec3f, velocity: vec3f) {
  let q = (world - F.volumeMin.xyz) / F.volumeMin.w;
  let cell = floor(q);
  let f = q - cell - 0.5;
  let w = array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let base = vec3i(cell) - 1;
  let d = vec3i(dims());
  for (var k = 0; k < 3; k++) { for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    let c = max(base + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    let weight = w[i].x * w[j].y * w[k].z;
    let slot = voxelIndex(c) * 4u;
    atomicAdd(&densityAcc[slot], i32(round(weight * SPLAT_SCALE)));
    atomicAdd(&densityAcc[slot + 1u], i32(round(weight * velocity.x * MOMENTUM_SCALE)));
    atomicAdd(&densityAcc[slot + 2u], i32(round(weight * velocity.y * MOMENTUM_SCALE)));
    atomicAdd(&densityAcc[slot + 3u], i32(round(weight * velocity.z * MOMENTUM_SCALE)));
  }}}
}

// Binomial 5x5x5 blur (about one voxel of standard deviation) of the splatted counts, normalized so that resting water
// reads 1 (8 particles per solver cell). Particle-scale noise is below the voxel and would read as a crumpled surface.
@compute @workgroup_size(4, 4, 4)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let d = dims();
  if (any(id >= d)) { return; }
  let rest = 8.0 * pow(F.volumeMin.w / F.particle.w, 3.0) * SPLAT_SCALE;
  let nObs = min(u32(F.obstacleCount.x), MAX_OBSTACLES);
  var nearMask = 0u;
  let myPos = F.volumeMin.xyz + (vec3f(id) + 0.5) * F.volumeMin.w;
  if (nObs > 0u) {
    let pad = 2.6 * F.volumeMin.w;
    for (var o = 0u; o < nObs; o++) {
      if (all(abs(obstacleLocal(o, myPos)) <= F.obstacles[3u * o + 1u].xyz + pad)) {
        nearMask |= (1u << o);
      }
    }
  }
  var sum = 0.0;
  var momentum = vec3f(0.0);
  if (nearMask == 0u) {
    let taps = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
    for (var k = -2; k <= 2; k++) { for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
      let c = foldedVoxel(vec3i(id) + vec3i(i, j, k));
      let tap = taps[i + 2] * taps[j + 2] * taps[k + 2];
      let slot = voxelIndex(c) * 4u;
      sum += tap * f32(atomicLoad(&densityAcc[slot]));
      momentum += tap * vec3f(f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
    }}}
    let velocity = select(vec3f(0.0), momentum / MOMENTUM_SCALE / (sum / SPLAT_SCALE), sum > 0.01 * SPLAT_SCALE);
    textureStore(volumeOut, vec3i(id), vec4f(sum / (4096.0 * rest), velocity));
    return;
  }
  // Near fixed stone/basin obstacles: normalized 3x3x3 convolution testing only the local obstacle bitmask.
  // Keeps water dead flat up to every stone wall & floor without bleeding across thin walls or hurting frame rate.
  let taps3 = array<f32, 3>(1.0, 2.0, 1.0);
  var weightSum = 0.0;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let c = foldedVoxel(vec3i(id) + vec3i(i, j, k));
    let tapPos = F.volumeMin.xyz + (vec3f(c) + 0.5) * F.volumeMin.w;
    var blocked = false;
    for (var o = 0u; o < nObs; o++) {
      if ((nearMask & (1u << o)) == 0u) { continue; }
      if (all(abs(obstacleLocal(o, tapPos)) <= F.obstacles[3u * o + 1u].xyz - 0.05 * F.volumeMin.w)) {
        blocked = true;
        break;
      }
    }
    if (blocked) { continue; }
    let tap = taps3[i + 1] * taps3[j + 1] * taps3[k + 1];
    weightSum += tap;
    let slot = voxelIndex(c) * 4u;
    sum += tap * f32(atomicLoad(&densityAcc[slot]));
    momentum += tap * vec3f(f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
  }}}
  let velocity = select(vec3f(0.0), momentum / MOMENTUM_SCALE / (sum / SPLAT_SCALE), sum > 0.01 * SPLAT_SCALE);
  let densityVal = select(0.0, sum / (max(weightSum, 1.0) * rest), weightSum > 0.5);
  textureStore(volumeOut, vec3i(id), vec4f(densityVal, velocity));
}

