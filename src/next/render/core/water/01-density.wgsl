// ---------- density volume ----------
@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let world = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let velocity = particles[id.x * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  // Images across the high x and z walls (both in that corner), velocity mirrored.
  let near = F.tankMax.xz - world.xz < vec2f(GHOST_VOXELS * F.volumeMin.w * f32(surfaceStride()));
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
// O3 finer surface (surfaceStride() = 2: two voxels per solver cell along each axis): the same blur over half-size voxels
// halves the smoothing, so splashes and sheets keep their shape. Next to an object the particles stop half a cell short
// of its surface, a gap the half-size blur no longer fills (a film of air drawn around a stone lying on the floor):
// there the taps spread one solver cell apart, the solver-resolution blur, blended in over a cell and a half. Under water
// the taps inside the object are left out too (an air pocket under a stone on the floor, at any surface detail).
fn surfaceStride() -> i32 { return max(1, i32(round(F.particle.w / F.volumeMin.w))); }
struct BlurTaps { sum: f32, momentum: vec3f }
// `skipBodies`: taps inside an object are left out and the rest renormalized, as beside a fixed obstacle.
fn binomialTaps(centre: vec3i, spacing: i32, skipBodies: bool) -> BlurTaps {
  let taps = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
  var out = BlurTaps(0.0, vec3f(0.0));
  var weight = 0.0;
  for (var k = -2; k <= 2; k++) { for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
    let c = foldedVoxel(centre + vec3i(i, j, k) * spacing);
    let tapPos = F.volumeMin.xyz + (vec3f(c) + 0.5) * F.volumeMin.w;
    // Spread taps reach past the margin the glass folds: beyond a pane or under the floor they are left out instead.
    if (spacing > 1 && (any(tapPos.xz < F.tankMin.xz) || any(tapPos.xz > F.tankMax.xz) || tapPos.y < F.tankMin.y)) { continue; }
    if (skipBodies && insideBody(tapPos)) { continue; }
    let tap = taps[i + 2] * taps[j + 2] * taps[k + 2];
    weight += tap;
    let slot = voxelIndex(c) * 4u;
    out.sum += tap * f32(atomicLoad(&densityAcc[slot]));
    out.momentum += tap * vec3f(f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
  }}}
  let scale = select(0.0, 4096.0 / weight, weight > 0.5);
  return BlurTaps(out.sum * scale, out.momentum * scale);
}
fn bodyIndexAt(p: vec3f) -> i32 {
  for (var b = 0u; b < u32(F.tankMax.w); b++) {
    let body = bodies[b];
    if (body.velocity.w < 0.5) { continue; }
    let r = bodyRadius(body);
    if (distance(p, bodyCentre(body)) > SHAPE_BOUND * r) { continue; }
    if (shapeDistance(bodyVisual(body), bodyLocal(b, p)) < 0.0) { return i32(b); }
  }
  return -1;
}
fn insideBody(p: vec3f) -> bool { return bodyIndexAt(p) >= 0; }
// The 5x5x5 binomial is separable: x, y then z through two float buffers (blurX, blurY, blurZ). 15 reads per voxel
// instead of 125, which the finer surface (eight times the voxels) needs. foldedVoxel clamps each axis on its own.
// With the finer surface, the half-size voxels hold about one particle each: in flowing water the blurred field dipped
// under the iso-level here and there, air bubbles drawn inside the water (and a crumpled surface in the round bowl).
// The same blur again, its taps one solver cell apart (coarseX, coarseY, z in resolve), gives the solver-resolution
// field, the one drawn without the finer surface. Where it reads water here and two cells up (under the surface) the
// finer field is raised to it, so the voids between particles stay hidden as before; the surface, sheets and splashes
// keep the finer field.
@group(0) @binding(59) var<storage, read> blurIn: array<vec4f>;
@group(0) @binding(60) var<storage, read_write> blurOut: array<vec4f>;
@group(0) @binding(61) var<storage, read> coarseIn: array<f32>;
@group(0) @binding(62) var<storage, read_write> coarseOut: array<f32>;
const BINOMIAL5 = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
fn accumulated(c: vec3i) -> vec4f {
  let slot = voxelIndex(c) * 4u;
  return vec4f(f32(atomicLoad(&densityAcc[slot])), f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
}
@compute @workgroup_size(4, 4, 4)
fn blurX(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  var out = vec4f(0.0);
  for (var i = -2; i <= 2; i++) { out += BINOMIAL5[i + 2] * accumulated(foldedVoxel(vec3i(id) + vec3i(i, 0, 0))); }
  blurOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn blurY(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  var out = vec4f(0.0);
  for (var j = -2; j <= 2; j++) { out += BINOMIAL5[j + 2] * blurIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(0, j, 0)))]; }
  blurOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn blurZ(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  var out = vec4f(0.0);
  for (var k = -2; k <= 2; k++) { out += BINOMIAL5[k + 2] * blurIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(0, 0, k)))]; }
  blurOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn coarseX(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  var out = 0.0;
  let s = surfaceStride();
  for (var i = -2; i <= 2; i++) { out += BINOMIAL5[i + 2] * blurIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(i * s, 0, 0)))].x; }
  coarseOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn coarseY(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  var out = 0.0;
  let s = surfaceStride();
  for (var j = -2; j <= 2; j++) { out += BINOMIAL5[j + 2] * coarseIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(0, j * s, 0)))]; }
  coarseOut[voxelIndex(vec3i(id))] = out;
}
// The solver-resolution density at voxel `centre` (1 at rest).
fn coarseDensity(centre: vec3i, rest: f32) -> f32 {
  var out = 0.0;
  let s = surfaceStride();
  for (var k = -2; k <= 2; k++) { out += BINOMIAL5[k + 2] * coarseIn[voxelIndex(foldedVoxel(centre + vec3i(0, 0, k * s)))]; }
  return out / (4096.0 * 4096.0 * rest);
}
// 1 within a solver cell of an object's bound, 0 from two and a half cells.
fn bodyNearness(p: vec3f) -> f32 {
  var near = 0.0;
  for (var b = 0u; b < u32(F.tankMax.w); b++) {
    let body = bodies[b];
    if (body.velocity.w < 0.5) { continue; }
    let bound = bodyRadius(body) * select(SHAPE_BOUND, 1.0, bodyVisual(body) == 0u);
    let gap = distance(p, bodyCentre(body)) - bound;
    near = max(near, 1.0 - smoothstep(F.particle.w, 2.5 * F.particle.w, gap));
  }
  return near;
}
@compute @workgroup_size(4, 4, 4)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let d = dims();
  if (any(id >= d)) { return; }
  let rest = 8.0 * pow(F.volumeMin.w / F.particle.w, 3.0) * SPLAT_SCALE;
  let nObs = min(u32(F.obstacleCount.x), MAX_OBSTACLES);
  let stride = surfaceStride();
  var nearMask = 0u;
  let myPos = F.volumeMin.xyz + (vec3f(id) + 0.5) * F.volumeMin.w;
  if (nObs > 0u) {
    let pad = 2.6 * F.volumeMin.w * f32(stride);
    for (var o = 0u; o < nObs; o++) {
      if (all(abs(obstacleLocal(o, myPos)) <= F.obstacles[3u * o + 1u].xyz + pad)) {
        nearMask |= (1u << o);
      }
    }
  }
  if (nearMask == 0u) {
    let fine = blurIn[voxelIndex(vec3i(id))];
    var taps = BlurTaps(fine.x, fine.yzw);
    let near = bodyNearness(myPos);
    var underBody = 0.0;
    if (near > 0.0) {
      // Only under water (two cells up still reads water): at the waterline of a floating duck the spread taps and those
      // left out inside it raised the water against its side and left dark flecks on the surface around it.
      // Under a body resting on the floor two cells up is inside it, every tap was left out and the gap between its
      // underside and the tiles drew as an air pocket: the test looks past the body, from the first voxel above it.
      var probe = vec3i(id) + vec3i(0, 2 * stride, 0);
      for (var step = 0; step < 32 && insideBody(F.volumeMin.xyz + (vec3f(probe) + 0.5) * F.volumeMin.w); step++) {
        probe.y += stride;
      }
      let above = binomialTaps(probe, stride, true);
      underBody = above.sum / (4096.0 * rest);
      // Floating body (duck, boat): walking straight up exits into air above its top, leaving a mirror air pocket under
      // its submerged belly. If a body sits directly above this voxel and the water surrounding that body at the voxel's
      // height is submerged, fill the solver gap under its hull without touching the waterline outside it.
      if (underBody <= F.volumeDims.w) {
        var owner = bodyIndexAt(myPos);
        if (owner < 0) { owner = bodyIndexAt(myPos + vec3f(0.0, F.particle.w, 0.0)); }
        if (owner < 0) { owner = bodyIndexAt(myPos + vec3f(0.0, 2.0 * F.particle.w, 0.0)); }
        if (owner >= 0) {
          let body = bodies[u32(owner)];
          let centre = bodyCentre(body);
          let reach = bodyRadius(body) * select(SHAPE_BOUND, 1.0, bodyVisual(body) == 0u) + F.particle.w;
          let probeY = myPos.y;
          let dirs = array<vec2f, 4>(vec2f(1.0, 0.0), vec2f(-1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, -1.0));
          var sideSum = 0.0;
          var wetSides = 0u;
          var validSides = 0u;
          for (var s = 0; s < 4; s++) {
            let sidePos = vec3f(centre.x + dirs[s].x * reach, probeY, centre.z + dirs[s].y * reach);
            if (any(sidePos.xz < F.tankMin.xz) || any(sidePos.xz > F.tankMax.xz) || sidePos.y < F.tankMin.y || sidePos.y > F.tankMax.y) { continue; }
            validSides += 1u;
            let sideVoxel = foldedVoxel(vec3i(floor((sidePos - F.volumeMin.xyz) / F.volumeMin.w)));
            let sideRho = blurIn[voxelIndex(sideVoxel)].x / (4096.0 * rest);
            if (sideRho > F.volumeDims.w) {
              sideSum += sideRho;
              wetSides += 1u;
            }
          }
          if (wetSides > 0u && wetSides * 2u >= validSides) {
            underBody = sideSum / f32(wetSides);
          }
        }
      }
      if (underBody > F.volumeDims.w) {
        let coarse = binomialTaps(vec3i(id), stride, true);
        taps = BlurTaps(mix(taps.sum, coarse.sum, near), mix(taps.momentum, coarse.momentum, near));
        // The thin gap under a resting body holds no particle at all (its cells are solid for the solver): left empty,
        // it drew a dull slab under the stone. Beside a body and under water, the voxel reads at least the water above.
        underBody = near * min(underBody, 1.0);
      } else {
        underBody = 0.0;
      }
    }
    let sum = taps.sum;
    let momentum = taps.momentum;
    let velocity = select(vec3f(0.0), momentum / MOMENTUM_SCALE / (sum / SPLAT_SCALE), sum > 0.01 * SPLAT_SCALE);
    var density = max(sum / (4096.0 * rest), underBody);
    if (stride > 1) {
      let bulk = coarseDensity(vec3i(id), rest);
      if (bulk >= F.volumeDims.w && coarseDensity(vec3i(id) + vec3i(0, 2 * stride, 0), rest) >= F.volumeDims.w) {
        density = max(density, bulk);
      }
    }
    textureStore(volumeOut, vec3i(id), vec4f(levelled(myPos, density), velocity));
    return;
  }
  // Near fixed stone/basin obstacles: normalized 3x3x3 convolution testing only the local obstacle bitmask.
  // Keeps water dead flat up to every stone wall & floor without bleeding across thin walls or hurting frame rate.
  let here = nearObstacleTaps(vec3i(id), nearMask, nObs, stride);
  let velocity = select(vec3f(0.0), here.momentum / MOMENTUM_SCALE / (here.sum / SPLAT_SCALE), here.sum > 0.01 * SPLAT_SCALE);
  var densityVal = select(0.0, here.sum / (max(here.weight, 1.0) * rest), here.weight > 0.5);
  // O3: the solver packs particles against a solid face, most just under the surface (twice the rest density beside
  // the partition of the communicating vessels while the water flows), and density read as height drew the water 4 to
  // 7 mm above the solver's level there, a lip climbing the wall. The densest of the BULK_DEPTH voxels below in the same
  // column says how packed it is: denser than at rest, it scales this voxel down (never up: near the floor, under an
  // overhang or in air the voxels below read less). Only under the free surface (little water two voxels up): deeper,
  // the flow through a hole packs particles too, and scaling there drew air pockets in the water.
  let over = nearObstacleTaps(vec3i(id) + vec3i(0, 2 * stride, 0), nearMask, nObs, stride);
  if (over.weight <= 0.5 || over.sum / (over.weight * rest) < 0.5 * F.volumeDims.w) {
    var packed = 1.0;
    for (var below = 1; below <= BULK_DEPTH; below++) {
      let deep = nearObstacleTaps(vec3i(id) - vec3i(0, below * stride, 0), nearMask, nObs, stride);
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
// The 3x3x3 binomial taps around voxel `centre`, `spacing` voxels apart (one solver cell), that lie outside the nearby
// obstacles (a tap counts as blocked from 0.05 voxel inside one), their weight, and the mean xz of those taps.
fn nearObstacleTaps(centre: vec3i, nearMask: u32, nObs: u32, spacing: i32) -> ObstacleTaps {
  let taps3 = array<f32, 3>(1.0, 2.0, 1.0);
  var out = ObstacleTaps(0.0, 0.0, vec3f(0.0), vec2f(0.0));
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let c = foldedVoxel(centre + vec3i(i, j, k) * spacing);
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
// The median of the solver's wet columns over 7 x 7 around each one finds the basin (the columns along a pane read
// 3.5 mm low, those cut by an obstacle wander by centimetres). The level set is flat once the water has calmed, but stood 1 to 4 mm off the water's volume, quantised to the cell,
// and a boulder raised it by 6.8 or 10.8 mm instead of 8.9 (journal/O3.md). Each column's particle count at rest density
// (massLevels, apic3d.wgsl massLevel: level, open area) holds the right volume but scatters by ±3 to 5 mm as the packing
// does, and water kept off the panes swells the columns in the middle: the drawn level is the mean of those levels,
// weighted by area, over 17 x 17 blocks of 4 x 4 columns, among the blocks whose mean level set lies within half a cell
// of this column's median: one basin, not the next one over a partition. Where those weigh less than 12 columns (a
// narrow basin, or no levels) the median stands alone. One column in two left the mean 0.3 mm off.
const CALM_WINDOW = 3;
const CALM_BLOCK = 4;
const CALM_BLOCK_WINDOW = 8;
const CALM_MASS_WEIGHT = 12.0;
// Particles trapped against a fixed box (beside the partition of the communicating vessels: 13 to 40 cm of water in a
// column of 10) are no water anyone sees: a column whose volume level stands more than a cell and a half from its level
// set is left out. Water over a boulder stands within one.
const CALM_MASS_OUTLIER = 1.5;
@group(0) @binding(58) var<storage, read_write> calmLevels: array<f32>;
@group(0) @binding(63) var<storage, read> massLevels: array<vec2f>;
// Per block: area-weighted sum of the volume levels, their weight, sum of the level set, columns.
@group(0) @binding(64) var<storage, read_write> calmBlocks: array<vec4f>;
fn calmBlockDims() -> vec2i { return (vec2i(R.surfaceDims.xy) + CALM_BLOCK - 1) / CALM_BLOCK; }
@compute @workgroup_size(8, 8)
fn calmMassBlocks(@builtin(global_invocation_id) id: vec3u) {
  let blocks = calmBlockDims();
  let b = vec2i(id.xy);
  if (any(b >= blocks)) { return; }
  let dims = vec2i(R.surfaceDims.xy);
  let stride = u32(R.surface.w);
  let massStride = ((u32(dims.x) * 8u + 255u) / 256u) * 32u; // rows copied at 256-byte pitch, 8 bytes a column
  var sums = vec4f(0.0);
  for (var k = 0; k < CALM_BLOCK; k++) { for (var i = 0; i < CALM_BLOCK; i++) {
    let o = b * CALM_BLOCK + vec2i(i, k);
    if (any(o >= dims)) { continue; }
    let h = surfaceHeights[u32(o.x) + u32(o.y) * stride];
    let mass = massLevels[u32(o.x) + u32(o.y) * massStride];
    if (h < 0.0 || mass.x < 0.0 || abs(mass.x - h) > CALM_MASS_OUTLIER * R.surface.z) { continue; }
    sums += vec4f(mass.x * mass.y, mass.y, h, 1.0);
  }}
  calmBlocks[u32(b.x) + u32(b.y) * u32(blocks.x)] = sums;
}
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
  let median = select(values[n / 2], 0.5 * (values[n / 2 - 1] + values[n / 2]), n % 2 == 0);
  let blocks = calmBlockDims();
  let home = c / CALM_BLOCK;
  var sum = 0.0;
  var weight = 0.0;
  for (var z = max(home.y - CALM_BLOCK_WINDOW, 0); z <= min(home.y + CALM_BLOCK_WINDOW, blocks.y - 1); z++) {
    for (var x = max(home.x - CALM_BLOCK_WINDOW, 0); x <= min(home.x + CALM_BLOCK_WINDOW, blocks.x - 1); x++) {
      let block = calmBlocks[u32(x) + u32(z) * u32(blocks.x)];
      if (block.w < 1.0 || abs(block.z / block.w - median) > 0.5 * R.surface.z) { continue; }
      sum += block.x;
      weight += block.y;
    }
  }
  calmLevels[index] = select(median, sum / max(weight, 1e-6), weight >= CALM_MASS_WEIGHT);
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
