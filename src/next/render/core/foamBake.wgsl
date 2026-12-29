// GPU start-up baker for the bubble-raft foam.
//
// Adapted from Swash by Zicore (src/render/foam/foamBake.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-bake-wgsl.js), MIT.
// Produces tileable height/offset/pop-order raft (layer 0), exact SDF hero domes (layer 1),
// and advection-converged + Voronoi-hole macro lace with smooth mound gradient (layer 2),
// plus a full box-filtered mip chain for each layer.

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
  tile: f32,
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
@group(0) @binding(9) var eddiesOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(10) var eddiesIn: texture_2d_array<f32>;
@group(0) @binding(11) var eddiesSampler: sampler;

const FOAM_BINS: u32 = 4096u;
const FOAM_EDDIES: u32 = 5u;
const FOAM_SIZES: u32 = 4u;
const FOAM_SPEED: f32 = 0.42;
const FOAM_WELLING: f32 = 0.46;
const FOAM_DRIFTED: f32 = 0.30;
const FOAM_STEPS: u32 = 40u;
const FOAM_HOLES_WEIGHT: f32 = 0.62;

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
  // Small bubbles pop first (smaller br lowers order so rank runs 0..1).
  let order = bw + patchy * 0.62 - (br - P.rMin) / max(P.rMax - P.rMin, 1e-4) * 0.45;
  textureStore(rawOut, vec2i(id.xy), vec4f(h, n, order * 0.26 + 0.37));
}

// Writes exact SDF hero domes: xy = offset from centre (mm), z = signed edge distance (mm, > 0 inside), w = correlated luck.
@compute @workgroup_size(8, 8)
fn raster_dome(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let g = f32(P.grid);
  let p = (vec2f(id.xy) + 0.5) / f32(P.size) * g;
  let cell = vec2i(floor(p));
  let mm = P.tile / g * 1000.0;
  var best = -1e9;
  var bd = vec2f(0.0);
  var bc = vec2f(0.0);
  var bw = 0.0;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      if (o.z <= 0.0) { continue; }
      let d = p - o.xy - foamShift(c);
      let q = o.z - length(d);
      if (q > best) { best = q; bd = d; bw = o.w; bc = o.xy; }
    }
  }
  let luck = fract(foamNoise(fract(bc / g) * 17.0, 17u, 29u) * 1.7 + bw * 0.28);
  textureStore(dst, vec2i(id.xy), vec4f(bd * mm, max(best, -1.0) * mm, luck));
}

// Bubbles pressed together (bath foam): the cells of a power diagram, not discs. x = distance to the wall over the bubble's
// radius (0 on a wall), yz = offset from its centre over its radius, w = its own random number.
@compute @workgroup_size(8, 8)
fn raster_froth(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let p = (vec2f(id.xy) + 0.5) / f32(P.size) * f32(P.grid);
  let cell = vec2i(floor(p));
  var best = 1e9;
  var at = vec2f(0.0);
  var me = vec4f(0.0, 0.0, 1.0, 0.0);
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      if (o.z <= 0.0) { continue; }
      let ctr = o.xy + foamShift(c);
      let power = dot(p - ctr, p - ctr) - o.z * o.z;
      if (power < best) { best = power; at = ctr; me = o; }
    }
  }
  var wall = 1e9;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      let ctr = o.xy + foamShift(c);
      let apart = distance(ctr, at);
      if (o.z <= 0.0 || apart < 1e-4) { continue; }
      wall = min(wall, (dot(p - ctr, p - ctr) - o.z * o.z - best) / (2.0 * apart));
    }
  }
  textureStore(dst, vec2i(id.xy), vec4f(max(wall, 0.0) / me.z, clamp((p - at) / me.z, vec2f(-2.0), vec2f(2.0)), me.w));
}

// Mounds of bath foam: rounded lumps with creases between them. x = height (0 to 1), yz = its gradient per tile.
fn heapLumps(p: vec2f) -> f32 {
  let cell = vec2i(floor(p));
  var sum = 0.0;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let o = discsIn[foamIndex(c)];
      if (o.z <= 0.0) { continue; }
      let d = p - o.xy - foamShift(c);
      let r = 1.5 * o.z;
      sum += exp(9.0 * (r - dot(d, d) / r)); // soft maximum of paraboloids: the creases stay, a little rounded
    }
  }
  return log(max(sum, 1e-6)) / 9.0;
}
@compute @workgroup_size(8, 8)
fn raster_heap(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let g = f32(P.grid);
  let p = (vec2f(id.xy) + 0.5) / f32(P.size) * g;
  let e = 0.02;
  let slope = vec2f(heapLumps(p + vec2f(e, 0.0)) - heapLumps(p - vec2f(e, 0.0)), heapLumps(p + vec2f(0.0, e)) - heapLumps(p - vec2f(0.0, e))) / (2.0 * e);
  textureStore(dst, vec2i(id.xy), vec4f(clamp(heapLumps(p), -0.5, 1.5), slope * g, 0.0));
}

// Multi-scale curl + potential eddy field: 4 octave sizes x 2 phases. xy = velocity, z = divergence.
@compute @workgroup_size(8, 8)
fn eddies(@builtin(global_invocation_id) id: vec3u) {
  let dims = textureDimensions(eddiesOut);
  if (any(id.xy >= dims) || id.z >= textureNumLayers(eddiesOut)) { return; }
  let n = FOAM_EDDIES << (id.z >> 1u);
  let d = f32(n) / f32(dims.x);
  let p = (vec2f(id.xy) + 0.5) * d;
  let x = vec2f(d, 0.0);
  let z = vec2f(0.0, d);
  let turn = 201u + id.z;
  let well = 301u + id.z;
  let round_ = vec2f(
    foamNoise(p + z, n, turn) - foamNoise(p - z, n, turn),
    foamNoise(p - x, n, turn) - foamNoise(p + x, n, turn),
  ) / (2.0 * d);
  let e = foamNoise(p + x, n, well);
  let w = foamNoise(p - x, n, well);
  let s = foamNoise(p + z, n, well);
  let o = foamNoise(p - z, n, well);
  let up = vec2f(e - w, s - o) / (2.0 * d);
  let spreads = (e + w + s + o - 4.0 * foamNoise(p, n, well)) / (d * d);
  textureStore(
    eddiesOut,
    vec2i(id.xy),
    i32(id.z),
    vec4f(sqrt(1.0 - FOAM_WELLING) * round_ + sqrt(FOAM_WELLING) * up, sqrt(FOAM_WELLING) * spreads, 0.0) / 1.34,
  );
}

// 0 half-way between two holes, negative towards the middle of one (relaxed elongated Voronoi warped by turbulence).
fn foamHoles(uv: vec2f) -> f32 {
  let g = f32(P.grid);
  var p = uv * g;
  let f0 = max(1.0, round(g * 0.42));
  let f1 = max(1.0, round(g * 0.95));
  p += vec2f(foamNoise(uv * f0, u32(f0), 41u), foamNoise(uv * f0, u32(f0), 43u)) * 0.62;
  p += vec2f(foamNoise(uv * f1, u32(f1), 47u), foamNoise(uv * f1, u32(f1), 53u)) * 0.34;
  let cell = vec2i(floor(p));
  var first = 9.0;
  var second = 9.0;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let c = cell + vec2i(x, y);
      let k = foamIndex(c);
      let o = discsIn[k];
      if (o.z <= 0.0) { continue; }
      let shape = foamRand3(vec2u(k, 97u), 83u);
      var d = p - o.xy - foamShift(c);
      let a = shape.x * 3.14159265;
      let e = vec2f(cos(a), sin(a));
      d += e * dot(d, e) * (1.0 / (1.0 + 0.6 * shape.y) - 1.0);
      let s = (length(d) - o.z) / (0.55 + 0.45 * o.z);
      if (s < first) { second = first; first = s; } else if (s < second) { second = s; }
    }
  }
  return first - second;
}

@compute @workgroup_size(8, 8)
fn raster_lace(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(P.size);
  var p = uv;
  let dt = FOAM_DRIFTED / f32(FOAM_STEPS);
  var gathered = 0.0;
  for (var k = 0u; k < FOAM_STEPS; k++) {
    var way = vec2f(0.0);
    for (var b = 0u; b < FOAM_SIZES; b++) {
      let small = exp2(-f32(b));
      let fast = pow(small, FOAM_SPEED);
      let turn = 1.5 * f32(k) * dt * fast / small;
      let v = cos(turn) * textureSampleLevel(eddiesIn, eddiesSampler, p, 2u * b, 0.0).xyz
            + sin(turn) * textureSampleLevel(eddiesIn, eddiesSampler, p, 2u * b + 1u, 0.0).xyz;
      way += fast * v.xy;
      gathered -= fast / small * v.z * dt;
    }
    p -= way * dt / f32(FOAM_EDDIES);
  }
  // Low w = thick foam web/knot, high w = open water hole.
  let thick = gathered / (5.0 + abs(gathered)) + FOAM_HOLES_WEIGHT * foamHoles(uv);
  textureStore(rawOut, vec2i(id.xy), vec4f(0.0, 0.0, 0.0, clamp(0.4 - 0.4 * thick, 0.0001, 0.9999)));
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

// Inverse normal distribution (Acklam-style rational fit).
fn foamProbit(u: f32) -> f32 {
  let p = clamp(u, 0.0005, 0.9995);
  let q = min(p, 1.0 - p);
  let t = sqrt(-2.0 * log(q));
  let z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1.0 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
  return select(z, -z, p < 0.5);
}

@compute @workgroup_size(8, 8)
fn finish_raft(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let t = textureLoad(raw, vec2i(id.xy), 0);
  textureStore(dst, vec2i(id.xy), vec4f(t.x, t.yz * 0.5 + 0.5, foamRank(t.w)));
}

// Isotropic Gaussian rank (mean 0, deviation 1) for lace (Water2D waves travel in any direction).
@compute @workgroup_size(8, 8)
fn rank_lace(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let w = textureLoad(raw, vec2i(id.xy), 0).w;
  let G = foamProbit(foamRank(w));
  textureStore(rawOut, vec2i(id.xy), vec4f(G, 0.0, 0.0, 0.0));
}

fn foamLaceAt(c: vec2i) -> f32 {
  let n = vec2i(i32(P.size));
  return textureLoad(raw, ((c % n) + n) % n, 0).x;
}

// dst = smoothed Gaussian rank G (R), dimensionless gradient per 32 texels (GB), G^2 (A).
@compute @workgroup_size(8, 8)
fn finish_lace(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(P.size))) { return; }
  let c = vec2i(id.xy);
  var mean = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      mean += foamLaceAt(c + vec2i(i, j)) * f32((2 - abs(i)) * (2 - abs(j))) / 16.0;
    }
  }
  var g = vec2f(0.0);
  let spread = 11.0;
  let step = 4;
  var norm = 0.0;
  for (var j = -5; j <= 5; j++) {
    for (var i = -5; i <= 5; i++) {
      let d = vec2f(f32(i), f32(j)) * f32(step);
      let w = exp(-0.5 * dot(d, d) / (spread * spread));
      g += foamLaceAt(c + vec2i(i, j) * step) * d * w;
      norm += 0.5 * dot(d, d) * w;
    }
  }
  let grad = (g / max(norm, 1e-6)) * 32.0;
  textureStore(dst, vec2i(id.xy), vec4f(mean, grad.x, grad.y, mean * mean));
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
