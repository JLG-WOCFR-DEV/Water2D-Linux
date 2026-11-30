import { CAP2D_MAX, CAP_WW_MAX, GRID_CELL_MAX, MAX_BODIES, MAX_ROCKS, MAX_WW_SPAWN } from './renderSafety';
import { JACOBI_MOMENTUM_BETA } from './jacobiMomentum';
import { FLEX_MU } from './flex';
import { MAX_SOLID2, SHAPE_STIFF, SOLID2_PER } from './shapeMatch';
import {
  BODY_CONTACT_MARGIN_2D,
  BODY_GRAVITY_SCALE,
  BUOYANCY_SHELL_SPACING,
} from './buoyancy';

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
const XSPH = 0.05;
const MAXSPD = 1800;
const MARGIN = 4;
const COH_NORM = Math.pow(HRAD - HRAD / 2, 3) * Math.pow(HRAD / 2, 3);

export const SIMPARAMS_SIZE = 128;
export const MAX_OBST = MAX_ROCKS;
export { MAX_BODIES };

const F = (v: number) => {
  const s = String(v);
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

const CONSTS = `
const CAPC    : u32 = ${CAP2D_MAX}u;
const CAPWW   : u32 = ${CAP_WW_MAX}u;
const MAX_WW_SPAWN : u32 = ${MAX_WW_SPAWN}u;
const S       : f32 = ${F(S)};
const MARGIN  : f32 = ${F(MARGIN)};
const HRAD    : f32 = ${F(HRAD)};
const HR2     : f32 = ${F(HR2)};
const K_SPKY  : f32 = ${F(K_SPKY)};
const RHO0    : f32 = ${F(RHO0)};
const LAMBDA_EPS : f32 = ${F(LAMBDA_EPS)};
const XSPH    : f32 = ${F(XSPH)};
const MAXSPD  : f32 = ${F(MAXSPD)};
const COH_NORM : f32 = ${F(COH_NORM)};
const MAX_OBSTC : u32 = ${MAX_OBST}u;
const MAX_BODYC : u32 = ${MAX_BODIES}u;
const JACOBI_MOMENTUM_BETA : f32 = ${F(JACOBI_MOMENTUM_BETA)};
const FLEX_MU   : f32 = ${F(FLEX_MU)};
const BODY_G    : f32 = ${F(BODY_GRAVITY_SCALE)};
const BODY_CONTACT_MARGIN : f32 = ${F(BODY_CONTACT_MARGIN_2D)};
const BODY_SAMPLE_PAD : f32 = ${F(S * BUOYANCY_SHELL_SPACING)};
const SOLID2_PER : u32 = ${SOLID2_PER}u;
const MAX_SOLID2 : u32 = ${MAX_SOLID2}u;
const SHAPE_K   : f32 = ${F(SHAPE_STIFF)};
const MAX_CELL_CANDIDATES : u32 = 64u;
const GRID_MAX : u32 = ${GRID_CELL_MAX}u;

fn poly6(r2 : f32) -> f32 {
  if (r2 >= HR2) { return 0.0; }
  let t = HR2 - r2;
  return K_POLY_PLACEHOLDER * t * t * t;
}
fn cohesionC(r : f32, h : f32) -> f32 {
  if (r > h || r < 1e-6) { return 0.0; }
  let q = r / h;
  if (q > 0.5) { return pow(h - r, 3.0) * pow(r, 3.0) / COH_NORM; }
  // Akinci 2013 : 2(h−r)³r³ − h⁶/64 normalisé, continu en r = h/2 (parité CPU sim.ts).
  let v = (2.0 * pow(h - r, 3.0) * pow(r, 3.0)) / COH_NORM;
  return v - pow(0.5 * h, 6.0) / COH_NORM;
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
  shapeK    : f32,
};
`;

const HEAD = CONSTS + '\n' + PARAMS_STRUCT + `
@group(0) @binding(0) var<uniform> P : SimParams;
`;

// ---- voisinage : itère les voisins de xi via la grille triée ----
const NBRS = `
fn cellId(x : f32, y : f32) -> u32 {
  var cx = i32(x / HRAD); var cy = i32(y / HRAD);
  cx = clamp(cx, 0, max(i32(P.gw), 1) - 1);
  cy = clamp(cy, 0, max(i32(P.gh), 1) - 1);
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
  let nc  = min(P.gw * P.gh, min(GRID_MAX, arrayLength(&gcount)));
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
  var off = 0u;
  if (tid > 0u) { off = part[tid - 1u]; }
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
  if (slot < min(CAPC, arrayLength(&sidx))) { sidx[slot] = i; }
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
    x = clamp(x, P.tankL + MARGIN, P.tankR - MARGIN);
  }
  if (y > P.tankFloor - MARGIN && x >= P.tankL - MARGIN && x <= P.tankR + MARGIN) {
    let inHole = P.holeOn > 0.5 && abs(x - P.holeX) < P.holeHalf;
    if (!inHole) { y = P.tankFloor - MARGIN; }
  }
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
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
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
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
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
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
  // Unilateral incompressibility: missing neighbors at a free surface must not
  // create tensile pressure that suspends water around an emerged solid.
  lam[i] = -max((rho / RHO0) - 1.0, 0.0) / (s2 + LAMBDA_EPS);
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
@group(0) @binding(7) var<storage, read_write> qPrev  : array<vec4f>;
@group(0) @binding(8) var<storage, read>       bodies : array<vec4f>;

fn projectD(xIn : f32, yIn : f32) -> vec2f {
  var x = xIn; var y = yIn;
  if (y > P.tankTop) {
    x = clamp(x, P.tankL + MARGIN, P.tankR - MARGIN);
  }
  if (y > P.tankFloor - MARGIN && x >= P.tankL - MARGIN && x <= P.tankR + MARGIN) {
    let inHole = P.holeOn > 0.5 && abs(x - P.holeX) < P.holeHalf;
    if (!inHole) { y = P.tankFloor - MARGIN; }
  }
  // Density corrections must respect the same solid boundary as prediction
  // (and the CPU solver), before reconstructing particle velocity.
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
    let bd = bodies[b * 2u];
    let dxy = vec2f(x, y) - bd.xy;
    let d2 = dot(dxy, dxy);
    let rr = bd.z + 2.0;
    if (d2 < rr * rr && d2 > 1e-9) {
      let p = bd.xy + dxy * (rr / sqrt(d2));
      x = p.x; y = p.y;
    }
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
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - qq[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2 || r2 < 1e-12) { continue; }
        let r = sqrt(r2);
        let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
        // g contient déjà le 1/r de ∇W_spiky ; pas de second /r (parité CPU).
        let cf = -(lam[i] + lam[j]) / RHO0 * g;
        dlx += cf * dxy.x; dly += cf * dxy.y;
      }
    }
  }
  var dl = vec2f(dlx, dly);
  let cl = length(dl);
  if (cl > S * 0.45) { dl = dl * (S * 0.45 / cl); }
  let mom = (xi - qPrev[i].xy) * JACOBI_MOMENTUM_BETA;
  var step = dl + mom;
  let sl = length(step);
  if (sl > S * 0.50) { step = step * (S * 0.50 / sl); }
  let q = projectD(xi.x + step.x, xi.y + step.y);
  qPrev[i] = qq[i];
  dOut[i] = vec4f(q, 0.0, 0.0);
}`;

export const kDeltaApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive: array<u32>;
@group(0) @binding(3) var<storage, read>       dIn   : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> qPrev : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qPrev[i] = qq[i];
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
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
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
      let vt = vel - n * dot(vel, n);
      vel -= vt * FLEX_MU;
    }
  }
  var pos = qq[i].xy;
  // Garde terminale : les additions Float32 et le momentum Jacobi peuvent
  // laisser qq de quelques pixels hors de la projection précédente.
  // Le plafond reste ouvert; seules les parois actives et le fond sont fermés.
  if (pos.y > P.tankTop) {
    if (pos.x < P.tankL + MARGIN && vel.x < 0.0) { vel.x = 0.0; }
    if (pos.x > P.tankR - MARGIN && vel.x > 0.0) { vel.x = 0.0; }
    pos.x = clamp(pos.x, P.tankL + MARGIN, P.tankR - MARGIN);
  }
  if (pos.y > P.tankFloor - MARGIN
      && pos.x >= P.tankL - MARGIN && pos.x <= P.tankR + MARGIN) {
    pos.y = P.tankFloor - MARGIN;
    if (vel.y > 0.0) { vel.y = 0.0; }
  }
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
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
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
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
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

// Voie spécialisée lorsque vorticité et cohésion sont désactivées. Elle garde
// exactement la somme XSPH de kVCCCalc, sans lire curl ni calculer son gradient.
export const kXsphCalc = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(5) var<storage, read>       velOld : array<vec4f>;
@group(0) @binding(6) var<storage, read_write> accOut : array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let xi = pv[i].xy;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var ax = 0.0; var ay = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - pv[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2) { continue; }
        let w = poly6(r2);
        ax += (velOld[j].x - velOld[i].x) * w;
        ay += (velOld[j].y - velOld[i].y) * w;
      }
    }
  }
  accOut[i] = vec4f(XSPH / RHO0 * ax, XSPH / RHO0 * ay, 0.0, 0.0);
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
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
    let bd = bodies[b * 2u];
    let R = bd.z + BODY_SAMPLE_PAD;
    let inner = bd.z + BODY_CONTACT_MARGIN;
    let dxy = vec2f(p.x - bd.x, p.y - bd.y);
    let d2 = dot(dxy, dxy);
    if (d2 >= inner * inner && d2 < R * R) {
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
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
    let ctl = bodyCtl[b];
    var bd = bodies[b * 2u];
    var bm = bodies[b * 2u + 1u];
    let r = bd.z;
    let ratio = select(select(0.82, 0.68, bd.w > 0.5), ctl.w, ctl.w > 0.05);
    if (ctl.z > 0.5) {
      bm = vec4f(clamp((ctl.xy - bd.xy) * 12.0, vec2f(-3000.0), vec2f(3000.0)), bm.z, bm.w);
    } else {
      bm.y += P.grav * BODY_G * P.dt;
    }
    let a = bacc[b];
    let cnt = a.x;
    var sub = 0.0;
    if (cnt > 0u) {
      let fc = f32(cnt);
      let fvx = f32(bitcast<i32>(a.y)) / FXP / fc;
      let fvy = f32(bitcast<i32>(a.z)) / FXP / fc;
      let inner = r + BODY_CONTACT_MARGIN;
      let outer = r + BODY_SAMPLE_PAD;
      let shellArea = 3.14159265 * max(outer * outer - inner * inner, 1.0);
      sub = min(fc * S2C / shellArea, 1.0);
      if (sub > 0.08) {
        let dr = 1.0 - exp(-2.8 * sub * P.dt);
        bm.x += (fvx - bm.x) * dr;
        let flowVy = clamp(fvy, bm.y - 360.0, bm.y + 360.0);
        bm.y += (flowVy - bm.y) * (1.0 - exp(-1.4 * sub * P.dt));
        bm.w += ((fvx - bm.x) * 0.004 - bm.w) * dr;
      }
    }
    if (ctl.z < 0.5) {
      bm.y -= P.grav * BODY_G * (sub / ratio) * P.dt;
      bm.y *= exp(-8.0 * sub * P.dt);
    }
    bm.w *= max(0.0, 1.0 - 1.2 * P.dt);
    bm.z += bm.w * P.dt;
    bd = vec4f(bd.xy + bm.xy * P.dt, bd.z, bd.w);
    var rest = 0.3;
    if (bd.x - r < P.tankL) { bd.x = P.tankL + r; bm.x = abs(bm.x) * rest; bm.w *= 0.6; }
    if (bd.x + r > P.tankR) { bd.x = P.tankR - r; bm.x = -abs(bm.x) * rest; bm.w *= 0.6; }
    if (bd.y + r > P.tankFloor - 2.0) { bd.y = P.tankFloor - 2.0 - r; bm.y = -abs(bm.y) * rest; }
    if (bd.y - r < 0.0) {
      bd.y = r; bm.y = abs(bm.y) * rest;
      bm.x *= (1.0 - FLEX_MU);
      bm.w *= (1.0 - FLEX_MU * 0.6);
    }
    bodies[b * 2u] = bd;
    bodies[b * 2u + 1u] = bm;
  }
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
    var bd = bodies[b * 2u];
    var bm = bodies[b * 2u + 1u];
    let r = bd.z;
    for (var c = b + 1u; c < min(P.bodyN, MAX_BODYC); c++) {
      var cd = bodies[c * 2u];
      var cm = bodies[c * 2u + 1u];
      let rc = cd.z;
      let d = cd.xy - bd.xy;
      let dist = length(d);
      let minD = r + rc + 2.0;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        let pen = minD - dist;
        bd = vec4f(bd.xy - n * pen * 0.5, bd.zw);
        cd = vec4f(cd.xy + n * pen * 0.5, cd.zw);
        let vn = dot(cm.xy - bm.xy, n);
        if (vn < 0.0) {
          let j = vn * 0.52;
          bm = vec4f(bm.xy + n * j, bm.zw);
          cm = vec4f(cm.xy - n * j, cm.zw);
        }
        let vt = (cm.xy - bm.xy) - n * dot(cm.xy - bm.xy, n);
        bm = vec4f(bm.xy + vt * FLEX_MU * 0.35, bm.zw);
        cm = vec4f(cm.xy - vt * FLEX_MU * 0.35, cm.zw);
        bodies[c * 2u] = cd;
        bodies[c * 2u + 1u] = cm;
      }
    }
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
  for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
    let bd = bodies[b * 2u];
    let bm = bodies[b * 2u + 1u];
    let rr = bd.z + 2.0;
    let dxy = pos - bd.xy;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      let d = sqrt(d2);
      let n = dxy / d;
      let f = rr / d;
      let nx = bd.x + dxy.x * f;
      let ny = bd.y + dxy.y * f;
      let svx = bm.x - bm.w * (ny - bd.y);
      let svy = bm.y + bm.w * (nx - bd.x);
      let vsurf = vec2f(svx, svy);
      var vrel = vel - vsurf;
      let vn = dot(vrel, n);
      let vt = vrel - n * vn;
      vel = vsurf + n * max(vn, 0.0) * 0.22 + vt;
      pos = vec2f(nx, ny);
    }
  }
  pv[i] = vec4f(pos, vel);
}`;

export const kRockAccum2 = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       obst   : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> racc   : array<atomic<i32>>;
const FXP : f32 = 256.0;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let p = pv[i];
  for (var k = 0u; k < min(P.obstN, MAX_OBSTC); k++) {
    let o = obst[k];
    let r = max(o.z, 6.0);
    let dxy = vec2f(p.x - o.x, p.y - o.y);
    let Racc = r + S;
    if (dot(dxy, dxy) < Racc * Racc) {
      let slot = atomicAdd(&racc[k * 4u], 1i);
      if (slot < 2048) {
        atomicAdd(&racc[k * 4u + 1u], i32(clamp(p.z, -3000.0, 3000.0) * FXP));
        atomicAdd(&racc[k * 4u + 2u], i32(clamp(p.w, -3000.0, 3000.0) * FXP));
      }
    }
  }
}`;

export const kRockInt2 = HEAD + `
@group(0) @binding(1) var<storage, read>       rAcc   : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> obst   : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> rVel   : array<vec4f>;
@group(0) @binding(4) var<storage, read>       rCtl   : array<vec4f>;
@group(0) @binding(5) var<storage, read>       bodies : array<vec4f>;
const FXP : f32 = 256.0;
@compute @workgroup_size(1)
fn main() {
  for (var k = 0u; k < ${MAX_ROCKS}u; k++) {
    if (k >= P.obstN) { break; }
    var o = obst[k];
    if (o.z < 1.0) { continue; }
    let r = max(o.z, 6.0);
    let ctl = rCtl[k];
    var vel = rVel[k].xy;
    if (ctl.z > 0.5) {
      o = vec4f(ctl.xy, o.z, o.w);
      vel = vec2f(0.0);
    } else {
      vel.y += P.grav * 1.15 * P.dt;
      let a = rAcc[k];
      let cnt = a.x;
      if (cnt > 0u) {
        let fc = f32(cnt);
        let fv = vec2f(
          f32(bitcast<i32>(a.y)) / FXP / fc,
          f32(bitcast<i32>(a.z)) / FXP / fc);
        let area = 3.14159265 * r * r;
        let sub = min(fc * S * S / max(area, 1.0), 1.15);
        let dr = min(1.0, 2.4 * sub * P.dt);
        vel += (fv - vel) * dr;
        vel.y -= P.grav * 1.15 * (sub / 2.15) * P.dt;
      }
      o = vec4f(o.xy + vel * P.dt, o.z, o.w);
      var rest = 0.22;
      if (o.x - r < P.tankL) { o.x = P.tankL + r; vel.x = abs(vel.x) * rest; }
      if (o.x + r > P.tankR) { o.x = P.tankR - r; vel.x = -abs(vel.x) * rest; }
      if (o.y + r > P.tankFloor - 2.0) { o.y = P.tankFloor - 2.0 - r; vel.y = -abs(vel.y) * rest; }
      if (o.y - r < 0.0) {
        o.y = r; vel.y = abs(vel.y) * rest;
        vel.x *= (1.0 - FLEX_MU);
      }
    }
    obst[k] = vec4f(o.xy, o.z, length(vel));
    rVel[k] = vec4f(vel, 0.0, 0.0);
  }
  for (var k = 0u; k < ${MAX_ROCKS}u; k++) {
    if (k >= P.obstN) { break; }
    if (rCtl[k].z > 0.5) { continue; }
    var o = obst[k];
    var vel = rVel[k].xy;
    let r = max(o.z, 6.0);
    for (var c = k + 1u; c < ${MAX_ROCKS}u; c++) {
      if (c >= P.obstN) { break; }
      var oc = obst[c];
      var vc = rVel[c].xy;
      let rc = max(oc.z, 6.0);
      let d = oc.xy - o.xy;
      let dist = length(d);
      let minD = r + rc + 1.5;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        let pen = minD - dist;
        o = vec4f(o.xy - n * pen * 0.5, o.zw);
        oc = vec4f(oc.xy + n * pen * 0.5, oc.zw);
        let vn = dot(vc - vel, n);
        if (vn < 0.0) {
          let j = vn * 0.52;
          vel += n * j;
          vc -= n * j;
        }
        let vt = (vc - vel) - n * dot(vc - vel, n);
        vel += vt * FLEX_MU * 0.35;
        vc -= vt * FLEX_MU * 0.35;
        obst[c] = oc;
        rVel[c] = vec4f(vc, 0.0, 0.0);
      }
    }
    for (var b = 0u; b < min(P.bodyN, MAX_BODYC); b++) {
      let bd = bodies[b * 2u];
      let br = max(bd.z, 8.0);
      let d = o.xy - bd.xy;
      let dist = length(d);
      let minD = r + br + 2.0;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        o = vec4f(o.xy + n * (minD - dist), o.zw);
        let bm = bodies[b * 2u + 1u].xy;
        let vn = dot(vel - bm, n);
        if (vn < 0.0) { vel -= n * vn * 0.62; }
      }
    }
    obst[k] = vec4f(o.xy, o.z, length(vel));
    rVel[k] = vec4f(vel, 0.0, 0.0);
  }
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
  let n   = min(P.N, min(CAPC, arrayLength(&alive)));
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
  if (tid == 0u) {
    let live = apart[255];
    atomicStore(&counters[5], live);
    atomicStore(&counters[0], min(live + P.emitN, CAPC));
  }
  var off = 0u;
  if (tid > 0u) { off = apart[tid - 1u]; }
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
  let total = atomicLoad(&counters[5]);
  let finalTotal = atomicLoad(&counters[0]);
  if (i < total) {
    pv[i] = tmp[i];
    alive[i] = 1u;
  } else if (i < finalTotal) {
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
          for (var s = gstart[c]; s < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); s++) {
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

const WW_P = `
struct WwP { scale : f32, dt : f32, cap : u32, seed : f32 };
`;

/** Ihmsen/Akinci 2012 : potentiels trapped-air + kinetic + wave-crest, spawn borné. */
export const kWwEmit = HEAD + NBRS + WW_P + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read>       curl    : array<f32>;
@group(0) @binding(6) var<storage, read_write> ww      : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(8) var<uniform> WP : WwP;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u || WP.scale < 0.01) { return; }
  let xi = pv[i].xy;
  let vi = pv[i].zw;
  let spd = length(vi);
  if (spd < 75.0) { return; }
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var n = 0u;
  var vRel = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
        let j = sidx[e];
        if (j == i) { continue; }
        let dxy = xi - pv[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2 || r2 < 1e-12) { continue; }
        n++;
        let rel = vi - pv[j].zw;
        vRel += max(-dot(rel, normalize(dxy)), 0.0);
      }
    }
  }
  let I_k = clamp(spd * spd / 750000.0, 0.0, 1.0);
  let I_ta = clamp(1.0 - f32(n) / 15.0, 0.0, 1.0) * clamp(vRel / (140.0 + spd), 0.0, 1.0);
  let I_wc = clamp(abs(curl[i]) / 75.0, 0.0, 1.0) * step(5.0, f32(n)) * step(f32(n), 22.0);
  let plunge = clamp(vi.y / 220.0, 0.0, 1.0) * step(10.0, f32(n));
  let I = 0.42 * I_ta + 0.36 * I_wc + 0.24 * I_k + 0.42 * plunge;
  if (I < 0.18) { return; }
  let h = hash21(vec2f(f32(i) * 0.017 + WP.seed, WP.seed * 0.31));
  if (h > I * WP.dt * WP.scale * 20.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  var typ = 2.0;
  if (n < 5u) { typ = 1.0; }
  else if (n > 10u || plunge > 0.22) { typ = 3.0; }
  let jitter = vec2f(h - 0.5, hash21(vec2f(WP.seed, f32(i))) - 0.5) * 6.0;
  let life0 = select(0.45 + I * 0.65, 1.05 + I * 0.95, typ > 2.5);
  ww[slot * 2u]     = vec4f(xi + jitter, typ, life0);
  ww[slot * 2u + 1u] = vec4f(vi * 0.78 + jitter * 8.0, 0.0, 0.0);
}
`;

export const kWwBody2 = HEAD + WW_P + `
@group(0) @binding(1) var<storage, read>       bodies : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> ww     : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(4) var<uniform> WP : WwP;
@compute @workgroup_size(8)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let b = gid.x;
  if (b >= min(P.bodyN, MAX_BODYC) || WP.scale < 0.01) { return; }
  let bd = bodies[b * 2u];
  let bm = bodies[b * 2u + 1u];
  let spd = length(bm.xy);
  if (spd < 36.0) { return; }
  let I = clamp(spd / 220.0, 0.0, 1.0);
  let h = hash21(vec2f(f32(b) * 2.1 + WP.seed, WP.seed * 0.29));
  if (h > I * WP.dt * WP.scale * 24.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let n = select(vec2f(0.0, -1.0), bm.xy / spd, spd > 1.0);
  let jitter = vec2f(h - 0.5, hash21(vec2f(WP.seed, f32(b))) - 0.5) * 7.0;
  let r = max(bd.z, 8.0);
  ww[slot * 2u] = vec4f(bd.xy + n * (r * 0.95) + jitter, 1.0, 0.48 + I * 0.7);
  ww[slot * 2u + 1u] = vec4f(bm.xy * 0.8 + jitter * 8.0, 0.0, 0.0);
}
`;

export const kWwRock2 = HEAD + WW_P + `
@group(0) @binding(1) var<storage, read>       obst   : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> ww     : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(4) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let k = gid.x;
  if (k >= min(P.obstN, MAX_OBSTC) || WP.scale < 0.01) { return; }
  let o = obst[k];
  if (o.z < 1.0) { return; }
  let spd = o.w;
  if (spd < 28.0) { return; }
  let I = clamp(spd / 180.0, 0.0, 1.0);
  let h = hash21(vec2f(f32(k) * 3.1 + WP.seed, WP.seed * 0.19));
  if (h > I * WP.dt * WP.scale * 18.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let jitter = vec2f(h - 0.5, hash21(vec2f(WP.seed, f32(k) + 2.2)) - 0.5) * 6.0;
  ww[slot * 2u] = vec4f(o.xy + jitter, 1.0, 0.42 + I * 0.65);
  ww[slot * 2u + 1u] = vec4f(jitter * 10.0, 0.0, 0.0);
}
`;

export const kWwCluster2 = HEAD + WW_P + `
@group(0) @binding(1) var<storage, read>       solid  : array<vec4f>;
@group(0) @binding(2) var<storage, read>       svel   : array<vec4f>;
@group(0) @binding(3) var<storage, read>       rest   : array<vec4f>;
@group(0) @binding(4) var<storage, read>       bodies : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> ww     : array<vec4f>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(7) var<uniform> WP : WwP;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID2 || WP.scale < 0.01) { return; }
  let p = solid[i];
  if (p.w < 0.5) { return; }
  let b = min(u32(p.w - 0.5), MAX_BODYC - 1u);
  let bd = bodies[b * 2u];
  let bm = bodies[b * 2u + 1u];
  let q = rest[i].xy;
  let cth = cos(bm.z);
  let sth = sin(bm.z);
  let goal = bd.xy + vec2f(cth * q.x - sth * q.y, sth * q.x + cth * q.y);
  let strain = length(p.xy - goal);
  let v = mix(svel[i].xy, bm.xy, vec2f(0.45));
  let spd = length(v);
  if (spd < 14.0 && strain < 2.4) { return; }
  let I_spd = clamp(spd / 240.0, 0.0, 1.0);
  let I_j = clamp(strain / 12.0, 0.0, 1.0);
  let I = 0.40 * I_spd + 0.60 * I_j;
  if (I < 0.12) { return; }
  let h = hash21(vec2f(f32(i) * 0.29 + WP.seed, WP.seed * 0.21));
  if (h > I * WP.dt * WP.scale * 22.0) { return; }
  let spawned = atomicAdd(&counters[8], 1u);
  if (spawned >= MAX_WW_SPAWN) { return; }
  let slot = atomicAdd(&counters[9], 1u) % min(WP.cap, CAPWW);
  if (ww[slot * 2u].w > 0.02) { return; }
  let jitter = vec2f(h - 0.5, hash21(vec2f(WP.seed, f32(i) + 7.3)) - 0.5) * 5.0;
  ww[slot * 2u] = vec4f(p.xy + jitter, 1.0, 0.40 + I * 0.7);
  ww[slot * 2u + 1u] = vec4f(v * 0.7 + jitter * 8.0, 0.0, 0.0);
}
`;

export const kSolid2Predict = HEAD + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> svel  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bodies: array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID2) { return; }
  var p = solid[i];
  if (p.w < 0.5) { return; }
  let b = min(u32(p.w - 0.5), MAX_BODYC - 1u);
  let bd = bodies[b * 2u];
  let bm = bodies[b * 2u + 1u];
  let rel = p.xy - bd.xy;
  let v = bm.xy + vec2f(-bm.w * rel.y, bm.w * rel.x);
  var x = p.x + v.x * P.dt;
  var y = p.y + v.y * P.dt;
  x = clamp(x, P.tankL + MARGIN, P.tankR - MARGIN);
  y = clamp(y, MARGIN, P.tankFloor - MARGIN);
  svel[i] = vec4f(v, 0.0, 0.0);
  solid[i] = vec4f(x, y, p.z, p.w);
}
`;

export const kSolid2Collide = HEAD + NBRS + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read>       pv    : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart: array<u32>;
@group(0) @binding(5) var<storage, read>       sidx  : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= MAX_SOLID2) { return; }
  var p = solid[i];
  if (p.w < 0.5) { return; }
  let xi = p.xy;
  let cb = cellId(xi.x, xi.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  let rs = 8.0;
  var push = vec2f(0.0);
  var nHit = 0.0;
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
        let j = sidx[e];
        if (j >= P.N || alive[j] == 0u) { continue; }
        let d = xi - pv[j].xy;
        let d2 = dot(d, d);
        if (d2 < rs * rs && d2 > 1e-8) {
          let dist = sqrt(d2);
          push += (d / dist) * (rs - dist);
          nHit += 1.0;
        }
      }
    }
  }
  if (nHit > 0.5) { p = vec4f(xi + push / nHit * 0.45, p.zw); }
  solid[i] = p;
}
`;

export const kShapeMatch2 = HEAD + `
@group(0) @binding(1) var<storage, read_write> solid : array<vec4f>;
@group(0) @binding(2) var<storage, read>       rest  : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(4) var<storage, read>       bodyCtl: array<vec4f>;
@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < ${MAX_BODIES}u; b++) {
    if (b >= P.bodyN) { break; }
    let base = b * SOLID2_PER;
    var bd = bodies[b * 2u];
    var bm = bodies[b * 2u + 1u];
    if (bodyCtl[b].z > 0.5) {
      let cth = cos(bm.z);
      let sth = sin(bm.z);
      for (var k = 0u; k < SOLID2_PER; k++) {
        var p = solid[base + k];
        if (p.w < 0.5) { continue; }
        let q = rest[base + k].xy;
        let goal = bd.xy + vec2f(cth * q.x - sth * q.y, sth * q.x + cth * q.y);
        solid[base + k] = vec4f(goal, p.zw);
      }
      continue;
    }
    var com = vec2f(0.0);
    var n = 0.0;
    for (var k = 0u; k < SOLID2_PER; k++) {
      let p = solid[base + k];
      if (p.w < 0.5) { continue; }
      com += p.xy; n += 1.0;
    }
    if (n < 3.0) { continue; }
    com /= n;
    var cr = 0.0;
    var qd = 0.0;
    for (var k = 0u; k < SOLID2_PER; k++) {
      let p = solid[base + k];
      if (p.w < 0.5) { continue; }
      let d = p.xy - com;
      let q = rest[base + k].xy;
      cr += q.x * d.y - q.y * d.x;
      qd += q.x * d.x + q.y * d.y;
    }
    let theta = atan2(cr, qd);
    let cth = cos(theta);
    let sth = sin(theta);
    for (var k = 0u; k < SOLID2_PER; k++) {
      var p = solid[base + k];
      if (p.w < 0.5) { continue; }
      let q = rest[base + k].xy;
      let centered = p.xy + bd.xy - com;
      let goal = bd.xy + vec2f(cth * q.x - sth * q.y, sth * q.x + cth * q.y);
      let kS = select(SHAPE_K, P.shapeK, P.shapeK > 0.01);
      p = vec4f(mix(centered, goal, clamp(kS, 0.15, 1.0)), p.zw);
      solid[base + k] = p;
    }
    bm.z = theta;
    bodies[b * 2u + 1u] = bm;
  }
}
`;

export const kSolid2Push = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read>       solid : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var pos = pv[i].xy;
  var vel = pv[i].zw;
  let rs = 8.0;
  let nS = min(P.bodyN * SOLID2_PER, MAX_SOLID2);
  for (var s = 0u; s < nS; s++) {
    let sp = solid[s];
    if (sp.w < 0.5) { continue; }
    let d = pos - sp.xy;
    let d2 = dot(d, d);
    if (d2 < rs * rs && d2 > 1e-8) {
      let dist = sqrt(d2);
      let n = d / dist;
      pos += n * (rs - dist);
      vel -= n * min(dot(vel, n), 0.0) * 0.52;
    }
  }
  pv[i] = vec4f(pos, vel);
}
`;

/** Advection + classification spray / foam / bulles. */
export const kWwStep = HEAD + NBRS + WW_P + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive   : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(5) var<storage, read_write> ww      : array<vec4f>;
@group(0) @binding(6) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(7) var<uniform> WP : WwP;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= min(WP.cap, CAPWW)) { return; }
  var rec = ww[i * 2u];
  if (rec.w <= 0.0) { return; }
  var vel = ww[i * 2u + 1u].xy;
  let cb = cellId(rec.x, rec.y);
  let cy0 = i32(cb) / i32(P.gw);
  let cx0 = i32(cb) % i32(P.gw);
  var n = 0u;
  var vF = vec2f(0.0);
  for (var yy = max(cy0 - 1, 0); yy <= min(cy0 + 1, i32(P.gh) - 1); yy++) {
    for (var xx = max(cx0 - 1, 0); xx <= min(cx0 + 1, i32(P.gw) - 1); xx++) {
      let c = u32(xx + yy * i32(P.gw));
      for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
        let j = sidx[e];
        let dxy = rec.xy - pv[j].xy;
        let r2 = dot(dxy, dxy);
        if (r2 >= HR2) { continue; }
        n++;
        vF += pv[j].zw;
      }
    }
  }
  if (n > 0u) { vF /= f32(n); }
  var typ = rec.z;
  if (typ < 1.5) {
    if (n > 8u) { typ = 2.0; }
  } else if (typ < 2.5) {
    if (n < 2u) { typ = 1.0; }
    else if (n > 20u) { typ = 3.0; }
  } else if (n < 8u) {
    typ = 2.0;
  }
  if (typ < 1.5) {
    vel.y += P.grav * WP.dt;
    vel *= 0.992;
  } else if (typ < 2.5) {
    vel = mix(vel, vec2f(vF.x, vel.y), vec2f(0.82));
    vel.y *= 0.22;
    vel *= 0.992;
  } else {
    vel = mix(vel, vF, vec2f(0.55));
    let sz = fract(sin(f32(i) * 12.9898) * 43758.5453);
    // Size-dependent buoyancy + sinusoidal lateral wobble for rising air bubbles.
    vel.y -= (240.0 + 260.0 * sz) * WP.dt;
    vel.x += sin(rec.y * 0.085 + f32(i) * 2.13) * (85.0 + 55.0 * sz) * WP.dt;
    vel *= 0.975;
  }
  var sp = length(vel);
  if (sp > 1600.0) { vel *= 1600.0 / sp; }
  rec = vec4f(rec.xy + vel * WP.dt, typ, rec.w);
  var decay = select(select(0.28, 0.55, typ < 2.5), 1.9, typ < 1.5);
  rec.w -= WP.dt * decay;
  if (rec.x < -40.0 || rec.x > P.simW + 40.0 || rec.y < -80.0 || rec.y > P.simH + 80.0) {
    rec.w = 0.0;
  }
  ww[i * 2u] = rec;
  ww[i * 2u + 1u] = vec4f(vel, 0.0, 0.0);
  if (rec.w > 0.02) { atomicAdd(&counters[10], 1u); }
}
`;
