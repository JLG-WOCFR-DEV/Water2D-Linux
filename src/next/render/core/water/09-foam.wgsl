// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
//
// The default (F.nozzleFlange.z > 1.5; ?foam=classic for the foam before it): Eulerian-advected 2D surface foam field, 2-phase Lagrangian
// material drift with flow-strain compensation, GPU-baked polydisperse bubble raft, exact SDF hero domes,
// advection-converged macro lace with mound relief shading, and per-bubble optics,
// adapted from Swash by Zicore (src/render/foam/foam.wgsl), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-wgsl.js), MIT.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
@group(0) @binding(81) var foamBubbles: texture_2d_array<f32>; // bubble atlas (0 raft, 1 SDF domes, 2 lace + gradient)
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
// Thickness of the foam where the lace rank is G (mean 0, deviation 1): mean - spread * G. More foam also varies more,
// so even a rich raft keeps thin windows between its mounds, and they widen as it drains (Swash foam_profile).
fn foamProfile(D: f32, lacing: f32) -> vec2f {
  let d = max(D, 1e-4);
  let amount = d / (1.0 + 0.22 * d);
  return vec2f(1.25 * amount - 0.12 + 0.3 * log(d / (d + 0.15)), 0.28 + 0.32 * amount * lacing);
}
// Share of light a layer of fine bubbles sends back after many scatterings, tau / (1 + tau) (two-flux law).
fn foamScatter(T: f32) -> f32 {
  let tau = 3.2 * max(T - 0.25, 0.0);
  return min(1.0, 1.2 * tau / (1.0 + tau));
}
// Optics of one small bubble, as photographs of sea foam show it: x = lit rim, y = open window, z = shade. The water drawn
// up between two bubbles is white all round, more so towards the light; inside, one sees through. In closed foam (solid
// 1) the bubbles are buried in finer ones: a faint pit is all that is left. blur 1: smaller than a pixel, its mean.
fn foamBubbleOptics(edge: f32, side: f32, solid: f32, aa: f32, blur: f32) -> vec3f {
  let k = 0.05 + min(aa, 0.4);
  let ring = smoothstep(0.80 - k, 0.80 + k, edge) * (0.55 + 0.45 * smoothstep(-0.6, 0.7, side));
  let glint = 0.8 * smoothstep(0.30, 0.62, side) * smoothstep(0.42, 0.56, edge) * (1.0 - smoothstep(0.60, 0.76, edge));
  let rim = max(ring, glint);
  let core = 1.0 - smoothstep(0.35, 0.95, edge);
  let sharp = vec3f(mix(rim, 0.0, solid), mix(1.0 - rim, core, solid), 0.0);
  return mix(sharp, mix(vec3f(0.42, 0.56, 0.0), vec3f(0.0, 0.36, 0.0), solid), blur);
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
  let big = clamp(bigRaw, 0.6, 8.0);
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
  var xz = F.tankMin.xz + uv * tankSize;
  let cellSize = tankSize / vec2f(dims);
  if (vessel()) {
    // The cells outside the round glass repeat those along it, so that the foam meets the wall undimmed.
    let off = xz - bowlCentre().xz;
    let most = bowlRadius() - cellSize.x;
    xz = bowlCentre().xz + off * min(1.0, most / max(length(off), 1e-6));
  }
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
  D *= exp(-divXZ * dt * 0.35 * F.styleFoam.y);

  // Sources: breaking crests, churn against rock/walls, and smoothed live foam particle cover.
  let speed = length(v3);
  let rho = clamp(density(p), 0.4, 0.8);
  let cChurn = churn(p, speed, rho);
  let cCrest = crestPotential(p, v3, rho);
  let breakSrc = (3.0 * cChurn + 3.4 * cCrest) * F.styleWater.z * dt;
  let rCov = 1.15 * coverCell();
  let c0 = foamCoverAt(xz);
  let cL = foamCoverAt(xz - vec2f(rCov, 0.0));
  let cR = foamCoverAt(xz + vec2f(rCov, 0.0));
  let cU = foamCoverAt(xz - vec2f(0.0, rCov));
  let cD = foamCoverAt(xz + vec2f(0.0, rCov));
  let smoothCover = 0.40 * c0 + 0.15 * (cL + cR + cU + cD);
  // Lone flecks feed it too, or the first foam of a wave would stay a scatter of round patches.
  let particleSrc = max(smoothstep(0.02, 1.2, smoothCover), 0.5 * min(smoothCover, 1.0)) * 2.8 * dt;
  // A raft drains as fast as it thickens: past a few bubbles deep little more stays, and its windows never quite close.
  let added = (breakSrc + particleSrc) * (1.0 - smoothstep(0.7, 2.2, D));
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
// Lightweight density + lighting splat for the bubble raft (elevated splash crowns, underwater glow, fallback).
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
  return 1.0 - exp(-FOAM_OPACITY * F.styleWater.w * textureLoad(foamLayer, pixel, 0).a);
}
// One phase of the raft of small bubbles: the light it catches, its open windows and its shade, all times its presence.
fn foamRaft(s: vec4f, st: FoamStrain, alive: f32, sun: vec2f, solid: f32, aa: f32, blur: f32) -> vec3f {
  let r2 = st.ratio * st.ratio;
  let round = (max(1.0, r2 / 1.7) - 1.0) / max(r2 - 1.0, 1e-3);
  let inside = foamInside(st.back, clamp(s.yz * 2.0 - 1.0, vec2f(-1.0), vec2f(1.0)), round);
  let there = mix(smoothstep(-0.05, 0.05, alive - s.w) * smoothstep(0.0, 0.05 + 0.1 * aa, s.x), alive * 0.85, blur);
  let side = dot(inside.xy / max(length(inside.xy), 1e-4), sun);
  return there * foamBubbleOptics(clamp(inside.z, 0.0, 1.0), side, solid, aa, blur);
}
struct FoamDomeSample {
  inside: f32,
  m: vec2f,
  radiusM: f32,
  seed: f32,
}
// One layer of large bubbles. Whether a bubble is there depends on the foam at its centre, never on the pixel's: a bubble
// is whole or absent. `lace` is where the pixel falls in the lace's tile, `size` shrinks the baked bubbles.
fn sampleDomeLayer(uv: vec2f, back: mat2x2f, lace: vec2f, profile: vec2f, few: f32, phaseW: f32, size: f32, pxMm: f32, hazy: f32) -> FoamDomeSample {
  let s = textureSampleLevel(foamBubbles, tableSampler, uv, 1, 0.0);
  let dWorld = back * s.xy;
  let rMm = max(length(s.xy) + s.z, 0.5);
  let edgeMm = (rMm - length(dWorld)) * size;
  let aaMm = max(pxMm * 0.85, 0.06);
  if (edgeMm < -aaMm) { return FoamDomeSample(0.0, vec2f(0.0), rMm * 0.001 * size, s.w); }
  let G = textureSampleLevel(foamBubbles, tableSampler, lace - dWorld * 0.001 * size / 0.16, 2, 3.5).x;
  let T = profile.x - profile.y * G;
  let rare = mix(1.0, 0.30, smoothstep(1.6, 3.6, rMm * size)); // the larger, the rarer
  let chance = few * rare * smoothstep(0.0, 0.22, T) * mix(1.0, 0.30, smoothstep(0.45, 1.1, T));
  let alive = smoothstep(0.0, 0.08, phaseW) * smoothstep(-0.03, 0.03, chance * phaseW - s.w);
  let inside = alive * smoothstep(-aaMm, aaMm, edgeMm) * (1.0 - hazy);
  let m = clamp(dWorld / rMm, vec2f(-1.0), vec2f(1.0));
  return FoamDomeSample(inside, m, rMm * 0.001 * size, s.w);
}
fn largerDome(a: FoamDomeSample, b: FoamDomeSample) -> FoamDomeSample {
  if (b.inside > a.inside) { return b; }
  return a;
}
fn foamShadeBubbles(
  worldP: vec3f,
  N: vec3f,
  toEye: vec3f,
  seen: f32,
  baseLight: vec3f,
  Dsmooth: f32,
  fresh: f32,
  onFieldSurface: bool,
  fieldUv: vec2f,
  tankSize: vec2f,
) -> vec4f {
  let grain = F.styleFoam.x; // size chosen in the Aspect menu
  let slant = sqrt(max(dot(N, toEye), 0.12));
  let pxMetres = max(seen * 2.0 * F.invProj[1][1] * F.viewport.w / slant, 1e-5);
  let laceTile = 0.16 * grain;
  let crumbTile = 0.055 * grain;
  let raftTile = 0.19 * grain; // bubbles of 1 to 2.6 mm, as fresh water makes them
  let domeTile = 0.20 * grain;
  let veil = select(0.0, 0.36 * fresh * (1.0 - exp(-1.1 * Dsmooth)), onFieldSurface);

  let period = FOAM_DRIFT_PERIOD;
  let pA = fract(F.viewFlags.w / period);
  let pB = fract(F.viewFlags.w / period + 0.5);
  // Variance-preserving sin/cos weights (wA^2 + wB^2 == 1, zero at each phase reset).
  // One phase alone most of the time: the sum of two nets of foam is no longer a net.
  let share = smoothstep(0.2, 0.8, sin(pA * PI) * sin(pA * PI));
  let wA = sqrt(share);
  let wB = sqrt(1.0 - share);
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
    let dDriftDx = clamp((driftR - driftL) / max(2.0 * cellM.x, 1e-5), vec4f(-6.0), vec4f(6.0));
    let dDriftDz = clamp((driftF - driftB) / max(2.0 * cellM.y, 1e-5), vec4f(-6.0), vec4f(6.0));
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

  // Where the flow has crushed the pattern several times over, its holes would show as thin lines: only the copy that
  // moves less is left there.
  let crushed = smoothstep(2.0, 4.0, mix(stA.big, stB.big, wBmix));
  let turning = select(0.0, max(0.50 * smoothstep(1.7, 3.2, strainRatio), crushed), onFieldSurface);
  let sh = normalize(vec2f(1.0 - turning, turning));
  let gCoarse = sh.x * gCoarseFlow + sh.y * gCoarseTurn;
  let gCrumb = sh.x * gCrumbFlow + sh.y * gCrumbTurn;
  let G = 0.94 * gCoarse + 0.34 * gCrumb;
  let laceGrad = sh.x * laceGradFlow + sh.y * laceGradTurn;

  // The field's cells are millimetres wide and smooth: read through the lace's own eddies, a patch loses its round outline.
  var D = Dsmooth;
  if (onFieldSurface) {
    // Wide eddies and a short way: any further and the field folds over itself, which cuts the foam into petals.
    let wide = max(lodLaceTurn, 4.0);
    let astray = 0.014 * grain * (
      wA * textureSampleLevel(foamBubbles, tableSampler, (posTurnA + vec2f(0.19, 0.83)) / laceTile, 2, wide).yz
      + wB * textureSampleLevel(foamBubbles, tableSampler, (posTurnB + vec2f(0.67, 0.37)) / laceTile, 2, wide).yz);
    let there = textureSampleLevel(foamFieldIn, clampSampler, clamp(fieldUv + astray / tankSize, vec2f(0.0), vec2f(1.0)), 0.0);
    let here = textureSampleLevel(foamFieldIn, clampSampler, fieldUv, 0.0);
    // A cell of rock beside it (height -1, no foam) pulls the height down first: such a place is not read.
    D = max(D + (there.x - here.x) * smoothstep(-0.06, -0.03, there.z - here.z), 0.5 * D); // never bare: the cells along a rock hold none
  }
  // Thickness left by the lace: fresh foam is closed, it opens as it ages.
  let lacing = mix(1.25, 0.7, fresh) * sqrt(F.styleFoam.y);
  let profile = foamProfile(D, lacing);
  let T = profile.x - profile.y * G;
  let pxMm = pxMetres * 1000.0 / grain;
  if (T <= select(0.01, -0.8, pxMm < 3.0)) { return foamLaid(vec3f(0.0), 0.0, veil, baseLight); }
  let sunOn = F.sunLight.w > 0.5;
  let l = select(normalize(F.sun.xyz), lightDirection(), sunOn);
  let sunFlat = l.xz / max(length(l.xz), 1e-3) * min(length(l.xz) * 2.0, 1.0);

  // Raft (layer 0): small bubbles, alone on the water where the foam is thin. Where they can be seen, the edge of the
  // white foam follows them: it is made of bubbles, not of mist.
  let raftRadius = 0.0010 * grain;
  let aa = pxBubScaled / raftRadius;
  let blur = smoothstep(0.45, 1.5, aa);
  let raftA = textureSampleLevel(foamBubbles, tableSampler, posBubbleA / raftTile, 0, lodRaft);
  let raftB = textureSampleLevel(foamBubbles, tableSampler, (posBubbleB + vec2f(0.13, 0.37)) / raftTile, 0, lodRaft);
  let bumps = (mix(raftA.x, raftB.x, wBmix) - 0.35) * (1.0 - blur);
  let Tb = T + 0.35 * bumps * (1.0 - smoothstep(0.7, 1.2, T));
  let fine = smoothstep(mix(0.36, 0.25, blur), mix(0.70, 0.95, blur), Tb); // area taken by bubbles too small to see
  let scattered = fine * foamScatter(mix(T + 0.25, T, blur));
  let closed = fine * smoothstep(0.4, 0.8, fine);
  let alive = smoothstep(0.0, 0.35, T) * mix(1.0, 0.4, smoothstep(0.55, 1.15, T));
  let partsA = foamRaft(raftA, stBubA, alive, sunFlat, closed, aa, blur);
  let partsB = foamRaft(raftB, stBubB, alive, sunFlat, closed, aa, blur);
  let parts = mix(partsA, partsB, wBmix);

  // Relief of the mounds. Light wanders far inside foam before it leaves: on photographs its whites hardly vary.
  let refAxis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(N.x) > 0.9);
  let tAxis = normalize(refAxis - N * dot(refAxis, N));
  let acrossAxis = vec3f(0.0, 0.0, 1.0) - N * N.z;
  let t = max(T - 0.3, 0.0);
  let q = 0.25 + t * (0.6 + t);
  let steep = t * (0.5 + 0.6 * t) / (q * q); // slope of the height t^2 / q
  let tilt = min(2.4 * steep * profile.y, 0.9);
  let nMacro = normalize(N + (tAxis * laceGrad.x + acrossAxis * laceGrad.y) * tilt);
  let wrapFlat = max(dot(N, l) + 0.5, 0.15);
  let relief = clamp(mix(1.0, max(dot(nMacro, l) + 0.5, 0.0) / wrapFlat, 0.5), 0.84, 1.12);

  // Fine foam and small bubbles, premultiplied. Thin foam is tinted by the water it lets through, never greyed.
  let pit = 0.16 * parts.y * closed;
  let openWindow = parts.y * (1.0 - closed);
  var cover = scattered * (1.0 - 0.6 * openWindow);
  cover += (1.0 - cover) * 0.85 * parts.x;
  var light = baseLight * mix(vec3f(0.90, 0.985, 1.0), vec3f(1.0), scattered) * (cover * (1.0 - pit) * relief);

  // Large bubbles (layer 1). On photographs they crowd along the edge of the white foam and in what is left of it once
  // drained: one sees the water through them, the room mirrored in the film, a white rim where the foam climbs their foot.
  let few = 0.80 * (1.0 - 0.45 * fresh);
  var best = FoamDomeSample(0.0, vec2f(0.0), 0.001, 0.0);
  let hazy = smoothstep(1.6, 3.0, pxMm);
  if (hazy < 1.0) {
    let laceUvA = posA / laceTile;
    let laceUvB = (posB + vec2f(0.41, 0.23)) / laceTile;
    best = largerDome(
      sampleDomeLayer((posBubbleA + vec2f(0.31, 0.57)) / domeTile, stBubA.back, laceUvA, profile, few, wA, 0.91, pxMm, hazy),
      sampleDomeLayer((posBubbleB + vec2f(0.73, 0.19)) / domeTile, stBubB.back, laceUvB, profile, few, wB, 0.91, pxMm, hazy));
    // Many more small ones between them, as everywhere in real foam.
    let fineHazy = smoothstep(0.5, 1.0, pxMm);
    if (best.inside < 0.5 && fineHazy < 1.0) {
      let small = 0.36;
      best = largerDome(best, largerDome(
        sampleDomeLayer((posBubbleA + vec2f(0.11, 0.87)) / (domeTile * small), stBubA.back, laceUvA, profile, few * 1.2, wA, 0.91 * small, pxMm, fineHazy),
        sampleDomeLayer((posBubbleB + vec2f(0.53, 0.39)) / (domeTile * small), stBubB.back, laceUvB, profile, few * 1.2, wB, 0.91 * small, pxMm, fineHazy)));
    }
  }
  let dome = best.inside;
  if (dome > 0.003) {
    let m = best.m;
    let radius = grain * best.radiusM;
    let seed = best.seed;
    let edge = min(length(m), 1.0);
    let out = tAxis * m.x + acrossAxis * m.y;
    // A bubble afloat stands about 0.6 of its radius out of the water.
    let nf = normalize(N * sqrt(max(1.245 - edge * edge, 0.05)) + out);
    let facing = clamp(dot(nf, toEye), 0.05, 1.0);
    let side = dot(m / max(edge, 1e-4), sunFlat);
    let rimAa = clamp(pxMetres / radius, 0.03, 0.5);
    let ring = smoothstep(0.90 - 1.6 * rimAa, 0.98 - 0.4 * rimAa, edge) / (1.0 + 2.0 * rimAa);
    let film = 0.02 + ring * mix(0.55 + 0.35 * smoothstep(-0.4, 0.9, side), 0.95, closed);
    let through = mix(0.12, 0.30, closed); // the finer bubbles left under the dome
    let colour = mix(vec3f(1.0), foamIridescence(mix(0.35, 1.35, fract(seed * 7.3 + 0.12 * m.y)), facing), 0.75);
    // The room in the front of the film, and again, upside down and fainter, in its far side.
    let mirror = foamFilmFresnel(facing);
    let hollowN = normalize(N * sqrt(max(1.245 - edge * edge, 0.05)) - out);
    let sheen = min(environmentRadiance(reflect(-toEye, nf)) + 0.5 * environmentRadiance(reflect(-toEye, hollowN)), vec3f(4.0));
    light = mix(light, light * through * (1.0 - film) + baseLight * film + sheen * colour * mirror * 1.6, dome);
    cover = mix(cover, cover * through * (1.0 - film) + film + (1.0 - film) * mirror, dome);
    if (sunOn) {
      let h = normalize(l + toEye);
      let spot = foamFilmFresnel(dot(l, h)) * foamSpot(nf, h, N, radius / pxMetres, max(dot(N, toEye), 0.15));
      light += F.sunLight.rgb * min(spot, 5.0) * dome;
    }
  }
  return foamLaid(light, cover, veil, baseLight);
}
// Foam over the milky water of its drowned bubbles, both premultiplied, as the colour and opacity the blend wants.
fn foamLaid(light: vec3f, cover: f32, veil: f32, baseLight: vec3f) -> vec4f {
  let all = clamp(cover + (1.0 - cover) * veil, 0.0, 1.0);
  let sum = light + (1.0 - cover) * veil * baseLight * vec3f(0.42, 0.68, 0.74);
  let alpha = max(all, 0.02 * step(1e-3, max(sum.r, max(sum.g, sum.b))));
  if (alpha < 1e-3) { return vec4f(0.0); }
  return vec4f(sum / alpha, 1.0 - pow(1.0 - min(alpha, 0.995), F.styleWater.w));
}
@fragment
fn foamShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(fragment.xy);
  let summed = textureLoad(foamLayer, pixel, 0);
  if (F.nozzleFlange.z <= 1.5) {
    if (summed.a < 1e-3) { discard; }
    // Thin foam lets a subtle aqua tint from the water beneath bleed through; piled-up foam turns crisp creamy white.
    let tint = mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, summed.a));
    return vec4f((summed.rgb / summed.a) * tint, 1.0 - exp(-FOAM_OPACITY * F.styleWater.w * summed.a));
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
  let depths = abs(textureLoad(sceneDepth, pixel, 0).xy); // from inside the tank the water is noted below zero
  if (hasField && depths.y < 1e5 && depths.y <= depths.x + 1e-4) {
    surfP = F.eye.xyz + rayDir * depths.y;
    let jet = textureLoad(jetDepth, pixel, 0).x;
    let surfViewZ = -(F.view * vec4f(surfP, 1.0)).z;
    if (
      (jet <= 0.0 || surfViewZ <= jet + 0.3 * F.particle.w)
      && all(surfP.xz > F.tankMin.xz + 0.002)
      && all(surfP.xz < F.tankMax.xz - 0.002)
      && (!vessel() || distance(surfP.xz, bowlCentre().xz) < bowlRadius() - 0.002)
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

  // Foam in the air (or where the field does not reach) comes from the flecks, foam on the water from the field.
  let aloft = hasSprite && (!onFieldSurface || seenSprite < depths.y - 1.2 * F.volumeMin.w);
  var over = vec4f(0.0);
  if (aloft) { over = foamFlecks(summed, seenSprite, rayDir, tankSize); }
  var under = vec4f(0.0);
  if (onFieldSurface) {
    // Foam just born is still in its flecks only: they carry it until the field has gathered.
    let born = select(0.0, 0.55 * summed.a * (1.0 - smoothstep(0.05, 0.45, fieldVal.x)), hasSprite && !aloft);
    let D = fieldVal.x + born;
    if (D >= 0.004) {
      let light = foamSurfaceLight(surfP, surfN);
      under = foamShadeBubbles(surfP, surfN, toEye, depths.y, light, D, fieldVal.y * fieldVal.x / D, true, fieldUv, tankSize);
    }
  }
  if (hasField) {
    let edge = foamAtGlass(rayDir, depths, tankSize);
    if (edge.a > 0.0) {
      let both = edge.a + (1.0 - edge.a) * over.a;
      over = vec4f((edge.rgb * edge.a + over.rgb * over.a * (1.0 - edge.a)) / both, both);
    }
  }
  let alpha = over.a + (1.0 - over.a) * under.a;
  if (alpha <= 0.001) { discard; }
  return vec4f((over.rgb * over.a + under.rgb * under.a * (1.0 - over.a)) / alpha, alpha);
}
// The foam cut by the glass: seen from the side, a raft is a white band along the waterline, a little above it and more
// below, its bubbles flattened on the pane. The eye outside the tank, looking in through an upright wall.
fn foamAtGlass(rayDir: vec3f, depths: vec2f, tankSize: vec2f) -> vec4f {
  if (eyeInTank()) { return vec4f(0.0); }
  let entry = tankSpan(F.eye.xyz, rayDir);
  if (entry.x <= 0.0 || entry.x >= entry.y || depths.x < entry.x) { return vec4f(0.0); }
  let at = F.eye.xyz + rayDir * entry.x;
  if (at.y > F.tankMax.y - 1e-3 || at.y < F.tankMin.y + 1e-3) { return vec4f(0.0); }
  let face = tankFace(at);
  if (abs(face.y) > 0.5) { return vec4f(0.0); }
  let voxel = F.volumeMin.w;
  let p = at - face * 0.004;
  let uv = clamp((p.xz - F.tankMin.xz) / tankSize, vec2f(0.0), vec2f(1.0));
  let field = textureSampleLevel(foamFieldIn, clampSampler, uv, 0.0);
  if (field.x < 0.02 || field.z < 0.0 || abs(at.y - field.z) > 0.016 + 1.5 * voxel) { return vec4f(0.0); }
  // The waterline as drawn, from the volume itself.
  var lo = field.z - 1.5 * voxel;
  var hi = field.z + 1.5 * voxel;
  if (!wet(vec3f(p.x, lo, p.z)) || wet(vec3f(p.x, hi, p.z))) { return vec4f(0.0); }
  for (var k = 0; k < 6; k++) {
    let mid = 0.5 * (lo + hi);
    if (wet(vec3f(p.x, mid, p.z))) { lo = mid; } else { hi = mid; }
  }
  let line = 0.5 * (lo + hi);
  let grain = F.styleFoam.x;
  let along = select(dot(at.xz, vec2f(-face.z, face.x)), atan2(face.z, face.x) * bowlRadius(), vessel());
  let drift = textureSampleLevel(foamDriftIn, clampSampler, uv, 0.0);
  let pA = fract(F.viewFlags.w / FOAM_DRIFT_PERIOD);
  let share = smoothstep(0.2, 0.8, sin(pA * PI) * sin(pA * PI));
  let slide = vec2f(dot(drift.xy, vec2f(-face.z, face.x)), dot(drift.zw, vec2f(-face.z, face.x)));
  let px = entry.x * 2.0 * F.invProj[1][1] * F.viewport.w / max(-dot(rayDir, face), 0.2);
  let lod = clamp(log2(max(px * 512.0 / (0.16 * grain), 1.0)), 4.5, 9.0); // the depth of the raft varies over centimetres
  let G = sqrt(share) * textureSampleLevel(foamBubbles, tableSampler, vec2f(along + slide.x, 0.31) / (0.16 * grain), 2, lod).x
    + sqrt(1.0 - share) * textureSampleLevel(foamBubbles, tableSampler, vec2f(along + slide.y, 0.77) / (0.16 * grain), 2, lod).x;
  let profile = foamProfile(field.x, 0.8);
  let T = clamp(profile.x - profile.y * G, 0.0, 2.2);
  if (T <= 0.02) { return vec4f(0.0); }
  // Bubbles against the pane, their size as on the raft; the band's edges follow them.
  let tile = 0.12 * grain;
  let raftLod = clamp(log2(max(px * 512.0 / tile, 1.0)), 0.0, 9.0);
  let cell = mix(
    textureSampleLevel(foamBubbles, tableSampler, vec2f(along + slide.y, at.y - line) / tile, 0, raftLod),
    textureSampleLevel(foamBubbles, tableSampler, vec2f(along + slide.x, at.y - line) / tile, 0, raftLod), share);
  let blur = smoothstep(0.45, 1.5, px / (0.0006 * grain));
  let bump = (cell.x - 0.35) * 0.0016 * grain * (1.0 - blur);
  let above = 0.0005 + 0.0016 * T;
  let below = 0.0008 + 0.0042 * T;
  let y = at.y - line;
  let soft = max(px, 0.0004);
  let inside = smoothstep(-soft, soft, above + bump - y) * smoothstep(-soft, 0.6 * below + soft, y + below + 1.5 * bump);
  let edge = length(cell.yz * 2.0 - 1.0);
  let wall = mix(0.88 + 0.12 * smoothstep(0.6, 0.95, edge), 0.96, blur);
  let light = foamSurfaceLight(at, normalize(face + vec3f(0.0, 1.2, 0.0))) * wall;
  let cover = inside * smoothstep(0.02, 0.35, T) * mix(0.72 + 0.28 * smoothstep(0.55, 0.9, edge), 0.86, blur);
  return vec4f(light, 1.0 - pow(1.0 - min(0.94 * cover, 0.995), F.styleWater.w));
}
// The summed flecks at a pixel, as foam of their own.
fn foamFlecks(summed: vec4f, seen: f32, rayDir: vec3f, tankSize: vec2f) -> vec4f {
  let light = summed.rgb / summed.a;
  let plain = 1.0 - exp(-FOAM_OPACITY * F.styleWater.w * summed.a);
  if (seen >= FOAM_NONE * 0.5) { return vec4f(light * mix(vec3f(0.84, 0.94, 0.98), vec3f(1.0), smoothstep(0.15, 0.9, summed.a)), plain); }
  let at = F.eye.xyz + rayDir * seen;
  let N = waterNormal(at);
  if (dot(N, rayDir) > 0.0) { return vec4f(light, plain); } // seen from under the water
  return foamShadeBubbles(at, N, -rayDir, seen, light, summed.a, 0.5, false, vec2f(0.0), tankSize);
}
