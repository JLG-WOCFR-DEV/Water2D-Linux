// G7 finishing, after the scene is rendered in linear HDR (rgba16float): a light bloom of the brightest highlights (sun
// glints on the water and the glass), tone mapping, display encoding and dithering. Presentation only.
// Bloom: 13-tap downsample and 9-tap tent upsample of Jimenez, "Next generation post processing in Call of Duty:
// Advanced Warfare", SIGGRAPH 2014. Tone mapping: AgX (Troy Sobotka), polynomial fit and matrices of B. Wrensch,
// "Minimal AgX implementation", iolite-engine.com, 2023.

struct Post {
  texel: vec4f,   // 1 / source width, 1 / source height, bloom threshold, soft knee
  look: vec4f,    // bloom intensity, exposure, frame index (dither), operator (0 AgX, 1 ACES fit)
  hdr: vec4f,     // display headroom (1 = SDR, > 1 = extended EDR), knee, white, unused
}
@group(0) @binding(0) var<uniform> U: Post;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var bloom: texture_2d<f32>;

struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> VsOut {
  let points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let p = points[v];
  return VsOut(vec4f(p, 0.0, 1.0), vec2f(0.5 * p.x + 0.5, 0.5 - 0.5 * p.y));
}

fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(source, linearClamp, uv, 0.0).rgb; }
fn downsample13(uv: vec2f) -> vec3f {
  let t = U.texel.xy;
  let a = tap(uv + t * vec2f(-2.0, -2.0)); let b = tap(uv + t * vec2f(0.0, -2.0)); let c = tap(uv + t * vec2f(2.0, -2.0));
  let d = tap(uv + t * vec2f(-2.0, 0.0));  let e = tap(uv);                          let f = tap(uv + t * vec2f(2.0, 0.0));
  let g = tap(uv + t * vec2f(-2.0, 2.0));  let h = tap(uv + t * vec2f(0.0, 2.0));  let i = tap(uv + t * vec2f(2.0, 2.0));
  let j = tap(uv + t * vec2f(-1.0, -1.0)); let k = tap(uv + t * vec2f(1.0, -1.0));
  let l = tap(uv + t * vec2f(-1.0, 1.0));  let m = tap(uv + t * vec2f(1.0, 1.0));
  return e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
}

// First level: keep only what exceeds the threshold, with a soft knee; clamp single-pixel fireflies.
@fragment
fn prefilterFs(in: VsOut) -> @location(0) vec4f {
  let colour = min(downsample13(in.uv), vec3f(64.0));
  let brightness = max(colour.r, max(colour.g, colour.b));
  let knee = U.texel.w;
  var soft = clamp(brightness - U.texel.z + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  let contribution = max(soft, brightness - U.texel.z) / max(brightness, 1e-4);
  return vec4f(colour * contribution, 1.0);
}
@fragment
fn downsampleFs(in: VsOut) -> @location(0) vec4f { return vec4f(downsample13(in.uv), 1.0); }
// Added onto the next larger level by the pipeline's additive blend.
@fragment
fn upsampleFs(in: VsOut) -> @location(0) vec4f {
  let t = U.texel.xy;
  var sum = tap(in.uv) * 4.0;
  sum += (tap(in.uv + vec2f(-t.x, 0.0)) + tap(in.uv + vec2f(t.x, 0.0)) + tap(in.uv + vec2f(0.0, -t.y)) + tap(in.uv + vec2f(0.0, t.y))) * 2.0;
  sum += tap(in.uv + vec2f(-t.x, -t.y)) + tap(in.uv + vec2f(t.x, -t.y)) + tap(in.uv + vec2f(-t.x, t.y)) + tap(in.uv + vec2f(t.x, t.y));
  return vec4f(sum / 16.0, 1.0);
}

const AGX_POWER = 1.25;
const AGX_SATURATION = 1.25;
fn agxContrast(x: vec3f) -> vec3f {
  let x2 = x * x;
  let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
// Scene-linear Rec.709 in, display-encoded (sRGB, 2.2) out.
fn agx(colour: vec3f) -> vec3f {
  let inset = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                      0.0784335999999992, 0.878468636469772, 0.0784336,
                      0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let outset = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                       -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                       -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  let minEv = -12.47393;
  let maxEv = 4.026069;
  var v = clamp(log2(max(inset * colour, vec3f(1e-10))), vec3f(minEv), vec3f(maxEv));
  v = agxContrast((v - minEv) / (maxEv - minEv));
  // Look (ASC CDL, same reference): a moderate "punchy" — more contrast and saturation than the flat base AgX.
  let luma = dot(v, vec3f(0.2126, 0.7152, 0.0722));
  v = pow(max(v, vec3f(0.0)), vec3f(AGX_POWER));
  v = luma + AGX_SATURATION * (v - luma);
  return clamp(outset * v, vec3f(0.0), vec3f(1.0));
}
// The previous operator (Narkowicz's ACES fit), kept for comparison.
fn acesFit(colour: vec3f) -> vec3f {
  let x = colour * 0.9;
  return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}
// Triangular dither of one 8-bit step: removes banding in the slow gradients of water and wall.
fn dither(pixel: vec2f, frame: f32) -> f32 {
  let seed = dot(pixel + frame * vec2f(17.0, 59.0), vec2f(12.9898, 78.233));
  let a = fract(sin(seed) * 43758.5453);
  let b = fract(sin(seed * 1.618) * 24634.6345);
  return (a + b - 1.0) / 255.0;
}
// Unclamped IEC 61966-2-2 sRGB EOTF/OETF so extended rgba16float outputs stay exact on [0, 1] and extend > 1.
fn srgbToLinear(c: vec3f) -> vec3f {
  let a = max(c, vec3f(0.0));
  return select(pow((a + 0.055) / 1.055, vec3f(2.4)), a / 12.92, a <= vec3f(0.04045));
}
fn linearToSrgb(l: vec3f) -> vec3f {
  let a = max(l, vec3f(0.0));
  return select(1.055 * pow(a, vec3f(1.0 / 2.4)) - 0.055, a * 12.92, a <= vec3f(0.0031308));
}
fn hdrExtend(sceneLinear: vec3f, sdrMapped: vec3f, headroom: f32, knee: f32, white: f32, useAces: bool) -> vec3f {
  let luma = dot(max(sceneLinear, vec3f(0.0)), vec3f(0.2126, 0.7152, 0.0722));
  if (headroom <= 1.0 || luma <= knee) {
    return sdrMapped;
  }
  let safeKnee = max(knee, 1e-4);
  let safeWhite = max(white, safeKnee * 1.01);
  let u = clamp(log2(luma / safeKnee) / log2(safeWhite / safeKnee), 0.0, 1.0);
  let whiteSdr = select(agx(vec3f(safeWhite)), acesFit(vec3f(safeWhite)), useAces);
  let whiteLinear = max(srgbToLinear(whiteSdr).y, 0.5);
  let gain = 1.0 + (headroom / whiteLinear - 1.0) * smoothstep(0.0, 1.0, u);
  return linearToSrgb(min(srgbToLinear(sdrMapped) * gain, vec3f(headroom)));
}
@fragment
fn finishFs(in: VsOut) -> @location(0) vec4f {
  let hdr = textureLoad(source, vec2i(in.position.xy), 0).rgb;
  let glow = textureSampleLevel(bloom, linearClamp, in.uv, 0.0).rgb;
  let colour = (hdr + glow * U.look.x) * U.look.y;
  let useAces = U.look.w > 0.5;
  let mapped = select(agx(colour), acesFit(colour), useAces);
  let headroom = U.hdr.x;
  if (headroom <= 1.0) {
    return vec4f(clamp(mapped + dither(in.position.xy, U.look.z), vec3f(0.0), vec3f(1.0)), 1.0);
  }
  let extended = hdrExtend(colour, mapped, headroom, U.hdr.y, U.hdr.z, useAces);
  return vec4f(max(extended, vec3f(0.0)), 1.0);
}
