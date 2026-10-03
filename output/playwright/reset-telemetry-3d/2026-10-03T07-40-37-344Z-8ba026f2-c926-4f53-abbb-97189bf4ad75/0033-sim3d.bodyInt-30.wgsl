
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

const DUCK_VOLUME_POINTS = array<vec3f, 446>(
  vec3f(-0.0916667, 0.1270000, -1.1607143),
  vec3f(0.0916667, 0.1270000, -1.1607143),
  vec3f(-0.2750000, -0.2050000, -0.9878571),
  vec3f(-0.0916667, -0.2050000, -0.9878571),
  vec3f(0.0916667, -0.2050000, -0.9878571),
  vec3f(0.2750000, -0.2050000, -0.9878571),
  vec3f(-0.2750000, -0.0390000, -0.9878571),
  vec3f(-0.0916667, -0.0390000, -0.9878571),
  vec3f(0.0916667, -0.0390000, -0.9878571),
  vec3f(0.2750000, -0.0390000, -0.9878571),
  vec3f(-0.2750000, 0.1270000, -0.9878571),
  vec3f(-0.0916667, 0.1270000, -0.9878571),
  vec3f(0.0916667, 0.1270000, -0.9878571),
  vec3f(0.2750000, 0.1270000, -0.9878571),
  vec3f(-0.2750000, -0.3710000, -0.8150000),
  vec3f(-0.0916667, -0.3710000, -0.8150000),
  vec3f(0.0916667, -0.3710000, -0.8150000),
  vec3f(0.2750000, -0.3710000, -0.8150000),
  vec3f(-0.4583333, -0.2050000, -0.8150000),
  vec3f(-0.2750000, -0.2050000, -0.8150000),
  vec3f(-0.0916667, -0.2050000, -0.8150000),
  vec3f(0.0916667, -0.2050000, -0.8150000),
  vec3f(0.2750000, -0.2050000, -0.8150000),
  vec3f(0.4583333, -0.2050000, -0.8150000),
  vec3f(-0.4583333, -0.0390000, -0.8150000),
  vec3f(-0.2750000, -0.0390000, -0.8150000),
  vec3f(-0.0916667, -0.0390000, -0.8150000),
  vec3f(0.0916667, -0.0390000, -0.8150000),
  vec3f(0.2750000, -0.0390000, -0.8150000),
  vec3f(0.4583333, -0.0390000, -0.8150000),
  vec3f(-0.4583333, 0.1270000, -0.8150000),
  vec3f(-0.2750000, 0.1270000, -0.8150000),
  vec3f(-0.0916667, 0.1270000, -0.8150000),
  vec3f(0.0916667, 0.1270000, -0.8150000),
  vec3f(0.2750000, 0.1270000, -0.8150000),
  vec3f(0.4583333, 0.1270000, -0.8150000),
  vec3f(-0.2750000, 0.2930000, -0.8150000),
  vec3f(-0.0916667, 0.2930000, -0.8150000),
  vec3f(0.0916667, 0.2930000, -0.8150000),
  vec3f(0.2750000, 0.2930000, -0.8150000),
  vec3f(-0.4583333, -0.3710000, -0.6421429),
  vec3f(-0.2750000, -0.3710000, -0.6421429),
  vec3f(-0.0916667, -0.3710000, -0.6421429),
  vec3f(0.0916667, -0.3710000, -0.6421429),
  vec3f(0.2750000, -0.3710000, -0.6421429),
  vec3f(0.4583333, -0.3710000, -0.6421429),
  vec3f(-0.4583333, -0.2050000, -0.6421429),
  vec3f(-0.2750000, -0.2050000, -0.6421429),
  vec3f(-0.0916667, -0.2050000, -0.6421429),
  vec3f(0.0916667, -0.2050000, -0.6421429),
  vec3f(0.2750000, -0.2050000, -0.6421429),
  vec3f(0.4583333, -0.2050000, -0.6421429),
  vec3f(-0.6416667, -0.0390000, -0.6421429),
  vec3f(-0.4583333, -0.0390000, -0.6421429),
  vec3f(-0.2750000, -0.0390000, -0.6421429),
  vec3f(-0.0916667, -0.0390000, -0.6421429),
  vec3f(0.0916667, -0.0390000, -0.6421429),
  vec3f(0.2750000, -0.0390000, -0.6421429),
  vec3f(0.4583333, -0.0390000, -0.6421429),
  vec3f(0.6416667, -0.0390000, -0.6421429),
  vec3f(-0.4583333, 0.1270000, -0.6421429),
  vec3f(-0.2750000, 0.1270000, -0.6421429),
  vec3f(-0.0916667, 0.1270000, -0.6421429),
  vec3f(0.0916667, 0.1270000, -0.6421429),
  vec3f(0.2750000, 0.1270000, -0.6421429),
  vec3f(0.4583333, 0.1270000, -0.6421429),
  vec3f(-0.2750000, 0.2930000, -0.6421429),
  vec3f(-0.0916667, 0.2930000, -0.6421429),
  vec3f(0.0916667, 0.2930000, -0.6421429),
  vec3f(0.2750000, 0.2930000, -0.6421429),
  vec3f(-0.2750000, -0.5370000, -0.4692857),
  vec3f(-0.0916667, -0.5370000, -0.4692857),
  vec3f(0.0916667, -0.5370000, -0.4692857),
  vec3f(0.2750000, -0.5370000, -0.4692857),
  vec3f(-0.4583333, -0.3710000, -0.4692857),
  vec3f(-0.2750000, -0.3710000, -0.4692857),
  vec3f(-0.0916667, -0.3710000, -0.4692857),
  vec3f(0.0916667, -0.3710000, -0.4692857),
  vec3f(0.2750000, -0.3710000, -0.4692857),
  vec3f(0.4583333, -0.3710000, -0.4692857),
  vec3f(-0.6416667, -0.2050000, -0.4692857),
  vec3f(-0.4583333, -0.2050000, -0.4692857),
  vec3f(-0.2750000, -0.2050000, -0.4692857),
  vec3f(-0.0916667, -0.2050000, -0.4692857),
  vec3f(0.0916667, -0.2050000, -0.4692857),
  vec3f(0.2750000, -0.2050000, -0.4692857),
  vec3f(0.4583333, -0.2050000, -0.4692857),
  vec3f(0.6416667, -0.2050000, -0.4692857),
  vec3f(-0.8250000, -0.0390000, -0.4692857),
  vec3f(-0.6416667, -0.0390000, -0.4692857),
  vec3f(-0.4583333, -0.0390000, -0.4692857),
  vec3f(-0.2750000, -0.0390000, -0.4692857),
  vec3f(-0.0916667, -0.0390000, -0.4692857),
  vec3f(0.0916667, -0.0390000, -0.4692857),
  vec3f(0.2750000, -0.0390000, -0.4692857),
  vec3f(0.4583333, -0.0390000, -0.4692857),
  vec3f(0.6416667, -0.0390000, -0.4692857),
  vec3f(0.8250000, -0.0390000, -0.4692857),
  vec3f(-0.6416667, 0.1270000, -0.4692857),
  vec3f(-0.4583333, 0.1270000, -0.4692857),
  vec3f(-0.2750000, 0.1270000, -0.4692857),
  vec3f(-0.0916667, 0.1270000, -0.4692857),
  vec3f(0.0916667, 0.1270000, -0.4692857),
  vec3f(0.2750000, 0.1270000, -0.4692857),
  vec3f(0.4583333, 0.1270000, -0.4692857),
  vec3f(0.6416667, 0.1270000, -0.4692857),
  vec3f(-0.4583333, 0.2930000, -0.4692857),
  vec3f(-0.2750000, 0.2930000, -0.4692857),
  vec3f(-0.0916667, 0.2930000, -0.4692857),
  vec3f(0.0916667, 0.2930000, -0.4692857),
  vec3f(0.2750000, 0.2930000, -0.4692857),
  vec3f(0.4583333, 0.2930000, -0.4692857),
  vec3f(-0.2750000, -0.5370000, -0.2964286),
  vec3f(-0.0916667, -0.5370000, -0.2964286),
  vec3f(0.0916667, -0.5370000, -0.2964286),
  vec3f(0.2750000, -0.5370000, -0.2964286),
  vec3f(-0.4583333, -0.3710000, -0.2964286),
  vec3f(-0.2750000, -0.3710000, -0.2964286),
  vec3f(-0.0916667, -0.3710000, -0.2964286),
  vec3f(0.0916667, -0.3710000, -0.2964286),
  vec3f(0.2750000, -0.3710000, -0.2964286),
  vec3f(0.4583333, -0.3710000, -0.2964286),
  vec3f(-0.6416667, -0.2050000, -0.2964286),
  vec3f(-0.4583333, -0.2050000, -0.2964286),
  vec3f(-0.2750000, -0.2050000, -0.2964286),
  vec3f(-0.0916667, -0.2050000, -0.2964286),
  vec3f(0.0916667, -0.2050000, -0.2964286),
  vec3f(0.2750000, -0.2050000, -0.2964286),
  vec3f(0.4583333, -0.2050000, -0.2964286),
  vec3f(0.6416667, -0.2050000, -0.2964286),
  vec3f(-1.0083333, -0.0390000, -0.2964286),
  vec3f(-0.8250000, -0.0390000, -0.2964286),
  vec3f(-0.6416667, -0.0390000, -0.2964286),
  vec3f(-0.4583333, -0.0390000, -0.2964286),
  vec3f(-0.2750000, -0.0390000, -0.2964286),
  vec3f(-0.0916667, -0.0390000, -0.2964286),
  vec3f(0.0916667, -0.0390000, -0.2964286),
  vec3f(0.2750000, -0.0390000, -0.2964286),
  vec3f(0.4583333, -0.0390000, -0.2964286),
  vec3f(0.6416667, -0.0390000, -0.2964286),
  vec3f(0.8250000, -0.0390000, -0.2964286),
  vec3f(1.0083333, -0.0390000, -0.2964286),
  vec3f(-0.6416667, 0.1270000, -0.2964286),
  vec3f(-0.4583333, 0.1270000, -0.2964286),
  vec3f(-0.2750000, 0.1270000, -0.2964286),
  vec3f(-0.0916667, 0.1270000, -0.2964286),
  vec3f(0.0916667, 0.1270000, -0.2964286),
  vec3f(0.2750000, 0.1270000, -0.2964286),
  vec3f(0.4583333, 0.1270000, -0.2964286),
  vec3f(0.6416667, 0.1270000, -0.2964286),
  vec3f(-0.4583333, 0.2930000, -0.2964286),
  vec3f(-0.2750000, 0.2930000, -0.2964286),
  vec3f(-0.0916667, 0.2930000, -0.2964286),
  vec3f(0.0916667, 0.2930000, -0.2964286),
  vec3f(0.2750000, 0.2930000, -0.2964286),
  vec3f(0.4583333, 0.2930000, -0.2964286),
  vec3f(-0.0916667, 0.4590000, -0.2964286),
  vec3f(0.0916667, 0.4590000, -0.2964286),
  vec3f(-0.2750000, -0.5370000, -0.1235714),
  vec3f(-0.0916667, -0.5370000, -0.1235714),
  vec3f(0.0916667, -0.5370000, -0.1235714),
  vec3f(0.2750000, -0.5370000, -0.1235714),
  vec3f(-0.6416667, -0.3710000, -0.1235714),
  vec3f(-0.4583333, -0.3710000, -0.1235714),
  vec3f(-0.2750000, -0.3710000, -0.1235714),
  vec3f(-0.0916667, -0.3710000, -0.1235714),
  vec3f(0.0916667, -0.3710000, -0.1235714),
  vec3f(0.2750000, -0.3710000, -0.1235714),
  vec3f(0.4583333, -0.3710000, -0.1235714),
  vec3f(0.6416667, -0.3710000, -0.1235714),
  vec3f(-0.6416667, -0.2050000, -0.1235714),
  vec3f(-0.4583333, -0.2050000, -0.1235714),
  vec3f(-0.2750000, -0.2050000, -0.1235714),
  vec3f(-0.0916667, -0.2050000, -0.1235714),
  vec3f(0.0916667, -0.2050000, -0.1235714),
  vec3f(0.2750000, -0.2050000, -0.1235714),
  vec3f(0.4583333, -0.2050000, -0.1235714),
  vec3f(0.6416667, -0.2050000, -0.1235714),
  vec3f(-1.0083333, -0.0390000, -0.1235714),
  vec3f(-0.8250000, -0.0390000, -0.1235714),
  vec3f(-0.6416667, -0.0390000, -0.1235714),
  vec3f(-0.4583333, -0.0390000, -0.1235714),
  vec3f(-0.2750000, -0.0390000, -0.1235714),
  vec3f(-0.0916667, -0.0390000, -0.1235714),
  vec3f(0.0916667, -0.0390000, -0.1235714),
  vec3f(0.2750000, -0.0390000, -0.1235714),
  vec3f(0.4583333, -0.0390000, -0.1235714),
  vec3f(0.6416667, -0.0390000, -0.1235714),
  vec3f(0.8250000, -0.0390000, -0.1235714),
  vec3f(1.0083333, -0.0390000, -0.1235714),
  vec3f(-0.8250000, 0.1270000, -0.1235714),
  vec3f(-0.6416667, 0.1270000, -0.1235714),
  vec3f(-0.4583333, 0.1270000, -0.1235714),
  vec3f(-0.2750000, 0.1270000, -0.1235714),
  vec3f(-0.0916667, 0.1270000, -0.1235714),
  vec3f(0.0916667, 0.1270000, -0.1235714),
  vec3f(0.2750000, 0.1270000, -0.1235714),
  vec3f(0.4583333, 0.1270000, -0.1235714),
  vec3f(0.6416667, 0.1270000, -0.1235714),
  vec3f(0.8250000, 0.1270000, -0.1235714),
  vec3f(-0.4583333, 0.2930000, -0.1235714),
  vec3f(-0.2750000, 0.2930000, -0.1235714),
  vec3f(-0.0916667, 0.2930000, -0.1235714),
  vec3f(0.0916667, 0.2930000, -0.1235714),
  vec3f(0.2750000, 0.2930000, -0.1235714),
  vec3f(0.4583333, 0.2930000, -0.1235714),
  vec3f(-0.2750000, 0.4590000, -0.1235714),
  vec3f(-0.0916667, 0.4590000, -0.1235714),
  vec3f(0.0916667, 0.4590000, -0.1235714),
  vec3f(0.2750000, 0.4590000, -0.1235714),
  vec3f(-0.2750000, -0.5370000, 0.0492857),
  vec3f(-0.0916667, -0.5370000, 0.0492857),
  vec3f(0.0916667, -0.5370000, 0.0492857),
  vec3f(0.2750000, -0.5370000, 0.0492857),
  vec3f(-0.6416667, -0.3710000, 0.0492857),
  vec3f(-0.4583333, -0.3710000, 0.0492857),
  vec3f(-0.2750000, -0.3710000, 0.0492857),
  vec3f(-0.0916667, -0.3710000, 0.0492857),
  vec3f(0.0916667, -0.3710000, 0.0492857),
  vec3f(0.2750000, -0.3710000, 0.0492857),
  vec3f(0.4583333, -0.3710000, 0.0492857),
  vec3f(0.6416667, -0.3710000, 0.0492857),
  vec3f(-0.6416667, -0.2050000, 0.0492857),
  vec3f(-0.4583333, -0.2050000, 0.0492857),
  vec3f(-0.2750000, -0.2050000, 0.0492857),
  vec3f(-0.0916667, -0.2050000, 0.0492857),
  vec3f(0.0916667, -0.2050000, 0.0492857),
  vec3f(0.2750000, -0.2050000, 0.0492857),
  vec3f(0.4583333, -0.2050000, 0.0492857),
  vec3f(0.6416667, -0.2050000, 0.0492857),
  vec3f(-1.0083333, -0.0390000, 0.0492857),
  vec3f(-0.8250000, -0.0390000, 0.0492857),
  vec3f(-0.6416667, -0.0390000, 0.0492857),
  vec3f(-0.4583333, -0.0390000, 0.0492857),
  vec3f(-0.2750000, -0.0390000, 0.0492857),
  vec3f(-0.0916667, -0.0390000, 0.0492857),
  vec3f(0.0916667, -0.0390000, 0.0492857),
  vec3f(0.2750000, -0.0390000, 0.0492857),
  vec3f(0.4583333, -0.0390000, 0.0492857),
  vec3f(0.6416667, -0.0390000, 0.0492857),
  vec3f(0.8250000, -0.0390000, 0.0492857),
  vec3f(1.0083333, -0.0390000, 0.0492857),
  vec3f(-0.6416667, 0.1270000, 0.0492857),
  vec3f(-0.4583333, 0.1270000, 0.0492857),
  vec3f(-0.2750000, 0.1270000, 0.0492857),
  vec3f(-0.0916667, 0.1270000, 0.0492857),
  vec3f(0.0916667, 0.1270000, 0.0492857),
  vec3f(0.2750000, 0.1270000, 0.0492857),
  vec3f(0.4583333, 0.1270000, 0.0492857),
  vec3f(0.6416667, 0.1270000, 0.0492857),
  vec3f(-0.4583333, 0.2930000, 0.0492857),
  vec3f(-0.2750000, 0.2930000, 0.0492857),
  vec3f(-0.0916667, 0.2930000, 0.0492857),
  vec3f(0.0916667, 0.2930000, 0.0492857),
  vec3f(0.2750000, 0.2930000, 0.0492857),
  vec3f(0.4583333, 0.2930000, 0.0492857),
  vec3f(-0.2750000, 0.4590000, 0.0492857),
  vec3f(-0.0916667, 0.4590000, 0.0492857),
  vec3f(0.0916667, 0.4590000, 0.0492857),
  vec3f(0.2750000, 0.4590000, 0.0492857),
  vec3f(-0.0916667, 0.6250000, 0.0492857),
  vec3f(0.0916667, 0.6250000, 0.0492857),
  vec3f(-0.0916667, 0.7910000, 0.0492857),
  vec3f(0.0916667, 0.7910000, 0.0492857),
  vec3f(-0.2750000, -0.5370000, 0.2221429),
  vec3f(-0.0916667, -0.5370000, 0.2221429),
  vec3f(0.0916667, -0.5370000, 0.2221429),
  vec3f(0.2750000, -0.5370000, 0.2221429),
  vec3f(-0.4583333, -0.3710000, 0.2221429),
  vec3f(-0.2750000, -0.3710000, 0.2221429),
  vec3f(-0.0916667, -0.3710000, 0.2221429),
  vec3f(0.0916667, -0.3710000, 0.2221429),
  vec3f(0.2750000, -0.3710000, 0.2221429),
  vec3f(0.4583333, -0.3710000, 0.2221429),
  vec3f(-0.6416667, -0.2050000, 0.2221429),
  vec3f(-0.4583333, -0.2050000, 0.2221429),
  vec3f(-0.2750000, -0.2050000, 0.2221429),
  vec3f(-0.0916667, -0.2050000, 0.2221429),
  vec3f(0.0916667, -0.2050000, 0.2221429),
  vec3f(0.2750000, -0.2050000, 0.2221429),
  vec3f(0.4583333, -0.2050000, 0.2221429),
  vec3f(0.6416667, -0.2050000, 0.2221429),
  vec3f(-0.8250000, -0.0390000, 0.2221429),
  vec3f(-0.6416667, -0.0390000, 0.2221429),
  vec3f(-0.4583333, -0.0390000, 0.2221429),
  vec3f(-0.2750000, -0.0390000, 0.2221429),
  vec3f(-0.0916667, -0.0390000, 0.2221429),
  vec3f(0.0916667, -0.0390000, 0.2221429),
  vec3f(0.2750000, -0.0390000, 0.2221429),
  vec3f(0.4583333, -0.0390000, 0.2221429),
  vec3f(0.6416667, -0.0390000, 0.2221429),
  vec3f(0.8250000, -0.0390000, 0.2221429),
  vec3f(-0.6416667, 0.1270000, 0.2221429),
  vec3f(-0.4583333, 0.1270000, 0.2221429),
  vec3f(-0.2750000, 0.1270000, 0.2221429),
  vec3f(-0.0916667, 0.1270000, 0.2221429),
  vec3f(0.0916667, 0.1270000, 0.2221429),
  vec3f(0.2750000, 0.1270000, 0.2221429),
  vec3f(0.4583333, 0.1270000, 0.2221429),
  vec3f(0.6416667, 0.1270000, 0.2221429),
  vec3f(-0.4583333, 0.2930000, 0.2221429),
  vec3f(-0.2750000, 0.2930000, 0.2221429),
  vec3f(-0.0916667, 0.2930000, 0.2221429),
  vec3f(0.0916667, 0.2930000, 0.2221429),
  vec3f(0.2750000, 0.2930000, 0.2221429),
  vec3f(0.4583333, 0.2930000, 0.2221429),
  vec3f(-0.2750000, 0.4590000, 0.2221429),
  vec3f(-0.0916667, 0.4590000, 0.2221429),
  vec3f(0.0916667, 0.4590000, 0.2221429),
  vec3f(0.2750000, 0.4590000, 0.2221429),
  vec3f(-0.2750000, 0.6250000, 0.2221429),
  vec3f(-0.0916667, 0.6250000, 0.2221429),
  vec3f(0.0916667, 0.6250000, 0.2221429),
  vec3f(0.2750000, 0.6250000, 0.2221429),
  vec3f(-0.2750000, 0.7910000, 0.2221429),
  vec3f(-0.0916667, 0.7910000, 0.2221429),
  vec3f(0.0916667, 0.7910000, 0.2221429),
  vec3f(0.2750000, 0.7910000, 0.2221429),
  vec3f(-0.0916667, 0.9570000, 0.2221429),
  vec3f(0.0916667, 0.9570000, 0.2221429),
  vec3f(-0.0916667, -0.5370000, 0.3950000),
  vec3f(0.0916667, -0.5370000, 0.3950000),
  vec3f(-0.4583333, -0.3710000, 0.3950000),
  vec3f(-0.2750000, -0.3710000, 0.3950000),
  vec3f(-0.0916667, -0.3710000, 0.3950000),
  vec3f(0.0916667, -0.3710000, 0.3950000),
  vec3f(0.2750000, -0.3710000, 0.3950000),
  vec3f(0.4583333, -0.3710000, 0.3950000),
  vec3f(-0.6416667, -0.2050000, 0.3950000),
  vec3f(-0.4583333, -0.2050000, 0.3950000),
  vec3f(-0.2750000, -0.2050000, 0.3950000),
  vec3f(-0.0916667, -0.2050000, 0.3950000),
  vec3f(0.0916667, -0.2050000, 0.3950000),
  vec3f(0.2750000, -0.2050000, 0.3950000),
  vec3f(0.4583333, -0.2050000, 0.3950000),
  vec3f(0.6416667, -0.2050000, 0.3950000),
  vec3f(-0.6416667, -0.0390000, 0.3950000),
  vec3f(-0.4583333, -0.0390000, 0.3950000),
  vec3f(-0.2750000, -0.0390000, 0.3950000),
  vec3f(-0.0916667, -0.0390000, 0.3950000),
  vec3f(0.0916667, -0.0390000, 0.3950000),
  vec3f(0.2750000, -0.0390000, 0.3950000),
  vec3f(0.4583333, -0.0390000, 0.3950000),
  vec3f(0.6416667, -0.0390000, 0.3950000),
  vec3f(-0.6416667, 0.1270000, 0.3950000),
  vec3f(-0.4583333, 0.1270000, 0.3950000),
  vec3f(-0.2750000, 0.1270000, 0.3950000),
  vec3f(-0.0916667, 0.1270000, 0.3950000),
  vec3f(0.0916667, 0.1270000, 0.3950000),
  vec3f(0.2750000, 0.1270000, 0.3950000),
  vec3f(0.4583333, 0.1270000, 0.3950000),
  vec3f(0.6416667, 0.1270000, 0.3950000),
  vec3f(-0.4583333, 0.2930000, 0.3950000),
  vec3f(-0.2750000, 0.2930000, 0.3950000),
  vec3f(-0.0916667, 0.2930000, 0.3950000),
  vec3f(0.0916667, 0.2930000, 0.3950000),
  vec3f(0.2750000, 0.2930000, 0.3950000),
  vec3f(0.4583333, 0.2930000, 0.3950000),
  vec3f(-0.2750000, 0.4590000, 0.3950000),
  vec3f(-0.0916667, 0.4590000, 0.3950000),
  vec3f(0.0916667, 0.4590000, 0.3950000),
  vec3f(0.2750000, 0.4590000, 0.3950000),
  vec3f(-0.2750000, 0.6250000, 0.3950000),
  vec3f(-0.0916667, 0.6250000, 0.3950000),
  vec3f(0.0916667, 0.6250000, 0.3950000),
  vec3f(0.2750000, 0.6250000, 0.3950000),
  vec3f(-0.2750000, 0.7910000, 0.3950000),
  vec3f(-0.0916667, 0.7910000, 0.3950000),
  vec3f(0.0916667, 0.7910000, 0.3950000),
  vec3f(0.2750000, 0.7910000, 0.3950000),
  vec3f(-0.0916667, 0.9570000, 0.3950000),
  vec3f(0.0916667, 0.9570000, 0.3950000),
  vec3f(-0.2750000, -0.3710000, 0.5678571),
  vec3f(-0.0916667, -0.3710000, 0.5678571),
  vec3f(0.0916667, -0.3710000, 0.5678571),
  vec3f(0.2750000, -0.3710000, 0.5678571),
  vec3f(-0.4583333, -0.2050000, 0.5678571),
  vec3f(-0.2750000, -0.2050000, 0.5678571),
  vec3f(-0.0916667, -0.2050000, 0.5678571),
  vec3f(0.0916667, -0.2050000, 0.5678571),
  vec3f(0.2750000, -0.2050000, 0.5678571),
  vec3f(0.4583333, -0.2050000, 0.5678571),
  vec3f(-0.4583333, -0.0390000, 0.5678571),
  vec3f(-0.2750000, -0.0390000, 0.5678571),
  vec3f(-0.0916667, -0.0390000, 0.5678571),
  vec3f(0.0916667, -0.0390000, 0.5678571),
  vec3f(0.2750000, -0.0390000, 0.5678571),
  vec3f(0.4583333, -0.0390000, 0.5678571),
  vec3f(-0.4583333, 0.1270000, 0.5678571),
  vec3f(-0.2750000, 0.1270000, 0.5678571),
  vec3f(-0.0916667, 0.1270000, 0.5678571),
  vec3f(0.0916667, 0.1270000, 0.5678571),
  vec3f(0.2750000, 0.1270000, 0.5678571),
  vec3f(0.4583333, 0.1270000, 0.5678571),
  vec3f(-0.2750000, 0.2930000, 0.5678571),
  vec3f(-0.0916667, 0.2930000, 0.5678571),
  vec3f(0.0916667, 0.2930000, 0.5678571),
  vec3f(0.2750000, 0.2930000, 0.5678571),
  vec3f(-0.2750000, 0.4590000, 0.5678571),
  vec3f(-0.0916667, 0.4590000, 0.5678571),
  vec3f(0.0916667, 0.4590000, 0.5678571),
  vec3f(0.2750000, 0.4590000, 0.5678571),
  vec3f(-0.2750000, 0.6250000, 0.5678571),
  vec3f(-0.0916667, 0.6250000, 0.5678571),
  vec3f(0.0916667, 0.6250000, 0.5678571),
  vec3f(0.2750000, 0.6250000, 0.5678571),
  vec3f(-0.2750000, 0.7910000, 0.5678571),
  vec3f(-0.0916667, 0.7910000, 0.5678571),
  vec3f(0.0916667, 0.7910000, 0.5678571),
  vec3f(0.2750000, 0.7910000, 0.5678571),
  vec3f(-0.0916667, 0.9570000, 0.5678571),
  vec3f(0.0916667, 0.9570000, 0.5678571),
  vec3f(-0.0916667, -0.3710000, 0.7407143),
  vec3f(0.0916667, -0.3710000, 0.7407143),
  vec3f(-0.4583333, -0.2050000, 0.7407143),
  vec3f(-0.2750000, -0.2050000, 0.7407143),
  vec3f(-0.0916667, -0.2050000, 0.7407143),
  vec3f(0.0916667, -0.2050000, 0.7407143),
  vec3f(0.2750000, -0.2050000, 0.7407143),
  vec3f(0.4583333, -0.2050000, 0.7407143),
  vec3f(-0.4583333, -0.0390000, 0.7407143),
  vec3f(-0.2750000, -0.0390000, 0.7407143),
  vec3f(-0.0916667, -0.0390000, 0.7407143),
  vec3f(0.0916667, -0.0390000, 0.7407143),
  vec3f(0.2750000, -0.0390000, 0.7407143),
  vec3f(0.4583333, -0.0390000, 0.7407143),
  vec3f(-0.2750000, 0.1270000, 0.7407143),
  vec3f(-0.0916667, 0.1270000, 0.7407143),
  vec3f(0.0916667, 0.1270000, 0.7407143),
  vec3f(0.2750000, 0.1270000, 0.7407143),
  vec3f(-0.0916667, 0.2930000, 0.7407143),
  vec3f(0.0916667, 0.2930000, 0.7407143),
  vec3f(-0.0916667, 0.4590000, 0.7407143),
  vec3f(0.0916667, 0.4590000, 0.7407143),
  vec3f(-0.0916667, 0.6250000, 0.7407143),
  vec3f(0.0916667, 0.6250000, 0.7407143),
  vec3f(-0.0916667, 0.7910000, 0.7407143),
  vec3f(0.0916667, 0.7910000, 0.7407143),
  vec3f(-0.0916667, -0.2050000, 0.9135714),
  vec3f(0.0916667, -0.2050000, 0.9135714),
  vec3f(-0.2750000, -0.0390000, 0.9135714),
  vec3f(-0.0916667, -0.0390000, 0.9135714),
  vec3f(0.0916667, -0.0390000, 0.9135714),
  vec3f(0.2750000, -0.0390000, 0.9135714),
  vec3f(-0.0916667, 0.1270000, 0.9135714),
  vec3f(0.0916667, 0.1270000, 0.9135714)
);
fn duckProxyDisplacement(waterOffset: f32, localUp: vec3f) -> f32 {
  let width = dot(abs(localUp), vec3f(0.1833333, 0.1660000, 0.1728571)) * 0.5;
  var volume = 0.0;
  for (var i = 0u; i < 446u; i++) {
    volume += smoothstep(-width, width, waterOffset - dot(DUCK_VOLUME_POINTS[i], localUp));
  }
  return volume * 0.0012559;
}

@group(0) @binding(1) var<storage, read>       bAcc   : array<vec4u>;
@group(0) @binding(2) var<storage, read_write> bState : array<vec4f>;
@group(0) @binding(3) var<storage, read>       bCtl   : array<vec4f>;
const FXP : f32 = 256.0;
fn bodyExtent(q: vec4f, direction: vec3f, radius: f32, duck: bool) -> f32 {
  if (!duck) { return radius; }
  return duckProxyExtent(qRotate(vec4f(-q.xyz, q.w), direction), radius);
}
@compute @workgroup_size(1)
fn main() {
  for (var b = 0u; b < 8u; b++) {
    if (b >= P.bodyN3) { break; }
    let ctl = bCtl[b];
    var bd = bState[b * 4u];
    var bm = bState[b * 4u + 1u];
    var bo = bState[b * 4u + 2u];
    var bq = safeNormalizeQuat(bState[b * 4u + 3u]);
    let r = max(abs(bd.w), 8.0);
    let ratio = max(bm.w, 0.08);
    if (ctl.w > 0.5) {
      bm = vec4f(clamp((ctl.xyz - bd.xyz) * 10.0, vec3f(-2600.0), vec3f(2600.0)), bm.w);
    } else {
      bm.y -= P.grav * BODY_G * P.dt;
    }
    let a = bAcc[b * 2u];
    let tw = bAcc[b * 2u + 1u];
    let cnt = a.x;
    var sub = 0.0;
    if (cnt > 0u) {
      let fc = f32(cnt);
      let fv = vec3f(
        f32(bitcast<i32>(a.y)) / FXP / fc,
        f32(bitcast<i32>(a.z)) / FXP / fc,
        f32(bitcast<i32>(a.w)) / FXP / fc);
      let inner = r + BODY_CONTACT_MARGIN;
      let outer = r + BODY_SAMPLE_PAD;
      let shellVolume = 4.1887902 * max(outer * outer * outer - inner * inner * inner, 1.0);
      sub = min(fc * S3VOL / shellVolume, 1.0);
      if (sub > 0.08) {
        let drXZ = 1.0 - exp(-2.4 * sub * P.dt);
        let flowY = clamp(fv.y, bm.y - 320.0, bm.y + 320.0);
        let drY = 1.0 - exp(-1.2 * sub * P.dt);
        bm = vec4f(
          bm.x + (fv.x - bm.x) * drXZ,
          bm.y + (flowY - bm.y) * drY,
          bm.z + (fv.z - bm.z) * drXZ,
          bm.w);
      }
      let tau = vec3f(
        f32(bitcast<i32>(tw.x)) / FXP / fc,
        f32(bitcast<i32>(tw.y)) / FXP / fc,
        f32(bitcast<i32>(tw.z)) / FXP / fc);
      let inertia = max(0.4 * r * r, 80.0);
      let angularAccel = clamp(tau / inertia, vec3f(-18.0), vec3f(18.0));
      bo = vec4f(bo.xyz + angularAccel * (0.42 * P.dt), bo.w);
    }
    if (bd.w > 0.0 && P.surfaceValid > 0.5 && cnt > 0u) {
      // Volume de l'union immergée, rapporté au volume sphérique de référence
      // de la masse. La coque particulaire ne sert plus de volume déplacé.
      let localUp = qRotate(vec4f(-bq.xyz, bq.w), vec3f(0.0, 1.0, 0.0));
      sub = duckProxyDisplacement((P.surfaceY - bd.y) / r, localUp);
    }
    if (ctl.w < 0.5) {
      bm.y += P.grav * BODY_G * (sub / ratio) * P.dt;
      if (sub > 0.10) {
        let dxz = exp(-2.2 * sub * P.dt);
        let dy = exp(-7.0 * sub * P.dt);
        bm = vec4f(bm.x * dxz, bm.y * dy, bm.z * dxz, bm.w);
      }
      if (bd.w > 0.0 && sub > 0.05) {
        let up = qRotate(bq, vec3f(0.0, 1.0, 0.0));
        let righting = cross(up, vec3f(0.0, 1.0, 0.0));
        bo = vec4f(bo.xyz + righting * (5.5 * sub * P.dt), bo.w);
      }
    }
    let angularDamping = 0.35 + sub * select(1.35, 2.4, bd.w > 0.0);
    bo = vec4f(bo.xyz * exp(-angularDamping * P.dt), bo.w);
    if (ctl.w < 0.5) {
      let speedXZ = length(bm.xz);
      let follow = smoothstep(4.0, 70.0, speedXZ);
      // atan2(0,0) is undefined; IEEE NaN * 0 stays NaN and poisons wy forever.
      if (follow > 0.0 && speedXZ > 1e-3) {
        let want = atan2(bm.x, bm.z);
        let forward = qRotate(bq, vec3f(0.0, 0.0, 1.0));
        let heading = atan2(forward.x, forward.z);
        var d = want - heading;
        d = atan2(sin(d), cos(d));
        bo.y += d * (3.0 * follow * P.dt);
      }
    }
    let omegaLength = length(bo.xyz);
    if (omegaLength > 8.0) { bo = vec4f(bo.xyz * (8.0 / omegaLength), bo.w); }
    bq = integrateQuatWorld(bq, bo.xyz, P.dt);
    let forward = qRotate(bq, vec3f(0.0, 0.0, 1.0));
    bo.w = atan2(forward.x, forward.z);
    bd = vec4f(bd.xyz + bm.xyz * P.dt, bd.w);
    var rest = 0.3;
    let ex0 = bodyExtent(bq, vec3f(-1.0, 0.0, 0.0), r, bd.w > 0.0);
    let ex1 = bodyExtent(bq, vec3f(1.0, 0.0, 0.0), r, bd.w > 0.0);
    let ez0 = bodyExtent(bq, vec3f(0.0, 0.0, -1.0), r, bd.w > 0.0);
    let ez1 = bodyExtent(bq, vec3f(0.0, 0.0, 1.0), r, bd.w > 0.0);
    let ey0 = bodyExtent(bq, vec3f(0.0, -1.0, 0.0), r, bd.w > 0.0);
    let ey1 = bodyExtent(bq, vec3f(0.0, 1.0, 0.0), r, bd.w > 0.0);
    if (bd.x - ex0 < P.minX) { bd.x = P.minX + ex0; bm.x = abs(bm.x) * rest; bo.z *= 0.4; }
    if (bd.x + ex1 > P.maxX) { bd.x = P.maxX - ex1; bm.x = -abs(bm.x) * rest; bo.z *= 0.4; }
    if (bd.z - ez0 < P.minZ) { bd.z = P.minZ + ez0; bm.z = abs(bm.z) * rest; bo.x *= 0.4; }
    if (bd.z + ez1 > P.maxZ) { bd.z = P.maxZ - ez1; bm.z = -abs(bm.z) * rest; bo.x *= 0.4; }
    if (bd.y + ey1 > P.maxY) { bd.y = P.maxY - ey1; bm.y = -abs(bm.y) * rest; }
    if (P.floorOn > 0.5 && bd.y - ey0 < P.minY) {
      bd.y = P.minY + ey0; bm.y = abs(bm.y) * rest;
      let mu = select(0.12, FLEX_MU, P.tension > 0.5);
      bm.x *= (1.0 - mu); bm.z *= (1.0 - mu);
      bo.y *= (1.0 - mu * 0.6);
      bo.x = mix(bo.x, -bm.z / r, 0.25);
      bo.z = mix(bo.z, bm.x / r, 0.25);
    }
    bState[b * 4u] = bd;
    bState[b * 4u + 1u] = bm;
    bState[b * 4u + 2u] = bo;
    bState[b * 4u + 3u] = bq;
  }
  // Solides entre eux (Macklin 2014, n ≤ 8).
  for (var b = 0u; b < 8u; b++) {
    if (b >= P.bodyN3) { break; }
    var bd = bState[b * 4u];
    var bm = bState[b * 4u + 1u];
    let r = max(abs(bd.w), 8.0);
    for (var c = b + 1u; c < 8u; c++) {
      if (c >= P.bodyN3) { break; }
      var cd = bState[c * 4u];
      var cm = bState[c * 4u + 1u];
      let rc = max(abs(cd.w), 8.0);
      let d = cd.xyz - bd.xyz;
      let dist = length(d);
      let separationAxis = d / max(dist, 1e-6);
      let minD = bodyExtent(safeNormalizeQuat(bState[b * 4u + 3u]), separationAxis, r, bd.w > 0.0)
        + bodyExtent(safeNormalizeQuat(bState[c * 4u + 3u]), -separationAxis, rc, cd.w > 0.0) + 2.0;
      if (dist < minD && dist > 1e-3) {
        let n = d / dist;
        let pen = minD - dist;
        bd = vec4f(bd.xyz - n * pen * 0.5, bd.w);
        cd = vec4f(cd.xyz + n * pen * 0.5, cd.w);
        let vn = dot(cm.xyz - bm.xyz, n);
        if (vn < 0.0) {
          let j = vn * 0.52;
          bm = vec4f(bm.xyz + n * j, bm.w);
          cm = vec4f(cm.xyz - n * j, cm.w);
        }
        if (P.tension > 0.5) {
          let vrel = cm.xyz - bm.xyz;
          let vt = vrel - n * dot(vrel, n);
          bm = vec4f(bm.xyz + vt * 0.18, bm.w);
          cm = vec4f(cm.xyz - vt * 0.18, cm.w);
        }
        bState[c * 4u] = cd;
        bState[c * 4u + 1u] = cm;
      }
    }
    bState[b * 4u] = bd;
    bState[b * 4u + 1u] = bm;
  }
}