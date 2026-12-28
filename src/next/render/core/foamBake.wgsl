// GPU start-up baker for opt-in bubble-raft foam (?foam=bubbles).
//
// Adapted from Swash by Zicore (src/render/foam/foamBake.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-bake-wgsl.js), MIT.
// Produces tileable height, disc-offset and CDF-ranked pop-order textures for dense small bubbles
// (layer 0, raft) and sparse larger bubbles (layer 1, dome), plus a full box-filtered mip chain.

struct FoamBakeParams {
  grid: u32,
  size: u32,
  salt: u32,
  solidOnly: f32,
  rMin: f32,
  rMax: f32,
  rPow: f32,
  keep: f32,
  contact: f32,
  attract: f32,
  reach: f32,
  roam: f32,
  cluster: f32,
  clusterFreq: f32,
  pad0: f32,
  pad1: f32,
}

@group(0) @binding(0) var<uniform> P: FoamBakeParams;
@group(0) @binding(1) var<storage, read> discsIn: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> discsOut: array<vec4f>;
@group(0) @binding(3) var raw: texture_2d<f32>;
@group(0) @binding(4) var rawOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var<storage, read_write> bins: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> cdfOut: array<f32>;
@group(0) @binding(7) var<storage, read> cdf: array<f32>;
@group(0) @binding(8) var dst: texture_storage_2d<rgba16float, write>;

const FOAM_BINS: u32 = 4096u;

fn foamPcg(v: vec3u) -> vec3u {
  var x = v * 1664525u + 1013904223u;
  x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y;
  x ^= x >> vec3u(16u);
  x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y;
  return x;
}

fn foamRand3(c: vec2u, key: u32) -> vec3f {
  return vec3f(foamPcg(vec3u(c, key + P.salt * 7919u)) >> vec3u(8u)) / 16777216.0;
}

fn foamNoise(p: vec2f, period: u32, key: u32) -> f32 {
  let c = floor(p);
  let f = p - c;
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var s = 0.0;
  for (var k = 0u; k < 4u; k++) {
    let o = vec2u(k & 1u, k >> 1u);
    let cell = vec2u((vec2i(c) + vec2i(o) + vec2i(i32(period) * 64)) % vec2i(i32(period)));
    let a = foamRand3(cell, key).x * 6.2831853;
    let g = dot(vec2f(cos(a), sin(a)), f - vec2f(o));
    let u = mix(1.0 - w, w, vec2f(o));
    s += g * u.x * u.y;
  }
  return s * 1.55;
}

fn foamIndex(c: vec2i) -> u32 {
  let g = i32(P.grid);
  let w = ((c % vec2i(g)) + vec2i(g)) % vec2i(g);
  return u32(w.y * g + w.x);
}

fn foamShift(c: vec2i) -> vec2f {
  let g = f32(P.grid);
  return floor(vec2f(c) / g) * g;
}

@compute @workgroup_size(8, 8)
fn seed(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.grid))) { return; }
  let a = foamRand3(id.xy, 11u);
  let b = foamRand3(id.xy, 23u);
  let cl = 0.5 + 0.5 * foamNoise((vec2f(id.xy) + 0.5) * P.clusterFreq / f32(P.grid), u32(P.clusterFreq), 5u);
  let alive = b.x < P.keep * mix(1.0, 2.0 * cl * cl * 1.6, P.cluster);
  let r = P.rMin + (P.rMax - P.rMin) * pow(a.z, P.rPow);
  discsOut[id.y * P.grid + id.x] = vec4f(vec2f(id.xy) + 0.5 + (a.xy - 0.5) * 0.95, select(0.0, r, alive), b.y);
}

@compute @workgroup_size(8, 8)
fn relax(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.grid))) { return; }
  let i = id.y * P.grid + id.x;
  let me = discsIn[i];
  if (me.z <= 0.0) { discsOut[i] = me; return; }
  var push = vec2f(0.0);
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      if (x == 0 && y == 0) { continue; }
      let c = vec2i(id.xy) + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      if (o.z <= 0.0) { continue; }
      let d = me.xy - (o.xy + foamShift(c));
      let l = max(length(d), 1e-4);
      let touch = (me.z + o.z) * P.contact;
      let share = (o.z * o.z) / (me.z * me.z + o.z * o.z);
      if (l < touch) {
        push += (d / l) * (touch - l) * share;
      } else if (l < touch + P.reach) {
        push -= (d / l) * P.attract * min(l - touch, 0.15) * share;
      }
    }
  }
  let home = vec2f(id.xy) + 0.5;
  let p = me.xy + clamp(push * 0.55, vec2f(-0.25), vec2f(0.25));
  discsOut[i] = vec4f(home + clamp(p - home, vec2f(-P.roam), vec2f(P.roam)), me.zw);
}

@compute @workgroup_size(8, 8)
fn separate(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.grid))) { return; }
  let i = id.y * P.grid + id.x;
  var me = discsIn[i];
  if (me.z > 0.0) {
    let origR = me.z;
    for (var y = -3; y <= 3; y++) {
      for (var x = -3; x <= 3; x++) {
        let c = vec2i(id.xy) + vec2i(x, y);
        let k = foamIndex(c);
        let o = discsIn[k];
        if (o.z <= 0.0 || k == i || o.z < origR || (o.z == origR && k < i)) { continue; }
        me.z = min(me.z, length(me.xy - o.xy - foamShift(c)) * 0.985 - o.z);
      }
    }
    if (me.z < P.rMin * 0.7) { me.z = 0.0; }
  }
  discsOut[i] = me;
}

// Writes raw spherical-cap height (R), normalized radial disc offset bd/br (G,B), and raw pop order (A).
@compute @workgroup_size(8, 8)
fn raster_raft(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let g = f32(P.grid);
  let p = (vec2f(id.xy) + 0.5) / f32(P.size) * g;
  let cell = vec2i(floor(p));
  var best = -1e9;
  var bd = vec2f(0.0);
  var br = 1.0;
  var bc = vec2f(0.0);
  var bw = 0.0;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      if (o.z <= 0.0) { continue; }
      let ctr = o.xy + foamShift(c);
      let d = p - ctr;
      let q = o.z * o.z - dot(d, d);
      if (q > best) { best = q; bd = d; br = o.z; bc = ctr; bw = o.w; }
    }
  }
  var rho = length(bd) / br;
  var n = bd / br;
  if (rho > 1.0) { n = n / rho; rho = 1.0; }
  let capR = 1.116;
  let cap = (sqrt(max(capR * capR - rho * rho, 0.0)) - (capR - 0.62)) / 0.62;
  let h = max(cap, 0.0) * br / P.rMax;
  let uv = fract(bc / g);
  let patchy = foamNoise(uv * 26.0, 26u, 31u) + foamNoise(uv * 71.0, 71u, 37u) * 0.8;
  // Small bubbles pop first (higher raw rank value popped later; smaller br lowers order so rank runs 0..1).
  let order = bw + patchy * 0.62 - (br - P.rMin) / max(P.rMax - P.rMin, 1e-4) * 0.45;
  textureStore(rawOut, vec2i(id.xy), vec4f(h, n, order * 0.26 + 0.37));
}

@compute @workgroup_size(8, 8)
fn histogram(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let t = textureLoad(raw, vec2i(id.xy), 0);
  if (P.solidOnly > 0.5 && t.x <= 0.0) { return; }
  atomicAdd(&bins[u32(clamp(t.w, 0.0, 0.99999) * f32(FOAM_BINS))], 1u);
}

@compute @workgroup_size(1)
fn cumulate() {
  var total = 0u;
  for (var i = 0u; i < FOAM_BINS; i++) { total += atomicLoad(&bins[i]); }
  var run = 0u;
  for (var i = 0u; i < FOAM_BINS; i++) {
    run += atomicLoad(&bins[i]);
    atomicStore(&bins[i], run);
  }
  let w = 48;
  for (var i = 0; i <= i32(FOAM_BINS); i++) {
    var sum = 0.0;
    for (var k = -w; k <= w; k++) {
      let j = i + k - 1;
      sum += select(f32(atomicLoad(&bins[clamp(j, 0, i32(FOAM_BINS) - 1)])), 0.0, j < 0);
    }
    cdfOut[i] = sum / f32(2 * w + 1) / f32(max(total, 1u));
  }
}

fn foamRank(v: f32) -> f32 {
  let x = clamp(v, 0.0, 0.99999) * f32(FOAM_BINS);
  let i = u32(x);
  return mix(cdf[i], cdf[i + 1u], x - f32(i));
}

@compute @workgroup_size(8, 8)
fn finish_raft(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let t = textureLoad(raw, vec2i(id.xy), 0);
  textureStore(dst, vec2i(id.xy), vec4f(t.x, t.yz * 0.5 + 0.5, foamRank(t.w)));
}

@compute @workgroup_size(8, 8)
fn mip(@builtin(global_invocation_id) id: vec3u) {
  let outDims = textureDimensions(dst);
  if (any(id.xy >= outDims)) { return; }
  let c = vec2i(id.xy) * 2;
  let inMax = vec2i(textureDimensions(raw)) - vec2i(1);
  var s = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    s += textureLoad(raw, min(c + vec2i(k & 1, k >> 1), inMax), 0);
  }
  textureStore(dst, vec2i(id.xy), s * 0.25);
}
