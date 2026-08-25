export const S = 11;
export const HRAD = 26;
const HR2 = HRAD * HRAD;

const K_POLY = 315 / (64 * Math.PI * Math.pow(HRAD, 9));
const K_SPKY = 45 / (Math.PI * Math.pow(HRAD, 6));
function poly6(r2: number): number { return r2 >= HR2 ? 0 : K_POLY * (HR2 - r2) * (HR2 - r2) * (HR2 - r2); }

let RHO0 = 0;
for (let dy = -HRAD; dy <= HRAD; dy += S)
for (let dx = -HRAD; dx <= HRAD; dx += S) RHO0 += poly6(dx*dx + dy*dy);

const LAMBDA_EPS = 0.005;
const SCORR_K = 50;
const SCORR_DQ2 = Math.pow(0.2 * HRAD, 2);
const SCORR_W = poly6(SCORR_DQ2);
const XSPH = 0.05;
const MAXSPD = 1800;
const MARGIN = 4;
const COH_NORM = Math.pow(HRAD - HRAD / 2, 3) * Math.pow(HRAD / 2, 3);

export const SIMPARAMS_SIZE = 128;
export const MAX_OBST = 16;
export const MAX_BODIES = 4;

const F = (v: number) => {
  const s = String(v);
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

const CONSTS = `
const CAPC    : u32 = 4000u;
const S       : f32 = ${F(S)};
const MARGIN  : f32 = ${F(MARGIN)};
const HRAD    : f32 = ${F(HRAD)};
const HR2     : f32 = ${F(HR2)};
const K_SPKY  : f32 = ${F(K_SPKY)};
const RHO0    : f32 = ${F(RHO0)};
const LAMBDA_EPS : f32 = ${F(LAMBDA_EPS)};
const SCORR_K : f32 = ${F(SCORR_K)};
const SCORR_W : f32 = ${F(SCORR_W)};
const XSPH    : f32 = ${F(XSPH)};
const MAXSPD  : f32 = ${F(MAXSPD)};
const COH_NORM : f32 = ${F(COH_NORM)};

fn poly6(r2 : f32) -> f32 {
  if (r2 >= HR2) { return 0.0; }
  let t = HR2 - r2;
  return K_POLY_PLACEHOLDER * t * t * t;
}
fn cohesionC(r : f32, h : f32) -> f32 {
  if (r > h || r < 1e-6) { return 0.0; }
  let q = r / h;
  if (q > 0.5) { return pow(h - r, 3.0) * pow(r, 3.0) / COH_NORM; }
  let v = (2.0 * pow(h - r, 3.0) * pow(r, 3.0)) / COH_NORM;
  return 2.0 * v * v * v - 1.0;
}
fn hash21(p : vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}
`.replace('K_POLY_PLACEHOLDER', F(K_POLY));

const PARAMS_STRUCT = `
struct SimParams {
  dt        : f32,
  N         : u32,
  emitN     : u32,
  emitSeed  : f32,
  mode      : u32,
  lamScale  : f32,
  curlScale : f32,
  gw        : u32,
  gh        : u32,
  mouseOn   : f32,
  mouseX    : f32,
  mouseY    : f32,
  mouseVX   : f32,
  mouseVY   : f32,
  mouseR    : f32,
  grav      : f32,
  vortEps   : f32,
  cohK      : f32,
  simW      : f32,
  simH      : f32,
  tapX      : f32,
  tapY      : f32,
  tankL     : f32,
  tankR     : f32,
  tankTop   : f32,
  tankFloor : f32,
  holeX     : f32,
  holeHalf  : f32,
  holeOn    : f32,
  obstN     : u32,
  bodyN     : u32,
};
`;

const HEAD = CONSTS + '\n' + PARAMS_STRUCT + `
@group(0) @binding(0) var<uniform> P : SimParams;
`;

// ---- voisinage : itère les voisins de xi via la grille triée ----
const NBRS = `
fn cellId(x : f32, y : f32) -> u32 {
  var cx = i32(x / HRAD); var cy = i32(y / HRAD);
  cx = clamp(cx, 0, i32(P.gw) - 1);
  cy = clamp(cy, 0, i32(P.gh) - 1);
  return u32(cx + cy * i32(P.gw));
}
`;

export const kGridCount = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcount : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] == 0u) { return; }
  let c = cellId(pv[i].x, pv[i].y);
  atomicAdd(&gcount[c], 1u);
}`;

// scan exclusif sur un seul workgroup (nc <= 16383)
export const kGridScan = HEAD + `
@group(0) @binding(1) var<storage, read_write> gcount : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> gstart : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur   : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
var<workgroup> part : array<u32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u,
        @builtin(local_invocation_id) lid : vec3u) {
  let tid = lid.x;
  let nc  = P.gw * P.gh;
  let chunk = (nc + 255u) / 256u;
  let beg = tid * chunk;
  let end = min(beg + chunk, nc);
  var sum = 0u;
  for (var c = beg; c < end; c++) { sum += atomicLoad(&gcount[c]); }
  part[tid] = sum;
  workgroupBarrier();
  for (var d = 1u; d < 256u; d <<= 1u) {
    var addend = 0u;
    if (tid >= d) { addend = part[tid - d]; }
    workgroupBarrier();
    part[tid] += addend;
    workgroupBarrier();
  }
  if (tid == 0u) {
    atomicStore(&counters[1], part[255]);
    gstart[nc] = part[255];
  }
  let off = select(0u, part[tid - 1u], tid > 0u);
  var run = 0u;
  for (var c = beg; c < end; c++) {
    let gc = atomicLoad(&gcount[c]);
    gstart[c] = off + run;
    gcur[c]   = off + run;
    run += gc;
  }
}`;

export const kGridScatter = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur  : array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> sidx  : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] == 0u) { return; }
  let c = cellId(pv[i].x, pv[i].y);
  let slot = atomicAdd(&gcur[c], 1u);
  sidx[slot] = i;
}`;

// forces + prédiction + projection
export const kPredict = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> qq     : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       obst   : array<vec4f>;
@group(0) @binding(5) var<storage, read>       bodies : array<vec4f>;

fn project(xIn : f32, yIn : f32) -> vec2f {
  var x = xIn; var y = yIn;
  if (y > P.tankTop) {
    if (x >= P.tankL - MARGIN && x < P.tankL + MARGIN) { x = P.tankL + MARGIN; }
    else if (x <= P.tankR + MARGIN && x > P.tankR - MARGIN) { x = P.tankR - MARGIN; }
  }
  if (y > P.tankFloor - MARGIN && x >= P.tankL - MARGIN && x <= P.tankR + MARGIN) {
    let inHole = P.holeOn > 0.5 && abs(x - P.holeX) < P.holeHalf;
    if (!inHole) { y = P.tankFloor - MARGIN; }
  }
  for (var k = 0u; k < P.obstN; k++) {
    let o = obst[k];
    let dxy = vec2f(x - o.x, y - o.y);
    let d2 = dot(dxy, dxy);
    let rr = o.z + 2.0;
    if (d2 < rr * rr && d2 > 1e-9) {
      let d = sqrt(d2);
      let f = rr / d;
      var mx = dxy.x * f - dxy.x;
      var my = dxy.y * f - dxy.y;
      let md = length(vec2f(mx, my));
      if (md > 0.9) { let s = 0.9 / md; mx *= s; my *= s; }
      x += mx; y += my;
    }
  }
  for (var b = 0u; b < P.bodyN; b++) {
    let bd = bodies[b * 2u];
    let dxy = vec2f(x - bd.x, y - bd.y);
    let d2 = dot(dxy, dxy);
    let rr = bd.z + 2.0;
    if (d2 < rr * rr && d2 > 1e-9) {
      let d = sqrt(d2);
      let f = rr / d;
      x = bd.x + dxy.x * f;
      y = bd.y + dxy.y * f;
    }
  }
  if (P.mouseOn > 0.5) {
    let dxy = vec2f(x - P.mouseX, y - P.mouseY);
    let d2 = dot(dxy, dxy);
    if (d2 < P.mouseR * P.mouseR && d2 > 1e-9) {
      let f = P.mouseR / sqrt(d2);
      x = P.mouseX + dxy.x * f;
      y = P.mouseY + dxy.y * f;
    }
  }
  return vec2f(x, y);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] == 0u) { return; }
  var vel = pv[i].zw;
  vel.y += P.grav * P.dt;
  let sp = length(vel);
  if (sp > MAXSPD) { vel = vel * (MAXSPD / sp); }
  if (P.mouseOn > 0.5) {
    let dxy = vec2f(pv[i].x - P.mouseX, pv[i].y - P.mouseY);
    let rr = P.mouseR * P.mouseR * 1.7;
    let d2 = dot(dxy, dxy);
    if (d2 < rr) {
      let fall = 1.0 - d2 / rr;
      vel += vec2f(P.mouseVX, P.mouseVY) * fall * P.dt * 10.0;
    }
  }
  let q = project(pv[i].x + vel.x * P.dt, pv[i].y + vel.y * P.dt);
  qq[i] = vec4f(q, vel);
}`;

// ---- densité + lambda ----
export const kLambda = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       qq      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> lam     : array<f32>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let xi = qq[i].xy;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var rho = poly6(0.0);
  var sgx = 0.0; var sgy = 0.0; var s2 = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - qq[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2) { continue; }
        rho += poly6(r2);
        let r = sqrt(r2) + 1e-6;
        let g = K_SPKY * (HRAD - r) * (HRAD - r) / r / RHO0;
        let gx = g * dxy.x; let gy = g * dxy.y;
        s2 += gx * gx + gy * gy;
        sgx -= gx; sgy -= gy;
      }
    }
  }
  s2 += sgx * sgx + sgy * sgy;
  lam[i] = -((rho / RHO0) - 1.0) / (s2 + LAMBDA_EPS);
  atomicMax(&counters[2], bitcast<u32>(abs(lam[i])));
  atomicMax(&counters[4], bitcast<u32>(abs((rho / RHO0) - 1.0)));
}`;

// ---- delta de position : calcul puis application (2 passes, sans race) ----
export const kDeltaCalc = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       qq     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(5) var<storage, read>       lam    : array<f32>;
@group(0) @binding(6) var<storage, read_write> dOut   : array<vec4f>;

fn projectD(xIn : f32, yIn : f32) -> vec2f {
  var x = xIn; var y = yIn;
  if (y > P.tankTop) {
    if (x >= P.tankL - MARGIN && x < P.tankL + MARGIN) { x = P.tankL + MARGIN; }
    else if (x <= P.tankR + MARGIN && x > P.tankR - MARGIN) { x = P.tankR - MARGIN; }
  }
  if (y > P.tankFloor - MARGIN && x >= P.tankL - MARGIN && x <= P.tankR + MARGIN) {
    let inHole = P.holeOn > 0.5 && abs(x - P.holeX) < P.holeHalf;
    if (!inHole) { y = P.tankFloor - MARGIN; }
  }
  return vec2f(x, y);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let xi = qq[i].xy;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var dlx = 0.0; var dly = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - qq[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2 || r2 < 1e-12) { continue; }
        let r = sqrt(r2);
        let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
        var sc = 0.0;
        if (SCORR_W > 0.0) {
          let t = poly6(r2) / SCORR_W;
          sc = -SCORR_K * t * t * t * t;
        }
        let cf = -(lam[i] + lam[j] + sc) / RHO0 * g / r;
        dlx += cf * dxy.x; dly += cf * dxy.y;
      }
    }
  }
  var dl = vec2f(dlx, dly);
  let cl = length(dl);
  if (cl > S * 0.45) { dl = dl * (S * 0.45 / cl); }
  let q = projectD(xi.x + dl.x, xi.y + dl.y);
  dOut[i] = vec4f(q, 0.0, 0.0);
}`;

export const kDeltaApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive: array<u32>;
@group(0) @binding(3) var<storage, read>       dIn  : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qq[i] = vec4f(dIn[i].xy, qq[i].zw);
}`;

// ---- vitesse finale + rebonds obstacles + cull ----
export const kFinalize = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       qq    : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> alive : array<u32>;
@group(0) @binding(4) var<storage, read>       obst  : array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let inv = 1.0 / P.dt;
  var vel = (qq[i].xy - pv[i].xy) * inv;
  let sp2 = dot(vel, vel);
  if (sp2 > MAXSPD * MAXSPD) { vel = vel * (MAXSPD / sqrt(sp2)); }
  for (var k = 0u; k < P.obstN; k++) {
    let o = obst[k];
    let dxy = vec2f(qq[i].x - o.x, qq[i].y - o.y);
    let rr = o.z + 2.5;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      let n = normalize(dxy);
      let vn = dot(vel, n);
      if (vn < 0.0) { vel -= vn * n; }
      else if (vn > 90.0) { vel -= (vn - 90.0) * n; }
      vel *= 0.96;
    }
  }
  let pos = qq[i].xy;
  if (pos.y > P.simH + 130.0 || pos.x < -180.0 || pos.x > P.simW + 180.0) {
    alive[i] = 0u;
  }
  pv[i] = vec4f(pos, vel);
}`;

export const kVelSave = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velOld : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  velOld[i] = vec4f(pv[i].zw, 0.0, 0.0);
}`;

// ---- curl (+ max pour normalisation) ----
export const kCurl = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> curl    : array<f32>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let xi = pv[i].xy;
  let vi = pv[i].zw;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var cs = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - pv[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2 || r2 < 1e-12) { continue; }
        let r = sqrt(r2);
        let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
        cs += (pv[j].z - vi.x) * g * dxy.y - (pv[j].w - vi.y) * g * dxy.x;
      }
    }
  }
  curl[i] = cs;
  atomicMax(&counters[3], bitcast<u32>(abs(cs)));
}`;

// ---- XSPH + vorticité + cohésion : calcul puis application (2 passes) ----
export const kVCCCalc = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(5) var<storage, read>       velOld : array<vec4f>;
@group(0) @binding(6) var<storage, read>       curl   : array<f32>;
@group(0) @binding(7) var<storage, read_write> accOut : array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let xi = pv[i].xy;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var ax = 0.0; var ay = 0.0;
  let wi = abs(curl[i]);
  var gx = 0.0; var gy = 0.0;
  var cx = 0.0; var cy = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - pv[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2) { continue; }
        let w = poly6(r2);
        ax += (velOld[j].x - velOld[i].x) * w;
        ay += (velOld[j].y - velOld[i].y) * w;
        if (r2 >= 1e-12) {
          let r = sqrt(r2);
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          let dwj = abs(curl[j]) - wi;
          gx -= g * dxy.x * dwj;
          gy -= g * dxy.y * dwj;
          if (P.cohK > 0.0) {
            let cc = P.cohK * cohesionC(r, HRAD) * P.dt;
            cx -= cc * dxy.x / r;
            cy -= cc * dxy.y / r;
          }
        }
      }
    }
  }
  var vx = XSPH / RHO0 * ax + cx;
  var vy = XSPH / RHO0 * ay + cy;
  let gl = length(vec2f(gx, gy));
  if (gl > 1e-9 && wi > 1e-9 && P.vortEps > 0.0) {
    let nx = gx / gl; let ny = gy / gl;
    vx += P.vortEps * wi * ny * P.dt;
    vy += -P.vortEps * wi * nx * P.dt;
  }
  accOut[i] = vec4f(vx, vy, 0.0, 0.0);
}`;

export const kVCCApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       accIn  : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let a = accIn[i].xy;
  pv[i] = vec4f(pv[i].xy, pv[i].zw + a);
}`;

// ---- accumulation flotte/particules (parallèle, atomique, somme bornée) ----
// accParCorps = [cnt, vxFXP, vyFXP, pad] ; vitesse en virgule fixe 1/256 px/s,
// contributeurs plafonnés à 2048 par corps → pas de débordement i32 possible.
export const kBodyAccum = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       bodies : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> bacc   : array<atomic<i32>>;
const FXP : f32 = 256.0;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let p = pv[i];
  for (var b = 0u; b < P.bodyN; b++) {
    let bd = bodies[b * 2u];
    let R = bd.z * 1.1;
    let dxy = vec2f(p.x - bd.x, p.y - bd.y);
    if (dot(dxy, dxy) < R * R) {
      let slot = atomicAdd(&bacc[b * 4u], 1i);
      if (slot < 2048) {
        atomicAdd(&bacc[b * 4u + 1u], i32(clamp(p.z, -3000.0, 3000.0) * FXP));
        atomicAdd(&bacc[b * 4u + 2u], i32(clamp(p.w, -3000.0, 3000.0) * FXP));
      }
    }
  }
}`;

// ---- intégration des corps flottants (4 corps max : 1 thread suffit) ----
// layout corps : bodies[b*2]=[x,y,r,type] ; bodies[b*2+1]=[vx,vy,ang,angV]
// bodyCtl[b]   =[tx,ty,grabbed,ratio]
export const kBodiesInt = HEAD + `
@group(0) @binding(1) var<storage, read>       bacc    : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> bodies  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bodyCtl : array<vec4f>;

const S2C : f32 = ${F(S * S)};
const FXP : f32 = 256.0;

@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < P.bodyN; b++) {
    let ctl = bodyCtl[b];
    var bd = bodies[b * 2u];
    var bm = bodies[b * 2u + 1u];
    let r = bd.z;
    let ratio = select(0.65, 0.45, bd.w > 0.5);
    if (ctl.z > 0.5) {
      bm = vec4f(clamp((ctl.xy - bd.xy) * 12.0, vec2f(-3000.0), vec2f(3000.0)), bm.z, bm.w);
    } else {
      bm.y += P.grav * P.dt;
    }
    let a = bacc[b];
    let cnt = a.x;
    var sub = 0.0;
    if (cnt > 0u) {
      let fc = f32(cnt);
      let fvx = f32(bitcast<i32>(a.y)) / FXP / fc;
      let fvy = f32(bitcast<i32>(a.z)) / FXP / fc;
      sub = min(fc * S2C / (3.14159265 * r * r), 1.2);
      let dr = min(1.0, 5.0 * sub * P.dt);
      bm.x += (fvx - bm.x) * dr;
      bm.y += (fvy - bm.y) * dr;
      bm.z += ((fvx - bm.x) * 0.004 - bm.w) * dr;
    }
    if (ctl.z < 0.5) {
      bm.y -= P.grav * (sub / ratio) * P.dt;
    }
    bm.w *= max(0.0, 1.0 - 1.2 * P.dt);
    bm.z += bm.w * P.dt;
    bd = vec4f(bd.xy + bm.xy * P.dt, bd.z, bd.w);
    var rest = 0.3;
    if (bd.x - r < P.tankL) { bd.x = P.tankL + r; bm.x = abs(bm.x) * rest; }
    if (bd.x + r > P.tankR) { bd.x = P.tankR - r; bm.x = -abs(bm.x) * rest; }
    if (bd.y + r > P.tankFloor - 2.0) { bd.y = P.tankFloor - 2.0 - r; bm.y = -abs(bm.y) * rest; }
    if (bd.y - r < 0.0) { bd.y = r; bm.y = abs(bm.y) * rest; }
    bodies[b * 2u] = bd;
    bodies[b * 2u + 1u] = bm;
  }
}`;

// ---- répulsion particules par les corps ----
export const kBodyPush = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       bodies : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  var pos = pv[i].xy;
  var vel = pv[i].zw;
  for (var b = 0u; b < P.bodyN; b++) {
    let bd = bodies[b * 2u];
    let bm = bodies[b * 2u + 1u];
    let rr = bd.z + 2.0;
    let dxy = pos - bd.xy;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      let d = sqrt(d2);
      let f = rr / d;
      let nx = bd.x + dxy.x * f;
      let ny = bd.y + dxy.y * f;
      let svx = bm.x - bm.w * (ny - bd.y);
      let svy = bm.y + bm.w * (nx - bd.x);
      vel += (vec2f(svx, svy) - vel) * 0.25;
      pos = vec2f(nx, ny);
    }
  }
  pv[i] = vec4f(pos, vel);
}`;

// ---- compaction : scan des vivants ----
export const kAliveScan = HEAD + `
@group(0) @binding(1) var<storage, read>       alive    : array<u32>;
@group(0) @binding(2) var<storage, read_write> aliveDst : array<u32>;
@group(0) @binding(3) var<storage, read_write> counters : array<atomic<u32>>;
var<workgroup> apart : array<u32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3u) {
  let tid = lid.x;
  let n   = P.N;
  let chunk = (n + 255u) / 256u;
  let beg = tid * chunk;
  let end = min(beg + chunk, n);
  var sum = 0u;
  for (var c = beg; c < end; c++) { sum += select(0u, 1u, alive[c] != 0u); }
  apart[tid] = sum;
  workgroupBarrier();
  for (var d = 1u; d < 256u; d <<= 1u) {
    var addend = 0u;
    if (tid >= d) { addend = apart[tid - d]; }
    workgroupBarrier();
    apart[tid] += addend;
    workgroupBarrier();
  }
  if (tid == 0u) { atomicStore(&counters[0], apart[255]); }
  let off = select(0u, apart[tid - 1u], tid > 0u);
  var run = 0u;
  for (var c = beg; c < end; c++) {
    aliveDst[c] = off + run;
    run += select(0u, 1u, alive[c] != 0u);
  }
}`;

// ---- compaction : copie vers tmp puis retour (sans race) ----
export const kCompactA = HEAD + `
@group(0) @binding(1) var<storage, read>       pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       aliveDst : array<u32>;
@group(0) @binding(4) var<storage, read_write> tmp      : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] != 0u) { tmp[aliveDst[i]] = pv[i]; }
}`;

export const kCompactB = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       tmp      : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> alive    : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;

fn hash11(n : f32) -> f32 { return fract(sin(n) * 43758.5453123); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= CAPC) { return; }
  let total = atomicLoad(&counters[0]);
  if (i < total) {
    pv[i] = tmp[i];
    alive[i] = 1u;
  } else if (i < total + P.emitN) {
    let k = f32(i - total);
    let h1 = hash21(vec2f(k * 12.9898 + P.emitSeed, 7.233));
    let h2 = hash21(vec2f(k * 78.233 + P.emitSeed, 3.001));
    pv[i] = vec4f(
      P.tapX + (h1 - 0.5) * 20.0,
      P.tapY + h2 * 8.0,
      (hash11(k + P.emitSeed) - 0.5) * 70.0,
      220.0);
    alive[i] = 1u;
  } else {
    alive[i] = 0u;
  }
}`;

// ---- pack rendu : [x, y, val, 1] ----
export const kRenderPack = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       lam    : array<f32>;
@group(0) @binding(4) var<storage, read>       curl   : array<f32>;
@group(0) @binding(5) var<storage, read_write> outBuf : array<vec4f>;
@group(0) @binding(6) var<storage, read>       gstart : array<u32>;
@group(0) @binding(7) var<storage, read>       sidx   : array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= CAPC) { return; }
  if (alive[i] != 0u && i < P.N) {
    let p = pv[i].xy;
    let vel = pv[i].zw;
    let spd = min(length(vel), 1000.0);
    var val = spd;
    if (P.mode == 1u) { val = spd / 600.0; }
    else if (P.mode == 2u) { val = clamp(lam[i] / max(P.lamScale, 1e-6), -1.0, 1.0); }
    else if (P.mode == 3u) { val = clamp(curl[i] / max(P.curlScale, 1e-6), -1.0, 1.0); }
    else if (P.mode == 4u) {
      // vraie densité de voisinage (même définition que le CPU : voisins à distance < HRAD, plafonnés à 40)
      let cb = cellId(p.x, p.y);
      let cy0 = i32(cb) / i32(P.gw);
      let cx0 = i32(cb) % i32(P.gw);
      var nCount = 0u;
      for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
        for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
          let c = u32(xx + yy * i32(P.gw));
          for (var s = gstart[c]; s < gstart[c + 1u]; s++) {
            let j = sidx[s];
            if (j == i) { continue; }
            let d = pv[j].xy - p;
            if (dot(d, d) < HR2) { nCount++; }
          }
        }
      }
      val = f32(min(nCount, 40u)) / 40.0;
    }
    let wOut = select(0.0, atan2(pv[i].w, pv[i].z), P.mode == 0u);
    outBuf[i] = vec4f(p, val, wOut);
  } else {
    outBuf[i] = vec4f(0.0, 0.0, 0.0, 0.0);
  }
}`;
