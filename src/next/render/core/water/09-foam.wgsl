// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
//
// Opt-in ?foam=bubbles mode (F.nozzleFlange.z > 1.5): GPU-baked polydisperse bubble raft + domes and per-bubble optics,
// adapted from Swash by Zicore (src/render/foam/foam.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-wgsl.js), MIT.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
@group(0) @binding(81) var foamBubbles: texture_2d_array<f32>; // opt-in ?foam=bubbles atlas (layer 0 raft, layer 1 domes)
const FOAM_NONE = 60000.0; // m, beyond any scene (and within half floats)
const FOAM_OPACITY = 1.6; // per unit of summed coverage (visual choice: one fresh patch alone covers about three quarters)

fn foamGlare(r2: f32) -> f32 {
  return 0.55 * exp(-r2 / 0.605) / 1.9007 + 0.45 * exp(-r2 / 3.92) / 12.315;
}
fn foamFilmFresnel(c: f32) -> f32 {
  let f = 0.02 + 0.98 * pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
  return 2.0 * f / (1.0 + f);
}
fn foamSpot(nf: vec3f, h: vec3f, normal: vec3f, gloss: f32, mu: f32) -> f32 {
  let off = gloss * (nf - normal * dot(nf, normal) - (h - normal * dot(h, normal)));
  return 0.25 * min(gloss * gloss, 400.0) * foamGlare(dot(off, off)) / max(mu, 0.15);
}
fn foamIridescence(thick: f32, c: f32) -> vec3f {
  let ct = sqrt(max(1.0 - (1.0 - c * c) / 1.769, 0.05));
  let phase = 6.2832 * 2.66 * thick * ct / vec3f(0.65, 0.53, 0.45);
  let fade = exp(-0.5 * (phase * 0.08) * (phase * 0.08));
  return 1.0 - 0.75 * cos(phase) * fade;
}
// Optics of one bubble: x = sunlit film crescent, y = open dark cavity, z = lee shade.
fn foamBubbleOptics(edge: f32, side: f32, solid: f32, aa: f32) -> vec3f {
  let moon = edge * edge + 0.5 * edge * side - 0.5775;
  let k = 0.07 + min(aa, 0.4);
  let film0 = 0.03 + 0.97 * smoothstep(0.03 - k, 0.03 + k, moon);
  let shade0 = smoothstep(0.85, 0.97, edge) * (1.0 - smoothstep(-0.4, 0.3, side)) * 0.5;
  let toward = smoothstep(-0.5, 0.5, side);
  let wall = smoothstep(0.45, 0.80, edge) * (1.0 - smoothstep(0.85, 1.0, edge));
  let film1 = wall * (1.0 - toward) * 0.45;
  let shade1 = wall * toward * 0.45;
  let core = 1.0 - smoothstep(0.30, 0.95, edge);
  return vec3f(mix(film0, film1, solid), mix(1.0 - film0 - shade0, core, solid), mix(shade0, shade1, solid));
}
// Lightweight density + lighting splat for opt-in ?foam=bubbles: skips per-sprite Worley noise and texture reads;
// all bubble-raft, lace-opening and Swash optical shading runs once per pixel in foamShadeBubbles (world-anchored).
fn foamDensityPatch(in: SpriteOut, r2: f32, toEye: vec3f) -> vec4f {
  let fragRho = density(in.world);
  let glued = smoothstep(0.18, 0.44, fragRho) * (1.0 - smoothstep(0.92, 1.12, fragRho));
  if (glued <= 0.002 || !freeSurfaceAir(in.world, in.normal)) { return vec4f(0.0); }
  let localM = vec2f(in.uv.x * max(in.stretch, 1.0), in.uv.y) * in.style.w;
  let cells = localM / 0.00135 + in.foam.x;
  let n1 = valueNoise(vec3f(cells * 0.34, in.foam.x));
  let n2 = valueNoise(vec3f(cells * 0.88, in.foam.x + 3.0));
  let ragged = r2 + 0.82 * (n1 - 0.5) + 0.38 * (n2 - 0.5);
  let envelope = 1.0 - smoothstep(0.16, 0.86, ragged);
  if (envelope <= 0.002) { return vec4f(0.0); }
  if (dot(in.normal, toEye) < 0.0) {
    let through = dot(diffuseLight(upAxis(in.world)), vec3f(0.2126, 0.7152, 0.0722));
    let glow = 0.42 * in.style.y * envelope * glued * smoothstep(0.05, 0.3, -dot(in.normal, toEye));
    return vec4f(vec3f(1.05 * through) * glow, glow);
  }
  let cover = 0.85 * in.style.y * envelope * glued;
  var light = diffuseLight(in.normal);
  let nAmt = nightAmount();
  if (nAmt > 0.01) {
    let luma = dot(light, vec3f(0.2126, 0.7152, 0.0722));
    light = mix(light, vec3f(luma) * vec3f(0.88, 0.95, 1.12), 0.65 * nAmt);
  }
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    light += F.sunLight.rgb * (0.9 * max(dot(in.normal, l), 0.0));
  }
  if (waterLightCount() > 0u) { light += waterLightsSimple(in.world, in.normal) * 0.6; }
  if (glowing()) { light += glowSource(in.world) * F.glowRange.w; }
  return vec4f(0.95 * light * cover, cover);
}
struct FoamOut { @location(0) layer: vec4f, @location(1) nearest: f32 }
@fragment
fn foamSplatFs(in: SpriteOut) -> FoamOut {
  if (in.style.x != 1.0) { discard; }
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || spriteHidden(in)) { discard; }
  let toEye = normalize(F.eye.xyz - in.world);
  let bubbles = F.nozzleFlange.z > 1.5;
  var layer: vec4f;
  if (bubbles) {
    layer = foamDensityPatch(in, r2, toEye);
  } else {
    layer = foamPatch(in, r2, toEye);
  }
  if (layer.a < 0.004) { discard; }
  let recordNearest = bubbles || layer.a > 0.05;
  return FoamOut(layer, select(FOAM_NONE, distance(F.eye.xyz, in.world), recordNearest)); // the nearest wins (min blend)
}
// Opacity of the foam layer at a pixel for a thing `seen` metres from the eye: the foam hides it only from behind.
fn foamCover(pixel: vec2i, seen: f32) -> f32 {
  if (seen <= textureLoad(foamNearest, pixel, 0).x) { return 0.0; }
  return 1.0 - exp(-FOAM_OPACITY * textureLoad(foamLayer, pixel, 0).a);
}
struct FoamPhaseSample {
  mask: f32,
  capH: f32,
  m: vec2f,
  alive: f32,
  rank: f32,
}
fn sampleBubbleLayer(
  uv: vec2f,
  layerIndex: i32,
  lod: f32,
  threshold: f32,
  edgeMin: f32,
  edgeMax: f32,
  solidMix: f32,
) -> FoamPhaseSample {
  let s = textureSampleLevel(foamBubbles, tableSampler, uv, layerIndex, lod);
  let alive = smoothstep(-0.04, 0.04, threshold - s.w);
  let mask = alive * mix(smoothstep(edgeMin, edgeMax, s.x), 1.0, solidMix);
  let m = clamp(s.yz * 2.0 - 1.0, vec2f(-1.0), vec2f(1.0));
  return FoamPhaseSample(mask, s.x, m, alive, s.w);
}
fn foamShadeBubbles(pixelPos: vec2f, summed: vec4f) -> vec4f {
  let pixel = vec2i(pixelPos);
  let baseLight = summed.rgb / summed.a;
  let D = summed.a;
  let seen = textureLoad(foamNearest, pixel, 0).x;
  if (seen >= FOAM_NONE * 0.5) {
    let fallbackTint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, D));
    return vec4f(baseLight * fallbackTint, 1.0 - exp(-FOAM_OPACITY * D));
  }
  let rayDir = cameraDirection(pixelPos);
  let worldP = F.eye.xyz + rayDir * seen;
  let toEye = -rayDir;
  let N = waterNormal(worldP);
  if (dot(N, toEye) < 0.0) {
    return vec4f(baseLight, 1.0 - exp(-FOAM_OPACITY * D));
  }
  let pxMetres = max(seen * 2.0 * F.invProj[1][1] * F.viewport.w, 1e-5);
  let raftTile = 0.20;
  let domeTile = 0.26;
  let lodRaft = clamp(log2(max(pxMetres * 512.0 / raftTile, 1.0)), 0.0, 9.0);
  let lodDome = clamp(log2(max(pxMetres * 512.0 / domeTile, 1.0)), 0.0, 9.0);

  // Seamless surface-aligned world coordinates with 2-phase advection.
  let uvBase = worldP.xz + vec2f(worldP.y, -worldP.y) * (1.0 - abs(N.y)) * 0.6;
  let vel = fluidVelocity(worldP).xz;
  let period = 2.0;
  let pA = fract(F.viewFlags.w / period);
  let pB = fract(F.viewFlags.w / period + 0.5);
  let wB = abs(2.0 * pA - 1.0);
  let posA = uvBase - vel * (pA * period * 0.4);
  let posB = uvBase - vel * (pB * period * 0.4);

  let T = clamp(1.0 - exp(-1.15 * D), 0.0, 1.0);
  let solid = smoothstep(0.55, 0.90, T);
  let raftThresh = T * 1.14 - 0.06;
  let domeThresh = mix(0.20, 0.72, T) * 1.12 - 0.05;

  let raftA = sampleBubbleLayer(posA / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.5 * solid);
  let raftB = sampleBubbleLayer((posB + vec2f(0.13, 0.37)) / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.5 * solid);
  let domeA = sampleBubbleLayer((posA + vec2f(0.31, 0.57)) / domeTile, 1, lodDome, domeThresh, 0.01, 0.09, 0.0);
  let domeB = sampleBubbleLayer((posB + vec2f(0.73, 0.19)) / domeTile, 1, lodDome, domeThresh, 0.01, 0.09, 0.0);

  let raftMask = mix(raftA.mask, raftB.mask, wB);
  let domeMask = mix(domeA.mask, domeB.mask, wB);
  let raftAlive = mix(raftA.alive, raftB.alive, wB);
  let domeAlive = mix(domeA.alive, domeB.alive, wB);
  let raftM = mix(raftA.m, raftB.m, wB);
  let domeM = mix(domeA.m, domeB.m, wB);
  let raftH = mix(raftA.capH, raftB.capH, wB);
  let domeH = mix(domeA.capH, domeB.capH, wB);
  let domeRank = mix(domeA.rank, domeB.rank, wB);

  let m = mix(raftM, domeM, domeMask);
  let capH = mix(raftH, domeH, domeMask);
  let edge = clamp(length(m), 0.0, 1.0);
  let refAxis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(N.x) > 0.9);
  let tAxis = normalize(cross(N, refAxis));
  let bAxis = cross(N, tAxis);
  let radDir = tAxis * m.x + bAxis * m.y;
  let radLen = length(radDir);
  let nf = normalize(N + radDir * 0.78 * smoothstep(0.0, 0.15, capH));

  let sunOn = F.sunLight.w > 0.5;
  let l = select(normalize(F.sun.xyz), lightDirection(), sunOn);
  let side = select(0.0, dot(radDir / max(radLen, 1e-5), l), radLen > 1e-4);
  let bubbleRadius = mix(0.0012, 0.0032, domeMask);
  let parts = foamBubbleOptics(edge, side, solid, pxMetres / max(bubbleRadius, 1e-4));

  // Transparency of popped holes & thin open bubble windows (keeps sunlit foam bright, lets blue water show through).
  let openWindow = parts.y * (1.0 - solid);
  let bubbleCover = max(raftAlive * mix(smoothstep(0.0, 0.08, raftH), 1.0, 0.5 * solid), domeAlive * smoothstep(0.01, 0.09, domeH));
  let laceCoverBase = max(bubbleCover, max(raftMask, domeMask)) * (1.0 - 0.78 * openWindow);
  let laceCover = mix(laceCoverBase, 1.0, 0.65 * solid);
  let alpha = clamp(1.0 - exp(-FOAM_OPACITY * D * (0.15 + 1.25 * laceCover)), 0.0, 1.0) * smoothstep(0.02, 0.14, laceCover);

  // Crisp bright sunlit foam luminance.
  let pitDark = 1.0 - 0.28 * parts.y * solid;
  let leeDark = 1.0 - 0.18 * parts.z;
  let crescentLift = 1.0 + 0.22 * parts.x;
  let tint = mix(vec3f(0.88, 0.96, 0.99), vec3f(1.0), smoothstep(0.18, 0.78, T));
  let col = baseLight * tint * crescentLift * pitDark * leeDark;

  // Pinpoint sun glints on every scene (panorama fallback when F.sunLight.w == 0).
  let sunCol = select(baseLight * 1.4, F.sunLight.rgb, sunOn);
  let h = normalize(l + toEye);
  let mu = max(dot(N, toEye), 0.15);
  let rf = foamFilmFresnel(dot(l, h));
  let gloss = bubbleRadius / pxMetres;
  let irid = mix(vec3f(1.0), foamIridescence(mix(0.45, 1.25, domeRank), max(dot(nf, toEye), 0.05)), 0.35 * domeMask);
  let glint = sunCol * min(rf * foamSpot(nf, h, N, gloss, mu) * irid, vec3f(2.8)) * (0.28 + 0.72 * domeMask) * bubbleCover;

  return vec4f(col + glint, alpha);
}
@fragment
fn foamShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let summed = textureLoad(foamLayer, vec2i(fragment.xy), 0);
  if (summed.a < 1e-3) { discard; }
  if (F.nozzleFlange.z > 1.5) {
    return foamShadeBubbles(fragment.xy, summed);
  }
  // Thin foam lets a subtle aqua tint from the water beneath bleed through; piled-up foam turns crisp creamy white.
  let tint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, summed.a));
  return vec4f((summed.rgb / summed.a) * tint, 1.0 - exp(-FOAM_OPACITY * summed.a));
}

