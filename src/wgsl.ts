import { MAX_BODIES } from './renderSafety';
import { MAX_SOLID2 } from './shapeMatch';

export const PARAMS_SIZE = 96;
export const FX_SIZE = 144;

/** 32-bit slots in the Fx uniform (must match shadeProgram.Fx). */
export const FX_SLOT = {
  caustics: 0,
  bloom: 1,
  refr: 2,
  foamT: 3,
  foamGain: 4,
  dbgOn: 5,
  dbgSigned: 6,
  scatter: 7,
  foamDepth: 8,
  tapOn: 9,
  tapX: 10,
  spec: 11,
  sun: 12,
  glitter: 13,
  lightAz: 14,
  lightEl: 15,
  lightInt: 16,
  spotX: 17,
  spotY: 18,
  spotMode: 19,
  giMode: 20,
  giDirs: 21,
  giSteps: 22,
  lightSolo: 23,
  spotCone: 24,
  wwAmt: 25,
  lightN: 26,
  spotInt: 27,
  solidPts: 28,
  skyIntensity: 29,
  skyDay: 30,
  skyWarmth: 31,
  /** Absorption par unité de profondeur sous la surface libre (px⁻¹). */
  depthAbs: 32
} as const;

export const GI_DIRS_MAX = 12;
export const GI_STEPS_MAX = 12;
export const GI_QUALITY = [
  { dirs: 4, steps: 4, shift: 3 },
  { dirs: 6, steps: 6, shift: 2 },
  { dirs: 12, steps: 10, shift: 1 }
] as const;

const PARAMS = `
struct Params {
  cssSize   : vec2f,
  texel     : vec2f,
  iso       : f32,
  time      : f32,
  ptR       : f32,
  blurRange : f32,
  obstN     : f32,
  pad1      : f32,
  tankOn    : f32,
  tankL     : f32,
  tankR     : f32,
  tankTop   : f32,
  tankFloor : f32,
  holeX     : f32,
  holeHalf  : f32,
  holeOn    : f32,
  viewZoom  : f32,
  viewCx    : f32,
  viewCy    : f32,
  bodyN     : f32,
  panX      : f32,
  panY      : f32,
};
fn hash21(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn sdBox(p: vec2f, c: vec2f, h: vec2f) -> f32 {
  let d = abs(p - c) - h;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}
fn segHitsAabb(a: vec2f, b: vec2f, mn: vec2f, mx: vec2f) -> bool {
  let d = b - a;
  var tmin = 0.0;
  var tmax = 1.0;
  if (abs(d.x) < 1e-8) {
    if (a.x < mn.x || a.x > mx.x) { return false; }
  } else {
    var t0 = (mn.x - a.x) / d.x;
    var t1 = (mx.x - a.x) / d.x;
    if (t0 > t1) { let tmp = t0; t0 = t1; t1 = tmp; }
    tmin = max(tmin, t0);
    tmax = min(tmax, t1);
    if (tmin > tmax) { return false; }
  }
  if (abs(d.y) < 1e-8) {
    if (a.y < mn.y || a.y > mx.y) { return false; }
  } else {
    var t0 = (mn.y - a.y) / d.y;
    var t1 = (mx.y - a.y) / d.y;
    if (t0 > t1) { let tmp = t0; t0 = t1; t1 = tmp; }
    tmin = max(tmin, t0);
    tmax = min(tmax, t1);
    if (tmin > tmax) { return false; }
  }
  return true;
}
fn tankWallSd(p: vec2f) -> f32 {
  if (P.tankOn < 0.5) { return 1e5; }
  let wt = 9.0;
  let hh = max((P.tankFloor - P.tankTop) * 0.5, 1.0);
  let cy = (P.tankTop + P.tankFloor) * 0.5;
  var sd = min(sdBox(p, vec2f(P.tankL - wt * 0.5, cy), vec2f(wt * 0.5, hh)),
               sdBox(p, vec2f(P.tankR + wt * 0.5, cy), vec2f(wt * 0.5, hh)));
  let lx = P.tankL - wt;
  let rx = P.tankR + wt;
  if (P.holeOn > 0.5) {
    let g1 = max((P.holeX - P.holeHalf) - lx, 1.0);
    let g2 = max(rx - (P.holeX + P.holeHalf), 1.0);
    sd = min(sd, sdBox(p, vec2f(lx + (P.holeX - P.holeHalf - lx) * 0.5, P.tankFloor + wt * 0.5), vec2f(g1 * 0.5, wt * 0.5)));
    sd = min(sd, sdBox(p, vec2f((P.holeX + P.holeHalf) + (rx - P.holeX - P.holeHalf) * 0.5, P.tankFloor + wt * 0.5), vec2f(g2 * 0.5, wt * 0.5)));
  } else {
    sd = min(sd, sdBox(p, vec2f((lx + rx) * 0.5, P.tankFloor + wt * 0.5), vec2f((rx - lx) * 0.5, wt * 0.5)));
  }
  return sd;
}
fn tankCavity(p: vec2f) -> bool {
  if (P.tankOn < 0.5) { return true; }
  return p.x > P.tankL + 2.0 && p.x < P.tankR - 2.0 && p.y < P.tankFloor - 2.0;
}
/** Continue the optical field into a solid contact's truncated splat support.
 * The density mask and particle field remain untouched. The rim and drain are open. */
fn tankOpticalUv2D(uv: vec2f) -> vec2f {
  if (P.tankOn < 0.5) { return uv; }
  let zs = max(P.viewZoom, 0.001);
  let screen = vec2f(uv.x * P.cssSize.x, (1.0 - uv.y) * P.cssSize.y);
  let center = vec2f(P.viewCx, P.viewCy);
  let pan = vec2f(P.panX, P.panY);
  let p = (screen - center - pan) / zs + center;
  let support = min(P.ptR, max((P.tankR - P.tankL) * 0.25, 1.0));
  // Derivative taps may fall just inside the solid. Continue through that
  // support too, otherwise the last fluid pixel still sees an air boundary.
  if (p.y < P.tankTop || p.y > P.tankFloor + support || p.x < P.tankL - support || p.x > P.tankR + support) { return uv; }
  var q = p;
  q.x = clamp(q.x, P.tankL + support, P.tankR - support);
  let nearDrain = P.holeOn > 0.5 && abs(p.x - P.holeX) < P.holeHalf + support;
  if (!nearDrain) { q.y = min(q.y, P.tankFloor - support); }
  let s = (q - center) * zs + center + pan;
  return vec2f(s.x / P.cssSize.x, 1.0 - s.y / P.cssSize.y);
}
fn tankOccludes(a: vec2f, b: vec2f) -> bool {
  if (P.tankOn < 0.5) { return false; }
  if (tankCavity(a) && tankCavity(b)) { return false; }
  let wt = 9.0;
  let hh = max((P.tankFloor - P.tankTop) * 0.5, 1.0);
  let cy = (P.tankTop + P.tankFloor) * 0.5;
  let lx = P.tankL - wt;
  let rx = P.tankR + wt;
  let gap = P.holeOn > 0.5;
  let floorY = P.tankFloor + wt * 0.5;
  let leftEnd = P.holeX - P.holeHalf;
  let rightStart = P.holeX + P.holeHalf;
  let c1 = vec2f(select((lx + rx) * 0.5, lx + (leftEnd - lx) * 0.5, gap), floorY);
  let h1 = vec2f(select((rx - lx) * 0.5, max(leftEnd - lx, 1.0) * 0.5, gap), wt * 0.5);
  let c2 = vec2f(rightStart + (rx - rightStart) * 0.5, floorY);
  let h2 = vec2f(max(rx - rightStart, 1.0) * 0.5, wt * 0.5);
  let leftC = vec2f(P.tankL - wt * 0.5, cy);
  let rightC = vec2f(P.tankR + wt * 0.5, cy);
  let sideH = vec2f(wt * 0.5, hh);
  // One call site avoids the expanded branch tree that stalled Metal
  // compilation. The same wall boxes and segment predicate are preserved.
  let boxes = array<vec4f, 4>(vec4f(leftC - sideH, leftC + sideH),
    vec4f(rightC - sideH, rightC + sideH), vec4f(c1 - h1, c1 + h1), vec4f(c2 - h2, c2 + h2));
  let count = select(3u, 4u, gap);
  var blocked = false;
  for (var i = 0u; i < count; i++) {
    let box = boxes[i];
    blocked = select(blocked, true, segHitsAabb(a, b, box.xy, box.zw));
  }
  return blocked;
}
fn tileFloor(p: vec2f) -> vec3f {
  let TILE = 64.0;
  let id = floor(p / TILE);
  let uv = p / TILE - id;
  let edge = min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y));
  let grout = smoothstep(0.016, 0.042, edge);
  let tint = hash21(id);
  let speckle = 0.96 + 0.04 * hash21(floor(p * 0.35));
  var alb = mix(vec3f(0.76, 0.78, 0.77), vec3f(0.68, 0.76, 0.80), tint);
  alb *= speckle * (0.92 + 0.08 * vnoise(p * 0.07));
  alb = mix(vec3f(0.16, 0.15, 0.145), alb, grout);
  alb *= 0.82 + 0.18 * smoothstep(0.0, 0.06, edge);
  return alb;
}
fn tileN2(p: vec2f) -> vec3f {
  let e = 0.9;
  let TILE = 64.0;
  let h  = smoothstep(0.016, 0.042, min(min(fract(p.x / TILE), fract(p.y / TILE)), min(1.0 - fract(p.x / TILE), 1.0 - fract(p.y / TILE))));
  let hx = smoothstep(0.016, 0.042, min(min(fract((p.x + e) / TILE), fract(p.y / TILE)), min(1.0 - fract((p.x + e) / TILE), 1.0 - fract(p.y / TILE))));
  let hy = smoothstep(0.016, 0.042, min(min(fract(p.x / TILE), fract((p.y + e) / TILE)), min(1.0 - fract(p.x / TILE), 1.0 - fract((p.y + e) / TILE))));
  return normalize(vec3f((h - hx) * 2.6, (h - hy) * 2.6, 1.0));
}
fn tilePBR(p: vec2f, L: vec3f) -> vec3f {
  let alb = tileFloor(p);
  let N = tileN2(p);
  let V = vec3f(0.0, 0.0, 1.0);
  let H = normalize(L + V);
  let NoL = max(dot(N, L), 0.0);
  let NoV = max(dot(N, V), 0.0);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let TILE = 64.0;
  let edge = min(min(fract(p.x / TILE), fract(p.y / TILE)), min(1.0 - fract(p.x / TILE), 1.0 - fract(p.y / TILE)));
  let grout = smoothstep(0.016, 0.042, edge);
  let r = mix(0.82, 0.22, grout);
  let a = r * r;
  let a2 = a * a;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  let Dggx = a2 / max(3.14159265 * d * d, 1e-6);
  let k = (r + 1.0) * (r + 1.0) * 0.125;
  let G = (NoV / max(NoV * (1.0 - k) + k, 1e-4)) * (NoL / max(NoL * (1.0 - k) + k, 1e-4));
  let F0 = vec3f(0.045);
  let F = F0 + (vec3f(1.0) - F0) * pow(1.0 - VoH, 5.0);
  let spec = Dggx * G * F / max(4.0 * NoV * NoL, 1e-4);
  let diff = alb * (vec3f(1.0) - F) * 0.3183;
  return alb * 0.22 + (diff + spec) * NoL * 2.4;
}`;

export const particlesProgram = /* wgsl */`
${PARAMS}
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv    : vec2f,
  @location(1) speed : f32,
};
@group(0) @binding(0) var<storage, read> particles : array<vec4f>;
@group(0) @binding(1) var<uniform> P : Params;

fn corner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VSOut {
  let p    = particles[ii].xy;
  let spd  = particles[ii].z;
  let q    = corner(vi);
  let drop = select(mix(0.42, 1.0, clamp(1.0 - spd / 900.0, 0.0, 1.0)), 1.0, P.pad1 < -0.5);
  var off  = q * P.ptR * drop;
  // étirement anisotrope selon la vitesse (mode liquide uniquement)
  if (P.pad1 > 0.5 && spd > 40.0) {
    let ang = particles[ii].w;
    let dv  = vec2f(cos(ang), sin(ang));
    let st  = clamp(1.0 + spd / 700.0, 1.0, 2.8);
    off = dv * P.ptR * drop * st * q.x + vec2f(-dv.y, dv.x) * P.ptR * drop / sqrt(st) * q.y;
  }
  let w    = p + off;
  let zw   = vec2f((w.x - P.viewCx) * P.viewZoom + P.viewCx + P.panX,
                   (w.y - P.viewCy) * P.viewZoom + P.viewCy + P.panY);
  let clip = vec2f(zw.x / P.cssSize.x * 2.0 - 1.0, zw.y / P.cssSize.y * 2.0 - 1.0);
  var o : VSOut;
  o.pos   = vec4f(clip, 0.0, 1.0);
  o.uv    = q;
  o.speed = spd;
  return o;
}

struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  var o : FOut;
  o.col = vec4f(exp(-r2 * 3.5), exp(-r2 * 3.5) * in.speed, 0.0, 0.0);
  return o;
}`;

/** Whitewater 2D : sprites additifs r=foam g=spray b=bubble rim a=bubble specular. */
export const wwProgram = /* wgsl */`
${PARAMS}
struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv   : vec2f,
  @location(1) kind : f32,
  @location(2) life : f32,
  @location(3) @interpolate(flat) seed : f32,
  @location(4) @interpolate(flat) phase : f32,
};
@group(0) @binding(0) var<storage, read> ww : array<vec4f>;
@group(0) @binding(1) var<uniform> P : Params;

fn corner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}
fn wwHash1(n: f32) -> f32 { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VSOut {
  let rec = ww[ii * 2u];
  var o : VSOut;
  if (rec.w <= 0.02 || rec.z < 0.5) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let q = corner(vi);
  let seed = wwHash1(f32(ii) * 0.731);
  let bubbleScale = 0.18 + 0.30 * seed * seed;
  let foamScale = 0.24 + 0.18 * seed;
  let sprayScale = 0.14 + 0.14 * seed;
  let rad = select(select(P.ptR * foamScale, P.ptR * bubbleScale, rec.z > 2.5), P.ptR * sprayScale, rec.z < 1.5);
  // Subtle oblate wobble on rising air bubbles.
  let wob = select(1.0, 1.0 + 0.12 * sin(P.time * 9.0 + seed * 24.0), rec.z > 2.5);
  let w = rec.xy + vec2f(q.x * wob, q.y / wob) * rad;
  let zw = vec2f((w.x - P.viewCx) * P.viewZoom + P.viewCx + P.panX,
                 (w.y - P.viewCy) * P.viewZoom + P.viewCy + P.panY);
  let clip = vec2f(zw.x / P.cssSize.x * 2.0 - 1.0, zw.y / P.cssSize.y * 2.0 - 1.0);
  o.pos = vec4f(clip, 0.0, 1.0);
  o.uv = q;
  o.kind = rec.z;
  o.life = rec.w;
  o.seed = seed * 6.2831853;
  o.phase = P.time;
  return o;
}
struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: VSOut) -> FOut {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  let r = sqrt(r2);
  let fade = clamp(in.life, 0.0, 1.2);
  var o : FOut;
  if (in.kind < 1.5) {
    // Crisp airborne droplet with small specular core.
    let drop = exp(-r2 * 4.4) * fade;
    let glint = exp(-dot(in.uv - vec2f(-0.22, -0.24), in.uv - vec2f(-0.22, -0.24)) * 18.0) * fade;
    o.col = vec4f(0.0, drop, 0.0, glint * 0.55);
  } else if (in.kind < 2.5) {
    // Cellular aerated foam web instead of uniform blurry circles.
    let ca = cos(in.seed); let sa = sin(in.seed);
    let rotUv = vec2f(ca * in.uv.x - sa * in.uv.y, sa * in.uv.x + ca * in.uv.y);
    let q = rotUv * 2.6 + vec2f(in.seed, in.phase * 0.65);
    let cell = fract(q) - 0.5;
    let web = smoothstep(0.46, 0.14, length(cell)) * 0.45 + 0.55;
    let ring = smoothstep(1.0, 0.25, r) * (0.65 + 0.35 * sin(rotUv.x * 9.0 + in.phase * 3.0) * cos(rotUv.y * 9.0 - in.phase * 2.4));
    let foam = clamp(ring * web, 0.0, 1.0) * fade * 0.42;
    o.col = vec4f(foam, 0.0, 0.0, 0.0);
  } else {
    // Hollow refractive air bubble: bright Fresnel rim + crisp specular highlight + bottom bounce.
    let edgeSoft = smoothstep(1.0, 0.80, r);
    let rim = pow(clamp(r, 0.0, 1.0), 2.8) * edgeSoft;
    let specD = in.uv - vec2f(-0.34, -0.36);
    let spec = exp(-dot(specD, specD) * 20.0) * edgeSoft;
    let bounceD = in.uv - vec2f(0.24, 0.34);
    let bounce = exp(-dot(bounceD, bounceD) * 9.0) * 0.30 * edgeSoft;
    let body = (0.14 + 0.86 * rim + bounce) * fade;
    o.col = vec4f(0.0, 0.0, body, spec * fade * 1.15);
  }
  return o;
}`;

const FSQ = `
struct FSQOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> FSQOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : FSQOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}`;

export const blurProgram = (taps: number) => /* wgsl */`
${PARAMS}
${FSQ}
struct Dir { off : vec2f };
@group(0) @binding(0) var samp     : sampler;
@group(0) @binding(1) var tex      : texture_2d<f32>;
@group(0) @binding(2) var<uniform> P : Params;
@group(0) @binding(3) var<uniform> D : Dir;

struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: FSQOut) -> FOut {
  let c  = textureSampleLevel(tex, samp, in.uv, 0.0);
  var sd : f32 = 0.0;
  var sg : f32 = 0.0;
  var sw : f32 = 0.0001;
  for (var k : i32 = -${taps}; k <= ${taps}; k++) {
    let fk  = f32(k);
    let s   = textureSampleLevel(tex, samp, in.uv + D.off * fk, 0.0);
    let dd  = s.r - c.r;
    let w   = exp(-fk * fk * 0.22) * exp(-dd * dd * P.blurRange);
    sd += s.r * w;
    sg += s.g * w;
    sw += w;
  }
  var o : FOut;
  o.col = vec4f(sd / sw, sg / sw, 0.0, 0.0);
  return o;
}`;

export const brightProgram = /* wgsl */`
${PARAMS}
${FSQ}
@group(0) @binding(0) var samp     : sampler;
@group(0) @binding(1) var tex      : texture_2d<f32>;
@group(0) @binding(2) var<uniform> P : Params;

struct FOut { @location(0) col : vec4f };
fn opticalD2D(uv: vec2f) -> f32 {
  let interior = textureSampleLevel(tex, samp, tankOpticalUv2D(uv), 0.0).r;
  // A dry contact or isolated drop must retain its actual free boundary.
  if (interior > P.iso + 0.30) { return interior; }
  return textureSampleLevel(tex, samp, uv, 0.0).r;
}
@fragment
fn fs(in: FSQOut) -> FOut {
  let t  = textureSampleLevel(tex, samp, in.uv, 0.0);
  let Dt = t.r;
  let e  = P.texel * 2.0;
  let dx = opticalD2D(in.uv + vec2f(e.x, 0.0)) - opticalD2D(in.uv - vec2f(e.x, 0.0));
  let dy = opticalD2D(in.uv + vec2f(0.0, e.y)) - opticalD2D(in.uv - vec2f(0.0, e.y));
  let n  = normalize(vec3f(-dx, -dy, 0.35));
  let fres = pow(1.0 - max(n.z, 0.0), 6.0);
  let edge = smoothstep(P.iso - 0.12, P.iso, Dt) * (1.0 - smoothstep(P.iso, P.iso + 0.45, Dt));
  var o : FOut;
  o.col = vec4f(vec3f(fres * fres * edge), edge);
  return o;
}`;

export const shadeProgram = /* wgsl */`
${PARAMS}
${FSQ}
struct Fx {
  caustics  : f32,
  bloom     : f32,
  refr      : f32,
  foamT     : f32,
  foamGain  : f32,
  dbgOn     : f32,
  dbgSigned : f32,
  scatter   : f32,
  foamDepth : f32,
  tapOn     : f32,
  tapX      : f32,
  spec      : f32,
  sun       : f32,
  glitter   : f32,
  lightAz   : f32,
  lightEl   : f32,
  lightInt  : f32,
  spotX     : f32,
  spotY     : f32,
  spotMode  : f32,
  giMode    : f32,
  giDirs    : f32,
  giSteps   : f32,
  lightSolo : f32,
  spotCone  : f32,
  wwAmt     : f32,
  lightN    : f32,
  spotInt   : f32,
  solidPts  : f32,
  skyIntensity : f32,
  skyDay       : f32,
  skyWarmth    : f32,
  depthAbs     : f32,
  fxPad1       : f32,
  fxPad2       : f32,
  fxPad3       : f32,
};
@group(0) @binding(0) var   fsamp  : sampler;
@group(0) @binding(1) var   ftex   : texture_2d<f32>;
@group(0) @binding(2) var<uniform> P : Params;
@group(0) @binding(3) var   bsamp  : sampler;
@group(0) @binding(4) var   btex   : texture_2d<f32>;
@group(0) @binding(5) var<storage, read> obstacles : array<vec4f>;
@group(0) @binding(6) var<uniform> FX : Fx;
@group(0) @binding(7) var<storage, read> bodies : array<vec4f>;
@group(0) @binding(8) var   gtex   : texture_2d<f32>;
@group(0) @binding(9) var   wtex   : texture_2d<f32>;
@group(0) @binding(10) var<storage, read> lights : array<vec4f>;
@group(0) @binding(11) var tileSamp : sampler;
@group(0) @binding(12) var tileAlbedo : texture_2d<f32>;
@group(0) @binding(13) var tileNormal : texture_2d<f32>;
@group(0) @binding(14) var<storage, read> solids : array<vec4f>;

fn D(uv: vec2f) -> f32 {
  return textureSampleLevel(ftex, fsamp, uv, 0.0).r;
}
fn opticalD2D(uv: vec2f) -> f32 {
  let interior = D(tankOpticalUv2D(uv));
  if (interior > P.iso + 0.30) { return interior; }
  return D(uv);
}
/** Profondeur sous la surface libre (px simulation) : marche verticale dans le
 *  champ, pas quadratiques (fins près de la surface, larges en profondeur).
 *  C'est la grandeur physique qui pilote l'absorption en vue de côté : la
 *  lumière entre par le haut, pas par l'écran. */
fn insideSolid(q: vec2f) -> bool {
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    if (o.z > 0.5 && length(q - o.xy) < o.z + 1.5) { return true; }
  }
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++) {
    let bd = bodies[k * 2u];
    if (bd.z > 0.5 && length(q - bd.xy) < bd.z) { return true; }
  }
  return false;
}
fn surfDepth(uv: vec2f, d0: f32) -> f32 {
  let pxToUv = max(P.viewZoom, 0.001) / max(P.cssSize.y, 1.0);
  var sPrev = 0.0;
  var dPrev = d0;
  for (var k = 1; k <= 12; k++) {
    let s = f32(k) * f32(k) * 1.7 + 2.5;
    let uvk = uv + vec2f(0.0, s * pxToUv);
    if (uvk.y > 1.0) { return s; }
    let d = D(uvk);
    if (d < P.iso) {
      // Un rocher ou un corps immergé n'est pas la surface libre : il chasse
      // l'eau mais bloque aussi la lumière, on continue la colonne.
      if (insideSolid(toSim(uvk * P.cssSize))) { sPrev = s; dPrev = P.iso + 0.01; continue; }
      let f = clamp((dPrev - P.iso) / max(dPrev - d, 1e-4), 0.0, 1.0);
      return mix(sPrev, s, f);
    }
    sPrev = s;
    dPrev = d;
  }
  return 260.0;
}
fn tapMask(p: vec2f) -> f32 {
  if (FX.tapOn < 0.5) { return 0.0; }
  let ph = P.cssSize.y;
  let tx = FX.tapX;
  var sdT = sdBox(p - vec2f(tx, ph * 0.032), vec2f(0.0), vec2f(11.0, ph * 0.032));
  sdT = min(sdT, sdBox(p - vec2f(tx, ph * 0.076), vec2f(0.0), vec2f(20.0, 13.0)));
  sdT = min(sdT, sdBox(p - vec2f(tx - 20.0, ph * 0.076), vec2f(0.0), vec2f(7.0, 4.5)));
  return 1.0 - smoothstep(-1.5, 1.5, sdT);
}
fn tapAlbedo(p: vec2f) -> vec3f {
  let tx = FX.tapX;
  var metal = vec3f(0.40, 0.44, 0.50);
  metal *= 0.85 + 0.15 * hash21(vec2f(floor(p.y * 0.8), floor(p.x * 0.8)));
  metal += vec3f(0.16) * exp(-abs(p.x - (tx + 5.0)) * 0.25);
  return metal;
}
fn lampH() -> f32 {
  return 48.0 + max(FX.lightEl, 4.0) * 4.0;
}
fn lightRec(i: u32) -> vec4f { return lights[i * 3u]; }
fn lightAim(i: u32) -> vec2f {
  let a = lights[i * 3u + 1u].xy;
  let l = length(a);
  return select(vec2f(0.0, 1.0), a / l, l > 0.01);
}
fn lightCone(i: u32) -> f32 {
  let c = lights[i * 3u + 1u].z;
  return select(FX.spotCone, c, c > 1.0);
}
fn lightRgbAt(i: u32) -> vec3f {
  let c = lights[i * 3u + 2u].xyz;
  return select(vec3f(1.0, 0.96, 0.82), c, length(c) > 0.04);
}
fn segHitsDisk(a: vec2f, b: vec2f, c: vec2f, rad: f32) -> bool {
  let ab = b - a;
  let t = clamp(dot(c - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  return length(a + ab * t - c) < rad;
}
fn lightOccluded(fromP: vec2f, toP: vec2f) -> bool {
  if (tankOccludes(fromP, toP)) { return true; }
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    if (o.z > 0.5 && segHitsDisk(fromP, toP, o.xy, o.z)) { return true; }
  }
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++) {
    let bd = bodies[k * 2u];
    if (bd.z > 0.5 && segHitsDisk(fromP, toP, bd.xy, bd.z * 0.92)) { return true; }
  }
  return false;
}
fn lightAttOne(p: vec2f, L: vec4f, aim: vec2f, coneDeg: f32) -> f32 {
  if (lightOccluded(L.xy, p)) { return 0.0; }
  let d = p - L.xy;
  let r = length(d);
  var att = max(L.w, 0.15) / (1.0 + r * r * 0.000035);
  if (L.z < 1.5) {
    let shine = normalize(vec3f(aim.x, aim.y, -0.22));
    let toP = normalize(vec3f(d, -lampH() * 0.08));
    let halfA = cos(clamp(coneDeg, 8.0, 80.0) * 0.01745329252);
    let ang = max(dot(toP, shine), 0.0);
    att *= smoothstep(halfA, mix(halfA, 1.0, 0.38), ang);
  }
  return att;
}
fn localCount() -> u32 {
  return min(u32(max(FX.lightN, 0.0)), 8u);
}
fn hasLocal() -> bool {
  return localCount() > 0u || FX.spotMode > 0.5;
}
fn globalAmt() -> f32 { return max(FX.lightInt, 0.0); }
fn skyAmt() -> f32 {
  return max(FX.skyIntensity, 0.0) * mix(0.18, 1.0, clamp(FX.skyDay, 0.0, 1.0));
}
fn lightAtt(p: vec2f) -> f32 {
  let n = localCount();
  if (n == 0u) {
    if (FX.spotMode < 0.5) { return 0.0; }
    return lightAttOne(p, vec4f(FX.spotX, FX.spotY, FX.spotMode, 1.0), vec2f(0.0, 1.0), FX.spotCone);
  }
  var s = 0.0;
  for (var i = 0u; i < n; i++) { s += lightAttOne(p, lightRec(i), lightAim(i), lightCone(i)); }
  return s;
}
fn lightRgb(p: vec2f) -> vec3f {
  let n = localCount();
  if (n == 0u) {
    return vec3f(1.0, 0.96, 0.82) * lightAtt(p) * max(FX.spotInt, 0.0);
  }
  var s = vec3f(0.0);
  for (var i = 0u; i < n; i++) {
    s += lightRgbAt(i) * lightAttOne(p, lightRec(i), lightAim(i), lightCone(i));
  }
  return s * max(FX.spotInt, 0.0);
}
fn spotAmt(p: vec2f) -> f32 {
  if (!hasLocal()) { return 0.0; }
  return lightAtt(p) * max(FX.spotInt, 0.0);
}
fn fillAmt(p: vec2f) -> f32 {
  let s = spotAmt(p);
  if (FX.lightSolo > 0.5) { return s; }
  return globalAmt() + skyAmt() * 0.65 + s;
}
fn globalDir() -> vec3f {
  let az = FX.lightAz * 0.01745329252;
  let el = FX.lightEl * 0.01745329252;
  let ce = cos(el);
  return normalize(vec3f(ce * cos(az), ce * sin(az), sin(el)));
}
fn lightDir(p: vec2f) -> vec3f {
  let gL = globalDir();
  if (!hasLocal()) { return gL; }
  var best = vec2f(FX.spotX, FX.spotY);
  let n = localCount();
  if (n > 0u) {
    var ba = -1.0;
    for (var i = 0u; i < n; i++) {
      let a = lightAttOne(p, lightRec(i), lightAim(i), lightCone(i));
      if (a > ba) { ba = a; best = lightRec(i).xy; }
    }
  }
  let sL = normalize(vec3f(best.x - p.x, best.y - p.y, lampH()));
  if (FX.lightSolo > 0.5) { return sL; }
  return normalize(gL * max(globalAmt(), 0.05) + sL * spotAmt(p));
}
fn sceneBG(p: vec2f) -> vec3f {
  var col = BG(p);
  let nObst = u32(max(P.obstN, 0.0));
  if (nObst > 0u) {
    var sd = 1e9;
    for (var k : u32 = 0u; k < nObst; k++){
      let o = obstacles[k];
      sd = min(sd, length(p - o.xy) - o.z);
    }
    if (sd < 2.0) {
      let wet = clamp(1.0 - smoothstep(0.0, 26.0, sd), 0.0, 1.0);
      var rock = vec3f(0.16, 0.17, 0.20);
      rock *= 0.75 + 0.25 * hash21(floor(p * 0.55));
      rock += vec3f(0.05, 0.055, 0.06) * (1.0 - clamp(sd / 40.0, 0.0, 1.0));
      col = mix(col, rock * (1.0 - 0.35 * wet), 1.0 - smoothstep(-2.0, 2.0, sd));
    }
  }
  if (P.tankOn > 0.5) {
    let wt = 9.0;
    let hh = max((P.tankFloor - P.tankTop) * 0.5, 1.0);
    let cy = (P.tankTop + P.tankFloor) * 0.5;
    var sd = min(sdBox(p, vec2f(P.tankL - wt * 0.5, cy), vec2f(wt * 0.5, hh)),
                 sdBox(p, vec2f(P.tankR + wt * 0.5, cy), vec2f(wt * 0.5, hh)));
    let lx = P.tankL - wt;
    let rx = P.tankR + wt;
    if (P.holeOn > 0.5) {
      let g1 = max((P.holeX - P.holeHalf) - lx, 1.0);
      let g2 = max(rx - (P.holeX + P.holeHalf), 1.0);
      sd = min(sd, sdBox(p, vec2f(lx + (P.holeX - P.holeHalf - lx) * 0.5, P.tankFloor + wt * 0.5), vec2f(g1 * 0.5, wt * 0.5)));
      sd = min(sd, sdBox(p, vec2f((P.holeX + P.holeHalf) + (rx - P.holeX - P.holeHalf) * 0.5, P.tankFloor + wt * 0.5), vec2f(g2 * 0.5, wt * 0.5)));
    } else {
      sd = min(sd, sdBox(p, vec2f((lx + rx) * 0.5, P.tankFloor + wt * 0.5), vec2f((rx - lx) * 0.5, wt * 0.5)));
    }
    let rimL = exp(-abs(p.x - P.tankL) * 0.8) * step(abs(p.y - cy), hh);
    let rimR = exp(-abs(p.x - P.tankR) * 0.8) * step(abs(p.y - cy), hh);
    if (sd < 3.0) {
      var wall = vec3f(0.145, 0.16, 0.19);
      wall *= 0.82 + 0.18 * hash21(vec2f(floor(p.y * 0.6), floor(p.x * 0.25)));
      wall += vec3f(0.10, 0.11, 0.12) * (rimL + rimR);
      let wetW = clamp(1.0 - smoothstep(0.0, 22.0, sd), 0.0, 1.0);
      col = mix(col, wall * (1.0 - 0.30 * wetW), 1.0 - smoothstep(-1.5, 1.5, sd));
    }
  }
  let nL = localCount();
  let loc = spotAmt(p);
  let tint = lightRgb(p);
  let gAmt = globalAmt();
  let sky = skyAmt();
  if (FX.lightSolo > 0.5 || (gAmt < 0.02 && sky < 0.02)) {
    col *= 0.035 + loc;
    col += tint * 0.22;
  } else {
    col *= 0.42 + 0.30 * gAmt + 0.32 * sky;
    col += tint * 0.28;
  }
  let drawN = select(nL, 1u, nL == 0u && FX.spotMode > 0.5);
  for (var i = 0u; i < drawN; i++) {
    let rec = select(vec4f(FX.spotX, FX.spotY, FX.spotMode, 1.0), lightRec(i), nL > 0u);
    let lp = rec.xy;
    let aim = select(vec2f(0.0, 1.0), lightAim(i), nL > 0u);
    let rgb = select(vec3f(1.0, 0.96, 0.82), lightRgbAt(i), nL > 0u);
    let coneA = cos(clamp(select(FX.spotCone, lightCone(i), nL > 0u), 8.0, 80.0) * 0.01745329252);
    let lamp = length(p - lp);
    if (lamp < 18.0) {
      let core = 1.0 - smoothstep(2.2, 8.0, lamp);
      let halo = 1.0 - smoothstep(8.0, 17.0, lamp);
      col = mix(col, rgb * (1.15 + 0.55 * max(rec.w, 0.4) * max(FX.spotInt, 0.0)), max(core, halo * 0.5));
    }
    if (rec.z < 1.5) {
      let toL = p - lp;
      let rr = length(toL);
      if (rr > 12.0 && rr < 130.0) {
        let u = toL / rr;
        let ca = dot(u, aim);
        if (ca > coneA) {
          let edge = smoothstep(coneA, mix(coneA, 1.0, 0.12), ca);
          col = mix(col, rgb, 0.12 * (1.0 - rr / 130.0) * edge);
        }
      }
      let t = clamp(dot(p - lp, aim), 14.0, 72.0);
      let q = p - (lp + aim * t);
      if (length(q) < 2.4) {
        col = mix(col, vec3f(0.55, 0.92, 1.0), 0.9);
      }
      let hp = lp + aim * 78.0;
      let hd = length(p - hp);
      if (hd < 11.0) {
        col = mix(col, vec3f(0.45, 0.92, 1.0), 1.0 - smoothstep(4.0, 11.0, hd));
      }
    }
  }
  return col;
}
fn tilePBRTex(p: vec2f, L: vec3f) -> vec3f {
  let uv = p / 64.0;
  let albS = textureSampleLevel(tileAlbedo, tileSamp, uv, 0.0);
  let nS = textureSampleLevel(tileNormal, tileSamp, uv, 0.0).xyz * 2.0 - 1.0;
  let N = normalize(vec3f(nS.x, nS.y, max(nS.z, 0.2)));
  let V = vec3f(0.0, 0.0, 1.0);
  let H = normalize(L + V);
  let NoL = max(dot(N, L), 0.0);
  let NoV = max(dot(N, V), 0.0);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let r = clamp(albS.a, 0.08, 0.95);
  let a = r * r;
  let a2 = a * a;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  let Dggx = a2 / max(3.14159265 * d * d, 1e-6);
  let k = (r + 1.0) * (r + 1.0) * 0.125;
  let G = (NoV / max(NoV * (1.0 - k) + k, 1e-4)) * (NoL / max(NoL * (1.0 - k) + k, 1e-4));
  let F0 = vec3f(0.045);
  let F = F0 + (vec3f(1.0) - F0) * pow(1.0 - VoH, 5.0);
  let spec = Dggx * G * F / max(4.0 * NoV * NoL, 1e-4);
  let diff = albS.rgb * (vec3f(1.0) - F) * 0.3183;
  return albS.rgb * 0.22 + (diff + spec) * NoL * 2.4;
}
fn BG(p: vec2f) -> vec3f {
  return tilePBRTex(p, lightDir(p)) * (1.0 - 0.14 * length(p / vec2f(1600.0, 900.0)));
}
fn skyTemperature() -> vec3f {
  let w = clamp(FX.skyWarmth, -1.0, 1.0);
  let cool = vec3f(0.76, 0.89, 1.14);
  let warm = vec3f(1.16, 0.93, 0.74);
  return mix(vec3f(1.0), select(cool, warm, w >= 0.0), abs(w));
}
fn SKY(d: vec2f, L: vec3f, sunAmt: f32) -> vec3f {
  let t = smoothstep(-0.2, 0.85, d.y);
  let night = mix(vec3f(0.12, 0.17, 0.26), vec3f(0.015, 0.035, 0.09), t);
  let daylight = mix(vec3f(0.94, 0.97, 1.0), vec3f(0.28, 0.60, 1.0), t);
  var c = mix(night, daylight, clamp(FX.skyDay, 0.0, 1.0))
        * skyTemperature() * max(FX.skyIntensity, 0.0);
  let s = max(dot(normalize(vec3f(d, 0.55)), L), 0.0);
  c += vec3f(1.0) * pow(s, 320.0) * 1.6 * sunAmt;
  return c;
}
fn ACES(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + vec3f(0.03))) / (x * (2.43 * x + vec3f(0.59)) + vec3f(0.14)), vec3f(0.0), vec3f(1.0));
}
fn JET(t: f32) -> vec3f {
  return vec3f(clamp(1.5 - abs(4.0 * t - 3.0), 0.0, 1.0),
               clamp(1.5 - abs(4.0 * t - 2.0), 0.0, 1.0),
               clamp(1.5 - abs(4.0 * t - 1.0), 0.0, 1.0));
}

struct FOut { @location(0) col : vec4f };
fn toSim(q: vec2f) -> vec2f {
  let zs = max(P.viewZoom, 0.001);
  let r = vec2f(q.x, P.cssSize.y - q.y);
  return vec2f((r.x - P.viewCx - P.panX) / zs + P.viewCx,
               (r.y - P.viewCy - P.panY) / zs + P.viewCy);
}
fn toUv(p: vec2f) -> vec2f {
  let zs = max(P.viewZoom, 0.001);
  let r = vec2f((p.x - P.viewCx) * zs + P.viewCx + P.panX,
                (p.y - P.viewCy) * zs + P.viewCy + P.panY);
  return vec2f(r.x / max(P.cssSize.x, 1.0), 1.0 - r.y / max(P.cssSize.y, 1.0));
}
fn objectCaustic2(p: vec2f) -> f32 {
  var block = 0.0;
  var ring = 0.0;
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++) {
    let bd = bodies[k * 2u];
    let br = max(bd.z, 6.0);
    let d = length(p - bd.xy);
    block = max(block, 1.0 - smoothstep(br * 0.82, br * 1.42, d));
    let inner = 1.0 - smoothstep(br * 0.72, br * 1.18, d);
    let outer = 1.0 - smoothstep(br * 1.05, br * 1.95, d);
    ring = max(ring, max(outer - inner * 0.62, 0.0));
  }
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    let br = max(o.z, 6.0);
    let d = length(p - o.xy);
    block = max(block, 1.0 - smoothstep(br * 0.82, br * 1.42, d));
    let inner = 1.0 - smoothstep(br * 0.72, br * 1.18, d);
    let outer = 1.0 - smoothstep(br * 1.05, br * 1.95, d);
    ring = max(ring, max(outer - inner * 0.62, 0.0));
  }
  let nS = min(${MAX_SOLID2}u, arrayLength(&solids));
  for (var s = 0u; s < nS; s++) {
    let sp = solids[s];
    if (sp.w < 0.5) { continue; }
    let d = length(p - sp.xy);
    let rs = 7.5;
    block = max(block, (1.0 - smoothstep(rs * 0.7, rs * 1.5, d)) * 0.35);
    let inner = 1.0 - smoothstep(rs * 0.65, rs * 1.15, d);
    let outer = 1.0 - smoothstep(rs * 1.0, rs * 1.85, d);
    ring = max(ring, max(outer - inner * 0.62, 0.0));
  }
  // Ombre douce sous l'objet + léger liseré de focalisation ; l'anneau
  // isotrope brillant n'a pas de sens physique, on le garde discret.
  return clamp((1.0 - block * 0.40) * (1.0 + ring * 0.16), 0.42, 1.65);
}
fn occDisk(q: vec2f) -> f32 {
  var sh = 0.0;
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    if (o.z < 0.5) { continue; }
    sh = max(sh, 1.0 - smoothstep(o.z * 0.72, o.z * 1.45, length(q - o.xy)));
  }
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++) {
    let bd = bodies[k * 2u];
    let br = max(bd.z, 6.0) * 0.92;
    sh = max(sh, 1.0 - smoothstep(br * 0.72, br * 1.45, length(q - bd.xy)));
  }
  return clamp(sh, 0.0, 1.0);
}
/** Godrays 2D : 5 échantillons, occluders corps+rochers. */
fn sunShafts2(p: vec2f) -> vec3f {
  let amt = max(globalAmt(), 0.0) * select(0.0, 1.0, FX.lightSolo < 0.5)
          + spotAmt(p) * 0.55;
  if (amt < 0.03) { return vec3f(0.0); }
  var dir = globalDir().xy;
  if (FX.lightSolo > 0.5 && hasLocal()) {
    dir = lightRec(0).xy - p;
  }
  let llen = length(dir);
  if (llen < 0.08) { return vec3f(0.0); }
  dir /= llen;
  var acc = 0.0;
  for (var i = 1; i <= 5; i++) {
    let q = p + dir * (16.0 * (f32(i) - 0.28));
    acc += 1.0 - occDisk(q) * 0.82;
  }
  return vec3f(0.55, 0.78, 0.62) * (acc / 5.0) * 0.26 * amt;
}
fn wallMeniscus2(p: vec2f) -> f32 {
  if (P.tankOn < 0.5) { return 0.0; }
  let dx = min(p.x - P.tankL, P.tankR - p.x);
  let dy = min(p.y - P.tankTop, P.tankFloor - p.y);
  // Ménisque : un liseré de quelques pixels, pas une bande d'écume.
  return 1.0 - smoothstep(1.0, 5.5, min(dx, dy));
}
fn wakeFoam2(p: vec2f) -> f32 {
  var f = 0.0;
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++) {
    let bd = bodies[k * 2u];
    let bm = bodies[k * 2u + 1u];
    let br = max(bd.z, 6.0);
    let spd = length(bm.xy);
    let ring = abs(length(p - bd.xy) - br * 0.95);
    // Ligne de contact discrète au repos ; l'écume n'apparaît qu'en mouvement.
    let motion = 0.10 + 0.90 * smoothstep(18.0, 150.0, spd);
    f = max(f, (1.0 - smoothstep(2.0, 12.0, ring)) * motion);
  }
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    let br = max(o.z, 6.0);
    let spd = o.w;
    let ring = abs(length(p - o.xy) - br * 0.95);
    let motion = 0.08 + 0.92 * smoothstep(12.0, 120.0, spd);
    f = max(f, (1.0 - smoothstep(2.0, 11.0, ring)) * motion);
  }
  if (FX.solidPts > 0.5) {
    let nS = min(${MAX_SOLID2}u, arrayLength(&solids));
    for (var s = 0u; s < nS; s++) {
      let sp = solids[s];
      if (sp.w < 0.5) { continue; }
      let d = length(p - sp.xy);
      f = max(f, (1.0 - smoothstep(2.0, 9.0, d)) * 0.45);
    }
  }
  return f;
}
fn drawBodies(finIn: vec3f, p: vec2f) -> vec3f {
  var fin = finIn;
  let nb = u32(max(P.bodyN, 0.0));
  let nS = min(${MAX_SOLID2}u, arrayLength(&solids));
  for (var k = 0u; k < nb; k++){
    let bd = bodies[k * 2u];
    let bm = bodies[k * 2u + 1u];
    let br = max(bd.z, 6.0);
    var q = vec2f(p.x - bd.x, p.y - bd.y);
    let ca = cos(bm.z);
    let sa = sin(bm.z);
    q = vec2f(ca * q.x + sa * q.y, -sa * q.x + ca * q.y);
    var cxx = 0.0;
    var cxy = 0.0;
    var cyy = 0.0;
    var nC = 0.0;
    for (var s = 0u; s < nS; s++) {
      let sp = solids[s];
      if (abs(sp.w - (f32(k) + 1.0)) > 0.4) { continue; }
      let w = sp.xy - bd.xy;
      let d = vec2f(ca * w.x + sa * w.y, -sa * w.x + ca * w.y);
      cxx += d.x * d.x; cxy += d.x * d.y; cyy += d.y * d.y;
      nC += 1.0;
    }
    if (nC > 2.5) {
      cxx /= nC; cxy /= nC; cyy /= nC;
      let tr = cxx + cyy;
      let disc = sqrt(max(tr * tr * 0.25 - (cxx * cyy - cxy * cxy), 0.0));
      let l1 = max(tr * 0.5 + disc, 0.0);
      let l2 = max(tr * 0.5 - disc, 0.0);
      let expect = max(br * 0.92, 4.0) * 0.70710678;
      let sx = clamp(sqrt(l1) / expect, 0.62, 1.38);
      let sy = clamp(sqrt(l2) / expect, 0.62, 1.38);
      var ax = vec2f(cxy, l1 - cxx);
      if (dot(ax, ax) < 1e-8) { ax = vec2f(1.0, 0.0); } else { ax = normalize(ax); }
      let ay = vec2f(-ax.y, ax.x);
      q = ax * (dot(q, ax) / sx) + ay * (dot(q, ay) / sy);
    }
    if (bd.w < 0.5) {
      let d = length(q) - br;
      if (d < 1.5) {
        let stripe = step(0.0, sin(atan2(q.y, q.x) * 3.0));
        var bc = mix(vec3f(0.85, 0.20, 0.15), vec3f(0.98, 0.95, 0.90), stripe * 0.45);
        bc += vec3f(0.30) * exp(-length(q - vec2f(-br * 0.35, -br * 0.35)) * 0.05);
        fin = mix(fin, bc, 1.0 - smoothstep(-1.0, 1.0, d));
      }
    } else {
      let q2 = q - vec2f(0.0, br * 0.15);
      let dBody = (length(q2 / vec2f(br * 1.25, br * 0.80)) - 1.0) * br * 0.80;
      let dHead = length(q - vec2f(br * 0.95, -br * 0.55)) - br * 0.52;
      let dDuck = min(dBody, dHead);
      if (dDuck < 1.5) {
        let shadeD = clamp(1.0 - 0.35 * (q2.y / (br * 0.8)), 0.55, 1.0);
        fin = mix(fin, vec3f(1.0, 0.82, 0.15) * shadeD, 1.0 - smoothstep(-1.0, 1.0, dDuck));
      }
      let dBeak = sdBox(q - vec2f(br * 1.55, -br * 0.45), vec2f(0.0), vec2f(br * 0.30, br * 0.13));
      if (dBeak < 1.5) { fin = mix(fin, vec3f(1.0, 0.45, 0.10), 1.0 - smoothstep(-1.0, 1.0, dBeak)); }
      let dEye = length(q - vec2f(br * 1.05, -br * 0.75)) - br * 0.09;
      if (dEye < 1.0) { fin = mix(fin, vec3f(0.10, 0.08, 0.05), 1.0 - smoothstep(-0.5, 0.5, dEye)); }
    }
  }
  if (FX.solidPts > 0.5) {
    let nS = min(${MAX_SOLID2}u, arrayLength(&solids));
    for (var s = 0u; s < nS; s++) {
      let sp = solids[s];
      if (sp.w < 0.5) { continue; }
      let d = length(p - sp.xy) - 4.2;
      if (d < 1.4) {
        let rawBi = u32(sp.w - 0.5);
        if (rawBi >= u32(max(P.bodyN, 0.0))) { continue; }
        let bi = min(rawBi, ${MAX_BODIES - 1}u);
        let duckS = bodies[bi * 2u].w > 0.5;
        var albedo = select(vec3f(0.78, 0.24, 0.18), vec3f(0.92, 0.78, 0.22), duckS);
        albedo *= 0.82 + 0.18 * hash21(sp.xy * 0.21);
        fin = mix(fin, albedo, 1.0 - smoothstep(-0.8, 1.0, d));
      }
    }
  }
  return fin;
}
@fragment
fn fs(in: FSQOut) -> FOut {
  let pScr = in.uv * P.cssSize;
  let p    = toSim(pScr);
  let t    = textureSampleLevel(ftex, fsamp, in.uv, 0.0);
  let Dt   = t.r;
  let spd  = t.g / max(t.r, 1e-4);
  let base = sceneBG(p);

  let surface = smoothstep(P.iso - 0.30, P.iso + 0.30, Dt);
  if (FX.dbgOn > 1.5) {
    var color = vec3f(clamp(Dt / max(P.iso * 4.0, 0.01), 0.0, 1.0));
    if (FX.dbgOn > 4.5) {
      color = vec3f(0.15, 0.72, 0.90);
    } else if (FX.dbgOn < 2.5) {
      let e = P.texel * 2.2;
      let dx = opticalD2D(in.uv + vec2f(e.x, 0.0)) - opticalD2D(in.uv - vec2f(e.x, 0.0));
      let dy = opticalD2D(in.uv + vec2f(0.0, e.y)) - opticalD2D(in.uv - vec2f(0.0, e.y));
      color = normalize(vec3f(-dx, -dy, 0.35)) * 0.5 + 0.5;
    } else if (FX.dbgOn > 3.5) {
      color = vec3f(clamp(surfDepth(in.uv, Dt) / max(P.tankFloor - P.tankTop, 1.0), 0.0, 1.0));
    }
    var debugOut: FOut;
    let mask = select(surface, smoothstep(0.30, 0.80, Dt), FX.dbgOn > 4.5);
    debugOut.col = vec4f(drawBodies(mix(base * 0.22, color, mask), p), 1.0);
    return debugOut;
  }
  if (FX.dbgOn > 0.5) {
    let mask = smoothstep(0.30, 0.80, Dt);
    var c3 : vec3f;
    if (FX.dbgSigned > 0.5) {
      let v = clamp(spd, -1.0, 1.0);
      c3 = vec3f(max(v, 0.0), abs(v) * 0.12, max(-v, 0.0)) + vec3f(0.08);
    } else {
      c3 = JET(clamp(spd, 0.0, 1.0));
    }
    var od : FOut;
    od.col = vec4f(drawBodies(mix(base * 0.22, c3, mask), p), 1.0);
    return od;
  }
  let giOn = FX.giMode > 0.5 && FX.lightSolo < 0.5
          && (globalAmt() > 0.02 || FX.skyIntensity > 0.02);
  // La passe GI écrit dans une cible hors écran via le quad plein écran :
  // son V est inversé par rapport au champ (même convention que le bloom).
  let giUv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let gi = textureSampleLevel(gtex, fsamp, giUv, 0.0).rgb;
  if (surface <= 0.002 && Dt < P.iso - 0.25) {
    var lit = drawBodies(base, p);
    if (giOn) { lit = drawBodies(base * (0.42 + 0.90 * gi), p); }
    let tm0 = tapMask(p);
    if (tm0 > 0.0) { lit = mix(lit, tapAlbedo(p), tm0); }
    lit += sunShafts2(p);
    var o0 : FOut;
    o0.col = vec4f(pow(ACES(lit), vec3f(1.0 / 2.2)), 1.0);
    return o0;
  }

  let e  = P.texel * 2.2;
  let dx = opticalD2D(in.uv + vec2f(e.x, 0.0)) - opticalD2D(in.uv - vec2f(e.x, 0.0));
  let dy = opticalD2D(in.uv + vec2f(0.0, e.y)) - opticalD2D(in.uv - vec2f(0.0, e.y));
  let n  = normalize(vec3f(-dx, -dy, 0.35));

  let V  = vec3f(0.0, 0.0, 1.0);
  let L  = lightDir(p);
  let Hv = normalize(L + V);
  let li = fillAmt(p);
  let sunAmt = FX.sun * select(1.0, 0.0, FX.lightSolo > 0.5);

  let depthT = max(Dt - P.iso, 0.0);
  let e2 = P.texel * 3.0;
  let lap = opticalD2D(in.uv - vec2f(e2.x, 0.0)) + opticalD2D(in.uv + vec2f(e2.x, 0.0))
          + opticalD2D(in.uv - vec2f(0.0, e2.y)) + opticalD2D(in.uv + vec2f(0.0, e2.y))
          - 4.0 * opticalD2D(in.uv);

  let viewOff = n.xy * FX.refr * surface;
  let amtC = clamp(FX.caustics, 0.0, 3.0);
  let bend = n.xy / max(n.z, 0.28);
  let caustOff = (bend * 11.0 - L.xy * 8.0) * amtC * (0.2 + depthT * 0.5);
  let off = viewOff + caustOff;
  let disp = vec3f(0.88, 1.00, 1.12);
  var underC : vec3f;
  underC.r = sceneBG(toSim(pScr + off * disp.r)).r;
  underC.g = sceneBG(toSim(pScr + off * disp.g)).g;
  underC.b = sceneBG(toSim(pScr + off * disp.b)).b;

  // Focusing on the tiles: convex density concentrates light, concave darkens.
  let kC = clamp(amtC, 0.0, 1.0);
  let focus = clamp(-lap * 3.0, -1.2, 2.4);
  let bright = pow(max(0.12 + 0.88 * max(focus, 0.0), 0.0), mix(1.0, 1.55, kC));
  let dark = mix(1.0, 0.40, kC * smoothstep(0.0, 1.0, max(-focus, 0.0)));
  let floorMul = mix(1.0, dark * (0.50 + 1.20 * bright) * mix(1.0, li, 0.45),
                     kC * smoothstep(0.0, 0.35, depthT));
  underC *= floorMul;
  underC *= mix(1.0, objectCaustic2(p), kC);

  // Profondeur sous la surface libre : la colonne d'eau au-dessus du point
  // absorbe (Beer-Lambert) et ombre la lumière qui arrive du haut.
  let hSurf = surfDepth(in.uv, Dt);
  let kAbs  = max(FX.depthAbs, 0.0);
  let deep  = 1.0 - exp(-hSurf * kAbs);
  let pathL  = depthT / clamp(n.z, 0.35, 1.0) + hSurf * kAbs * 2.2;
  let trans = exp(-vec3f(0.90, 0.32, 0.18) * pathL);
  let liDeep = li * mix(1.0, 0.45, deep);
  var col : vec3f;
  if (giOn) {
    let waterScatterTint = vec3f(0.32, 0.70, 0.86);
    col = underC * trans + gi * waterScatterTint * FX.scatter
        * mix(0.85, liDeep, 0.25) * mix(1.0, 0.38, deep) * (1.0 - trans);
  } else {
    let scatterAmt = select(mix(1.0, liDeep, 0.35), liDeep, FX.lightSolo > 0.5);
    let scatterCol = mix(vec3f(0.05, 0.30, 0.42), vec3f(0.008, 0.06, 0.17), deep);
    let scatter = scatterCol * FX.scatter * scatterAmt;
    col = underC * trans + scatter * (1.0 - trans);
  }

  // Reflet du ciel : coupé en mode « seule source » (il n'y a plus de ciel).
  let skyRefl = select(1.0, 0.0, FX.lightSolo > 0.5);
  let F = 0.02 + 0.98 * pow(1.0 - max(n.z, 0.0), 5.0);
  col += F * SKY(normalize(reflect(-V, n).xy + vec2f(1e-5)), L, sunAmt) * surface * skyRefl;

  col += vec3f(1.0) * pow(max(dot(n, Hv), 0.0), 280.0) * 1.4 * surface * FX.spec * liDeep;

  // Bloom is rendered into an offscreen target whose V is opposite the
  // canvas/field sampling. Using the same UV paints a Y-flipped ghost —
  // the tap silhouette, in yellow after ACES.
  let bloomUv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let bloom = textureSampleLevel(btex, bsamp, bloomUv, 0.0);
  let bloomL = max(max(bloom.r, bloom.g), bloom.b);
  col += vec3f(bloomL) * FX.bloom * 0.32 * surface;
  col += sunShafts2(p) * mix(0.40, 1.0, surface);

  let foam  = smoothstep(FX.foamT, FX.foamT * 3.0, spd) * surface
            * mix(1.0, exp(-depthT * 1.5), FX.foamDepth)
            + wakeFoam2(p) * 0.62 * surface
            + wallMeniscus2(p) * 0.16 * surface;
  // Dual-phase flow-advected cellular foam so foam visibly boils & travels with waves.
  let flowDir = vec2f(-n.y, n.x) * clamp(spd * 0.06, 0.0, 26.0) + vec2f(0.0, -4.5);
  let ph0 = fract(P.time * 0.42);
  let ph1 = fract(P.time * 0.42 + 0.5);
  let blendPh = abs(2.0 * ph0 - 1.0);
  let pA = p * 0.14 - flowDir * ph0 * 1.8;
  let pB = p * 0.14 - flowDir * ph1 * 1.8;
  let warpA = vec2f(vnoise(pA * 1.3 + vec2f(3.1, 7.4)), vnoise(pA * 1.3 + vec2f(11.7, 2.3))) * 1.35;
  let warpB = vec2f(vnoise(pB * 1.3 + vec2f(3.1, 7.4)), vnoise(pB * 1.3 + vec2f(11.7, 2.3))) * 1.35;
  let laceA = vnoise(pA * 2.4 + warpA) * 0.55 + vnoise(pA * 5.6 - warpA * 0.7) * 0.45;
  let laceB = vnoise(pB * 2.4 + warpB) * 0.55 + vnoise(pB * 5.6 - warpB * 0.7) * 0.45;
  let fnz = mix(laceA, laceB, blendPh);
  // L'écume et le whitewater sont diffus blancs : ils réfléchissent la lumière
  // reçue, ils n'émettent pas. Sans ce facteur ils luisent dans une scène de nuit.
  let foamLit = mix(0.10, 1.0, clamp(li * 0.85, 0.0, 1.0));
  let foamMask = clamp(foam * smoothstep(0.30, 0.78, fnz) * FX.foamGain, 0.0, 1.0);
  col = mix(col, vec3f(0.94, 0.98, 1.00) * 1.12 * foamLit, foamMask);

  let ww = textureSampleLevel(wtex, fsamp, in.uv, 0.0);
  let wwK = max(FX.wwAmt, 0.0);
  let inLiquid = smoothstep(P.iso - 0.15, P.iso + 0.20, Dt);
  col = mix(col, vec3f(0.95, 0.98, 1.00) * foamLit, clamp(ww.r * 1.35 * wwK, 0.0, 1.0));
  col += vec3f(0.96, 0.99, 1.0) * ww.g * 0.88 * wwK * foamLit;
  // Crisp hollow underwater air bubbles: bright Fresnel rim + specular glint visible inside bulk water.
  let bubbleRim = clamp(ww.b * 1.15 * wwK, 0.0, 0.88) * inLiquid;
  col = mix(col, vec3f(0.84, 0.95, 1.00) * (0.45 + 0.75 * foamLit), bubbleRim);
  col += vec3f(1.0, 1.0, 1.0) * clamp(ww.a * 1.15 * wwK, 0.0, 1.4) * (0.35 + 0.85 * foamLit) * max(inLiquid, clamp(ww.g, 0.0, 1.0));

  let glitT = hash21(floor(p * 0.9) + vec2f(floor(P.time * 9.0), 7.0));
  let glit  = pow(max(dot(n, Hv), 0.0), 60.0)
            * step(0.86 - 0.10 * clamp(spd / 300.0, 0.0, 1.0), glitT);
  col += vec3f(0.92, 0.96, 1.0) * glit * 0.9 * surface * FX.glitter * li;

  let edge = smoothstep(P.iso - 0.25, P.iso, Dt);
  var fin  = drawBodies(mix(base, col, edge), p);
  let tm = tapMask(p);
  if (tm > 0.0) { fin = mix(fin, tapAlbedo(p), tm); }
  fin = pow(ACES(fin), vec3f(1.0 / 2.2));

  var o : FOut;
  o.col = vec4f(fin, 1.0);
  return o;
}`;

/** 2D GI : boucles plafonnées, le nombre réel de rayons/pas vient des uniforms. */
export const GI_DIRS = GI_DIRS_MAX;
export const GI_STEPS = GI_STEPS_MAX;
export const giProgram = /* wgsl */`
${PARAMS}
${FSQ}
struct Fx {
  caustics  : f32,
  bloom     : f32,
  refr      : f32,
  foamT     : f32,
  foamGain  : f32,
  dbgOn     : f32,
  dbgSigned : f32,
  scatter   : f32,
  foamDepth : f32,
  tapOn     : f32,
  tapX      : f32,
  spec      : f32,
  sun       : f32,
  glitter   : f32,
  lightAz   : f32,
  lightEl   : f32,
  lightInt  : f32,
  spotX     : f32,
  spotY     : f32,
  spotMode  : f32,
  giMode    : f32,
  giDirs    : f32,
  giSteps   : f32,
  lightSolo : f32,
  spotCone  : f32,
  wwAmt     : f32,
  lightN    : f32,
  spotInt   : f32,
  solidPts  : f32,
  skyIntensity : f32,
  skyDay       : f32,
  skyWarmth    : f32,
  depthAbs     : f32,
  fxPad1       : f32,
  fxPad2       : f32,
  fxPad3       : f32,
};
@group(0) @binding(0) var   fsamp  : sampler;
@group(0) @binding(1) var   ftex   : texture_2d<f32>;
@group(0) @binding(2) var<uniform> P : Params;
@group(0) @binding(3) var<uniform> FX : Fx;
@group(0) @binding(4) var<storage, read> obstacles : array<vec4f>;

const GI_DIRS_MAX  : u32 = ${GI_DIRS_MAX}u;
const GI_STEPS_MAX : u32 = ${GI_STEPS_MAX}u;

fn D(uv: vec2f) -> f32 { return textureSampleLevel(ftex, fsamp, uv, 0.0).r; }
fn toSim(q: vec2f) -> vec2f {
  let zs = max(P.viewZoom, 0.001);
  let r = vec2f(q.x, P.cssSize.y - q.y);
  return vec2f((r.x - P.viewCx - P.panX) / zs + P.viewCx,
               (r.y - P.viewCy - P.panY) / zs + P.viewCy);
}
fn toUv(p: vec2f) -> vec2f {
  let zs = max(P.viewZoom, 0.001);
  let r = vec2f((p.x - P.viewCx) * zs + P.viewCx + P.panX,
                (p.y - P.viewCy) * zs + P.viewCy + P.panY);
  return vec2f(r.x / max(P.cssSize.x, 1.0), 1.0 - r.y / max(P.cssSize.y, 1.0));
}
fn BG(p: vec2f) -> vec3f {
  return tileFloor(p);
}
fn skyTemperature() -> vec3f {
  let w = clamp(FX.skyWarmth, -1.0, 1.0);
  let cool = vec3f(0.76, 0.89, 1.14);
  let warm = vec3f(1.16, 0.93, 0.74);
  return mix(vec3f(1.0), select(cool, warm, w >= 0.0), abs(w));
}
fn SKY(d: vec2f) -> vec3f {
  let t = smoothstep(-0.2, 0.85, d.y);
  let night = mix(vec3f(0.12, 0.17, 0.26), vec3f(0.015, 0.035, 0.09), t);
  let daylight = mix(vec3f(0.94, 0.97, 1.0), vec3f(0.28, 0.60, 1.0), t);
  return mix(night, daylight, clamp(FX.skyDay, 0.0, 1.0)) * skyTemperature();
}
fn inTankAir(p: vec2f) -> bool {
  return P.tankOn > 0.5
    && p.x > P.tankL + 3.0 && p.x < P.tankR - 3.0
    && p.y > P.tankTop + 2.0 && p.y < P.tankFloor - 3.0;
}
fn sceneHit(p: vec2f) -> vec3f {
  var col = BG(p);
  let nObst = u32(max(P.obstN, 0.0));
  for (var k = 0u; k < nObst; k++) {
    let o = obstacles[k];
    if (length(p - o.xy) - o.z < 2.0) { return vec3f(0.12, 0.13, 0.15); }
  }
  if (tankWallSd(p) < 1.5) { return vec3f(0.16, 0.18, 0.21); }
  return col;
}

struct FOut { @location(0) col : vec4f };
@fragment
fn fs(in: FSQOut) -> FOut {
  let p0 = toSim(in.uv * P.cssSize);
  var acc = vec3f(0.0);
  let nDir = min(max(u32(FX.giDirs), 1u), GI_DIRS_MAX);
  let nStep = min(max(u32(FX.giSteps), 1u), GI_STEPS_MAX);
  let jitter = select(0.12, 1.0, nDir < 8u);
  let seed = hash21(in.uv * 97.0 + vec2f(P.time * 0.05, 4.2)) * jitter;
  let stepLen = 144.0 / f32(nStep);
  for (var i = 0u; i < GI_DIRS_MAX; i++) {
    if (i >= nDir) { break; }
    let ang = (f32(i) + seed) * 6.2831853 / f32(nDir);
    let dir = vec2f(cos(ang), sin(ang));
    // dir est en espace simulation (y vers le bas) ; le ciel attend y vers le haut.
    let skyD = vec2f(dir.x, -dir.y);
    var t = 8.0;
    var tr = vec3f(1.0);
    var hit = vec3f(0.0);
    var found = false;
    for (var s = 0u; s < GI_STEPS_MAX; s++) {
      if (s >= nStep) { break; }
      t += stepLen;
      let q = p0 + dir * t;
      let uv = toUv(q);
      if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) {
        hit = SKY(skyD);
        found = true;
        break;
      }
      let nObst = u32(max(P.obstN, 0.0));
      var rock = false;
      for (var k = 0u; k < nObst; k++) {
        let o = obstacles[k];
        if (length(q - o.xy) - o.z < 2.0) { rock = true; break; }
      }
      if (rock || tankWallSd(q) < 1.8) {
        // Parois : occultent le ciel, verre un peu translucide.
        hit = vec3f(0.14, 0.16, 0.19) * 0.62 + SKY(skyD) * 0.10;
        tr *= 0.38;
        found = true;
        break;
      }
      if (D(clamp(uv, vec2f(0.0), vec2f(1.0))) > P.iso - 0.12) {
        tr *= exp(-vec3f(0.16, 0.055, 0.034) * (6.0 / f32(nStep)));
      } else if (inTankAir(q)) {
        continue;
      } else if (P.tankOn > 0.5 && q.y < P.tankTop) {
        hit = SKY(skyD);
        found = true;
        break;
      } else {
        hit = sceneHit(q);
        found = true;
        break;
      }
    }
    if (!found) { hit = SKY(skyD); }
    acc += hit * tr;
  }
  var o : FOut;
  let envAmt = max(FX.skyIntensity, 0.0) + max(FX.lightInt, 0.0) * 0.12;
  o.col = vec4f(acc / f32(nDir) * envAmt, 1.0);
  return o;
}`;
if (typeof window !== 'undefined') {
  (window as unknown as { __wgslVer?: string }).__wgslVer = 'shade-v10-adjustable-sky';
}
