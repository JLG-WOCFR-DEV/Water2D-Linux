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
    textureStore(volumeOut, vec3i(id), vec4f(levelled(myPos, sum / (4096.0 * rest)), velocity));
    return;
  }
  // Near fixed stone/basin obstacles: normalized 3x3x3 convolution testing only the local obstacle bitmask.
  // Keeps water dead flat up to every stone wall & floor without bleeding across thin walls or hurting frame rate.
  let here = nearObstacleTaps(vec3i(id), nearMask, nObs);
  let velocity = select(vec3f(0.0), here.momentum / MOMENTUM_SCALE / (here.sum / SPLAT_SCALE), here.sum > 0.01 * SPLAT_SCALE);
  var densityVal = select(0.0, here.sum / (max(here.weight, 1.0) * rest), here.weight > 0.5);
  // O3: the solver packs particles against a solid face, most just under the surface (twice the rest density beside
  // the partition of the communicating vessels while the water flows), and density read as height drew the water 4 to
  // 7 mm above the solver's level there, a lip climbing the wall. The densest of the BULK_DEPTH voxels below in the same
  // column says how packed it is: denser than at rest, it scales this voxel down (never up: near the floor, under an
  // overhang or in air the voxels below read less). Only under the free surface (little water two voxels up): deeper,
  // the flow through a hole packs particles too, and scaling there drew air pockets in the water.
  let over = nearObstacleTaps(vec3i(id) + vec3i(0, 2, 0), nearMask, nObs);
  if (over.weight <= 0.5 || over.sum / (over.weight * rest) < 0.5 * F.volumeDims.w) {
    var packed = 1.0;
    for (var below = 1; below <= BULK_DEPTH; below++) {
      let deep = nearObstacleTaps(vec3i(id) - vec3i(0, below, 0), nearMask, nObs);
      if (deep.weight > 0.5) { packed = max(packed, deep.sum / (deep.weight * rest)); }
    }
    densityVal /= packed;
  }
  // Inside an obstacle the voxel carries the water beside it (its unblocked taps), levelled at that water's column: the
  // surface then meets the face at the level it has beside it. Rays never march inside the solid; its faces sample it.
  var inObstacle = false;
  for (var o = 0u; o < nObs; o++) {
    if ((nearMask & (1u << o)) != 0u && all(abs(obstacleLocal(o, myPos)) <= F.obstacles[3u * o + 1u].xyz)) {
      inObstacle = true;
    }
  }
  let column = select(myPos.xz, here.centroid, inObstacle && here.weight > 0.5);
  textureStore(volumeOut, vec3i(id), vec4f(levelled(vec3f(column.x, myPos.y, column.y), densityVal), velocity));
}
const BULK_DEPTH = 3;
struct ObstacleTaps { sum: f32, weight: f32, momentum: vec3f, centroid: vec2f }
// The 3x3x3 binomial taps around voxel `centre` that lie outside the nearby obstacles (a tap counts as blocked from
// 0.05 voxel inside one), their weight, and the mean xz of those taps.
fn nearObstacleTaps(centre: vec3i, nearMask: u32, nObs: u32) -> ObstacleTaps {
  let taps3 = array<f32, 3>(1.0, 2.0, 1.0);
  var out = ObstacleTaps(0.0, 0.0, vec3f(0.0), vec2f(0.0));
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let c = foldedVoxel(centre + vec3i(i, j, k));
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
    out.weight += tap;
    out.centroid += tap * tapPos.xz;
    let slot = voxelIndex(c) * 4u;
    out.sum += tap * f32(atomicLoad(&densityAcc[slot]));
    out.momentum += tap * vec3f(f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
  }}}
  out.centroid /= max(out.weight, 1e-6);
  return out;
}

// O3: calm water drawn flat. The solver's free surface (its level set, column by column) is flat to a tenth of a
// millimetre once the water has calmed, but the splatted density is not: a column holding a few per cent fewer particles
// near the top reads lower, and calm water showed centimetre-wide dents (journal/O3.md). Near the solver's level the
// density is replaced, in proportion to the calm, by a ramp through the iso-level at that height. Dry columns (and those
// under an object) keep the splatted field, as does everything deeper or higher.
// The level is the median of the solver's wet columns over 7 x 7 around each one (calmLevels): the columns along a pane
// read 3.5 mm low (the level set has no particles beyond the glass) and those cut by an obstacle wander by centimetres.
const CALM_WINDOW = 3;
@group(0) @binding(58) var<storage, read_write> calmLevels: array<f32>;
@compute @workgroup_size(8, 8)
fn calmLevelColumns(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec2i(R.surfaceDims.xy);
  let c = vec2i(id.xy);
  if (any(c >= dims)) { return; }
  let stride = u32(R.surface.w);
  let index = u32(c.x) + u32(c.y) * stride;
  if (surfaceHeights[index] < 0.0) { calmLevels[index] = -1.0; return; }
  var values: array<f32, 49>;
  var n = 0;
  for (var k = -CALM_WINDOW; k <= CALM_WINDOW; k++) { for (var i = -CALM_WINDOW; i <= CALM_WINDOW; i++) {
    let o = c + vec2i(i, k);
    if (any(o < vec2i(0)) || any(o >= dims)) { continue; }
    let h = surfaceHeights[u32(o.x) + u32(o.y) * stride];
    if (h < 0.0) { continue; }
    var j = n; // insertion sort, at most 49 values
    while (j > 0 && values[j - 1] > h) { values[j] = values[j - 1]; j--; }
    values[j] = h;
    n++;
  }}
  calmLevels[index] = select(values[n / 2], 0.5 * (values[n / 2 - 1] + values[n / 2]), n % 2 == 0);
}
// The median level over a tank point, bilinear over wet columns; −1 where all are dry.
fn calmLevelAt(xz: vec2f) -> f32 {
  let g = (xz - R.surface.xy) / R.surface.z - 0.5;
  let base = vec2i(floor(g)); let f = g - floor(g);
  var height = 0.0; var weight = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1u);
    let c = clamp(base + o, vec2i(0), vec2i(R.surfaceDims.xy) - 1);
    let h = calmLevels[u32(c.x) + u32(c.y) * u32(R.surface.w)];
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    if (h >= 0.0 && w > 0.0) { height += h * w; weight += w; }
  }
  return select(-1.0, height / weight, weight > 0.0);
}
fn levelled(p: vec3f, raw: f32) -> f32 {
  let calm = F.calmLevel.x;
  if (calm <= 0.0) { return raw; }
  let h = calmLevelAt(p.xz);
  if (h < 0.0) { return raw; }
  let below = (h - p.y) / F.volumeMin.w; // voxels under the level (negative above)
  let flat = clamp(F.volumeDims.w + below / 3.0, 0.0, 1.0);
  // The band spans the splatted surface's own wander about the level: up to a cell and a half each way.
  let cells = abs(h - p.y) / F.particle.w;
  return mix(raw, flat, calm * (1.0 - smoothstep(1.5, 2.5, cells)));
}
