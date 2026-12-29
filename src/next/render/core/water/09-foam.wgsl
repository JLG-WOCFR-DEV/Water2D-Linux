// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
//
// Opt-in ?foam=bubbles mode (F.nozzleFlange.z > 1.5): Eulerian-advected 2D surface foam field, 2-phase Lagrangian
// material drift with flow-strain compensation, GPU-baked polydisperse bubble raft, exact SDF hero domes,
// advection-converged macro lace with mound relief shading, and per-bubble optics,
// adapted from Swash by Zicore (src/render/foam/foam.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-wgsl.js), MIT.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
@group(0) @binding(81) var foamBubbles: texture_2d_array<f32>; // opt-in ?foam=bubbles atlas (0 raft, 1 SDF domes, 2 lace + gradient)
@group(0) @binding(82) var foamFieldIn: texture_2d<f32>; // R = density D, G = freshness 0..1, B = water height y (m) or -1, A = speed
@group(0) @binding(83) var foamFieldOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(84) var foamDriftIn: texture_2d<f32>; // RG = phase A displacement (m), BA = phase B displacement (m)
@group(0) @binding(85) var foamDriftOut: texture_storage_2d<rgba16float, write>;
const FOAM_NONE = 60000.0; // m, beyond any scene (and within half floats)
const FOAM_OPACITY = 1.6; // per unit of summed coverage (visual choice: one fresh patch alone covers about three quarters)
const FOAM_DRIFT_PERIOD = 1.8; // s, tuned for 0.6-1.0 m tanks (graceful curved ribbons without over-shearing)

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
// Shared surface foam irradiance (diffuse SH, night tint, sun directional, submersible LEDs, glowing plankton).
fn foamSurfaceLight(worldP: vec3f, normal: vec3f) -> vec3f {
  var light = diffuseLight(normal);
  let nAmt = nightAmount();
  if (nAmt > 0.01) {
    let luma = dot(light, vec3f(0.2126, 0.7152, 0.0722));
    light = mix(light, vec3f(luma) * vec3f(0.88, 0.95, 1.12), 0.65 * nAmt);
  }
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    light += F.sunLight.rgb * (0.9 * max(dot(normal, l), 0.0));
  }
  if (waterLightCount() > 0u) { light += waterLightsSimple(worldP, normal) * 0.6; }
  if (glowing()) { light += glowSource(worldP) * F.glowRange.w; }
  return 0.95 * light;
}
// Flow deformation metrics from the 2x2 Lagrangian Jacobian (Swash foam_strain / foam_inside).
struct FoamStrain {
  big: f32,
  ratio: f32,
  back: mat2x2f,
}
fn foamStrain(jac: mat2x2f) -> FoamStrain {
  let det = jac[0].x * jac[1].y - jac[1].x * jac[0].y;
  let sum = dot(jac[0], jac[0]) + dot(jac[1], jac[1]);
  let root = sqrt(max(sum * sum - 4.0 * det * det, 0.0));
  let bigRaw = sqrt(max(0.5 * (sum + root), 1e-4));
  let smallRaw = sqrt(max(0.5 * (sum - root), 0.0));
  let big = clamp(bigRaw, 0.6, 3.5);
  let ratio = clamp(bigRaw / max(smallRaw, 0.05 * bigRaw), 1.0, 4.5);
  let k = select(-1.0, 1.0, det >= 0.0) / max(abs(det), 0.05 * bigRaw * bigRaw) * bigRaw;
  let back = mat2x2f(vec2f(jac[1].y, -jac[0].y) * k, vec2f(-jac[1].x, jac[0].x) * k);
  return FoamStrain(big, ratio, back);
}
// Maps a baked bubble-disc offset back to world XZ, pulling bubbles round inside sheared foam ribbons.
fn foamInside(back: mat2x2f, m: vec2f, round: f32) -> vec3f {
  let v = back * m;
  let l2 = dot(v, v);
  let m2 = dot(m, m);
  let rho = sqrt(m2 + round * max(l2 - m2, 0.0));
  return vec3f(v * (rho / max(sqrt(l2), 1e-4)), rho);
}
// Eulerian-advected 2D surface foam density + 2-phase Lagrangian material drift (?foam=bubbles).
@compute @workgroup_size(8, 8)
fn foamFieldStep(@builtin(global_invocation_id) id: vec3u) {
  let dims = textureDimensions(foamFieldOut);
  if (any(id.xy >= dims)) { return; }
  let dt = F.diffuse.x;
  if (dt <= 0.0) { return; }
  let tankSize = max(F.tankMax.xz - F.tankMin.xz, vec2f(1e-4));
  let uv = (vec2f(id.xy) + 0.5) / vec2f(dims);
  let xz = F.tankMin.xz + uv * tankSize;
  let cellSize = tankSize / vec2f(dims);
  let h = surfaceAt(xz);
  let p = vec3f(xz.x, max(h, F.tankMin.y), xz.y);
  if (h < 0.0 || insideObstacle(p + vec3f(0.0, 0.5 * F.volumeMin.w, 0.0), 0.0) >= 0) {
    textureStore(foamFieldOut, vec2i(id.xy), vec4f(0.0, 0.0, -1.0, 0.0));
    textureStore(foamDriftOut, vec2i(id.xy), vec4f(0.0));
    return;
  }

  // RK2 semi-Lagrangian backward advection along the solver's free-surface velocity.
  let v3 = fluidVelocity(p);
  let v0 = v3.xz;
  let loXZ = F.tankMin.xz + 0.5 * cellSize;
  let hiXZ = F.tankMax.xz - 0.5 * cellSize;
  let midXZ = clamp(xz - 0.5 * dt * v0, loXZ, hiXZ);
  let hMidRaw = surfaceAt(midXZ);
  let hMid = select(h, hMidRaw, hMidRaw >= 0.0);
  let vMid = fluidVelocity(vec3f(midXZ.x, hMid, midXZ.y)).xz;
  let prevXZ = clamp(xz - dt * vMid, loXZ, hiXZ);
  let prevUv = (prevXZ - F.tankMin.xz) / tankSize;
  var prevField = textureSampleLevel(foamFieldIn, clampSampler, prevUv, 0.0);
  var prevDrift = textureSampleLevel(foamDriftIn, clampSampler, prevUv, 0.0);
  if (prevField.z < 0.0) {
    prevField = textureSampleLevel(foamFieldIn, clampSampler, uv, 0.0);
    prevDrift = textureSampleLevel(foamDriftIn, clampSampler, uv, 0.0) * 0.85;
  }
  var D = max(prevField.x, 0.0);
  let prevFresh = clamp(prevField.y, 0.0, 1.0);

  // Anisotropic streamline smoothing (along vMid only, preserving cross-stream ribbon sharpness).
  let vMidLen = length(vMid);
  if (vMidLen > 0.04) {
    let dirUv = (vMid / vMidLen) * (0.75 * cellSize / tankSize);
    let sBack = textureSampleLevel(foamFieldIn, clampSampler, clamp(prevUv - dirUv, vec2f(0.0), vec2f(1.0)), 0.0);
    let sFwd = textureSampleLevel(foamFieldIn, clampSampler, clamp(prevUv + dirUv, vec2f(0.0), vec2f(1.0)), 0.0);
    var acc = 0.0;
    var wSum = 0.0;
    if (sBack.z >= 0.0) { acc += max(sBack.x, 0.0); wSum += 1.0; }
    if (sFwd.z >= 0.0) { acc += max(sFwd.x, 0.0); wSum += 1.0; }
    if (wSum > 0.0) { D = mix(D, acc / wSum, 0.14); }
  }

  // Horizontal convergence/divergence compression of floating foam.
  let hStep = max(F.volumeMin.w, 1e-4);
  let vR = fluidVelocity(p + vec3f(hStep, 0.0, 0.0)).x;
  let vL = fluidVelocity(p - vec3f(hStep, 0.0, 0.0)).x;
  let vF = fluidVelocity(p + vec3f(0.0, 0.0, hStep)).z;
  let vB = fluidVelocity(p - vec3f(0.0, 0.0, hStep)).z;
  let divXZ = clamp((vR - vL + vF - vB) / (2.0 * hStep), -4.0, 4.0);
  D *= exp(-divXZ * dt * 0.35);

  // Sources: breaking crests, churn against rock/walls, and smoothed live foam particle cover.
  let speed = length(v3);
  let rho = clamp(density(p), 0.4, 0.8);
  let cChurn = churn(p, speed, rho);
  let cCrest = crestPotential(p, v3, rho);
  let breakSrc = (3.0 * cChurn + 3.4 * cCrest) * dt;
  let rCov = 1.15 * coverCell();
  let c0 = foamCoverAt(xz);
  let cL = foamCoverAt(xz - vec2f(rCov, 0.0));
  let cR = foamCoverAt(xz + vec2f(rCov, 0.0));
  let cU = foamCoverAt(xz - vec2f(0.0, rCov));
  let cD = foamCoverAt(xz + vec2f(0.0, rCov));
  let smoothCover = 0.40 * c0 + 0.15 * (cL + cR + cU + cD);
  let particleSrc = smoothstep(0.02, 1.2, smoothCover) * 2.8 * dt;
  let added = breakSrc + particleSrc * (1.0 - smoothstep(1.3, 2.6, D));
  D = min(D + added, 3.2);
  let fresh = clamp(mix(prevFresh * exp(-0.45 * dt), 1.0, clamp(added * 3.5, 0.0, 1.0)), 0.0, 1.0);

  // Monahan-Zietlow / Swash raft drainage: thin foam drains faster, thick rafts persist longer.
  let tau = foamDecaySeconds();
  let tauEff = tau * mix(0.55, 1.38, smoothstep(0.12, 0.95, D));
  D *= exp(-dt / tauEff);
  if (D < 0.002) { D = 0.0; }

  // 2-phase Lagrangian material displacement with gentle elastic relaxation; resets cleanly at zero sin-weight.
  let tPhase = F.viewFlags.w / FOAM_DRIFT_PERIOD;
  let prevTPhase = max(F.viewFlags.w - dt, 0.0) / FOAM_DRIFT_PERIOD;
  let resetA = floor(tPhase) > floor(prevTPhase);
  let resetB = floor(tPhase + 0.5) > floor(prevTPhase + 0.5);
  let driftKeep = exp(-0.85 * dt);
  let offA = clamp(select(prevDrift.xy * driftKeep - dt * vMid, vec2f(0.0), resetA || D < 0.003), vec2f(-0.22), vec2f(0.22));
  let offB = clamp(select(prevDrift.zw * driftKeep - dt * vMid, vec2f(0.0), resetB || D < 0.003), vec2f(-0.22), vec2f(0.22));
  textureStore(foamFieldOut, vec2i(id.xy), vec4f(D, fresh, h, min(speed, 4.0)));
  textureStore(foamDriftOut, vec2i(id.xy), vec4f(offA, offB));
}
// Lightweight density + lighting splat for opt-in ?foam=bubbles (elevated splash crowns, underwater glow, fallback).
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
  return vec4f(foamSurfaceLight(in.world, in.normal) * cover, cover);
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
fn sampleDomeLayer(uv: vec2f, back: mat2x2f, chance: f32, phaseW: f32, pxMm: f32, hazy: f32) -> FoamDomeSample {
  let s = textureSampleLevel(foamBubbles, tableSampler, uv, 1, 0.0);
  let phaseGate = smoothstep(0.0, 0.08, phaseW);
  let alive = phaseGate * smoothstep(-0.03, 0.03, chance * phaseW - s.w);
  let dWorld = back * s.xy;
  let rMm = max(length(s.xy) + s.z, 0.5);
  let edgeMm = rMm - length(dWorld);
  let aaMm = max(pxMm * 0.85, 0.12);
  let inside = alive * smoothstep(-aaMm, aaMm, edgeMm) * (1.0 - hazy);
  let m = clamp(dWorld / rMm, vec2f(-1.0), vec2f(1.0));
  return FoamDomeSample(inside, m, rMm * 0.001, s.w);
}
fn foamShadeBubbles(
  worldP: vec3f,
  N: vec3f,
  toEye: vec3f,
  seen: f32,
  baseLight: vec3f,
  D: f32,
  fresh: f32,
  onFieldSurface: bool,
  fieldUv: vec2f,
  tankSize: vec2f,
) -> vec4f {
  let pxMetres = max(seen * 2.0 * F.invProj[1][1] * F.viewport.w, 1e-5);
  let laceTile = 0.16;
  let crumbTile = 0.055;
  let raftTile = 0.14;
  let domeTile = 0.22;

  let period = FOAM_DRIFT_PERIOD;
  let pA = fract(F.viewFlags.w / period);
  let pB = fract(F.viewFlags.w / period + 0.5);
  // Variance-preserving sin/cos weights (wA^2 + wB^2 == 1, zero at each phase reset).
  let wA = sin(pA * PI);
  let wB = sin(pB * PI);
  let wSum = max(wA + wB, 1e-4);
  let wBmix = wB / wSum;

  var posA = worldP.xz + vec2f(worldP.y, -worldP.y) * (1.0 - abs(N.y)) * 0.6;
  var posB = posA;
  var posTurnA = posA;
  var posTurnB = posB;
  var posBubbleA = posA;
  var posBubbleB = posB;
  var stA = FoamStrain(1.0, 1.0, mat2x2f(vec2f(1.0, 0.0), vec2f(0.0, 1.0)));
  var stB = stA;
  var stBubA = stA;
  var stBubB = stA;
  if (onFieldSurface) {
    let fieldDims = textureDimensions(foamFieldIn);
    let texelUv = 1.0 / vec2f(max(fieldDims, vec2u(1u)));
    let cellM = tankSize * texelUv;
    let driftC = textureSampleLevel(foamDriftIn, clampSampler, fieldUv, 0.0);
    let driftR = textureSampleLevel(foamDriftIn, clampSampler, clamp(fieldUv + vec2f(texelUv.x, 0.0), vec2f(0.0), vec2f(1.0)), 0.0);
    let driftL = textureSampleLevel(foamDriftIn, clampSampler, clamp(fieldUv - vec2f(texelUv.x, 0.0), vec2f(0.0), vec2f(1.0)), 0.0);
    let driftF = textureSampleLevel(foamDriftIn, clampSampler, clamp(fieldUv + vec2f(0.0, texelUv.y), vec2f(0.0), vec2f(1.0)), 0.0);
    let driftB = textureSampleLevel(foamDriftIn, clampSampler, clamp(fieldUv - vec2f(0.0, texelUv.y), vec2f(0.0), vec2f(1.0)), 0.0);
    let dDriftDx = clamp((driftR - driftL) / max(2.0 * cellM.x, 1e-5), vec4f(-2.5), vec4f(2.5));
    let dDriftDz = clamp((driftF - driftB) / max(2.0 * cellM.y, 1e-5), vec4f(-2.5), vec4f(2.5));
    stA = foamStrain(mat2x2f(vec2f(1.0, 0.0) + dDriftDx.xy, vec2f(0.0, 1.0) + dDriftDz.xy));
    stB = foamStrain(mat2x2f(vec2f(1.0, 0.0) + dDriftDx.zw, vec2f(0.0, 1.0) + dDriftDz.zw));
    stBubA = foamStrain(mat2x2f(vec2f(1.0, 0.0) + dDriftDx.xy * 0.35, vec2f(0.0, 1.0) + dDriftDz.xy * 0.35));
    stBubB = foamStrain(mat2x2f(vec2f(1.0, 0.0) + dDriftDx.zw * 0.35, vec2f(0.0, 1.0) + dDriftDz.zw * 0.35));
    posA = worldP.xz + driftC.xy;
    posB = worldP.xz + driftC.zw;
    posTurnA = worldP.xz + driftC.xy * 0.32;
    posTurnB = worldP.xz + driftC.zw * 0.32;
    posBubbleA = worldP.xz + driftC.xy * 0.35;
    posBubbleB = worldP.xz + driftC.zw * 0.35;
  } else {
    let vel = fluidVelocity(worldP).xz;
    let sp = 2.2;
    let spA = fract(F.viewFlags.w / sp);
    let spB = fract(F.viewFlags.w / sp + 0.5);
    posA -= vel * ((spA - 0.5) * sp * 0.45);
    posB -= vel * ((spB - 0.5) * sp * 0.45);
    posTurnA = posA;
    posTurnB = posB;
    posBubbleA = posA;
    posBubbleB = posB;
  }
  let strainScale = max(max(stA.big, stB.big), 1.0);
  let bubbleStrainScale = max(max(stBubA.big, stBubB.big), 1.0);
  let strainRatio = mix(stA.ratio, stB.ratio, wBmix);
  let pxScaled = pxMetres * strainScale;
  let pxBubScaled = pxMetres * bubbleStrainScale;
  let lodLace = clamp(log2(max(pxScaled * 512.0 / laceTile, 1.0)), 0.0, 9.0);
  let lodCrumb = clamp(log2(max(pxScaled * 512.0 / crumbTile, 1.0)), 0.0, 9.0);
  let lodLaceTurn = clamp(log2(max(pxBubScaled * 512.0 / laceTile, 1.0)), 0.0, 9.0);
  let lodCrumbTurn = clamp(log2(max(pxBubScaled * 512.0 / crumbTile, 1.0)), 0.0, 9.0);
  let lodRaft = clamp(log2(max(pxBubScaled * 512.0 / raftTile, 1.0)), 0.0, 9.0);

  // Macro lace (layer 2): curved flow-stretched filaments blended with Swash's low-strain turning copy under high shear.
  let laceA = textureSampleLevel(foamBubbles, tableSampler, posA / laceTile, 2, lodLace);
  let laceB = textureSampleLevel(foamBubbles, tableSampler, (posB + vec2f(0.41, 0.23)) / laceTile, 2, lodLace);
  let crumbA = textureSampleLevel(foamBubbles, tableSampler, (posA + vec2f(0.71, 0.29)) / crumbTile, 2, lodCrumb);
  let crumbB = textureSampleLevel(foamBubbles, tableSampler, (posB + vec2f(0.17, 0.61)) / crumbTile, 2, lodCrumb);
  let gCoarseFlow = wA * laceA.x + wB * laceB.x;
  let gCrumbFlow = wA * crumbA.x + wB * crumbB.x;
  let laceGradFlow = (wA * laceA.yz + wB * laceB.yz) * 0.94 + (wA * crumbA.yz + wB * crumbB.yz) * 0.18;

  let laceTurnA = textureSampleLevel(foamBubbles, tableSampler, (posTurnA + vec2f(0.19, 0.83)) / laceTile, 2, lodLaceTurn);
  let laceTurnB = textureSampleLevel(foamBubbles, tableSampler, (posTurnB + vec2f(0.67, 0.37)) / laceTile, 2, lodLaceTurn);
  let crumbTurnA = textureSampleLevel(foamBubbles, tableSampler, (posTurnA + vec2f(0.53, 0.11)) / crumbTile, 2, lodCrumbTurn);
  let crumbTurnB = textureSampleLevel(foamBubbles, tableSampler, (posTurnB + vec2f(0.29, 0.79)) / crumbTile, 2, lodCrumbTurn);
  let gCoarseTurn = wA * laceTurnA.x + wB * laceTurnB.x;
  let gCrumbTurn = wA * crumbTurnA.x + wB * crumbTurnB.x;
  let laceGradTurn = (wA * laceTurnA.yz + wB * laceTurnB.yz) * 0.94 + (wA * crumbTurnA.yz + wB * crumbTurnB.yz) * 0.18;

  let turning = select(0.0, 0.50 * smoothstep(1.7, 3.2, strainRatio), onFieldSurface);
  let sh = normalize(vec2f(1.0 - turning, turning));
  let gCoarse = sh.x * gCoarseFlow + sh.y * gCoarseTurn;
  let gCrumb = sh.x * gCrumbFlow + sh.y * gCrumbTurn;
  let G = 0.94 * gCoarse + 0.34 * gCrumb;
  let laceGrad = sh.x * laceGradFlow + sh.y * laceGradTurn;

  // Freshness-aware Swash lace-carved thickness: opens clean holes in aging ribbons while fresh crests stay solid.
  let baseT = 1.0 - exp(-select(1.05, 1.15, onFieldSurface) * D);
  let spread = select(
    mix(0.56, 0.30, smoothstep(0.55, 0.98, baseT)),
    mix(0.62, 0.34, fresh) * mix(1.0, 0.55, smoothstep(0.55, 0.96, baseT)),
    onFieldSurface,
  );
  let tRaw = baseT - spread * G;
  if (tRaw <= 0.004) { return vec4f(0.0); }
  let holeFade = smoothstep(0.004, select(0.075, 0.08, onFieldSurface), tRaw);
  let T = clamp(tRaw, 0.0, 1.0);
  let solid = smoothstep(0.60, 0.94, T);

  // Layer 0 (raft): dense small bubbles at low-strain coords pulled circular inside sheared ribbons via foamInside.
  let raftThresh = clamp(T * 1.18 - 0.04, 0.0, 1.0);
  let raftA = sampleBubbleLayer(posBubbleA / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.55 * solid);
  let raftB = sampleBubbleLayer((posBubbleB + vec2f(0.13, 0.37)) / raftTile, 0, lodRaft, raftThresh, 0.0, 0.08, 0.55 * solid);
  let raftMask = mix(raftA.mask, raftB.mask, wBmix);
  let raftAlive = mix(raftA.alive, raftB.alive, wBmix);
  let raftH = mix(raftA.capH, raftB.capH, wBmix);
  let r2A = stBubA.ratio * stBubA.ratio;
  let r2B = stBubB.ratio * stBubB.ratio;
  let roundA = (max(1.0, r2A / 1.7) - 1.0) / max(r2A - 1.0, 1e-3);
  let roundB = (max(1.0, r2B / 1.7) - 1.0) / max(r2B - 1.0, 1e-3);
  let inA = foamInside(stBubA.back, raftA.m, roundA);
  let inB = foamInside(stBubB.back, raftB.m, roundB);
  let raftM = mix(raftA.m, raftB.m, wBmix);
  let raftWorldXZ = mix(inA.xy, inB.xy, wBmix);
  let raftEdge = select(clamp(length(raftM), 0.0, 1.0), clamp(mix(inA.z, inB.z, wBmix), 0.0, 1.0), onFieldSurface);

  // Layer 1 (SDF domes): larger round glassy hero bubbles perched along aging lace shoulders.
  let exposed = smoothstep(-1.1, 0.85, gCoarse);
  let ageBoost = select(1.0, (1.0 - 0.30 * fresh) * mix(1.0, 0.65, smoothstep(2.4, 4.0, strainRatio)), onFieldSurface);
  let domeChance = mix(0.18, 0.68, exposed) * smoothstep(0.05, 0.30, T) * (1.0 - 0.45 * solid) * ageBoost;
  let pxMm = pxMetres * 1000.0;
  let hazy = smoothstep(2.2, 6.5, pxMm);
  let domeA = sampleDomeLayer((posBubbleA + vec2f(0.31, 0.57)) / domeTile, stBubA.back, domeChance, wA, pxMm, hazy);
  let domeB = sampleDomeLayer((posBubbleB + vec2f(0.73, 0.19)) / domeTile, stBubB.back, domeChance, wB, pxMm, hazy);
  let pickB = domeB.inside > domeA.inside;
  let domeInside = select(domeA.inside, domeB.inside, pickB);
  let domeM = select(domeA.m, domeB.m, pickB);
  let domeRadiusM = select(domeA.radiusM, domeB.radiusM, pickB);
  let domeSeed = select(domeA.seed, domeB.seed, pickB);

  let refAxis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(N.x) > 0.9);
  let tAxis = normalize(cross(N, refAxis));
  let bAxis = cross(N, tAxis);
  let raftProj = vec3f(raftWorldXZ.x, 0.0, raftWorldXZ.y) - N * dot(vec3f(raftWorldXZ.x, 0.0, raftWorldXZ.y), N);
  let raftRadDir = select(tAxis * raftM.x + bAxis * raftM.y, raftProj, onFieldSurface);
  let domeProj = vec3f(domeM.x, 0.0, domeM.y) - N * dot(vec3f(domeM.x, 0.0, domeM.y), N);
  let domeRadDir = select(tAxis * domeM.x + bAxis * domeM.y, domeProj, onFieldSurface);
  let r2Dome = min(dot(domeM, domeM), 0.96);
  let domeN = normalize(N * sqrt(1.0 - r2Dome) + domeRadDir * 0.92);
  let facing = clamp(dot(domeN, toEye), 0.0, 1.0);
  let domeEdge = clamp(sqrt(max(1.0 - facing * facing, 0.0)) / 0.95, 0.0, 1.0);

  let radDir = mix(raftRadDir, domeRadDir, domeInside);
  let radLen = length(radDir);
  let nf = normalize(mix(N + raftRadDir * 0.78 * smoothstep(0.0, 0.15, raftH), domeN, domeInside));
  let edge = mix(raftEdge, domeEdge, domeInside);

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
  let pixel = vec2i(fragment.xy);
  let summed = textureLoad(foamLayer, pixel, 0);
  if (F.nozzleFlange.z <= 1.5) {
    if (summed.a < 1e-3) { discard; }
    // Thin foam lets a subtle aqua tint from the water beneath bleed through; piled-up foam turns crisp creamy white.
    let tint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, summed.a));
    return vec4f((summed.rgb / summed.a) * tint, 1.0 - exp(-FOAM_OPACITY * summed.a));
  }

  let hasSprite = summed.a >= 1e-3;
  let seenSprite = select(FOAM_NONE, textureLoad(foamNearest, pixel, 0).x, hasSprite);
  let rayDir = cameraDirection(fragment.xy);
  let toEye = -rayDir;
  let fieldDims = textureDimensions(foamFieldIn);
  let hasField = fieldDims.x > 1u && fieldDims.y > 1u;
  let tankSize = max(F.tankMax.xz - F.tankMin.xz, vec2f(1e-4));

  var onFieldSurface = false;
  var fieldUv = vec2f(0.0);
  var fieldVal = vec4f(0.0);
  var surfP = vec3f(0.0);
  var surfN = vec3f(0.0, 1.0, 0.0);
  let depths = textureLoad(sceneDepth, pixel, 0).xy;
  if (hasField && depths.y < 1e5 && depths.y <= depths.x + 1e-4) {
    surfP = F.eye.xyz + rayDir * depths.y;
    let jet = textureLoad(jetDepth, pixel, 0).x;
    let surfViewZ = -(F.view * vec4f(surfP, 1.0)).z;
    if (
      (jet <= 0.0 || surfViewZ <= jet + 0.3 * F.particle.w)
      && all(surfP.xz > F.tankMin.xz + 0.002)
      && all(surfP.xz < F.tankMax.xz - 0.002)
    ) {
      fieldUv = clamp((surfP.xz - F.tankMin.xz) / tankSize, vec2f(0.0), vec2f(1.0));
      fieldVal = textureSampleLevel(foamFieldIn, clampSampler, fieldUv, 0.0);
      if (fieldVal.z >= 0.0 && abs(surfP.y - fieldVal.z) < 2.8 * F.volumeMin.w) {
        surfN = waterNormal(surfP);
        if (surfN.y > 0.12 && dot(surfN, toEye) > 0.0 && freeSurfaceAir(surfP, surfN)) {
          onFieldSurface = true;
        }
      }
    }
  }

  let useSprite = !onFieldSurface || (hasSprite && seenSprite < depths.y - 1.2 * F.volumeMin.w);
  if (useSprite) {
    if (!hasSprite) { discard; }
    let baseLight = summed.rgb / summed.a;
    let D = summed.a;
    if (seenSprite >= FOAM_NONE * 0.5) {
      let fallbackTint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, D));
      return vec4f(baseLight * fallbackTint, 1.0 - exp(-FOAM_OPACITY * D));
    }
    let worldP = F.eye.xyz + rayDir * seenSprite;
    let N = waterNormal(worldP);
    if (dot(N, toEye) < 0.0) {
      return vec4f(baseLight, 1.0 - exp(-FOAM_OPACITY * D));
    }
    let outCol = foamShadeBubbles(worldP, N, toEye, seenSprite, baseLight, D, 0.5, false, vec2f(0.0), tankSize);
    if (outCol.a <= 0.001) { discard; }
    return outCol;
  }

  if (fieldVal.x < 0.004) { discard; }
  let fieldLight = foamSurfaceLight(surfP, surfN);
  let outCol = foamShadeBubbles(surfP, surfN, toEye, depths.y, fieldLight, fieldVal.x, fieldVal.y, true, fieldUv, tankSize);
  if (outCol.a <= 0.001) { discard; }
  return outCol;
}
