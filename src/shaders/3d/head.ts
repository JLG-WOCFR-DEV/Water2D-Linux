/** Préambule WGSL 3D : constantes, SimParams, HEAD, voisinage. */
import { CAP3D_MAX, CAP_WW_MAX, MAX_BODIES, MAX_ROCKS, MAX_WW_SPAWN } from '../../renderSafety';
import {
  IPBF_DAMPING_BETA,
  IPBF_DAMPING_COMPLIANCE,
  IPBF_HESSIAN_EPSILON,
  IPBF_INTERIOR_NEIGHBORS,
  IPBF_JACOBI_RELAXATION,
} from '../../ipbf';
import { JACOBI_MOMENTUM_BETA } from '../../jacobiMomentum';
import { FLEX_MU } from '../../flex';
import { MAX_SOLID, SHAPE_STIFF, SOLID_PER_BODY } from '../../shapeMatch';
import {
  BODY_CONTACT_MARGIN_3D,
  BODY_GRAVITY_SCALE,
  BUOYANCY_SHELL_SPACING,
} from '../../buoyancy';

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

const LAMBDA_EPS3 = 0.001;
const SCORR_K3 = 2;
const SCORR_DQ2 = Math.pow(0.25 * HRAD3, 2);
const SCORR_W3 = poly6(SCORR_DQ2);
const XSPH3 = 0.08;
const MAXSPD3 = 2200;
const MARGIN3 = 4;
const COH_NORM3 = Math.pow(HRAD3 - HRAD3 / 2, 3) * Math.pow(HRAD3 / 2, 3) * 4;

export const SIMPARAMS3_SIZE = 128;
// Compile-time safety ceiling. Normal sessions allocate 12k slots; explicit
// scale runs may allocate up to 100k and still clamp every CPU dispatch.
export const CAP3_MAX = CAP3D_MAX;
export const MAX_BODIES_3 = MAX_BODIES;

const F = (v: number) => {
  const s = String(v);
  return s.includes('.') || s.includes('e') ? s : s + '.0';
};

const CONSTS = `
const CAPC    : u32 = ${CAP3_MAX}u;
const CAPWW   : u32 = ${CAP_WW_MAX}u;
const MAX_WW_SPAWN : u32 = ${MAX_WW_SPAWN}u;
const S       : f32 = ${F(S3)};
const MARGIN  : f32 = ${F(MARGIN3)};
const HRAD    : f32 = ${F(HRAD3)};
const HR2     : f32 = ${F(HR2_3)};
const K_SPKY  : f32 = ${F(K_SPKY3)};
const K_POLY  : f32 = ${F(K_POLY3)};
const RHO0    : f32 = ${F(RHO0_3)};
const LAMBDA_EPS : f32 = ${F(LAMBDA_EPS3)};
const SCORR_K : f32 = ${F(SCORR_K3)};
const SCORR_W : f32 = ${F(SCORR_W3)};
const XSPH    : f32 = ${F(XSPH3)};
const MAXSPD  : f32 = ${F(MAXSPD3)};
const COH_NORM : f32 = ${F(COH_NORM3)};
const MODE_IPBF_INTERIOR : u32 = 1u;
const MODE_TAP_APERTURE : u32 = 2u;
const MODE_GRAV_ZERO : u32 = 4u;
const MODE_GRAV_INVERT : u32 = 8u;
const MODE_GRAV_SPHERE : u32 = 16u;
const MODE_GRAV_TILT : u32 = 32u;
const MAX_OBSTC : u32 = ${MAX_ROCKS}u;
const MAX_BODYC : u32 = ${MAX_BODIES_3}u;
const JACOBI_MOMENTUM_BETA : f32 = ${F(JACOBI_MOMENTUM_BETA)};
const IPBF_RELAX : f32 = ${F(IPBF_JACOBI_RELAXATION)};
const IPBF_HESS_EPS : f32 = ${F(IPBF_HESSIAN_EPSILON)};
const IPBF_INTERIOR_NEIGHBORS : u32 = ${IPBF_INTERIOR_NEIGHBORS}u;
const IPBF_DAMP_ALPHA : f32 = ${F(IPBF_DAMPING_COMPLIANCE)};
const IPBF_DAMP_BETA : f32 = ${F(IPBF_DAMPING_BETA)};
const FLEX_MU   : f32 = ${F(FLEX_MU)};
const BODY_G    : f32 = ${F(BODY_GRAVITY_SCALE)};
const S3VOL     : f32 = ${F(S3 * S3 * S3)};
const BODY_CONTACT_MARGIN : f32 = ${F(BODY_CONTACT_MARGIN_3D)};
const BODY_SAMPLE_PAD : f32 = ${F(S3 * BUOYANCY_SHELL_SPACING)};
const MAX_CELL_CANDIDATES : u32 = 64u;
const SOLID_PER : u32 = ${SOLID_PER_BODY}u;
const MAX_SOLID : u32 = ${MAX_SOLID}u;
const SHAPE_K   : f32 = ${F(SHAPE_STIFF)};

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
  tension   : f32,
  shapeK    : f32,
  rhoScale  : f32,
  surfaceY  : f32,
  surfaceValid : f32,
  basinSheet    : f32,
};
`;

export const HEAD = CONSTS + '\n' + PARAMS_STRUCT + `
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
}`;

// itère les voisins de la particule i (positions dans POS_SRC)
export const NBR_BODY = `
  let xi = POS_SRC[i].xyz;
  let cb = cellId(xi);
  let ci = i32(cb);
  let gx = i32(P.gw); let gy = i32(P.gh);
  let czi = ci / (gx * gy);
  let cyi = (ci - czi * gx * gy) / gx;
  let cxi = ci - czi * gx * gy - cyi * gx;
`;

export const CORNERS_PER_PARTICLE = 6;
export const WW_P = `struct WwP { scale : f32, dt : f32, cap : u32, seed : f32 };`;
