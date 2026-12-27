// ---------- density volume ----------
@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let world = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let velocity = particles[id.x * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  if (vessel()) {
    // A round wall mirrors on a circle, on every side. Further out than what it mirrors, the image counts for a little
    // more, so that the water beyond the glass is as dense as before it.
    splatShare(world, velocity, 1.0, false);
    let off = world.xz - bowlCentre().xz; let r = length(off);
    if (world.y < F.tankMax.y && bowlRadius() - r < GHOST_VOXELS * F.volumeMin.w * f32(surfaceStride())) {
      let normal = off / r; let mirrored = bowlCentre().xz + normal * (2.0 * bowlRadius() - r); let turned = reflect(velocity.xz, normal);
      splatShare(vec3f(mirrored.x, world.y, mirrored.y), vec3f(turned.x, velocity.y, turned.y), 2.0 * bowlRadius() / r - 1.0, true);
    }
    return;
  }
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
fn splatAt(world: vec3f, velocity: vec3f) { splatShare(world, velocity, 1.0, false); }
// An image does not fold back at the low walls, as the water itself does there.
fn splatShare(world: vec3f, velocity: vec3f, share: f32, image: bool) {
  let q = (world - F.volumeMin.xyz) / F.volumeMin.w;
  let cell = floor(q);
  let f = q - cell - 0.5;
  let w = array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let base = vec3i(cell) - 1;
  let d = vec3i(dims());
  for (var k = 0; k < 3; k++) { for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    let c = max(base + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    if (image && (base.x + i < MARGIN || base.z + k < MARGIN)) { continue; }
    let weight = w[i].x * w[j].y * w[k].z * share;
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
// R8 (Yu & Turk 2013): anisotropic density accumulator (1 i32/voxel), written by anisoSplat when F.calmLevel.z > 0.
@group(0) @binding(65) var<storage, read_write> anisoAcc: array<atomic<i32>>;
const BINOMIAL5 = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
const BINOMIAL3 = array<f32, 5>(0.0, 4.0, 8.0, 4.0, 0.0); // sum = 16, matches BINOMIAL5's 4096 normalization

// R8: deterministic 4-sweep cyclic Jacobi eigendecomposition of a 3x3 symmetric covariance matrix.
struct Eigen3 { values: vec3f, basis: mat3x3f }
fn jacobiEigen3x3(c00: f32, c11: f32, c22: f32, c01: f32, c02: f32, c12: f32) -> Eigen3 {
  var a00 = c00; var a11 = c11; var a22 = c22;
  var a01 = c01; var a02 = c02; var a12 = c12;
  var v = mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
  for (var sweep = 0; sweep < 4; sweep++) {
    // Pair (0, 1)
    if (abs(a01) > 1e-7) {
      let tau = (a11 - a00) / (2.0 * a01);
      let t = select(-1.0 / (-tau + sqrt(1.0 + tau * tau)), 1.0 / (tau + sqrt(1.0 + tau * tau)), tau >= 0.0);
      let c = inverseSqrt(1.0 + t * t); let s = t * c;
      a00 -= t * a01; a11 += t * a01; a01 = 0.0;
      let n02 = c * a02 - s * a12; let n12 = s * a02 + c * a12; a02 = n02; a12 = n12;
      let v0 = v[0]; let v1 = v[1]; v[0] = c * v0 - s * v1; v[1] = s * v0 + c * v1;
    }
    // Pair (0, 2)
    if (abs(a02) > 1e-7) {
      let tau = (a22 - a00) / (2.0 * a02);
      let t = select(-1.0 / (-tau + sqrt(1.0 + tau * tau)), 1.0 / (tau + sqrt(1.0 + tau * tau)), tau >= 0.0);
      let c = inverseSqrt(1.0 + t * t); let s = t * c;
      a00 -= t * a02; a22 += t * a02; a02 = 0.0;
      let n01 = c * a01 - s * a12; let n12 = s * a01 + c * a12; a01 = n01; a12 = n12;
      let v0 = v[0]; let v2 = v[2]; v[0] = c * v0 - s * v2; v[2] = s * v0 + c * v2;
    }
    // Pair (1, 2)
    if (abs(a12) > 1e-7) {
      let tau = (a22 - a11) / (2.0 * a12);
      let t = select(-1.0 / (-tau + sqrt(1.0 + tau * tau)), 1.0 / (tau + sqrt(1.0 + tau * tau)), tau >= 0.0);
      let c = inverseSqrt(1.0 + t * t); let s = t * c;
      a11 -= t * a12; a22 += t * a12; a12 = 0.0;
      let n01 = c * a01 - s * a02; let n02 = s * a01 + c * a02; a01 = n01; a02 = n02;
      let v1 = v[1]; let v2 = v[2]; v[1] = c * v1 - s * v2; v[2] = s * v1 + c * v2;
    }
  }
  return Eigen3(max(vec3f(a00, a11, a22), vec3f(1e-5)), v);
}

fn splatAnisoIso(q: vec3f) {
  let cell = floor(q);
  let f = q - cell - 0.5;
  let w = array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let base = vec3i(cell) - 1;
  let d = vec3i(dims());
  for (var k = 0; k < 3; k++) { for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    let c = max(base + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    let weight = w[i].x * w[j].y * w[k].z;
    atomicAdd(&anisoAcc[voxelIndex(c)], i32(round(weight * SPLAT_SCALE)));
  }}}
}

fn splatAnisoEllipsoid(q: vec3f, basis: mat3x3f, invSigma: vec3f) {
  let centre = vec3i(floor(q));
  let d = vec3i(dims());
  let r2Max = 2.25; // radius 1.5 voxels in transformed space
  // Fast single-pass 3x3x3 path for flat surfaces & thin sheets (sigma <= 1.43); 5x5x5 only for elongated jets.
  if (all(invSigma >= vec3f(0.70))) {
    var wBuf: array<f32, 27>;
    var wSum = 0.0;
    var idx = 0u;
    for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
      let c = max(centre + vec3i(i, j, k), vec3i(MARGIN));
      var w = 0.0;
      if (all(c >= vec3i(0)) && all(c < d)) {
        let delta = vec3f(centre + vec3i(i, j, k)) + 0.5 - q;
        let u = vec3f(dot(delta, basis[0]), dot(delta, basis[1]), dot(delta, basis[2])) * invSigma;
        let d2 = dot(u, u);
        if (d2 < r2Max) { let t = 1.0 - d2 / r2Max; w = t * t; }
      }
      wBuf[idx] = w; wSum += w; idx += 1u;
    }}}
    if (wSum <= 1e-6) { splatAnisoIso(q); return; }
    let scale = SPLAT_SCALE / wSum;
    idx = 0u;
    for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
      let w = wBuf[idx]; idx += 1u;
      if (w > 0.0) {
        let c = max(centre + vec3i(i, j, k), vec3i(MARGIN));
        atomicAdd(&anisoAcc[voxelIndex(c)], i32(round(w * scale)));
      }
    }}}
    return;
  }
  var wSum = 0.0;
  for (var k = -2; k <= 2; k++) { for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
    let c = max(centre + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    let delta = vec3f(centre + vec3i(i, j, k)) + 0.5 - q;
    let u = vec3f(dot(delta, basis[0]), dot(delta, basis[1]), dot(delta, basis[2])) * invSigma;
    let d2 = dot(u, u);
    if (d2 < r2Max) {
      let t = 1.0 - d2 / r2Max;
      wSum += t * t;
    }
  }}}
  if (wSum <= 1e-6) { splatAnisoIso(q); return; }
  let scale = SPLAT_SCALE / wSum;
  for (var k = -2; k <= 2; k++) { for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
    let c = max(centre + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    let delta = vec3f(centre + vec3i(i, j, k)) + 0.5 - q;
    let u = vec3f(dot(delta, basis[0]), dot(delta, basis[1]), dot(delta, basis[2])) * invSigma;
    let d2 = dot(u, u);
    if (d2 < r2Max) {
      let t = 1.0 - d2 / r2Max;
      atomicAdd(&anisoAcc[voxelIndex(c)], i32(round(t * t * scale)));
    }
  }}}
}

// R8: grid-accelerated Yu & Turk (2013) anisotropic splat. Bulk interior particles fast-path to isotropic B-spline;
// surface/sheet/jet particles extract 3x3 covariance from the 3x3x3 densityAcc stencil and splat volume-normalized ellipsoids.
@compute @workgroup_size(64)
fn anisoSplat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let maxRatio = max(F.calmLevel.z, 1.0);
  let world = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let q0 = (world - F.volumeMin.xyz) / F.volumeMin.w;
  let c0 = vec3i(floor(q0));
  let d = vec3i(dims());
  let restCell = 8.0 * pow(F.volumeMin.w / F.particle.w, 3.0) * SPLAT_SCALE;

  var massSum = 0.0;
  var meanPos = vec3f(0.0);
  var allFull = true;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let nb = foldedVoxel(c0 + vec3i(i, j, k));
    let m = f32(atomicLoad(&densityAcc[voxelIndex(nb) * 4u]));
    if (m < 0.72 * restCell) { allFull = false; }
    if (m > 0.0) {
      massSum += m;
      meanPos += m * (vec3f(c0 + vec3i(i, j, k)) + 0.5);
    }
  }}}

  let near = F.tankMax.xz - world.xz < vec2f(GHOST_VOXELS * F.volumeMin.w * f32(surfaceStride()));
  let image = 2.0 * F.tankMax.xz - world.xz;

  // Bulk interior or isolated droplet: keep exact isotropic quadratic B-spline.
  if (allFull || massSum < 2.0 * SPLAT_SCALE) {
    for (var m = 0u; m < 4u; m++) {
      let flip = vec2<bool>((m & 1u) != 0u, (m & 2u) != 0u);
      if (any(flip & !near)) { continue; }
      let xz = select(world.xz, image, flip);
      splatAnisoIso((vec3f(xz.x, world.y, xz.y) - F.volumeMin.xyz) / F.volumeMin.w);
    }
    return;
  }

  let mu = meanPos / massSum;
  var c00 = 0.0; var c11 = 0.0; var c22 = 0.0;
  var c01 = 0.0; var c02 = 0.0; var c12 = 0.0;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let nb = foldedVoxel(c0 + vec3i(i, j, k));
    let m = f32(atomicLoad(&densityAcc[voxelIndex(nb) * 4u]));
    if (m > 0.0) {
      let r = (vec3f(c0 + vec3i(i, j, k)) + 0.5) - mu;
      c00 += m * r.x * r.x; c11 += m * r.y * r.y; c22 += m * r.z * r.z;
      c01 += m * r.x * r.y; c02 += m * r.x * r.z; c12 += m * r.y * r.z;
    }
  }}}
  let invM = 1.0 / massSum;
  let eig = jacobiEigen3x3(c00 * invM, c11 * invM, c22 * invM, c01 * invM, c02 * invM, c12 * invM);
  let s = sqrt(eig.values);
  let sMax = max(s.x, max(s.y, s.z));
  let sClamped = max(s, vec3f(sMax / maxRatio));
  let geomMean = pow(sClamped.x * sClamped.y * sClamped.z, 1.0 / 3.0);
  let sigma = sClamped / max(geomMean, 1e-4);
  let invSigma = 1.0 / sigma;
  // Yu & Turk Laplacian position smoothing (conservative lambda = 0.35).
  let qSmooth = mix(q0, mu, 0.35);
  let wSmooth = F.volumeMin.xyz + qSmooth * F.volumeMin.w;

  for (var m = 0u; m < 4u; m++) {
    let flip = vec2<bool>((m & 1u) != 0u, (m & 2u) != 0u);
    if (any(flip & !near)) { continue; }
    let xz = select(wSmooth.xz, 2.0 * F.tankMax.xz - wSmooth.xz, flip);
    var b = eig.basis;
    if (flip.x) { b[0].x = -b[0].x; b[1].x = -b[1].x; b[2].x = -b[2].x; }
    if (flip.y) { b[0].z = -b[0].z; b[1].z = -b[1].z; b[2].z = -b[2].z; }
    splatAnisoEllipsoid((vec3f(xz.x, wSmooth.y, xz.y) - F.volumeMin.xyz) / F.volumeMin.w, b, invSigma);
  }
}

fn accumulated(c: vec3i) -> vec4f {
  let slot = voxelIndex(c) * 4u;
  let rho = select(f32(atomicLoad(&densityAcc[slot])), f32(atomicLoad(&anisoAcc[voxelIndex(c)])), F.calmLevel.z > 0.5);
  return vec4f(rho, f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
}
@compute @workgroup_size(4, 4, 4)
fn blurX(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  let aniso = F.calmLevel.z > 0.5;
  var out = vec4f(0.0);
  for (var i = -2; i <= 2; i++) {
    let v = accumulated(foldedVoxel(vec3i(id) + vec3i(i, 0, 0)));
    let wRho = select(BINOMIAL5[i + 2], BINOMIAL3[i + 2], aniso);
    out.x += wRho * v.x;
    out = vec4f(out.x, out.yzw + BINOMIAL5[i + 2] * v.yzw);
  }
  blurOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn blurY(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  let aniso = F.calmLevel.z > 0.5;
  var out = vec4f(0.0);
  for (var j = -2; j <= 2; j++) {
    let v = blurIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(0, j, 0)))];
    let wRho = select(BINOMIAL5[j + 2], BINOMIAL3[j + 2], aniso);
    out.x += wRho * v.x;
    out = vec4f(out.x, out.yzw + BINOMIAL5[j + 2] * v.yzw);
  }
  blurOut[voxelIndex(vec3i(id))] = out;
}
@compute @workgroup_size(4, 4, 4)
fn blurZ(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= dims())) { return; }
  let aniso = F.calmLevel.z > 0.5;
  var out = vec4f(0.0);
  for (var k = -2; k <= 2; k++) {
    let v = blurIn[voxelIndex(foldedVoxel(vec3i(id) + vec3i(0, 0, k)))];
    let wRho = select(BINOMIAL5[k + 2], BINOMIAL3[k + 2], aniso);
    out.x += wRho * v.x;
    out = vec4f(out.x, out.yzw + BINOMIAL5[k + 2] * v.yzw);
  }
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
// The density of the water around a body, read past it from voxel `id` near one; 0 where the voxel is not under water.
// `nObs` > 0: beside fixed obstacles, whose taps are left out too.
fn waterAroundBody(id: vec3u, myPos: vec3f, nearMask: u32, nObs: u32, stride: i32, rest: f32) -> f32 {
  var underBody = 0.0;
  // Only under water (two cells up still reads water): at the waterline of a floating duck the spread taps and those
  // left out inside it raised the water against its side and left dark flecks on the surface around it.
  // Under a body resting on the floor two cells up is inside it, every tap was left out and the gap between its
  // underside and the tiles drew as an air pocket: the test looks past the body, from the first voxel above it.
  var probe = vec3i(id) + vec3i(0, 2 * stride, 0);
  for (var step = 0; step < 32 && insideBody(F.volumeMin.xyz + (vec3f(probe) + 0.5) * F.volumeMin.w); step++) {
    probe.y += stride;
  }
  if (nObs == 0u && nearMask == 0u) {
    underBody = binomialTaps(probe, stride, true).sum / (4096.0 * rest);
  } else {
    let above = nearObstacleTaps(probe, nearMask, nObs, stride, true);
    if (above.weight > 0.5) { underBody = above.sum / (above.weight * rest); }
  }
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
  return select(0.0, underBody, underBody > F.volumeDims.w);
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
      if (all(abs(obstacleLocal(o, shownAt(myPos))) <= F.obstacles[3u * o + 1u].xyz + pad)) {
        nearMask |= (1u << o);
      }
    }
  }
  if (insideRock(myPos, 2.6 * F.volumeMin.w * f32(stride))) { nearMask |= 1u << ROCK_ID; }
  if (behindPlate(myPos, 2.6 * F.volumeMin.w * f32(stride))) { nearMask |= 1u << PLATE_ID; }
  if (nearMask == 0u) {
    let fine = blurIn[voxelIndex(vec3i(id))];
    var taps = BlurTaps(fine.x, fine.yzw);
    let near = bodyNearness(myPos);
    var underBody = 0.0;
    if (near > 0.0) {
      underBody = waterAroundBody(id, myPos, 0u, 0u, stride, rest);
      if (underBody > 0.0) {
        let coarse = binomialTaps(vec3i(id), stride, true);
        taps = BlurTaps(mix(taps.sum, coarse.sum, near), mix(taps.momentum, coarse.momentum, near));
        // The thin gap under a resting body holds no particle at all (its cells are solid for the solver): left empty,
        // it drew a dull slab under the stone. Beside a body and under water, the voxel reads at least the water above.
        underBody = near * min(underBody, 1.0);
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
  // A body near the wall and under water, as above: its inside is no air, and the voxel reads at least the water around
  // it (a pebble resting beside a pane drew an air pocket between the two).
  let near = bodyNearness(myPos);
  var underBody = 0.0;
  if (near > 0.0) { underBody = near * min(waterAroundBody(id, myPos, nearMask, nObs, stride, rest), 1.0); }
  let submerged = underBody > 0.0;
  let here = nearObstacleTaps(vec3i(id), nearMask, nObs, stride, submerged);
  let velocity = select(vec3f(0.0), here.momentum / MOMENTUM_SCALE / (here.sum / SPLAT_SCALE), here.sum > 0.01 * SPLAT_SCALE);
  var densityVal = select(0.0, here.sum / (max(here.weight, 1.0) * rest), here.weight > 0.5);
  // O3: the solver packs particles against a solid face, most just under the surface (twice the rest density beside
  // the partition of the communicating vessels while the water flows), and density read as height drew the water 4 to
  // 7 mm above the solver's level there, a lip climbing the wall. The densest of the BULK_DEPTH voxels below in the same
  // column says how packed it is: denser than at rest, it scales this voxel down (never up: near the floor, under an
  // overhang or in air the voxels below read less). Only under the free surface (little water two voxels up): deeper,
  // the flow through a hole packs particles too, and scaling there drew air pockets in the water.
  let over = nearObstacleTaps(vec3i(id) + vec3i(0, 2 * stride, 0), nearMask, nObs, stride, false);
  if (!submerged && (over.weight <= 0.5 || over.sum / (over.weight * rest) < 0.5 * F.volumeDims.w)) {
    var packed = 1.0;
    for (var below = 1; below <= BULK_DEPTH; below++) {
      let deep = nearObstacleTaps(vec3i(id) - vec3i(0, below * stride, 0), nearMask, nObs, stride, false);
      if (deep.weight > 0.5) { packed = max(packed, deep.sum / (deep.weight * rest)); }
    }
    densityVal /= packed;
  }
  densityVal = max(densityVal, underBody);
  // Inside an obstacle the voxel carries the water beside it (its unblocked taps), levelled at that water's column: the
  // surface then meets the face at the level it has beside it. Rays never march inside the solid; its faces sample it.
  var inObstacle = false;
  for (var o = 0u; o < nObs; o++) {
    if ((nearMask & (1u << o)) != 0u && all(abs(obstacleLocal(o, shownAt(myPos))) <= F.obstacles[3u * o + 1u].xyz)) {
      inObstacle = true;
    }
  }
  if ((nearMask & (1u << ROCK_ID)) != 0u && insideRock(myPos, 0.0)) { inObstacle = true; }
  if ((nearMask & (1u << PLATE_ID)) != 0u && behindPlate(myPos, 0.0)) { inObstacle = true; }
  let column = select(myPos.xz, here.centroid, inObstacle && here.weight > 0.5);
  textureStore(volumeOut, vec3i(id), vec4f(levelled(vec3f(column.x, myPos.y, column.y), densityVal), velocity));
}
// The piston of the waves is a wall like the others, that moves: without this the blur mixed in the void behind it and the
// water was drawn rounded off along it, a finger short of the plate (seen in the clay and particles views, 27 December).
const PLATE_ID = 9u; // after the boxes and the rock
fn behindPlate(p: vec3f, margin: f32) -> bool { return F.waveMaker.z > 0.5 && p.x - plateHi().x <= margin; }
const BULK_DEPTH = 3;
struct ObstacleTaps { sum: f32, weight: f32, momentum: vec3f, centroid: vec2f }
// The 3x3x3 binomial taps around voxel `centre`, `spacing` voxels apart (one solver cell), that lie outside the nearby
// obstacles (a tap counts as blocked from 0.05 voxel inside one) and, with `skipBodies`, outside the objects; their
// weight, and the mean xz of those taps.
fn nearObstacleTaps(centre: vec3i, nearMask: u32, nObs: u32, spacing: i32, skipBodies: bool) -> ObstacleTaps {
  let taps3 = array<f32, 3>(1.0, 2.0, 1.0);
  var out = ObstacleTaps(0.0, 0.0, vec3f(0.0), vec2f(0.0));
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let c = foldedVoxel(centre + vec3i(i, j, k) * spacing);
    let tapPos = F.volumeMin.xyz + (vec3f(c) + 0.5) * F.volumeMin.w;
    var blocked = ((nearMask & (1u << ROCK_ID)) != 0u && insideRock(tapPos, -0.05 * F.volumeMin.w))
      || ((nearMask & (1u << PLATE_ID)) != 0u && behindPlate(tapPos, -0.05 * F.volumeMin.w));
    for (var o = 0u; o < nObs; o++) {
      if ((nearMask & (1u << o)) == 0u) { continue; }
      if (all(abs(obstacleLocal(o, shownAt(tapPos))) <= F.obstacles[3u * o + 1u].xyz - 0.05 * F.volumeMin.w)) {
        blocked = true;
        break;
      }
    }
    if (blocked || (skipBodies && insideBody(tapPos))) { continue; }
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
