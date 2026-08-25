export const PARAMS_SIZE = 96;
export const FX_SIZE = 48;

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
  var off  = q * P.ptR;
  // étirement anisotrope selon la vitesse (mode liquide uniquement)
  if (P.pad1 > 0.5 && spd > 40.0) {
    let ang = particles[ii].w;
    let dv  = vec2f(cos(ang), sin(ang));
    let st  = clamp(1.0 + spd / 700.0, 1.0, 2.8);
    off = dv * P.ptR * st * q.x + vec2f(-dv.y, dv.x) * P.ptR / sqrt(st) * q.y;
  }
  let w    = p + off;
  let zw   = vec2f((w.x - P.viewCx) * P.viewZoom + P.viewCx,
                   (w.y - P.viewCy) * P.viewZoom + P.viewCy);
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
@fragment
fn fs(in: FSQOut) -> FOut {
  let t  = textureSampleLevel(tex, samp, in.uv, 0.0);
  let Dt = t.r;
  let e  = P.texel * 2.0;
  let dx = textureSampleLevel(tex, samp, in.uv + vec2f(e.x, 0.0), 0.0).r
         - textureSampleLevel(tex, samp, in.uv - vec2f(e.x, 0.0), 0.0).r;
  let dy = textureSampleLevel(tex, samp, in.uv + vec2f(0.0, e.y), 0.0).r
         - textureSampleLevel(tex, samp, in.uv - vec2f(0.0, e.y), 0.0).r;
  let n  = normalize(vec3f(-dx, -dy, 0.35));
  let Hv = normalize(normalize(vec3f(-0.35, -0.60, 0.72)) + vec3f(0.0, 0.0, 1.0));
  let sp = pow(max(dot(n, Hv), 0.0), 120.0) * 2.4;
  let fres = pow(1.0 - max(n.z, 0.0), 3.0);
  let band = smoothstep(P.iso - 0.30, P.iso + 0.30, Dt);
  var o : FOut;
  o.col = vec4f(vec3f(sp + fres * 0.8) * band, band);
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
  pad2      : f32,
};
@group(0) @binding(0) var   fsamp  : sampler;
@group(0) @binding(1) var   ftex   : texture_2d<f32>;
@group(0) @binding(2) var<uniform> P : Params;
@group(0) @binding(3) var   bsamp  : sampler;
@group(0) @binding(4) var   btex   : texture_2d<f32>;
@group(0) @binding(5) var<storage, read> obstacles : array<vec4f>;
@group(0) @binding(6) var<uniform> FX : Fx;
@group(0) @binding(7) var<storage, read> bodies : array<vec4f>;

fn D(uv: vec2f) -> f32 {
  return textureSampleLevel(ftex, fsamp, uv, 0.0).r;
}
fn sceneBG(p: vec2f) -> vec3f {
  var col = BG(p);
  if (FX.tapOn > 0.5) {
    let ph = P.cssSize.y;
    let tx = FX.tapX;
    var sdT = sdBox(p - vec2f(tx, ph * 0.032), vec2f(0.0), vec2f(11.0, ph * 0.032));
    sdT = min(sdT, sdBox(p - vec2f(tx, ph * 0.076), vec2f(0.0), vec2f(20.0, 13.0)));
    sdT = min(sdT, sdBox(p - vec2f(tx - 20.0, ph * 0.076), vec2f(0.0), vec2f(7.0, 4.5)));
    if (sdT < 2.0) {
      var metal = vec3f(0.40, 0.44, 0.50);
      metal *= 0.85 + 0.15 * hash21(vec2f(floor(p.y * 0.8), floor(p.x * 0.8)));
      metal += vec3f(0.16) * exp(-abs(p.x - (tx + 5.0)) * 0.25);
      col = mix(col, metal, 1.0 - smoothstep(-1.5, 1.5, sdT));
    }
  }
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
  return col;
}
fn BG(p: vec2f) -> vec3f {
  let a = vec3f(0.055, 0.26, 0.34);
  let b = vec3f(0.09, 0.36, 0.45);
  let g = p - floor(p / 80.0) * 80.0;
  let line = min(min(g.x, g.y), min(80.0 - g.x, 80.0 - g.y));
  let grout = smoothstep(0.0, 2.2, line);
  let chkI = i32(floor(p.x / 80.0) + floor(p.y / 80.0));
  let c = mix(a, b, select(0.0, 1.0, (chkI & 1) == 0)) * mix(0.45, 1.0, grout);
  return c * (1.0 - 0.18 * length(p / vec2f(1600.0, 900.0)));
}
fn SKY(d: vec2f) -> vec3f {
  let t = smoothstep(-0.15, 0.75, d.y);
  var c = mix(vec3f(0.82, 0.90, 1.00), vec3f(0.16, 0.38, 0.72), t);
  let s = max(dot(normalize(vec3f(d, 0.55)), normalize(vec3f(-0.35, -0.60, 0.72))), 0.0);
  c += vec3f(1.0, 0.95, 0.85) * pow(s, 200.0) * 4.0;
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
  return vec2f((r.x - P.viewCx) / zs + P.viewCx,
               (r.y - P.viewCy) / zs + P.viewCy);
}
fn drawBodies(finIn: vec3f, p: vec2f) -> vec3f {
  var fin = finIn;
  let nb = u32(max(P.bodyN, 0.0));
  for (var k = 0u; k < nb; k++){
    let bd = bodies[k * 2u];
    let bm = bodies[k * 2u + 1u];
    let br = max(bd.z, 6.0);
    var q = vec2f(p.x - bd.x, p.y - bd.y);
    let ca = cos(bm.z);
    let sa = sin(bm.z);
    q = vec2f(ca * q.x + sa * q.y, -sa * q.x + ca * q.y);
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
    od.col = vec4f(mix(base * 0.22, c3, mask), 1.0);
    return od;
  }
  if (surface <= 0.002 && Dt < P.iso - 0.25) {
    var o0 : FOut;
    o0.col = vec4f(pow(ACES(drawBodies(base, p)), vec3f(1.0 / 2.2)), 1.0);
    return o0;
  }

  let e  = P.texel * 2.2;
  let dx = D(in.uv + vec2f(e.x, 0.0)) - D(in.uv - vec2f(e.x, 0.0));
  let dy = D(in.uv + vec2f(0.0, e.y)) - D(in.uv - vec2f(0.0, e.y));
  let n  = normalize(vec3f(-dx, -dy, 0.35));

  let V  = vec3f(0.0, 0.0, 1.0);
  let L  = normalize(vec3f(-0.35, -0.60, 0.72));
  let Hv = normalize(L + V);

  let refr = n.xy * FX.refr * surface;
  let disp = vec3f(0.88, 1.00, 1.12);
  var underC : vec3f;
  underC.r = sceneBG(toSim(pScr + refr * disp.r)).r;
  underC.g = sceneBG(toSim(pScr + refr * disp.g)).g;
  underC.b = sceneBG(toSim(pScr + refr * disp.b)).b;

  let depthT = max(Dt - P.iso, 0.0);
  let pathL  = depthT / clamp(n.z, 0.35, 1.0);
  let trans = exp(-vec3f(0.90, 0.32, 0.18) * pathL);
  let scatter = vec3f(0.04, 0.26, 0.38) * FX.scatter;
  var col = underC * trans + scatter * (1.0 - trans);

  let e2 = P.texel * 3.0;
  let lap = D(in.uv - vec2f(e2.x, 0.0)) + D(in.uv + vec2f(e2.x, 0.0))
          + D(in.uv - vec2f(0.0, e2.y)) + D(in.uv + vec2f(0.0, e2.y))
          - 4.0 * Dt;
  let caust = clamp(1.0 - lap * FX.refr * 0.05, 0.0, 3.0);
  col += vec3f(0.10, 0.18, 0.20) * (caust * caust) * FX.caustics * min(depthT, 1.4);

  let F = 0.02 + 0.98 * pow(1.0 - max(n.z, 0.0), 5.0);
  col += F * SKY(normalize(reflect(-V, n).xy + vec2f(1e-5))) * surface;

  col += vec3f(1.0, 0.98, 0.92) * pow(max(dot(n, Hv), 0.0), 240.0) * 3.0 * surface;

  let bloom = textureSampleLevel(btex, bsamp, in.uv, 0.0);
  col += bloom.rgb * FX.bloom;

  let foam  = smoothstep(FX.foamT, FX.foamT * 3.0, spd) * surface
            * mix(1.0, exp(-depthT * 1.5), FX.foamDepth);
  let fnz   = vnoise(p * 0.35 + P.time * 0.5) * 0.6
            + vnoise(p * 0.95 - P.time * 0.8) * 0.4;
  col = mix(col, vec3f(0.93, 0.97, 1.00) * 1.1,
            foam * smoothstep(0.32, 0.85, fnz) * FX.foamGain);

  let glitT = hash21(floor(p * 0.9) + vec2f(floor(P.time * 9.0), 7.0));
  let glit  = pow(max(dot(n, Hv), 0.0), 60.0)
            * step(0.86 - 0.10 * clamp(spd / 300.0, 0.0, 1.0), glitT);
  col += vec3f(1.0, 0.97, 0.88) * glit * 1.6 * surface;

  let edge = smoothstep(P.iso - 0.25, P.iso, Dt);
  var fin  = drawBodies(mix(base, col, edge), p);
  fin = pow(ACES(fin), vec3f(1.0 / 2.2));

  var o : FOut;
  o.col = vec4f(fin, 1.0);
  return o;
}`;
(window as unknown as { __wgslVer?: string }).__wgslVer='shade-v7-bodies-air';
