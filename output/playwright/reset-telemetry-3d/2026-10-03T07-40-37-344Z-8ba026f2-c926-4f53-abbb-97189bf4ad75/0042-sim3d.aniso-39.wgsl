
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
const AN_LAMBDA  : f32 = 0.90;
const AN_KR      : f32 = 4.20;
const AN_KN      : f32 = 1.00;
const AN_KS      : f32 = 1400.0;
const AN_STRETCH : f32 = 2.20;
const AN_MINEXT  : f32 = 0.65;
const AN_NEPS    : f32 = 10.0;
@group(0) @binding(1) var<storage, read>       pv       : array<vec4f>;
@group(0) @binding(2) var<storage, read>       alive    : array<u32>;
@group(0) @binding(3) var<storage, read>       gstart   : array<u32>;
@group(0) @binding(4) var<storage, read>       sidx     : array<u32>;
@group(0) @binding(5) var<storage, read_write> smoothPos: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> gOut     : array<vec4f>;
struct Eigen { a : mat3x3f, v : mat3x3f };
fn jacobi(aIn: mat3x3f) -> Eigen {
  var a = aIn;
  var v = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  for (var sweep = 0; sweep < 6; sweep++) {
    for (var p = 0; p < 2; p++) {
      for (var q = p + 1; q < 3; q++) {
        let apq = a[q][p];
        if (abs(apq) < 1.0e-12) { continue; }
        let theta = (a[q][q] - a[p][p]) / (2.0 * apq);
        var t = sign(theta) / (abs(theta) + sqrt(theta * theta + 1.0));
        if (theta == 0.0) { t = 1.0; }
        let cth = 1.0 / sqrt(t * t + 1.0);
        let s = t * cth;
        var r = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
        r[p][p] = cth; r[q][q] = cth;
        r[q][p] = s;   r[p][q] = -s;
        a = transpose(r) * a * r;
        v = v * r;
      }
    }
  }
  var e : Eigen;
  e.a = a;
  e.v = v;
  return e;
}
fn storeG(i: u32, G: mat3x3f, n: f32) {
  gOut[i * 2u + 0u] = vec4f(G[0][0], G[1][0], G[2][0], G[1][1]);
  gOut[i * 2u + 1u] = vec4f(G[2][1], G[2][2], determinant(G), n);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  if (i >= P.N || alive[i] == 0u) { return; }

  let xi = pv[i].xyz;
  let cb = cellId(xi);
  let ci = i32(cb);
  let gx = i32(P.gw); let gy = i32(P.gh);
  let czi = ci / (gx * gy);
  let cyi = (ci - czi * gx * gy) / gx;
  let cxi = ci - czi * gx * gy - cyi * gx;

  let r2max = HR2;
  let invR = 1.0 / HRAD;
  var sd = vec3f(0.0);
  var m2 = mat3x3f(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  var wsum = 0.0;
  var n = 0.0;
  for (var dz = max(czi - 1, 0); dz <= min(czi + 1, i32(P.gz) - 1); dz++) {
    for (var dy = max(cyi - 1, 0); dy <= min(cyi + 1, gy - 1); dy++) {
      for (var dx = max(cxi - 1, 0); dx <= min(cxi + 1, gx - 1); dx++) {
        let c = u32(dx + (dy + dz * gy) * gx);
        for (var e = gstart[c]; e < min(gstart[c + 1u], gstart[c] + MAX_CELL_CANDIDATES); e++) {
          let j = sidx[e];
          let d = pv[j].xyz - xi;
          let r2 = dot(d, d);
          if (r2 >= r2max) { continue; }
          let t = sqrt(max(r2, 0.0)) * invR;
          let w = 1.0 - t * t * t;
          sd += d * w;
          m2[0] += d * (d.x * w);
          m2[1] += d * (d.y * w);
          m2[2] += d * (d.z * w);
          wsum += w;
          n += 1.0;
        }
      }
    }
  }
  let Giso = mat3x3f(AN_KN / HRAD, 0.0, 0.0, 0.0, AN_KN / HRAD, 0.0, 0.0, 0.0, AN_KN / HRAD);
  if (wsum <= 1e-6 || n < AN_NEPS * 0.35) {
    smoothPos[i] = vec4f(xi, pv[i].w);
    storeG(i, Giso, n);
    return;
  }
  let dbar = sd / wsum;
  smoothPos[i] = vec4f(xi + dbar * AN_LAMBDA, pv[i].w);
  var cov = m2;
  cov[0] = cov[0] / wsum - dbar * dbar.x;
  cov[1] = cov[1] / wsum - dbar * dbar.y;
  cov[2] = cov[2] / wsum - dbar * dbar.z;
  let ev = jacobi(cov);
  let R = ev.v;
  let sig = vec3f(ev.a[0][0], ev.a[1][1], ev.a[2][2]);
  let s1 = max(sig.x, max(sig.y, sig.z));
  let taut = clamp(P.tension / 9.0, 0.0, 1.0);
  let kr = mix(3.60, AN_KR, taut);
  let stretch = mix(1.80, AN_STRETCH, taut);
  var ext = AN_KS * max(sig, vec3f(s1 / kr));
  ext = ext / max(1.0, max(ext.x, max(ext.y, ext.z)) / stretch);
  ext = max(ext, vec3f(AN_MINEXT));
  let inv = 1.0 / (HRAD * ext);
  let Gan = R * mat3x3f(inv.x, 0.0, 0.0, 0.0, inv.y, 0.0, 0.0, 0.0, inv.z) * transpose(R);
  let mixW = smoothstep(AN_NEPS * 0.4, AN_NEPS * 1.6, n);
  var G : mat3x3f;
  G[0] = mix(Giso[0], Gan[0], vec3f(mixW));
  G[1] = mix(Giso[1], Gan[1], vec3f(mixW));
  G[2] = mix(Giso[2], Gan[2], vec3f(mixW));
  storeG(i, G, n);
}