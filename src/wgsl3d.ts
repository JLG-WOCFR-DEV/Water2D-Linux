export const S3 = 16;
export const HRAD3 = 28;
const HR2_3 = HRAD3 * HRAD3;

const K_POLY3 = 315 / (64 * Math.PI * Math.pow(HRAD3, 9));
const K_SPKY3 = 45 / (Math.PI * Math.pow(HRAD3, 6));
function poly6(r2: number): number { return r2 >= HR2_3 ? 0 : K_POLY3 * Math.pow(HR2_3 - r2, 3); }

let RHO0_3 = 0;
for (let dy = -HRAD3; dy <= HRAD3; dy += S3)
for (let dz = -HRAD3; dz <= HRAD3; dz += S3)
for (let dx = -HRAD3; dx <= HRAD3; dx += S3) RHO0_3 += poly6(dx*dx + dy*dy + dz*dz);

const LAMBDA_EPS3 = 0.008;
const SCORR_K3 = 12;
const SCORR_DQ2 = Math.pow(0.25 * HRAD3, 2);
const SCORR_W3 = poly6(SCORR_DQ2);
const XSPH3 = 0.04;
const MAXSPD3 = 2200;
const MARGIN3 = 4;
const COH_NORM3 = Math.pow(HRAD3 - HRAD3 / 2, 3) * Math.pow(HRAD3 / 2, 3) * 4;

export const SIMPARAMS3_SIZE = 128;
export const CAP3_MAX = 60000;

const F = (v: number) => {
  const s = String(v);
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

const CONSTS = `
const CAPC    : u32 = ${CAP3_MAX}u;
const S       : f32 = ${F(S3)};
const MARGIN  : f32 = ${F(MARGIN3)};
const HRAD    : f32 = ${F(HRAD3)};
const HR2     : f32 = ${F(HR2_3)};
const K_SPKY  : f32 = ${F(K_SPKY3)};
const RHO0    : f32 = ${F(RHO0_3)};
const LAMBDA_EPS : f32 = ${F(LAMBDA_EPS3)};
const SCORR_K : f32 = ${F(SCORR_K3)};
const SCORR_W : f32 = ${F(SCORR_W3)};
const XSPH    : f32 = ${F(XSPH3)};
const MAXSPD  : f32 = ${F(MAXSPD3)};
const COH_NORM : f32 = ${F(COH_NORM3)};

fn poly6(r2 : f32) -> f32 {
  if (r2 >= HR2) { return 0.0; }
  let t = HR2 - r2;
  return ${F(K_POLY3)} * t * t * t;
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
fn hash11(n : f32) -> f32 { return fract(sin(n) * 43758.5453123); }
`;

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
  gz        : u32,
  grav      : f32,
  vortEps   : f32,
  cohK      : f32,
  minX      : f32,
  maxX      : f32,
  minY      : f32,
  maxY      : f32,
  minZ      : f32,
  maxZ      : f32,
  tapX      : f32,
  tapY      : f32,
  tapZ      : f32,
  bodyN3    : u32,
  obstN     : u32,
  floorOn   : f32,
  iters     : u32,
};
`;

const HEAD = CONSTS + '\n' + PARAMS_STRUCT + `
@group(0) @binding(0) var<uniform> P : SimParams;

fn cellId(p : vec3f) -> u32 {
  var cx = i32(p.x / HRAD); var cy = i32(p.y / HRAD); var cz = i32(p.z / HRAD);
  cx = clamp(cx, 0, i32(P.gw) - 1);
  cy = clamp(cy, 0, i32(P.gh) - 1);
  cz = clamp(cz, 0, i32(P.gz) - 1);
  return u32(cx + (cy + cz * i32(P.gh)) * i32(P.gw));
}`;

// itère les voisins de la particule i (positions dans POS_SRC)
const NBR_BODY = `
  let xi = POS_SRC[i].xyz;
  let cb = cellId(xi);
  let ci = i32(cb);
  let gx = i32(P.gw); let gy = i32(P.gh);
  let czi = ci / (gx * gy);
  let cyi = (ci - czi * gx * gy) / gx;
  let cxi = ci - czi * gx * gy - cyi * gx;
`;

// ---- grille ----
export const kGridCount = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcount : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  atomicAdd(&gcount[cellId(pv[i].xyz)], 1u);
}`;

export const kGridScan = HEAD + `
@group(0) @binding(1) var<storage, read>       gcount   : array<u32>;
@group(0) @binding(2) var<storage, read_write> gstart   : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur     : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
var<workgroup> part : array<u32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3u) {
  let tid = lid.x;
  let nc  = P.gw * P.gh * P.gz;
  let chunk = (nc + 255u) / 256u;
  let beg = tid * chunk;
  let end = min(beg + chunk, nc);
  var sum = 0u;
  for (var c = beg; c < end; c++) { sum += gcount[c]; }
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
    gstart[c] = off + run;
    gcur[c]   = off + run;
    run += gcount[c];
  }
}`;

export const kGridScatter = HEAD + `
@group(0) @binding(1) var<storage, read>       pv    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur  : array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> sidx  : array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let slot = atomicAdd(&gcur[cellId(pv[i].xyz)], 1u);
  sidx[slot] = i;
}`;

// ---- prédiction (+ force souris le long du ray caméra) ----
export const kPredict = HEAD + `
struct MouseU {
  on   : f32,
  roX  : f32, roY : f32, roZ : f32,
  dX   : f32, dY  : f32, dZ  : f32,
  mvX  : f32, mvY : f32, mvZ : f32,
  rad  : f32,
};
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> qq     : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> qv     : array<vec4f>;
@group(0) @binding(5) var<storage, read>       alive  : array<u32>;
@group(0) @binding(6) var<uniform> Mouse : MouseU;
@group(0) @binding(7) var<storage, read> obst  : array<vec4f>;

fn projectBox(xIn : vec3f) -> vec3f {
  var x = xIn;
  x.x = clamp(x.x, P.minX + MARGIN, P.maxX - MARGIN);
  x.z = clamp(x.z, P.minZ + MARGIN, P.maxZ - MARGIN);
  if (P.floorOn > 0.5 && x.y < P.minY + MARGIN) { x.y = P.minY + MARGIN; }
  for (var k = 0u; k < P.obstN; k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxy = x - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      x = o.xyz + normalize(dxy) * rr;
    }
  }
  return x;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var vel = velBuf[i].xyz;
  vel.y -= P.grav * P.dt;
  if (Mouse.on > 0.5) {
    let ro = vec3f(Mouse.roX, Mouse.roY, Mouse.roZ);
    let rd = normalize(vec3f(Mouse.dX, Mouse.dY, Mouse.dZ));
    let t = dot(pv[i].xyz - ro, rd);
    let cp = ro + rd * max(t, 0.0);
    let dxy = pv[i].xyz - cp;
    let r2 = dot(dxy, dxy);
    let rr = Mouse.rad * Mouse.rad;
    if (r2 < rr && t > 0.0) {
      let fall = 1.0 - r2 / rr;
      vel += vec3f(Mouse.mvX, Mouse.mvY, Mouse.mvZ) * fall * P.dt * 14.0;
      let l = sqrt(r2);
      if (l > 1e-4 && l < Mouse.rad * 0.45) {
        vel += (dxy / l) * fall * P.dt * 260.0;
      }
    }
  }
  let sp = length(vel);
  if (sp > MAXSPD) { vel *= MAXSPD / sp; }
  qv[i] = vec4f(vel, 0.0);
  qq[i] = vec4f(projectBox(pv[i].xyz + vel * P.dt), 0.0);
}`;

// ---- lambda ----
export const kLambda = HEAD + `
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
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  var rho = poly6(0.0);
  var sgx = 0.0; var sgy = 0.0; var sgz = 0.0; var s2 = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          rho += poly6(r2);
          let r = sqrt(r2) + 1e-6;
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r / RHO0;
          let gv = g * dxyz;
          s2 += dot(gv, gv);
          sgx -= gv.x; sgy -= gv.y; sgz -= gv.z;
        }
      }
    }
  }
  s2 += sgx * sgx + sgy * sgy + sgz * sgz;
  lam[i] = -((rho / RHO0) - 1.0) / (s2 + LAMBDA_EPS);
  atomicMax(&counters[2], bitcast<u32>(abs(lam[i])));
  atomicMax(&counters[4], bitcast<u32>(abs((rho / RHO0) - 1.0)));
}`;

// ---- delta de position ----
export const kDeltaCalc = HEAD + `
@group(0) @binding(1) var<storage, read>       qq     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(5) var<storage, read>       lam    : array<f32>;
@group(0) @binding(6) var<storage, read_write> dOut   : array<vec4f>;
@group(0) @binding(7) var<storage, read>       obst   : array<vec4f>;
fn projectBoxD(xIn : vec3f) -> vec3f {
  var x = xIn;
  x.x = clamp(x.x, P.minX + MARGIN, P.maxX - MARGIN);
  x.z = clamp(x.z, P.minZ + MARGIN, P.maxZ - MARGIN);
  if (P.floorOn > 0.5 && x.y < P.minY + MARGIN) { x.y = P.minY + MARGIN; }
  for (var k = 0u; k < P.obstN; k++) {
    let o = obst[k];
    let rr = o.w + 3.0;
    let dxy = x - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      x = o.xyz + normalize(dxy) * rr;
    }
  }
  return x;
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'qq') + `
  var dl = vec3f(0.0);
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - qq[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2 || r2 < 1e-12) { continue; }
          let r = sqrt(r2);
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          var sc = 0.0;
          if (SCORR_W > 0.0) {
            let t = poly6(r2) / SCORR_W;
            sc = -SCORR_K * t * t * t * t;
          }
          dl -= (lam[i] + lam[j] + sc) / RHO0 * g * dxyz / r;
        }
      }
    }
  }
  let cl = length(dl);
  if (cl > S * 0.45) { dl *= S * 0.45 / cl; }
  dOut[i] = vec4f(projectBoxD(xi + dl), 0.0);
}`;

export const kDeltaApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> qq    : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive: array<u32>;
@group(0) @binding(3) var<storage, read>       dIn  : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  qq[i] = vec4f(dIn[i].xyz, 0.0);
}`;

// ---- vitesse finale + cull ----
export const kFinalize = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       qq     : array<vec4f>;
@group(0) @binding(4) var<storage, read>       qv     : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> alive  : array<u32>;
@group(0) @binding(6) var<storage, read>       obst   : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let inv = 1.0 / P.dt;
  var vel = (qq[i].xyz - pv[i].xyz) * inv;
  let sp2 = dot(vel, vel);
  if (sp2 > MAXSPD * MAXSPD) { vel *= MAXSPD / sqrt(sp2); }
  for (var k = 0u; k < P.obstN; k++) {
    let o = obst[k];
    let rr = o.w + 2.5;
    let dxy = qq[i].xyz - o.xyz;
    let d2 = dot(dxy, dxy);
    if (d2 < rr * rr && d2 > 1e-9) {
      let n = normalize(dxy);
      let vn = dot(vel, n);
      if (vn < 0.0) { vel -= vn * n; }
      vel *= 0.96;
    }
  }
  let pos = qq[i].xyz;
  if (pos.y < P.minY - 400.0 || pos.x < P.minX - 200.0 || pos.x > P.maxX + 200.0
   || pos.z < P.minZ - 200.0 || pos.z > P.maxZ + 200.0) {
    alive[i] = 0u;
  }
  pv[i] = vec4f(pos, 0.0);
  velBuf[i] = vec4f(vel, 0.0);
}`;

export const kVelSave = HEAD + `
@group(0) @binding(1) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velOld : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  velOld[i] = velBuf[i];
}`;

// ---- curl (vecteur rotationnel) ----
export const kCurl = HEAD + `
@group(0) @binding(1) var<storage, read>       pv      : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf  : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive   : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart  : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx    : array<u32>;
@group(0) @binding(6) var<storage, read_write> curlV   : array<vec4f>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  let vi = velBuf[i].xyz;
  var cv = vec3f(0.0);
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2 || r2 < 1e-12) { continue; }
          let r = sqrt(r2);
          let g = K_SPKY * (HRAD - r) * (HRAD - r) / r;
          cv += cross(velBuf[j].xyz - vi, g * dxyz);
        }
      }
    }
  }
  curlV[i] = vec4f(cv, 0.0);
  atomicMax(&counters[3], bitcast<u32>(length(cv)));
}`;

// ---- XSPH + vorticité + cohésion ----
export const kVCCCalc = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       gstart : array<u32>;
@group(0) @binding(5) var<storage, read>       sidx   : array<u32>;
@group(0) @binding(6) var<storage, read>       velOld : array<vec4f>;
@group(0) @binding(7) var<storage, read>       curlV  : array<vec4f>;
@group(0) @binding(8) var<storage, read_write> accOut : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
` + NBR_BODY.replace('POS_SRC', 'pv') + `
  let vi = velBuf[i].xyz;
  var ax = vec3f(0.0);
  let wi = curlV[i].xyz;
  var grad = vec3f(0.0);
  var coh = vec3f(0.0);
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < gstart[c + 1u]; e++) {
          let j = sidx[e];
          if (j == i) { continue; }
          let dxyz = xi - pv[j].xyz;
          let r2 = dot(dxyz, dxyz);
          if (r2 >= HR2) { continue; }
          let w = poly6(r2);
          ax += (velOld[j].xyz - vi) * w;
          if (r2 >= 1e-12) {
            let r = sqrt(r2);
            let dwj = curlV[j].xyz - wi;
            let gl = K_SPKY * (HRAD - r) * (HRAD - r) / r;
            grad -= gl * dwj * dxyz;
            if (P.cohK > 0.0) {
              let cc = P.cohK * cohesionC(r, HRAD) * P.dt;
              coh -= cc * dxyz / r;
            }
          }
        }
      }
    }
  }
  var acc = XSPH / RHO0 * ax + coh;
  // vorticité : f = eps * h * (normalize(grad |w|) × w_i)
  let gln = length(grad);
  let wlen = length(wi);
  if (gln > 1e-9 && wlen > 1e-9 && P.vortEps > 0.0) {
    acc += cross(grad / gln, wi) * P.vortEps * HRAD;
  }
  accOut[i] = vec4f(acc, 0.0);
}`;

export const kVCCApply = HEAD + `
@group(0) @binding(1) var<storage, read_write> velBuf: array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive : array<u32>;
@group(0) @binding(3) var<storage, read>       accIn : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  velBuf[i] = vec4f(velBuf[i].xyz + accIn[i].xyz, 0.0);
}`;

// ---- compaction ----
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

export const kCompactVelA = HEAD + `
@group(0) @binding(1) var<storage, read>       velBuf   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       aliveDst : array<u32>;
@group(0) @binding(4) var<storage, read_write> tmp      : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N) { return; }
  if (alive[i] != 0u) { tmp[aliveDst[i]] = velBuf[i]; }
}`;

export const kCompactB = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       tmp      : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> alive    : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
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
      P.tapX + (h1 - 0.5) * 24.0,
      P.tapY,
      P.tapZ + (h2 - 0.5) * 24.0, 0.0);
    alive[i] = 1u;
  } else {
    alive[i] = 0u;
  }
}`;

export const kCompactVelB = HEAD + `
@group(0) @binding(1) var<storage, read_write> velBuf   : array<vec4f>;
@group(0) @binding(2) var<storage, read>       tmp      : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive    : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= CAPC) { return; }
  let total = atomicLoad(&counters[0]);
  if (i < total) {
    velBuf[i] = tmp[i];
  } else if (i < total + P.emitN) {
    let k = f32(i - total);
    velBuf[i] = vec4f((hash11(k + 31.7) - 0.5) * 60.0, -260.0, (hash11(k + 77.3) - 0.5) * 60.0, 0.0);
  } else {
    velBuf[i] = vec4f(vec3f(0.0), 0.0);
  }
}`;

// ---- pack rendu : [x,y,z,val] ----
export const kRenderPack = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive  : array<u32>;
@group(0) @binding(3) var<storage, read_write> outBuf : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= CAPC) { return; }
  outBuf[i] = select(vec4f(0.0), vec4f(pv[i].xyz, 1.0), alive[i] != 0u && i < P.N);
}`;

// ---- corps flottants 3D ----
export const MAX_BODIES_3 = 4;

// ---- accumulation flotte/particules (parallèle, atomique, somme bornée) ----
// bacc par corps = [cnt, vxFXP, vyFXP, vzFXP] ; virgule fixe 1/256, ≤2048 contributeurs
export const kBodyAccum = HEAD + `
@group(0) @binding(1) var<storage, read>       pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read>       velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(5) var<storage, read_write> bacc   : array<atomic<i32>>;
const FXP : f32 = 256.0;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  let p = pv[i].xyz;
  let v = velBuf[i].xyz;
  for (var b = 0u; b < P.bodyN3; b++) {
    let bd = bState[b * 2u];
    let R = max(bd.w, 8.0) * 1.25;
    let dxyz = p - bd.xyz;
    if (dot(dxyz, dxyz) < R * R) {
      let slot = atomicAdd(&bacc[b * 4u], 1i);
      if (slot < 2048) {
        atomicAdd(&bacc[b * 4u + 1u], i32(clamp(v.x, -2600.0, 2600.0) * FXP));
        atomicAdd(&bacc[b * 4u + 2u], i32(clamp(v.y, -2600.0, 2600.0) * FXP));
        atomicAdd(&bacc[b * 4u + 3u], i32(clamp(v.z, -2600.0, 2600.0) * FXP));
      }
    }
  }
}`;

// ---- intégration des corps flottants (4 corps max : 1 thread suffit) ----
// bState[b*2]=[x,y,z,r], bState[b*2+1]=[vx,vy,vz,ratio] ; bCtl[b]=[tx,ty,tz,grabbed]
export const kBodyInt = HEAD + `
@group(0) @binding(1) var<storage, read>       bAcc   : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> bState : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bCtl   : array<vec4f>;
const S3C : f32 = ${F(S3)};
const FXP : f32 = 256.0;
@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    let ctl = bCtl[b];
    var bd = bState[b * 2u];
    var bm = bState[b * 2u + 1u];
    let r = max(bd.w, 8.0);
    let ratio = bm.w;
    if (ctl.w > 0.5) {
      bm = vec4f(clamp((ctl.xyz - bd.xyz) * 10.0, vec3f(-2600.0), vec3f(2600.0)), bm.w);
    } else {
      bm.y -= P.grav * P.dt;
    }
    let a = bAcc[b];
    let cnt = a.x;
    var sub = 0.0;
    if (cnt > 0u) {
      let fc = f32(cnt);
      let fv = vec3f(
        f32(bitcast<i32>(a.y)) / FXP / fc,
        f32(bitcast<i32>(a.z)) / FXP / fc,
        f32(bitcast<i32>(a.w)) / FXP / fc);
      sub = min(fc * S3C * S3C / (4.0 * 3.14159265 * r * r), 1.3);
      let dr = min(1.0, 5.0 * sub * P.dt);
      bm = vec4f(bm.xyz + (fv - bm.xyz) * dr, bm.w);
    }
    if (ctl.w < 0.5) {
      bm.y -= P.grav * (sub / ratio - 1.0) * 0.55 * P.dt;
    }
    bd = vec4f(bd.xyz + bm.xyz * P.dt, bd.w);
    // rebonds boîte
    var rest = 0.3;
    if (bd.x - r < P.minX) { bd.x = P.minX + r; bm.x = abs(bm.x) * rest; }
    if (bd.x + r > P.maxX) { bd.x = P.maxX - r; bm.x = -abs(bm.x) * rest; }
    if (bd.z - r < P.minZ) { bd.z = P.minZ + r; bm.z = abs(bm.z) * rest; }
    if (bd.z + r > P.maxZ) { bd.z = P.maxZ - r; bm.z = -abs(bm.z) * rest; }
    if (P.floorOn > 0.5 && bd.y - r < P.minY) { bd.y = P.minY + r; bm.y = abs(bm.y) * rest; }
    bState[b * 2u] = bd;
    bState[b * 2u + 1u] = bm;
  }
}`;

// ---- répulsion particules par les corps ----
export const kBodyPush = HEAD + `
@group(0) @binding(1) var<storage, read_write> pv     : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4f>;
@group(0) @binding(3) var<storage, read>       alive  : array<u32>;
@group(0) @binding(4) var<storage, read>       bState : array<vec4f>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }
  var pos = pv[i].xyz;
  var vel = velBuf[i].xyz;
  for (var b = 0u; b < ${MAX_BODIES_3}u; b++) {
    if (b >= P.bodyN3) { break; }
    let bd = bState[b * 2u];
    let rr = max(bd.w, 8.0) + 3.0;
    let dxyz = pos - bd.xyz;
    let d2 = dot(dxyz, dxyz);
    if (d2 < rr * rr && d2 > 1e-9) {
      let f = rr / sqrt(d2);
      pos = bd.xyz + dxyz * f;
      vel = mix(vel, bState[b * 2u + 1u].xyz, vec3f(0.25));
    }
  }
  pv[i] = vec4f(pos, 0.0);
  velBuf[i] = vec4f(vel, 0.0);
}`;

// ---- pack corps pour le rendu : [x,y,z,r] ----
export const kBodyPack = HEAD + `
@group(0) @binding(1) var<storage, read>       bState : array<vec4f>;
@group(0) @binding(2) var<storage, read_write> outB   : array<vec4f>;
@compute @workgroup_size(4)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let b = gid.x;
  if (b >= ${MAX_BODIES_3}u) { return; }
  if (b < P.bodyN3) {
    outB[b] = bState[b * 2u];
  } else {
    outB[b] = vec4f(vec3f(0.0), -1.0);
  }
}`;


// ---- rendu : sphères instanciées (icosphère dans un storage buffer) ----
export const CORNERS_PER_PARTICLE = 240;

export const kFillIndirect = HEAD + `
@group(0) @binding(1) var<storage, read_write>  counters : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> ind      : array<u32>;
@compute @workgroup_size(1)
fn main() {
  let t = atomicLoad(&counters[0]);
  ind[0] = ${CORNERS_PER_PARTICLE}u * t;
  ind[1] = t;
}`;

export const sphereProgram = /* wgsl */`
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
struct SphParams {
  ptR  : f32,
  mode : f32,
  pad1 : f32,
  pad2 : f32,
};
@group(0) @binding(0) var<uniform> R   : R3P;
@group(0) @binding(1) var<uniform> Sph : SphParams;
@group(0) @binding(2) var<storage, read> parts : array<vec4f>;
@group(0) @binding(3) var<storage, read> ico   : array<vec4f>;

struct VSOut {
  @builtin(position) pos    : vec4f,
  @location(0) world  : vec3f,
  @location(1) normal : vec3f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  let pi  = vi / ${CORNERS_PER_PARTICLE}u;
  let ci  = vi % ${CORNERS_PER_PARTICLE}u;
  let c   = parts[pi].xyz;
  let rad = select(Sph.ptR, parts[pi].w, Sph.mode > 0.5);
  if (rad <= 0.0 || c.y < -9000.0) {
    var skip : VSOut;
    skip.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return skip;
  }
  let uN  = ico[ci].xyz;
  let wp  = c + uN * rad;
  var o : VSOut;
  o.pos    = R.vp * vec4f(wp, 1.0);
  o.world  = wp;
  o.normal = uN;
  return o;
}
struct FSOut {
  @location(0) dist : vec4f,
};
@fragment
fn fs(in: VSOut) -> FSOut {
  let ro = R.camPos.xyz;
  let d  = length(in.world - ro);
  var o : FSOut;
  o.dist = vec4f(d, normalize(in.normal) * 0.5 + 0.5);
  return o;
}`;

// ---- lissage bilatéral H/V (distance + normales encodées) ----
export const blurDProgram = (taps: number) => /* wgsl */`
struct Dir { off : vec2f, range : f32, pad0 : f32, pad1 : f32 };
@group(0) @binding(0) var samp : sampler;
@group(0) @binding(1) var tex  : texture_2d<f32>;
@group(0) @binding(2) var<uniform> D : Dir;
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let c  = textureSampleLevel(tex, samp, in.uv, 0.0);
  var sd = 0.0;
  var sn = vec3f(0.0);
  var sw = 0.0001;
  for (var k : i32 = -${taps}; k <= ${taps}; k++) {
    let fk = f32(k);
    let s  = textureSampleLevel(tex, samp, in.uv + D.off * fk, 0.0);
    let dd = s.r - c.r;
    let w  = exp(-fk * fk * 0.25) * exp(-dd * dd * D.range);
    sd += s.r * w;
    sn += (s.gba * 2.0 - 1.0) * w;
    sw += w;
  }
  let nEnc = (sn / sw) * 0.5 + 0.5;
  return FOut(vec4f(sd / sw, nEnc));
}`;

// ---- rendu final SSFR ----
export const shade3Program = /* wgsl */`
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
struct Env {
  tapX : f32, tapY : f32, tapZ : f32, tapOn : f32,
};
@group(0) @binding(0) var<uniform> R   : R3P;
@group(0) @binding(1) var samp    : sampler;
@group(0) @binding(2) var texSm   : texture_2d<f32>;
@group(0) @binding(3) var texRaw  : texture_2d<f32>;
@group(0) @binding(4) var<uniform> ENV : Env;

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}

const SUN = vec3f(-0.45, 0.75, 0.35);

fn hash21(p : vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

fn sky(d : vec3f) -> vec3f {
  let t = smoothstep(-0.1, 0.6, d.y);
  var c = mix(vec3f(0.36, 0.44, 0.55), vec3f(0.12, 0.22, 0.42), t);
  let s = max(dot(normalize(d), normalize(SUN)), 0.0);
  c += vec3f(1.0, 0.95, 0.85) * pow(s, 180.0) * 3.0;
  return c;
}
fn floorCol(p : vec3f) -> vec3f {
  let g = abs(fract(p.xz / 90.0) - 0.5) * 90.0;
  let line = min(g.x, g.y);
  let grout = smoothstep(1.2, 2.8, line);
  let chk = select(0.72, 0.82, (i32(floor(p.x / 90.0)) + i32(floor(p.z / 90.0))) % 2 == 0);
  let fade = exp(-length(p.xz) * 0.0016);
  return mix(vec3f(0.05, 0.08, 0.11), vec3f(chk * 0.30, chk * 0.42, chk * 0.48), grout) * (0.25 + 0.75 * fade);
}

// ray vs AABB analytique ; renvoie t (>0) ou -1
fn rayBox(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f) -> f32 {
  let inv = 1.0 / max(abs(rd), vec3f(1e-6)) * sign(rd + vec3f(1e-9));
  let t0 = (cmin - ro) * inv;
  let t1 = (cmax - ro) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tmax < 0.0 || tmin > tmax) { return -1.0; }
  return select(tmin, tmax, tmin < 0.0);
}

fn boxNormal(p : vec3f, cmin : vec3f, cmax : vec3f) -> vec3f {
  let c = (cmin + cmax) * 0.5;
  let h = (cmax - cmin) * 0.5;
  let d = abs((p - c) / h);
  if (d.x >= d.y && d.x >= d.z) { return vec3f(sign(p.x - c.x), 0.0, 0.0); }
  if (d.y >= d.z)               { return vec3f(0.0, sign(p.y - c.y), 0.0); }
  return vec3f(0.0, 0.0, sign(p.z - c.z));
}

fn metalCol(p : vec3f, n : vec3f) -> vec3f {
  var m = vec3f(0.38, 0.42, 0.47);
  m *= 0.85 + 0.15 * hash21(floor(vec2f(p.y, atan2(p.z, p.x)) * 0.25));
  let L = normalize(SUN);
  m += vec3f(0.22) * pow(max(dot(n, L), 0.0), 40.0);
  m += vec3f(0.10) * pow(max(dot(reflect(-L, n), normalize(R.camPos.xyz - p)), 0.0), 60.0);
  return m;
}

struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let tanF = R.fwd.w;
  let aspect = R.right.w;
  let ndc = in.uv * 2.0 - 1.0;
  let rd = normalize(R.fwd.xyz + R.right.xyz * ndc.x * tanF * aspect + R.up.xyz * ndc.y * tanF);

  // fond : ciel + sol quadrillé
  var bg = sky(rd);
  if (rd.y < -0.02) {
    let tPlane = -(R.camPos.y + 60.0) / rd.y;
    if (tPlane > 0.0) {
      bg = floorCol(R.camPos.xyz + rd * tPlane);
    }
  }

  let sRaw = textureSampleLevel(texRaw, samp, in.uv, 0.0);
  var surfDist = sRaw.r;
  var isWater = sRaw.r > 0.0;

  // robinet : tube vertical + bec, occlusion correcte de l'eau derrière
  if (ENV.tapOn > 0.5) {
    let tc = vec3f(ENV.tapX, ENV.tapY, ENV.tapZ);
    let tp = rayBox(R.camPos.xyz, rd, tc - vec3f(15.0, 30.0, 15.0), tc + vec3f(15.0, 130.0, 15.0));
    let ts = rayBox(R.camPos.xyz, rd, tc - vec3f(26.0, 44.0, 26.0), tc + vec3f(26.0, 28.0, 26.0));
    var tf = -1.0;
    var which = 0u;
    if (tp > 0.0) { tf = tp; which = 1u; }
    if (ts > 0.0 && (tf < 0.0 || ts < tf)) { tf = ts; which = 2u; }
    if (tf > 0.0 && (!isWater || tf < surfDist)) {
      let hp = R.camPos.xyz + rd * tf;
      var cmin = tc - vec3f(15.0, 30.0, 15.0);
      var cmax = tc + vec3f(15.0, 130.0, 15.0);
      if (which == 2u) { cmin = tc - vec3f(26.0, 44.0, 26.0); cmax = tc + vec3f(26.0, 28.0, 26.0); }
      let mc = metalCol(hp, boxNormal(hp, cmin, cmax));
      return FOut(vec4f(mc, 1.0));
    }
  }

  if (!isWater) {
    return FOut(vec4f(bg, 1.0));
  }
  let sSm = textureSampleLevel(texSm, samp, in.uv, 0.0);

  let world = R.camPos.xyz + rd * sSm.r;
  var n = normalize(sSm.gba * 2.0 - 1.0);
  if (dot(n, rd) > 0.0) { n = -n; }

  let V = -rd;
  let L = normalize(SUN);
  let Hv = normalize(L + V);
  let F = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  let refl = reflect(rd, n);
  let body = vec3f(0.06, 0.34, 0.46) * (0.55 + 0.45 * clamp(world.y / 220.0 + 0.4, 0.15, 1.0));
  var col = mix(body, sky(refl), clamp(F, 0.0, 1.0));
  col += vec3f(1.0, 0.98, 0.92) * pow(max(dot(n, Hv), 0.0), 260.0) * 2.6;

  // écume sur les discontinuités de profondeur
  let edge = smoothstep(14.0, 60.0, abs(sRaw.r - sSm.r));
  col = mix(col, vec3f(0.9, 0.95, 0.98), edge * 0.7);

  col *= mix(1.0, 0.86, clamp(sSm.r / 1600.0, 0.0, 1.0));

  return FOut(vec4f(col, 1.0));
}`;
