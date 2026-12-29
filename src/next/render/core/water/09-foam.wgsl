// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
//
// Opt-in ?foam=bubbles mode (F.nozzleFlange.z > 1.5): GPU-baked polydisperse bubble raft, exact SDF hero domes,
// advection-converged macro lace with mound relief shading, and per-bubble optics,
// adapted from Swash by Zicore (src/render/foam/foam.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-wgsl.js), MIT.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
@group(0) @binding(81) var foamBubbles: texture_2d_array<f32>; // opt-in ?foam=bubbles atlas (0 raft, 1 SDF domes, 2 lace + gradient)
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
// all bubble-raft, SDF dome, macro lace carving, mound relief and Swash optical shading run once per pixel in foamShadeBubbles.
fn foamDensityPatch(in: SpriteOut, r2: f32, toEye: vec3f) -> vec4f {
  let fragRho = density(in.world);
  let glued = smoothstep(0.18, 0.44, fragRho) * (1.0 - smoothstep(0.92, 1.12, fragRho));
  if (glued <= 0.002 || !freeSurfaceAir(in.world, in.normal)) { return vec4f(0.0); }
  let localM = vec2f(in.uv.x * max(in.stretch, 1.0), in.uv.y) * in.style.w;
  let cells = localM / 0.00135 + in.foam.x;
  let n1 = valueNoise(vec3f(cells * 0.34, in.foam.x));
  let n2 = valueNoise(vec3f(cells * 0.88, in.foam.x + 3.0));
  let ragged = r2 + 0.50 * (n1 - 0.5) + 0.22 * (n2 - 0.5);
  let envelope = 1.0 - smoothstep(0.08, 0.94, ragged);
  if (envelope <= 0.002) { return vec4f(0.0); }
  if (dot(in.normal, toEye) < 0.0) {
    let through = dot(diffuseLight(upAxis(in.world)), vec3f(0.2126, 0.7152, 0.0722));
    let glow = 0.36 * in.style.y * envelope * glued * smoothstep(0.05, 0.3, -dot(in.normal, toEye));
    return vec4f(vec3f(1.05 * through) * glow, glow);
  }
  let cover = 0.62 * in.style.y * envelope * glued;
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
struct FoamDomeSample {
  inside: f32,
  m: vec2f,
  radiusM: f32,
  seed: f32,
}
fn sampleDomeLayer(uv: vec2f, chance: f32, phaseW: f32, pxMm: f32, hazy: f32) -> FoamDomeSample {
  let s = textureSampleLevel(foamBubbles, tableSampler, uv, 1, 0.0);
  let phaseGate = smoothstep(0.0, 0.08, phaseW);
  let alive = phaseGate * smoothstep(-0.03, 0.03, chance * phaseW - s.w);
  let aaMm = max(pxMm * 0.85, 0.12);
  let inside = alive * smoothstep(-aaMm, aaMm, s.z) * (1.0 - hazy);
  let rMm = max(length(s.xy) + s.z, 0.5);
  let m = clamp(s.xy / rMm, vec2f(-1.0), vec2f(1.0));
  return FoamDomeSample(inside, m, rMm * 0.001, s.w);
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
  let laceTile = 0.16;
  let crumbTile = 0.055;
  let raftTile = 0.14;
  let domeTile = 0.22;
  let lodLace = clamp(log2(max(pxMetres * 512.0 / laceTile, 1.0)), 0.0, 9.0);
  let lodCrumb = clamp(log2(max(pxMetres * 512.0 / crumbTile, 1.0)), 0.0, 9.0);
  let lodRaft = clamp(log2(max(pxMetres * 512.0 / raftTile, 1.0)), 0.0, 9.0);

  // Seamless surface-aligned world coordinates with centered 2-phase advection.
  let uvBase = worldP.xz + vec2f(worldP.y, -worldP.y) * (1.0 - abs(N.y)) * 0.6;
  let vel = fluidVelocity(worldP).xz;
  let period = 2.2;
  let pA = fract(F.viewFlags.w / period);
  let pB = fract(F.viewFlags.w / period + 0.5);
  let wB = abs(2.0 * pA - 1.0);
  let wA = 1.0 - wB;
  let posA = uvBase - vel * ((pA - 0.5) * period * 0.45);
  let posB = uvBase - vel * ((pB - 0.5) * period * 0.45);
  let gNorm = 1.0 / sqrt(wA * wA + wB * wB);
  let kA = wA * gNorm;
  let kB = wB * gNorm;

  // Macro lace (layer 2): organic swirled filaments, stretched webs and open water holes + mound gradient.
  let laceA = textureSampleLevel(foamBubbles, tableSampler, posA / laceTile, 2, lodLace);
  let laceB = textureSampleLevel(foamBubbles, tableSampler, (posB + vec2f(0.41, 0.23)) / laceTile, 2, lodLace);
  let crumbA = textureSampleLevel(foamBubbles, tableSampler, (posA + vec2f(0.71, 0.29)) / crumbTile, 2, lodCrumb);
  let crumbB = textureSampleLevel(foamBubbles, tableSampler, (posB + vec2f(0.17, 0.61)) / crumbTile, 2, lodCrumb);
  let gCoarse = kA * laceA.x + kB * laceB.x;
  let gCrumb = kA * crumbA.x + kB * crumbB.x;
  let G = 0.94 * gCoarse + 0.34 * gCrumb;
  let laceGrad = (kA * laceA.yz + kB * laceB.yz) * 0.94 + (kA * crumbA.yz + kB * crumbB.yz) * 0.18;

  // Swash lace-carved thickness: opens clean holes across mid/aging sheets while thick crests stay solid.
  let baseT = 1.0 - exp(-1.05 * D);
  let spread = mix(0.56, 0.30, smoothstep(0.55, 0.98, baseT));
  let tRaw = baseT - spread * G;
  if (tRaw <= 0.004) { return vec4f(0.0); }
  let holeFade = smoothstep(0.004, 0.075, tRaw);
  let T = clamp(tRaw, 0.0, 1.0);
  let solid = smoothstep(0.60, 0.94, T);

  // Layer 0 (raft): dense small bubbles packing thick filaments and fraying along hole rims.
  let raftThresh = clamp(T * 1.18 - 0.04, 0.0, 1.0);
  let raftA = sampleBubbleLayer(posA / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.55 * solid);
  let raftB = sampleBubbleLayer((posB + vec2f(0.13, 0.37)) / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.55 * solid);
  let raftMask = mix(raftA.mask, raftB.mask, wB);
  let raftAlive = mix(raftA.alive, raftB.alive, wB);
  let raftM = mix(raftA.m, raftB.m, wB);
  let raftH = mix(raftA.capH, raftB.capH, wB);

  // Layer 1 (SDF domes): larger glassy hero bubbles perched along lace shoulders.
  let exposed = smoothstep(-1.1, 0.85, gCoarse);
  let domeChance = mix(0.18, 0.68, exposed) * smoothstep(0.05, 0.30, T) * (1.0 - 0.45 * solid);
  let pxMm = pxMetres * 1000.0;
  let hazy = smoothstep(2.2, 6.5, pxMm);
  let domeA = sampleDomeLayer((posA + vec2f(0.31, 0.57)) / domeTile, domeChance, wA, pxMm, hazy);
  let domeB = sampleDomeLayer((posB + vec2f(0.73, 0.19)) / domeTile, domeChance, wB, pxMm, hazy);
  let pickB = domeB.inside > domeA.inside;
  let domeInside = select(domeA.inside, domeB.inside, pickB);
  let domeM = select(domeA.m, domeB.m, pickB);
  let domeRadiusM = select(domeA.radiusM, domeB.radiusM, pickB);
  let domeSeed = select(domeA.seed, domeB.seed, pickB);

  let refAxis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(N.x) > 0.9);
  let tAxis = normalize(cross(N, refAxis));
  let bAxis = cross(N, tAxis);
  let raftRadDir = tAxis * raftM.x + bAxis * raftM.y;
  let domeRadDir = tAxis * domeM.x + bAxis * domeM.y;
  let r2Dome = min(dot(domeM, domeM), 0.96);
  let domeN = normalize(N * sqrt(1.0 - r2Dome) + domeRadDir * 0.92);
  let facing = clamp(dot(domeN, toEye), 0.0, 1.0);
  let domeEdge = clamp(sqrt(max(1.0 - facing * facing, 0.0)) / 0.95, 0.0, 1.0);

  let radDir = mix(raftRadDir, domeRadDir, domeInside);
  let radLen = length(radDir);
  let nf = normalize(mix(N + raftRadDir * 0.78 * smoothstep(0.0, 0.15, raftH), domeN, domeInside));
  let edge = mix(clamp(length(raftM), 0.0, 1.0), domeEdge, domeInside);

  let sunOn = F.sunLight.w > 0.5;
  let l = select(normalize(F.sun.xyz), lightDirection(), sunOn);
  let side = select(0.0, dot(radDir / max(radLen, 1e-5), l), radLen > 1e-4);
  let bubbleRadius = mix(0.0012, max(domeRadiusM, 0.0022), domeInside);
  let parts = foamBubbleOptics(edge, side, solid, pxMetres / max(bubbleRadius, 1e-4));

  // Transparency of carved holes & thin open bubble windows (lets blue water show cleanly through).
  let openWindow = parts.y * (1.0 - solid);
  let raftCover = raftAlive * mix(smoothstep(0.0, 0.08, raftH), 1.0, 0.55 * solid);
  let bubbleCover = max(raftCover, domeInside);
  let laceCoverBase = max(bubbleCover, raftMask) * (1.0 - 0.88 * openWindow);
  let laceCover = mix(laceCoverBase, 1.0, 0.62 * solid);
  let domeHollow = 1.0 - 0.42 * domeInside * (1.0 - smoothstep(0.52, 0.88, domeEdge)) * (1.0 - parts.x);
  let alpha = clamp(1.0 - exp(-FOAM_OPACITY * D * (0.18 + 1.35 * laceCover)), 0.0, 1.0)
    * smoothstep(0.02, 0.14, laceCover) * holeFade * domeHollow;

  // 3D mound relief shading from macro lace gradient + crevice AO + crisp bubble cavity/crescent contrast.
  let nMacro = normalize(N + (tAxis * laceGrad.x + bAxis * laceGrad.y) * (0.34 * smoothstep(0.08, 0.65, T) * (1.0 - 0.35 * domeInside)));
  let nlWater = max(dot(N, l), 0.0);
  let nlMacroRaw = dot(nMacro, l);
  let nlMacro = 0.5 * (nlMacroRaw + sqrt(nlMacroRaw * nlMacroRaw + 0.025));
  let reliefShade = clamp(1.0 + 0.90 * (nlMacro - nlWater), 0.50, 1.50);
  let creviceAO = 1.0 - 0.28 * smoothstep(-0.8, 1.8, G) * smoothstep(0.25, 0.90, T);
  let pitDark = 1.0 - 0.46 * parts.y * solid;
  let leeDark = 1.0 - 0.28 * parts.z;
  let crescentLift = 1.0 + 0.36 * parts.x;
  let tint = mix(vec3f(0.88, 0.96, 0.99), vec3f(1.04), smoothstep(0.18, 0.78, T));
  let col = baseLight * tint * reliefShade * creviceAO * crescentLift * pitDark * leeDark;

  // Glassy dome sky rim sheen (concentrated near the rim so interiors read hollow), thin-film iridescence and pinpoint sun glints.
  let sunCol = select(baseLight * 1.4, F.sunLight.rgb, sunOn);
  let h = normalize(l + toEye);
  let mu = max(dot(N, toEye), 0.15);
  let rf = foamFilmFresnel(dot(l, h));
  let gloss = bubbleRadius / pxMetres;
  let viewDot = max(dot(nf, toEye), 0.05);
  let irid = mix(vec3f(1.0), foamIridescence(mix(0.45, 1.35, domeSeed), viewDot), 0.50 * domeInside);
  let rimFresnel = pow(1.0 - clamp(viewDot, 0.0, 1.0), 3.0);
  let domeSheen = baseLight * ((0.18 * foamFilmFresnel(viewDot) + 0.55 * rimFresnel) * domeInside) * irid;
  let glint = sunCol * min(rf * foamSpot(nf, h, N, gloss, mu) * irid, vec3f(4.2)) * (0.30 + 0.70 * domeInside) * bubbleCover;

  return vec4f(col + domeSheen + glint, alpha);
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
