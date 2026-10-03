
const CAPC    : u32 = 100000u;
const CAPWW   : u32 = 4000u;
const MAX_WW_SPAWN : u32 = 96u;
const S       : f32 = 16.0;
const MARGIN  : f32 = 4.0;
const HRAD    : f32 = 28.0;
const HR2     : f32 = 784.0;
const K_SPKY  : f32 = 2.9724492813764064e-8;
const K_POLY  : f32 = 1.481011480277626e-13;
const RHO0    : f32 = 0.00024426010976365264;
const LAMBDA_EPS : f32 = 0.001;
const SCORR_K : f32 = 2.0;
const SCORR_W : f32 = 0.00005880583787957406;
const XSPH    : f32 = 0.08;
const MAXSPD  : f32 = 2200.0;
const COH_NORM : f32 = 30118144.0;
const MODE_IPBF_INTERIOR : u32 = 1u;
const MODE_TAP_APERTURE : u32 = 2u;
const MAX_OBSTC : u32 = 24u;
const MAX_BODYC : u32 = 8u;
const JACOBI_MOMENTUM_BETA : f32 = 0.35;
const IPBF_RELAX : f32 = 0.5;
const IPBF_HESS_EPS : f32 = 0.000001;
const IPBF_INTERIOR_NEIGHBORS : u32 = 18u;
const IPBF_DAMP_ALPHA : f32 = 0.001;
const IPBF_DAMP_BETA : f32 = 60.0;
const FLEX_MU   : f32 = 0.42;
const BODY_G    : f32 = 1.0;
const S3VOL     : f32 = 4096.0;
const BODY_CONTACT_MARGIN : f32 = 3.0;
const BODY_SAMPLE_PAD : f32 = 24.0;
const MAX_CELL_CANDIDATES : u32 = 64u;
const SOLID_PER : u32 = 12u;
const MAX_SOLID : u32 = 96u;
const SHAPE_K   : f32 = 0.88;

fn poly6(r2 : f32) -> f32 {
  if (r2 >= HR2) { return 0.0; }
  let t = HR2 - r2;
  return K_POLY * t * t * t;
}
fn poly6Grad(d : vec3f) -> vec3f {
  let t = HR2 - dot(d, d);
  if (t <= 0.0) { return vec3f(0.0); }
  return (-6.0 * K_POLY * t * t) * d;
}
fn poly6Hessian(d : vec3f) -> mat3x3f {
  let t = HR2 - dot(d, d);
  if (t <= 0.0) { return mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0)); }
  let o = 24.0 * K_POLY * t;
  let q = -6.0 * K_POLY * t * t;
  return mat3x3f(
    vec3f(o*d.x*d.x + q, o*d.x*d.y,     o*d.x*d.z),
    vec3f(o*d.x*d.y,     o*d.y*d.y + q, o*d.y*d.z),
    vec3f(o*d.x*d.z,     o*d.y*d.z,     o*d.z*d.z + q)
  );
}
fn outerSym(v : vec3f) -> mat3x3f {
  return mat3x3f(
    vec3f(v.x*v.x, v.x*v.y, v.x*v.z),
    vec3f(v.x*v.y, v.y*v.y, v.y*v.z),
    vec3f(v.x*v.z, v.y*v.z, v.z*v.z)
  );
}
fn ipbfHessianTerm(c : f32, gradC : vec3f, hessC : mat3x3f) -> mat3x3f {
  if (abs(c) <= 1e-8) { return mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0)); }
  var h = outerSym(gradC);
  // Diaz et al., section 3.5 : C Hess(C), potentiellement indéfini,
  // devient une diagonale positive fondée sur la norme des colonnes.
  let geometricDiag = abs(c) * vec3f(length(hessC[0]), length(hessC[1]), length(hessC[2]));
  h[0][0] += geometricDiag.x;
  h[1][1] += geometricDiag.y;
  h[2][2] += geometricDiag.z;
  return h;
}
fn solveIpbf3(hIn : mat3x3f, force : vec3f) -> vec3f {
  var h = hIn;
  h[0][0] += IPBF_HESS_EPS;
  h[1][1] += IPBF_HESS_EPS;
  h[2][2] += IPBF_HESS_EPS;
  let a = h[0][0]; let b = h[1][0]; let c = h[2][0];
  let d = h[1][1]; let e = h[2][1]; let f = h[2][2];
  let det = a*(d*f - e*e) - b*(b*f - c*e) + c*(b*e - c*d);
  if (det <= IPBF_HESS_EPS * IPBF_HESS_EPS * IPBF_HESS_EPS) { return vec3f(0.0); }
  let out = vec3f(
    ((d*f-e*e)*force.x + (c*e-b*f)*force.y + (b*e-c*d)*force.z) / det,
    ((c*e-b*f)*force.x + (a*f-c*c)*force.y + (b*c-a*e)*force.z) / det,
    ((b*e-c*d)*force.x + (b*c-a*e)*force.y + (a*d-b*b)*force.z) / det
  );
  let l2 = dot(out, out);
  if (!(l2 >= 0.0) || l2 > 1e12) { return vec3f(0.0); }
  return out;
}
fn cohesionC(r : f32, h : f32) -> f32 {
  if (r > h || r < 1e-6) { return 0.0; }
  let q = r / h;
  if (q > 0.5) { return pow(h - r, 3.0) * pow(r, 3.0) / COH_NORM; }
  // Akinci 2013 : 2(h−r)³r³ − h⁶/64, normalisé par COH_NORM ; continu en
  // r = h/2 (valeur (h/2)⁶/COH_NORM). L'ancien « 2v³ − 1 » était discontinu.
  let v = (2.0 * pow(h - r, 3.0) * pow(r, 3.0)) / COH_NORM;
  return v - pow(0.5 * h, 6.0) / COH_NORM;
}
fn hash21(p : vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}
fn hash11(n : f32) -> f32 { return fract(sin(n) * 43758.5453123); }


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
  tension   : f32,
  shapeK    : f32,
  rhoScale  : f32,
  surfaceY  : f32,
  surfaceValid : f32,
};

@group(0) @binding(0) var<uniform> P : SimParams;

fn quatFromR(R : mat3x3f) -> vec4f {
  let m00 = R[0].x; let m11 = R[1].y; let m22 = R[2].z;
  let tr = m00 + m11 + m22;
  if (tr > 0.0) {
    let s = sqrt(tr + 1.0) * 2.0;
    return vec4f((R[1].z - R[2].y) / s, (R[2].x - R[0].z) / s, (R[0].y - R[1].x) / s, s * 0.25);
  }
  if (m00 > m11 && m00 > m22) {
    let s = sqrt(1.0 + m00 - m11 - m22) * 2.0;
    return vec4f(s * 0.25, (R[0].y + R[1].x) / s, (R[0].z + R[2].x) / s, (R[1].z - R[2].y) / s);
  }
  if (m11 > m22) {
    let s = sqrt(1.0 + m11 - m00 - m22) * 2.0;
    return vec4f((R[0].y + R[1].x) / s, s * 0.25, (R[1].z + R[2].y) / s, (R[2].x - R[0].z) / s);
  }
  let s = sqrt(1.0 + m22 - m00 - m11) * 2.0;
  return vec4f((R[0].z + R[2].x) / s, (R[1].z + R[2].y) / s, s * 0.25, (R[0].y - R[1].x) / s);
}
fn qRotate(q : vec4f, v : vec3f) -> vec3f {
  let u = q.xyz;
  return v + 2.0 * cross(u, cross(u, v) + q.w * v);
}
fn safeNormalizeQuat(q : vec4f) -> vec4f {
  let n2 = dot(q, q);
  if (!(n2 > 1.0e-10) || n2 > 1.0e10) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  return q * inverseSqrt(n2);
}
fn quatMul(a : vec4f, b : vec4f) -> vec4f {
  return vec4f(
    a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz),
    a.w * b.w - dot(a.xyz, b.xyz));
}
fn integrateQuatWorld(qIn : vec4f, omegaIn : vec3f, dt : f32) -> vec4f {
  let omega = clamp(omegaIn, vec3f(-12.0), vec3f(12.0));
  let speed = length(omega);
  let q = safeNormalizeQuat(qIn);
  if (speed < 1.0e-6 || dt <= 0.0) { return q; }
  let halfAngle = min(speed * dt, 0.35) * 0.5;
  let dq = vec4f(omega / speed * sin(halfAngle), cos(halfAngle));
  return safeNormalizeQuat(quatMul(dq, q));
}
fn confineBox(xIn : vec3f) -> vec3f {
  var x = xIn;
  x.x = clamp(x.x, P.minX + MARGIN, P.maxX - MARGIN);
  x.z = clamp(x.z, P.minZ + MARGIN, P.maxZ - MARGIN);
  if (P.floorOn > 0.5 && x.y < P.minY + MARGIN) { x.y = P.minY + MARGIN; }
  let dx = x.x - P.tapX;
  let dz = x.z - P.tapZ;
  let overTap = (P.mode & MODE_TAP_APERTURE) != 0u
    && x.y > P.maxY - 12.0
    && (dx * dx + dz * dz) < 400.0;
  if (!overTap && x.y > P.maxY - MARGIN) { x.y = P.maxY - MARGIN; }
  return x;
}

/**
 * Sommeil et amortissement exprimés en fonction du pas de temps.
 * L'ancien seuil fixe (16 px/s) dépassait g·dt (11,7 px/s à 2 sous-pas) : une
 * goutte au repos ne pouvait plus tomber sous la seule gravité et rampait, et
 * l'amortissement multiplicatif par sous-pas (×0,93) rendait le fluide
 * visqueux et dépendant du nombre de sous-pas. Ici : seuil ≤ 0,35·g·dt,
 * amortissement exp(−k·dt) en s⁻¹ (fort sur le bruit lent, faible en vol),
 * frottement sol en s⁻¹ également.
 */
fn settleVelocity(velIn : vec3f, pos : vec3f) -> vec3f {
  var vel = velIn;
  let sleep = max(0.35 * abs(P.grav) * P.dt, 0.5);
  let speed = length(vel);
  if (speed < sleep) {
    vel = vec3f(0.0);
  } else {
    let k = mix(1.6, 0.12, smoothstep(sleep, 8.0 * sleep, speed));
    vel *= exp(-k * P.dt);
  }
  if (P.floorOn > 0.5 && pos.y < P.minY + MARGIN + 10.0) {
    let fr = exp(-3.0 * P.dt);
    vel.x *= fr;
    vel.z *= fr;
    if (vel.y < 3.0 * sleep) { vel.y = min(vel.y, 0.0) * 0.08; }
  }
  return vel;
}

fn cellId(p : vec3f) -> u32 {
  // The 3D box is centred around x/z = 0. Grid coordinates must be local to
  // boxMin; otherwise every negative x/z particle collapses into cell zero.
  var cx = i32(floor((p.x - P.minX) / HRAD));
  var cy = i32(floor((p.y - P.minY) / HRAD));
  var cz = i32(floor((p.z - P.minZ) / HRAD));
  cx = clamp(cx, 0, max(i32(P.gw), 1) - 1);
  cy = clamp(cy, 0, max(i32(P.gh), 1) - 1);
  cz = clamp(cz, 0, max(i32(P.gz), 1) - 1);
  return u32(cx + (cy + cz * i32(P.gh)) * i32(P.gw));
}

fn rhoTarget() -> f32 {
  return RHO0 * clamp(P.rhoScale, 0.5, 2.0);
}
const DUCK_PROXY_C = array<vec3f, 6>(vec3f(0.0000000, -0.0600000, -0.0800000),vec3f(0.0000000, 0.6200000, 0.4200000),vec3f(0.0000000, 0.4112000, 0.1300000),vec3f(-0.7000000, -0.0200000, -0.1400000),vec3f(0.7000000, -0.0200000, -0.1400000),vec3f(0.0000000, 0.1400000, -1.0600000));
const DUCK_PROXY_R = array<vec3f, 6>(vec3f(0.7800000, 0.5600000, 1.0800000),vec3f(0.4200000, 0.4200000, 0.4200000),vec3f(0.2000000, 0.2000000, 0.2000000),vec3f(0.4000000, 0.1600000, 0.5200000),vec3f(0.4000000, 0.1600000, 0.5200000),vec3f(0.1000000, 0.2200000, 0.3600000));
fn duckProxyExtent(localDirection: vec3f, radius: f32) -> f32 {
  var extent = -1e6;
  for (var e = 0u; e < 6u; e++) {
    extent = max(extent, dot(DUCK_PROXY_C[e], localDirection) + length(DUCK_PROXY_R[e] * localDirection));
  }
  return extent * radius;
}
struct DuckProxyContact { position: vec3f, normal: vec3f, touched: bool }
fn duckProxyProject(point: vec3f, radius: f32, margin: f32) -> DuckProxyContact {
  var out = DuckProxyContact(point, vec3f(0.0, 1.0, 0.0), false);
  for (var sweep = 0u; sweep < 4u; sweep++) {
    var changed = false;
    for (var e = 0u; e < 6u; e++) {
      let center = DUCK_PROXY_C[e] * radius;
      let axes = DUCK_PROXY_R[e] * radius + vec3f(margin);
      let delta = out.position - center;
      let distance = length(delta / axes);
      if (distance < 1.0) {
        let projected = select(vec3f(0.0, axes.y, 0.0), delta / max(distance, 1e-6), distance > 1e-6);
        out.position = center + projected;
        out.normal = normalize(projected / (axes * axes));
        out.touched = true;
        changed = true;
      }
    }
    if (!changed) { break; }
  }
  return out;
}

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
  for (var b = 0u; b < 8u; b++) {
    if (b >= P.bodyN3) { break; }
    let bd = bState[b * 4u];
    let rr = max(abs(bd.w), 8.0) + 3.0;
    let dxyz = pos - bd.xyz;
    let d2 = dot(dxyz, dxyz);
    var touched = false;
    var n = vec3f(0.0, 1.0, 0.0);
    if (bd.w > 0.0 && d2 < rr * rr * 2.56) {
      let q = safeNormalizeQuat(bState[b * 4u + 3u]);
      let local = qRotate(vec4f(-q.xyz, q.w), dxyz);
      let contact = duckProxyProject(local, rr - 3.0, 3.0);
      if (contact.touched) {
        pos = bd.xyz + qRotate(q, contact.position);
        n = qRotate(q, contact.normal);
        touched = true;
      }
    } else if (bd.w <= 0.0 && d2 < rr * rr && d2 > 1e-9) {
      n = dxyz / sqrt(d2);
      pos = bd.xyz + n * rr;
      touched = true;
    }
    if (touched) {
      let bv = bState[b * 4u + 1u].xyz;
      let om = bState[b * 4u + 2u].xyz;
      let vsurf = bv + cross(om, pos - bd.xyz);
      var vrel = vel - vsurf;
      let vn = dot(vrel, n);
      var vt = vrel - n * vn;
      let mu = select(0.10, FLEX_MU, P.tension > 0.5);
      vt *= (1.0 - mu);
      vel = vsurf + n * max(vn, 0.0) * 0.22 + vt;
      vel = mix(vel, bv, vec3f(0.18));
      let spd = length(bv);
      if (spd > 28.0) {
        vel += n * min(spd, 420.0) * P.dt * 4.5;
      }
      if (bv.y < -55.0 && pos.y > bd.y - rr * 0.15) {
        vel.y += min(-bv.y, 300.0) * P.dt * 6.5;
      }
    }
  }
  pos = confineBox(pos);
  pv[i] = vec4f(pos, pv[i].w);
  velBuf[i] = vec4f(vel, 0.0);
}