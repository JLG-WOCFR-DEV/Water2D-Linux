import { TAP_ASSET_WGSL } from '../../tapAsset3d';
import { SCENE_TILE_MAP_WORLD_3D } from '../../sceneVisible3d';
import { MAX_BODIES, MAX_LIGHTS, MAX_ROCKS } from '../../renderSafety';
import { MAX_SOLID, SOLID_PER_BODY } from '../../shapeMatch';
import { ENV_SKY_WGSL } from '../../env3d';
import { ENV3_WGSL } from '../../envUniform3d';
import { CAUSTIC_SUN_FADE_WGSL } from '../../lightingAmbiance3d';
import { SHEET_SOLAR_SPEC_WGSL } from '../../sheetSpecular3d';
import { BODY_SDF_WGSL } from './bodySdf';
import { WATER_CONTACT_WGSL } from '../../waterContact3d';
import { WATER_MEDIUM_WGSL } from '../../waterMedium3d';
import { HYBRID_SHEET_WGSL } from '../../hybridSheet3d';
import { LOCAL_LIGHTS_3D_WGSL } from '../../localLights3d';
import { HEIGHTFIELD_GUIDE_WGSL } from './heightfieldGuide';
import { WATER_MATERIAL_OPTICS_WGSL } from '../../ssfrOptics3d';
import { SCENE_RASTER_KIND, SCENE_RASTER_SHADE_BINDINGS_WGSL } from '../../sceneRaster3d';

/**
 * With rasterPrimary, primary rays read the tank frame and tap hits from the
 * scene raster targets (src/sceneRaster3d.ts) instead of traversing their BVH.
 */
export function shadeProgramWithTargets(writeOpaqueDistance: boolean, rasterPrimary = false): string {
  return /* wgsl */`
// src/shaders/3d/shade.wgsl
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
${ENV3_WGSL}
${WATER_MEDIUM_WGSL}
${HYBRID_SHEET_WGSL}
// Un uniforme = un terme. view isole ; w* pondère. Voir src/ssfr.ts.
struct Ssfr {
  view     : u32,
  wCaustics: f32,
  range    : f32,
  ptR      : f32,
  wFresnel : f32,
  wBeer    : f32,
  wSpec    : f32,
  wRefr    : f32,
  wAbsorb  : f32,
  wFoam    : f32,
  wThick   : f32,
  sigmaR   : f32,
  sigmaG   : f32,
  sigmaB   : f32,
  ior      : f32,
  renderLod: f32,
};
@group(0) @binding(0) var<uniform> R   : R3P;
@group(0) @binding(1) var samp    : sampler;
@group(0) @binding(2) var texSm   : texture_2d<f32>;
@group(0) @binding(3) var texRaw  : texture_2d<f32>;
@group(0) @binding(4) var<uniform> ENV : Env;
@group(0) @binding(5) var<storage, read> bodies : array<vec4f>;
@group(0) @binding(6) var<storage, read> rocks  : array<vec4f>;
@group(0) @binding(7) var texTh   : texture_2d<f32>;
@group(0) @binding(8) var<uniform> S : Ssfr;
@group(0) @binding(12) var<storage, read> lamps : array<vec4f>;
@group(0) @binding(13) var<storage, read> solids : array<vec4f>;
@group(0) @binding(14) var iblSamp : sampler;
@group(0) @binding(15) var iblSpec : texture_2d<f32>;
@group(0) @binding(16) var iblIrr  : texture_2d<f32>;
@group(0) @binding(17) var<storage, read> waveState : array<vec2f>;
@group(0) @binding(18) var texBack : texture_2d<f32>;
@group(0) @binding(19) var texCaustic : texture_2d<f32>;
${rasterPrimary ? SCENE_RASTER_SHADE_BINDINGS_WGSL : ''}${HEIGHTFIELD_GUIDE_WGSL}
${ENV_SKY_WGSL}
${CAUSTIC_SUN_FADE_WGSL}
${SHEET_SOLAR_SPEC_WGSL}
${TAP_ASSET_WGSL}
${BODY_SDF_WGSL}
${WATER_CONTACT_WGSL}
${WATER_MATERIAL_OPTICS_WGSL}

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) uv : vec2f,
};
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var x : f32 = -1.0; if (vi == 1u || vi == 3u) { x = 1.0; }
  var y : f32 = -1.0; if (vi >= 2u)             { y = 1.0; }
  var o : VSOut;
  o.pos = vec4f(x, y, 0.0, 1.0);
  o.uv  = vec2f((x + 1.0) * 0.5, (y + 1.0) * 0.5);
  return o;
}

const WALL = 8.0;

fn sunDir() -> vec3f {
  let az = ENV.sun.x * 0.01745329252;
  let el = ENV.sun.y * 0.01745329252;
  let ce = cos(el);
  return normalize(vec3f(ce * cos(az), sin(el), ce * sin(az)));
}
fn fillDir() -> vec3f {
  let s = sunDir();
  return normalize(vec3f(-s.x * 0.88, max(0.22, 0.58 - s.y * 0.38), -s.z * 0.88));
}
fn keyI() -> f32 { return max(ENV.light.x, 0.0); }
fn fillI() -> f32 { return max(ENV.light.y, 0.0); }
fn bodyCount() -> u32 { return min(${MAX_BODIES}u, u32(max(ENV.counts.x, 0.0))); }
fn rockCount() -> u32 { return min(${MAX_ROCKS}u, u32(max(ENV.counts.y, 0.0))); }
fn lampN() -> u32 { return min(${MAX_LIGHTS}u, u32(max(ENV.counts.z, 0.0))); }
fn solidCount() -> u32 { return min(${MAX_SOLID}u, u32(max(ENV.counts.w, 0.0))); }
fn lampDiffuse(p : vec3f, n : vec3f) -> vec3f {
  var c = vec3f(1.00, 0.96, 0.88) * max(dot(n, sunDir()), 0.0) * keyI();
  c += vec3f(0.50, 0.60, 0.78) * max(dot(n, fillDir()), 0.0) * fillI();
  return c + localLampDiffuse3D(p, n, lampN());
}
${LOCAL_LIGHTS_3D_WGSL}
fn localLampBlocked3D(p: vec3f, direction: vec3f, _distance: f32) -> f32 {
  return lampBlocked(p, direction);
}

fn lampBlocked(p : vec3f, Ldir : vec3f) -> f32 {
  var sh = 0.0;
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    if (abs(b.w) > 0.01) { sh = max(sh, diskShadow(p, b.xyz, abs(b.w), Ldir)); }
  }
  let nRock = min(8u, rockCount());
  for (var i = 0u; i < nRock; i++) {
    let rk = rocks[i];
    if (rk.w > 0.0) { sh = max(sh, diskShadow(p, rk.xyz, rk.w, Ldir)); }
  }
  return clamp(sh, 0.0, 1.0);
}
fn lampSpec(p : vec3f, n : vec3f, rd : vec3f) -> vec3f {
  return localLampSpec3D(p, n, rd, lampN());
}

fn hash21(p : vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}
fn vnoise(p : vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn sky(d : vec3f) -> vec3f { return envSky(d); }
fn hdrEnv(d : vec3f) -> vec3f { return envIrr(d); }
fn envMap(d : vec3f) -> vec3f { return envSkyRough(d, 0.055); }
// Evaluate the same bilinear patch as hfHeightAt, with the cell chosen at t.
// Expanding f(t) locally avoids subtracting two world heights near the eye.
// Never extrapolate the origin's patch across cell boundaries.
fn hfRayResidual(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let n = u32(ENV.hf.x);
  let span = max(ENV.bmax.xz-ENV.bmin.xz,vec2f(1.0));
  let step = span/f32(n-1u);
  let p = ro.xz+rd.xz*t;
  let grid = clamp((p-ENV.bmin.xz)/step,vec2f(0.0),vec2f(f32(n-1u)));
  var cell = vec2u(grid);
  // At a node/edge the departure side owns the directional derivative.
  if (rd.x < 0.0 && grid.x == floor(grid.x) && cell.x > 0u) { cell.x -= 1u; }
  if (rd.z < 0.0 && grid.y == floor(grid.y) && cell.y > 0u) { cell.y -= 1u; }
  cell = min(cell,vec2u(n-2u));
  let origin = ENV.bmin.xz+vec2f(cell)*step;
  let q = (ro.xz-origin)/step;
  let v = rd.xz/step;
  let h00 = waveState[cell.y*n+cell.x].x;
  let h10 = waveState[cell.y*n+cell.x+1u].x;
  let h01 = waveState[(cell.y+1u)*n+cell.x].x;
  let h11 = waveState[(cell.y+1u)*n+cell.x+1u].x;
  let bx = h10-h00;
  let bz = h01-h00;
  let crossTerm = h11-h10-h01+h00;
  let c0 = (ro.y-ENV.hf.y-h00)-bx*q.x-bz*q.y-crossTerm*q.x*q.y;
  let c1 = rd.y-bx*v.x-bz*v.y-crossTerm*(q.x*v.y+q.y*v.x);
  let c2 = -crossTerm*v.x*v.y;
  // Arithmetic scale bounds cancellation locally, instead of a world epsilon.
  let scale = abs(ro.y-ENV.hf.y-h00)+abs(bx*q.x)+abs(bz*q.y)
    +abs(crossTerm*q.x*q.y)+abs(c1*t)+abs(c2*t*t);
  return vec3f((c2*t+c1)*t+c0,2.0*c2*t+c1,scale*4.7683716e-7);
}
fn hfRayHit(ro : vec3f, rd : vec3f) -> vec4f {
  let miss = vec4f(0.0, 0.0, 0.0, -1.0);
  if (!hfAvailable() || ENV.hf.y <= ENV.bmin.y + 0.02) { return miss; }
  let interval = rayAabbInterval(ro, rd, ENV.bmin.xyz, ENV.bmax.xyz);
  let begin = max(interval.x, 0.0);
  let end = interval.y;
  if (end < begin || end > 1e7) { return miss; }
  var a = begin;
  let initial = hfRayResidual(ro,rd,a);
  var fa = initial.x;
  // At the exact boundary the eye is in air. Only entry toward water owns
  // the zero hit; a tangent or a ray departing toward air keeps searching.
  if (fa == 0.0 && (a > 0.0 || initial.y < 0.0)) { return vec4f(ro+rd*a,a); }
  let tolerance = min(0.02,abs(fa)*0.00001);
  // Bounded search: first sign-changing interval among 16, then at most
  // eight safeguarded secant refinements. Subinterval multiple crossings
  // and tangent roots are deliberately not claimed as a complete solution.
  for (var i = 1u; i <= 16u; i++) {
    var b = mix(begin, end, f32(i) / 16.0);
    var fb = hfRayResidual(ro,rd,b).x;
    if (fb == 0.0 && fa != 0.0 && b > 0.0) { return vec4f(ro+rd*b,b); }
    if (fa * fb < 0.0) {
      for (var j = 0u; j < 8u; j++) {
        let fraction = clamp(fa / (fa - fb), 0.0, 1.0);
        var t = a+(b-a)*fraction;
        if (t <= a || t >= b) { t = (a+b)*0.5; }
        if (t <= a || t >= b) { return miss; }
        let p = ro + rd * t;
        let residual = hfRayResidual(ro,rd,t);
        let f = residual.x;
        let refinedTolerance = min(0.02,max(tolerance,max(initial.z,residual.z)));
        if (abs(f) <= refinedTolerance) { return vec4f(p, t); }
        if (fa * f < 0.0) { b = t; fb = f; } else { a = t; fa = f; }
      }
      return miss;
    }
    a = b; fa = fb;
  }
  return miss;
}
fn ggxD(NoH : f32, r : f32) -> f32 {
  let a = r * r;
  let a2 = a * a;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-6);
}
fn ggxG(NoV : f32, NoL : f32, r : f32) -> f32 {
  let k = (r + 1.0) * (r + 1.0) * 0.125;
  return (NoV / max(NoV * (1.0 - k) + k, 1e-4)) * (NoL / max(NoL * (1.0 - k) + k, 1e-4));
}
fn tankContactAo(p : vec3f) -> f32 {
  let bmin = ENV.bmin.xyz;
  let bmax = ENV.bmax.xyz;
  let dx = max(max(bmin.x - p.x, 0.0), p.x - bmax.x);
  let dz = max(max(bmin.z - p.z, 0.0), p.z - bmax.z);
  let outsideDistance = length(vec2f(dx, dz));
  let insideFootprint = dx < 0.001 && dz < 0.001;
  let contact = mix(0.54, 1.0, smoothstep(4.0, 78.0, outsideDistance));
  return select(contact, 1.0, insideFootprint);
}
fn invisibleTank() -> bool { return ENV.extra.x > 0.5; }
fn waterBallStudio() -> bool { return ENV.extra.x > 1.5; }
fn forwardCausticActive() -> bool { return ENV.extra.y > 0.5 && hfAvailable() && S.wCaustics > 0.001; }

fn floorCol(p : vec3f) -> vec3f {
  let outsideTank = p.x < ENV.bmin.x || p.x > ENV.bmax.x || p.z < ENV.bmin.z || p.z > ENV.bmax.z;
  if (invisibleTank()) {
    // Luminous architectural studio cyclorama floor (Particles4All / gallery style) with projected caustics.
    let L = sunDir();
    let fade = exp(-length(p.xz) * 0.00145);
    var baseAlb = mix(vec3f(0.045, 0.075, 0.125), vec3f(0.24, 0.33, 0.44), fade);
    if (waterBallStudio()) { baseAlb *= vec3f(0.18, 0.24, 0.34); }
    let irr = (0.34 * keyI() + 0.42 * fillI() + 0.34 * max(L.y, 0.18) * keyI()) * max(dot(vec3f(0.0, 1.0, 0.0), L) * 0.5 + 0.5, 0.25);
    var lit = baseAlb * max(irr, 0.08) + baseAlb * lampDiffuse(p, vec3f(0.0, 1.0, 0.0)) * 0.32;
    // Soft contact occlusion under the floating water block.
    let dx = max(max(ENV.bmin.x - p.x, 0.0), p.x - ENV.bmax.x);
    let dz = max(max(ENV.bmin.z - p.z, 0.0), p.z - ENV.bmax.z);
    let underShadow = mix(0.58, 1.0, smoothstep(0.0, 120.0, length(vec2f(dx, dz))));
    lit *= underShadow;
    if (!outsideTank) {
      if (forwardCausticActive()) { lit *= sampleForwardCausticRgb(p); }
      else { lit *= tankCaustics(p); }
    }
    lit *= objectCaustic(p) * lampCaustics(p);
    let toFloor = p - R.camPos.xyz;
    let horizonDir = normalize(vec3f(toFloor.x, max(toFloor.y, 0.02 * length(toFloor.xz)), toFloor.z));
    let fog = (1.0 - exp(-length(toFloor) * 0.00090)) * 0.58;
    return mix(lit, envSkyRough(horizonDir, 0.36) * select(0.32, 0.10, waterBallStudio()), clamp(fog, 0.0, 0.64));
  }
  let material = select(0, 1, outsideTank);
  let scanned = sceneTileMaps(p, R.camPos.xyz, material);
  let albS = vec4f(scanned.color, scanned.roughness);
  var N = scanned.normal;
  let V = normalize(R.camPos.xyz - p);
  let L = sunDir();
  if (dot(N, V) < 0.0) { N = -N; }
  let H = normalize(L + V);
  let NoL = max(dot(N, L), 0.0) * keyI();
  let NoV = max(dot(N, V), 0.0);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let r = clamp(albS.a, 0.08, 0.95);
  let F0 = vec3f(0.045);
  let F = F0 + (vec3f(1.0) - F0) * pow(1.0 - VoH, 5.0);
  let spec = ggxD(NoH, r) * ggxG(NoV, NoL, r) * F / max(4.0 * NoV * NoL, 1e-4);
  let diff = albS.rgb * (vec3f(1.0) - F) * (1.0 / 3.14159265);
  let amb = albS.rgb * (0.16 * keyI() + 0.28 * hdrEnv(N));
  let fade = exp(-length(p.xz) * 0.00095);
  let ld = lampDiffuse(p, N);
  var lit = (amb + diff * (ld * 1.25) + spec * NoL * 2.4 + lampSpec(p, N, -V)) * (0.55 + 0.45 * fade);
  lit *= objectCaustic(p);
  if (forwardCausticActive() && !outsideTank) {
    lit *= sampleForwardCausticRgb(p);
  } else {
    lit *= tankCaustics(p);
    lit *= tankCausticsChroma(p);
  }
  lit *= lampCaustics(p);
  lit *= tankContactAo(p) * mix(0.65, 1.0, scanned.ao);
  if (outsideTank) {
    let toFloor = p - R.camPos.xyz;
    let dayFactor = smoothstep(0.22, 0.65, keyI());
    let nightFactor = 1.0 - dayFactor;
    let studioPool = exp(-length(p.xz) * 0.0028);
    let galleryTint = mix(vec3f(0.055, 0.085, 0.135), vec3f(0.32, 0.40, 0.49), studioPool);
    let gridUv = abs(fract(p.xz / 140.0 + 0.5) - 0.5);
    let gridLine = 1.0 - smoothstep(0.0, 0.016, min(gridUv.x, gridUv.y));
    lit = lit * galleryTint + vec3f(0.018, 0.032, 0.048) * gridLine * studioPool * max(keyI(), 0.25);

    // Pièce réaliste : fenêtre ensoleillée le jour, clair de lune + lampe de pièce chaude la nuit.
    let winRel = (p.xz - vec2f(ENV.bmin.x - 120.0, (ENV.bmin.z + ENV.bmax.z) * 0.5 + 35.0));
    let winRot = vec2f(winRel.x * 0.86 + winRel.y * 0.50, -winRel.x * 0.50 + winRel.y * 0.86);
    let winBox = (1.0 - smoothstep(135.0, 235.0, abs(winRot.x))) * (1.0 - smoothstep(160.0, 270.0, abs(winRot.y)));
    let mullionX = smoothstep(4.0, 15.0, abs(winRot.x));
    let mullionY = smoothstep(4.0, 15.0, abs(winRot.y));
    let windowPatch = winBox * (0.35 + 0.65 * mullionX * mullionY);
    lit += vec3f(0.42, 0.46, 0.50) * windowPatch * dayFactor * 0.48;
    lit += vec3f(0.025, 0.048, 0.105) * windowPatch * nightFactor * 0.65;

    // Lampe d'ambiance chaude sur la table/sol à droite de l'aquarium la nuit.
    let roomLampXZ = vec2f(ENV.bmax.x + 145.0, ENV.bmin.z - 115.0);
    let dRoom = length(p.xz - roomLampXZ);
    let roomLampPool = exp(-dRoom * dRoom / (290.0 * 290.0));
    let roomLampCore = exp(-dRoom * dRoom / (110.0 * 110.0));
    lit += (vec3f(0.46, 0.27, 0.12) * roomLampPool + vec3f(0.32, 0.20, 0.09) * roomLampCore) * nightFactor;

    let horizonDir = normalize(vec3f(toFloor.x, max(toFloor.y, 0.02 * length(toFloor.xz)), toFloor.z));
    let fog = (1.0 - exp(-length(toFloor) * 0.00095)) * 0.62;
    lit = mix(lit, envSkyRough(horizonDir, 0.35) * 0.30, clamp(fog, 0.0, 0.66));
  }
  return lit;
}

fn objectCaustic(hp : vec3f) -> f32 {
  let block = occluderShadow(hp);
  var ring = 0.0;
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let rw = abs(b.w);
    if (rw < 0.01) { continue; }
    let land = projectToFloor(b.xyz, hp.y);
    let d = length(land - hp.xz);
    let inner = 1.0 - smoothstep(rw * 0.75, rw * 1.35, d);
    let outer = 1.0 - smoothstep(rw * 1.15, rw * 2.1, d);
    ring = max(ring, max(outer - inner * 0.65, 0.0));
  }
  let nS = solidCount();
  for (var s = 0u; s < nS; s++) {
    let sp = solids[s];
    if (sp.w < 0.5) { continue; }
    let land = projectToFloor(sp.xyz, hp.y);
    let d = length(land - hp.xz);
    let inner = 1.0 - smoothstep(5.0, 11.0, d);
    let outer = 1.0 - smoothstep(8.0, 18.0, d);
    ring = max(ring, max(outer - inner * 0.65, 0.0) * 0.55);
  }
  return clamp((1.0 - block * 0.58) * (1.0 + ring * 0.70), 0.32, 1.9);
}

fn solveFermatEntry(lampPos : vec3f, hp : vec3f, waterY : f32, ior : f32) -> vec2f {
  let hAir = max(lampPos.y - waterY, 1e-4);
  let hWater = max(waterY - hp.y, 1e-4);
  let d = hp.xz - lampPos.xz;
  let rHoriz = length(d);
  if (rHoriz < 1e-4) { return hp.xz; }
  var u = rHoriz * (hAir / (hAir + hWater));
  for (var it = 0u; it < 3u; it++) {
    let d1 = sqrt(u * u + hAir * hAir);
    let v = rHoriz - u;
    let d2 = sqrt(v * v + hWater * hWater);
    let f = u / d1 - (ior * v) / d2;
    let df = (hAir * hAir) / max(d1 * d1 * d1, 1e-8)
      + (ior * hWater * hWater) / max(d2 * d2 * d2, 1e-8);
    if (df <= 1e-8) { break; }
    u = clamp(u - f / df, 0.0, rHoriz);
  }
  return lampPos.xz + d * (u / rHoriz);
}

fn jacobianFocus2d(pPosX : vec2f, pNegX : vec2f, pPosZ : vec2f, pNegZ : vec2f, delta : f32, lo : f32, hi : f32) -> f32 {
  let oldArea = 4.0 * delta * delta;
  let ex = pPosX - pNegX;
  let ez = pPosZ - pNegZ;
  let newArea = abs(ex.x * ez.y - ex.y * ez.x);
  return clamp(oldArea / max(newArea, oldArea * 0.12), lo, hi);
}

fn refractToPlaneXZ(sxz : vec2f, sy : f32, inc : vec3f, n : vec3f, floorY : f32, eta : f32) -> vec2f {
  let rd = refract(inc, n, eta);
  if (dot(rd, rd) < 1e-6 || rd.y >= -0.06) { return sxz; }
  let t = max(0.0, (sy - floorY) / (-rd.y));
  return sxz + rd.xz * t;
}

fn lampWaveFocusRgb(
  lampPos : vec3f, sxz : vec2f, waterY : f32, floorY : f32, cell : f32,
  etaR : f32, etaG : f32, etaB : f32
) -> vec3f {
  var flatX : array<vec2f, 3>; var flatZ : array<vec2f, 3>;
  var waveX : array<vec2f, 3>; var waveZ : array<vec2f, 3>;
  let eta = vec3f(etaR, etaG, etaB);
  let chromatic = S.renderLod < 0.5;
  let first = select(1u, 0u, chromatic);
  let end = select(2u, 3u, chromatic);
  for (var k = 0u; k < 4u; k++) {
    let sgn = select(-1.0, 1.0, (k & 1u) == 0u);
    let isX = k < 2u;
    let s = sxz + select(vec2f(0.0, sgn * cell), vec2f(sgn * cell, 0.0), isX);
    let flatInc = normalize(vec3f(s.x - lampPos.x, waterY - lampPos.y, s.y - lampPos.z));
    let sy = waterY + hfHeightAt(s);
    let n = hfNormalAt(s);
    let inc = normalize(vec3f(s.x - lampPos.x, sy - lampPos.y, s.y - lampPos.z));
    for (var c = first; c < end; c++) {
      let flat = refractToPlaneXZ(s, waterY, flatInc, vec3f(0.0, 1.0, 0.0), floorY, eta[c]);
      let wave = refractToPlaneXZ(s, sy, inc, n, floorY, eta[c]);
      if (isX) { flatX[c] += flat * sgn; waveX[c] += wave * sgn; }
      else { flatZ[c] += flat * sgn; waveZ[c] += wave * sgn; }
    }
  }
  var focus = vec3f(1.0);
  for (var c = first; c < end; c++) {
    let flatArea = abs(flatX[c].x * flatZ[c].y - flatX[c].y * flatZ[c].x);
    let waveArea = abs(waveX[c].x * waveZ[c].y - waveX[c].y * waveZ[c].x);
    if (flatArea > 1e-6) {
      focus[c] = clamp(flatArea / max(waveArea, flatArea * 0.12), 0.45, 3.0);
    }
  }
  return select(vec3f(focus.g), focus, chromatic);
}

/** Foyer coloré des lampes sur le plan du hit : réfraction surface + Jacobien 2×2 + occlusion (AQ25-2). */
fn lampCaustics(hp : vec3f) -> vec3f {
  var acc = vec3f(1.0);
  let nL = lampN();
  if (nL == 0u) { return acc; }
  let hasSheet = hfAvailable();
  let waterY = ENV.hf.y;
  let iorG = clamp(S.ior, 1.01, 2.5);
  let iorR = max(iorG - 0.0040, 1.005);
  let iorB = iorG + 0.0055;
  let nGrid = max(ENV.hf.x, 2.0);
  let cell = max((ENV.bmax.x - ENV.bmin.x) / (nGrid - 1.0), 1.0);
  var add = vec3f(0.0);
  for (var i = 0u; i < nL; i++) {
    let a = lamps[i * 3u];
    let b = lamps[i * 3u + 1u];
    let col = lamps[i * 3u + 2u];
    if (b.x < 0.04) { continue; }
    // Néons (kind 3) et LEDs submersibles (kind 4) : lueur aquatique colorée sur fond & parois.
    if (a.w >= 2.5) {
      var src = a.xyz;
      if (a.w < 3.5) {
        let axis = neonAxis3D(b);
        src = a.xyz + axis * clamp(dot(hp - a.xyz, axis), -42.0, 42.0);
      }
      let dist = length(src - hp);
      let range = select(135.0, 155.0, a.w < 3.5);
      let att = b.x / (1.0 + (dist / range) * (dist / range));
      let ripple = select(1.0, 0.84 + 0.34 * clamp(1.0 + hfHeightAt(hp.xz) * 0.14, 0.35, 1.85), hasSheet);
      let vis = 1.0 - lampBlocked(hp, normalize(src - hp)) * 0.65;
      add += col.yzw * att * ripple * vis * select(0.95, 1.15, a.w < 3.5);
      continue;
    }
    let height = a.y - hp.y;
    if (height < 4.0) { continue; }
    var aim = b.yzw;
    if (dot(aim, aim) < 1e-6) { aim = vec3f(0.0, -1.0, 0.0); }
    else { aim = normalize(aim); }
    if (aim.y > -0.04) { continue; }
    if (hasSheet && a.y > waterY + 1.0 && hp.y < waterY - 0.5 && inTankXZ(hp, ENV.bmin.xyz, ENV.bmax.xyz)) {
      let sxz = solveFermatEntry(a.xyz, hp, waterY, iorG);
      // Four Jacobian taps each use hfNormalAt's centered +/-cell stencil.
      let margin = vec2f(2.0 * cell);
      if (all(sxz - margin >= ENV.bmin.xz) && all(sxz + margin <= ENV.bmax.xz)) {
        let entry = vec3f(sxz.x, waterY + hfHeightAt(sxz), sxz.y);
        var spot = 1.0;
        if (a.w < 1.5) {
          let toEntry = normalize(entry - a.xyz);
          let ang = degrees(acos(clamp(dot(toEntry, aim), -1.0, 1.0)));
          spot = 1.0 - smoothstep(col.x * 0.55, col.x, ang);
        }
        if (spot <= 0.001) { continue; }
        let occAir = lampBlocked(entry, normalize(a.xyz - entry));
        let occWater = lampBlocked(hp, normalize(entry - hp));
        let vis = 1.0 - max(occAir, occWater) * 0.85;
        let focusRgb = lampWaveFocusRgb(a.xyz, sxz, waterY, hp.y, cell, 1.0 / iorR, 1.0 / iorG, 1.0 / iorB);
        let dist = length(a.xyz - entry) + length(entry - hp);
        let att = b.x / (1.0 + (dist / 140.0) * (dist / 140.0));
        add += col.yzw * focusRgb * (att * spot * vis * 1.15);
        continue;
      }
    }
    let tLand = height / max(-aim.y, 0.04);
    let land = a.xyz + aim * tLand;
    let d2 = dot(land.xz - hp.xz, land.xz - hp.xz);
    let radius = max(height * 0.42, 18.0);
    let pool = exp(-d2 / max(radius * radius, 1.0));
    let dist = length(a.xyz - hp);
    let att = b.x / (1.0 + (dist / 140.0) * (dist / 140.0));
    var spot = 1.0;
    if (a.w < 1.5) {
      let toHp = hp - a.xyz;
      let ang = degrees(acos(clamp(dot(normalize(toHp), aim), -1.0, 1.0)));
      spot = 1.0 - smoothstep(col.x * 0.55, col.x, ang);
    }
    add += col.yzw * att * spot * pool * 1.15;
  }
  return clamp(acc + add, vec3f(0.55), vec3f(3.2));
}

fn projectToFloor(wpos : vec3f, floorY : f32) -> vec2f {
  let L = sunDir();
  let t = (wpos.y - floorY) / max(L.y, 0.08);
  let land = wpos - L * t;
  return land.xz;
}

fn solarSurfaceEntryXZ(hp : vec3f, L : vec3f, eta : f32) -> vec2f {
  let flatRd = refract(-L, vec3f(0.0, 1.0, 0.0), eta);
  let depth0 = max(ENV.hf.y - hp.y, 0.0);
  var entry = hp.xz - flatRd.xz * (depth0 / max(-flatRd.y, 0.10));
  if (inTankXZ(vec3f(entry.x, hp.y, entry.y), ENV.bmin.xyz, ENV.bmax.xyz)) {
    let depth1 = max(ENV.hf.y + hfHeightAt(entry) - hp.y, 0.0);
    entry = hp.xz - flatRd.xz * (depth1 / max(-flatRd.y, 0.10));
  }
  return entry;
}

/** Caustiques solaires par rétro-projection Snell + Jacobien 2×2 (Wallace 2010). */
fn sheetCausticsForIor(hp : vec3f, ior : f32) -> f32 {
  if (!hfAvailable()) { return 1.0; }
  let L = sunDir();
  if (L.y < 0.03 || hp.y >= ENV.hf.y - 0.5) { return 1.0; }
  let eta = 1.0 / max(ior, 1.01);
  let entry = solarSurfaceEntryXZ(hp, L, eta);
  if (!inTankXZ(vec3f(entry.x, hp.y, entry.y), ENV.bmin.xyz, ENV.bmax.xyz)) { return 1.0; }
  let nGrid = max(ENV.hf.x, 2.0);
  let cell = max((ENV.bmax.x - ENV.bmin.x) / (nGrid - 1.0), 1.0);
  var ex = vec2f(0.0); var ez = vec2f(0.0);
  for (var k = 0u; k < 4u; k++) {
    let sgn = select(-1.0, 1.0, (k & 1u) == 0u);
    let isX = k < 2u;
    let sxz = entry + select(vec2f(0.0, sgn * cell), vec2f(sgn * cell, 0.0), isX);
    let sy = ENV.hf.y + hfHeightAt(sxz);
    let n = hfNormalAt(sxz);
    let pt = refractToPlaneXZ(sxz, sy, -L, n, hp.y, eta);
    if (isX) { ex += pt * sgn; } else { ez += pt * sgn; }
  }
  return jacobianFocus2d(ex, vec2f(0.0), ez, vec2f(0.0), cell, 0.38, 2.6);
}

/** Caustiques corrélées à la nappe (canal vert / luminance). */
fn sheetCaustics(hp : vec3f) -> f32 {
  return sheetCausticsForIor(hp, S.ior);
}

fn tankCaustics(hp : vec3f) -> f32 {
  return tankCausticFromSheet(sheetCaustics(hp), S.wCaustics, causticSunFadeFrom(ENV.sun.y, ENV.light.x));
}

/** Dispersion chromatique spectrale Cauchy RGB autour de tankCaustics (1.0 sur eau plane/nuit). */
fn tankCausticsChroma(hp : vec3f) -> vec3f {
  let fade = causticSunFadeFrom(ENV.sun.y, ENV.light.x);
  if (!hfAvailable() || S.wCaustics <= 0.0 || fade <= 0.001 || S.renderLod > 0.5) {
    return vec3f(1.0);
  }
  let L = sunDir();
  if (L.y < 0.03 || hp.y >= ENV.hf.y - 0.5) { return vec3f(1.0); }
  let iorG = max(S.ior, 1.01);
  let etaG = 1.0 / iorG;
  let etaR = 1.0 / max(iorG - 0.0040, 1.005);
  let etaB = 1.0 / (iorG + 0.0055);
  let entry = solarSurfaceEntryXZ(hp, L, etaG);
  if (!inTankXZ(vec3f(entry.x, hp.y, entry.y), ENV.bmin.xyz, ENV.bmax.xyz)) { return vec3f(1.0); }
  let nGrid = max(ENV.hf.x, 2.0);
  let cell = max((ENV.bmax.x - ENV.bmin.x) / (nGrid - 1.0), 1.0);
  var exG = vec2f(0.0); var ezG = vec2f(0.0);
  var exR = vec2f(0.0); var ezR = vec2f(0.0);
  var exB = vec2f(0.0); var ezB = vec2f(0.0);
  for (var k = 0u; k < 4u; k++) {
    let sgn = select(-1.0, 1.0, (k & 1u) == 0u);
    let isX = k < 2u;
    let sxz = entry + select(vec2f(0.0, sgn * cell), vec2f(sgn * cell, 0.0), isX);
    let sy = ENV.hf.y + hfHeightAt(sxz);
    let n = hfNormalAt(sxz);
    let pG = refractToPlaneXZ(sxz, sy, -L, n, hp.y, etaG);
    let pR = refractToPlaneXZ(sxz, sy, -L, n, hp.y, etaR);
    let pB = refractToPlaneXZ(sxz, sy, -L, n, hp.y, etaB);
    if (isX) { exG += pG * sgn; exR += pR * sgn; exB += pB * sgn; }
    else     { ezG += pG * sgn; ezR += pR * sgn; ezB += pB * sgn; }
  }
  let fG = jacobianFocus2d(exG, vec2f(0.0), ezG, vec2f(0.0), cell, 0.38, 2.6);
  let fR = jacobianFocus2d(exR, vec2f(0.0), ezR, vec2f(0.0), cell, 0.38, 2.6);
  let fB = jacobianFocus2d(exB, vec2f(0.0), ezB, vec2f(0.0), cell, 0.38, 2.6);
  let cG = max(tankCausticFromSheet(fG, S.wCaustics, fade), 0.25);
  let cR = tankCausticFromSheet(fR, S.wCaustics, fade);
  let cB = tankCausticFromSheet(fB, S.wCaustics, fade);
  return clamp(vec3f(cR / cG, 1.0, cB / cG), vec3f(0.72), vec3f(1.35));
}

/** Lecture de la carte caustique forward-projected (filaments additifs RGB style threejs-water). */
fn sampleForwardCausticRgb(hp : vec3f) -> vec3f {
  let fade = causticSunFadeFrom(ENV.sun.y, ENV.light.x);
  if (!forwardCausticActive() || fade <= 0.001 || hp.y >= ENV.hf.y - 0.5) {
    return vec3f(1.0);
  }
  let L = sunDir();
  if (L.y < 0.04) { return vec3f(1.0); }
  let eta = 1.0 / max(S.ior, 1.01);
  let entry = solarSurfaceEntryXZ(hp, L, eta);
  let span = max(ENV.bmax.xz - ENV.bmin.xz, vec2f(1.0));
  let uv = (entry - ENV.bmin.xz) / span;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec3f(1.0); }
  let raw = textureSampleLevel(texCaustic, samp, uv, 0.0).rgb;
  let edge = smoothstep(0.0, 0.04, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  let amt = clamp(S.wCaustics, 0.0, 3.0) * fade * edge;
  // Center around 1.0 so flat water is neutral while focused filaments shine brightly.
  let focused = clamp(mix(vec3f(1.0), raw, clamp(amt * 0.72, 0.0, 1.45)), vec3f(0.32), vec3f(3.6));
  return focused;
}

/** SSFR : nappe heightfield si présente, jamais du vnoise ni du laplacien écran. */
fn termCaustics(hp : vec3f, n : vec3f) -> f32 {
  return tankCaustics(hp);
}

/** Foyer de la surface visible, relatif à une eau plane. Amount 0 ou nuit → 1. */
fn ssfrNormalFocus(n : vec3f) -> f32 {
  let fade = causticSunFadeFrom(ENV.sun.y, ENV.light.x);
  let amt = clamp(S.wCaustics, 0.0, 3.0);
  if (amt <= 0.0 || fade <= 0.0) { return 1.0; }
  var nn = n;
  if (nn.y < 0.0) { nn = -nn; }
  if (dot(nn, nn) < 1e-6) { return 1.0; }
  nn = normalize(nn);
  let L = sunDir();
  let eta = 1.0 / max(S.ior, 1.01);
  let bent = refract(-L, nn, eta);
  let flat = refract(-L, vec3f(0.0, 1.0, 0.0), eta);
  if (dot(bent, bent) < 1e-8 || dot(flat, flat) < 1e-8) { return 1.0; }
  let focus = max(dot(nn, L), 0.0) / max(abs(bent.y), 0.12);
  let focus0 = max(L.y, 0.0) / max(abs(flat.y), 0.12);
  let gain = clamp(focus / max(focus0, 0.05), 0.55, 2.4);
  return tankCausticFromSheet(gain, amt, fade);
}

fn rayBox(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f) -> f32 {
  let inv = 1.0 / max(abs(rd), vec3f(1e-6)) * sign(rd + vec3f(1e-9));
  let t0 = (cmin - ro) * inv;
  let t1 = (cmax - ro) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tmax < 0.0 || tmin > tmax) { return -1.0; }
  return select(tmin, tmax, tmin < 0.0);
}

fn boxNormal(p : vec3f, cmin : vec3f, cmax : vec3f) -> vec3f {
  let c = (cmin + cmax) * 0.5;
  let h = (cmax - cmin) * 0.5;
  let d = abs((p - c) / h);
  if (d.x >= d.y && d.x >= d.z) { return vec3f(sign(p.x - c.x), 0.0, 0.0); }
  if (d.y >= d.z)               { return vec3f(0.0, sign(p.y - c.y), 0.0); }
  return vec3f(0.0, 0.0, sign(p.z - c.z));
}

fn pbrMaterialView(p : vec3f, normal : vec3f, albedo : vec3f, roughness : f32, metallic : f32, V : vec3f) -> vec3f {
  var n = normalize(normal);
  if (dot(n, V) < 0.0) { n = -n; }
  let NoV = max(dot(n, V), 0.001);
  let r = clamp(roughness, 0.045, 1.0);
  let metal = clamp(metallic, 0.0, 1.0);
  let F0 = mix(vec3f(0.04), albedo, metal);
  let Fenv = F0 + (vec3f(1.0) - F0) * pow(1.0 - NoV, 5.0);
  let diffuseIbl = hdrEnv(n) * albedo * (1.0 - metal) * 0.34;
  let specularIbl = envSkyRough(reflect(-V, n), r) * Fenv * (0.55 + 0.45 * (1.0 - r));
  let directDiffuse = lampDiffuse(p, n) * albedo * (1.0 - metal) * 0.42;

  let L = sunDir();
  let H = normalize(L + V);
  let NoL = max(dot(n, L), 0.0);
  let NoH = max(dot(n, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let Fsun = F0 + (vec3f(1.0) - F0) * pow(1.0 - VoH, 5.0);
  let directSpec = ggxD(NoH, r) * ggxG(NoV, NoL, r) * Fsun
    / max(4.0 * NoV * NoL, 1e-4) * NoL * keyI();
  return diffuseIbl + specularIbl + directDiffuse + directSpec + lampSpec(p, n, -V) * Fenv;
}
fn pbrMaterial(p : vec3f, normal : vec3f, albedo : vec3f, roughness : f32, metallic : f32) -> vec3f {
  return pbrMaterialView(p, normal, albedo, roughness, metallic, normalize(R.camPos.xyz - p));
}

fn metalCol(p : vec3f, n : vec3f) -> vec3f {
  let brushed = 0.94 + 0.06 * vnoise(vec2f(p.y, atan2(p.z, p.x) * 18.0) * 0.035);
  return pbrMaterial(p, n, vec3f(0.42, 0.46, 0.52) * brushed, 0.24, 0.88);
}

fn frameCol(p : vec3f, n : vec3f) -> vec3f {
  let finish = 0.97 + 0.03 * vnoise(p.xz * 0.018);
  return pbrMaterial(p, n, vec3f(0.075, 0.080, 0.088) * finish, 0.31, 0.72);
}

fn plasterCol(hp : vec3f, n : vec3f) -> vec3f {
  var alb = select(vec3f(0.78, 0.76, 0.72), vec3f(0.88, 0.88, 0.86), abs(n.y) > 0.7);
  alb *= 0.98 + 0.02 * vnoise(hp.xz * 0.012 + hp.y * 0.008);
  return pbrMaterial(hp, n, alb, 0.92, 0.0);
}

fn apronCol(hp : vec3f, n : vec3f) -> vec3f {
  let alb = vec3f(0.085, 0.095, 0.112) * (0.96 + 0.04 * vnoise(hp.xz * 0.025));
  return pbrMaterial(hp, n, alb, 0.36, 0.24);
}

/** Murs / plafond du studio : plans loin derrière le bac, ignorés si la caméra est à l'extérieur. */
fn studioHit(ro : vec3f, rd : vec3f) -> f32 {
  let W = 580.0;
  let H = 420.0;
  let cam = R.camPos.xyz;
  var t = -1.0;
  if (cam.x < W - 10.0 && abs(rd.x) > 1e-4) {
    let tt = (W - ro.x) / rd.x;
    if (tt > 0.02 && (t < 0.0 || tt < t)) { t = tt; }
  }
  if (cam.x > -W + 10.0 && abs(rd.x) > 1e-4) {
    let tt = (-W - ro.x) / rd.x;
    if (tt > 0.02 && (t < 0.0 || tt < t)) { t = tt; }
  }
  if (cam.z < W - 10.0 && abs(rd.z) > 1e-4) {
    let tt = (W - ro.z) / rd.z;
    if (tt > 0.02 && (t < 0.0 || tt < t)) { t = tt; }
  }
  if (cam.z > -W + 10.0 && abs(rd.z) > 1e-4) {
    let tt = (-W - ro.z) / rd.z;
    if (tt > 0.02 && (t < 0.0 || tt < t)) { t = tt; }
  }
  if (cam.y < H - 10.0 && abs(rd.y) > 1e-4) {
    let tt = (H - ro.y) / rd.y;
    if (tt > 0.02 && (t < 0.0 || tt < t)) { t = tt; }
  }
  return t;
}

fn studioNormal(hp : vec3f) -> vec3f {
  let W = 580.0;
  let H = 420.0;
  let dxp = abs(hp.x - W);
  let dxm = abs(hp.x + W);
  let dzp = abs(hp.z - W);
  let dzm = abs(hp.z + W);
  let dy = abs(hp.y - H);
  let m = min(min(dxp, dxm), min(min(dzp, dzm), dy));
  if (dy <= m + 0.01) { return vec3f(0.0, -1.0, 0.0); }
  if (dxp <= m + 0.01) { return vec3f(-1.0, 0.0, 0.0); }
  if (dxm <= m + 0.01) { return vec3f(1.0, 0.0, 0.0); }
  if (dzp <= m + 0.01) { return vec3f(0.0, 0.0, -1.0); }
  return vec3f(0.0, 0.0, 1.0);
}

fn raySphere(ro : vec3f, rd : vec3f, c : vec3f, r : f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let disc = b * b - dot(oc, oc) + r * r;
  if (disc < 0.0) { return -1.0; }
  let t = -b - sqrt(disc);
  return select(-1.0, t, t > 0.002);
}

fn rayEllipsoid(ro : vec3f, rd : vec3f, c : vec3f, ax : vec3f, ay : vec3f, az : vec3f, rx : f32, ry : f32, rz : f32) -> f32 {
  let oc = ro - c;
  let o = vec3f(dot(oc, ax) / rx, dot(oc, ay) / ry, dot(oc, az) / rz);
  let d = vec3f(dot(rd, ax) / rx, dot(rd, ay) / ry, dot(rd, az) / rz);
  let A = dot(d, d);
  let B = 2.0 * dot(o, d);
  let Cq = dot(o, o) - 1.0;
  let disc = B * B - 4.0 * A * Cq;
  if (disc < 0.0 || A < 1e-12) { return -1.0; }
  let t = (-B - sqrt(disc)) / (2.0 * A);
  return select(-1.0, t, t > 0.002);
}
fn ellNormal(hp : vec3f, c : vec3f, ax : vec3f, ay : vec3f, az : vec3f, rx : f32, ry : f32, rz : f32) -> vec3f {
  let q = hp - c;
  return normalize(ax * (dot(q, ax) / (rx * rx)) + ay * (dot(q, ay) / (ry * ry)) + az * (dot(q, az) / (rz * rz)));
}

/** Ombre douce d'une sphère projetée vers le soleil. */
fn diskShadow(p : vec3f, c : vec3f, r : f32, L : vec3f) -> f32 {
  let toC = c - p;
  if (dot(toC, L) < 1.0) { return 0.0; }
  let t = dot(toC, L);
  let closest = p + L * t;
  let d = length(c - closest);
  return 1.0 - smoothstep(r * 0.72, r * 1.55, d);
}
fn bodyPos(i : u32) -> vec4f { return bodies[i * 4u]; }
fn bodyVel(i : u32) -> vec4f { return bodies[i * 4u + 1u]; }
fn bodyOm(i : u32) -> vec4f { return bodies[i * 4u + 2u]; }
fn bodyQuat(i : u32) -> vec4f { return bodies[i * 4u + 3u]; }
fn qRotate(q : vec4f, v : vec3f) -> vec3f {
  let u = q.xyz;
  return v + 2.0 * cross(u, cross(u, v) + q.w * v);
}
fn clusterScale(i : u32) -> f32 {
  let b = bodyPos(i);
  let r = max(abs(b.w), 8.0);
  var acc = 0.0;
  var nC = 0.0;
  let base = i * ${SOLID_PER_BODY}u;
  if (solidCount() < base + ${SOLID_PER_BODY}u) { return 1.0; }
  for (var k = 0u; k < ${SOLID_PER_BODY}u; k++) {
    let sp = solids[base + k];
    if (sp.w < 0.5) { continue; }
    acc += length(sp.xyz - b.xyz);
    nC += 1.0;
  }
  if (nC < 4.0) { return 1.0; }
  return clamp((acc / nC) / (r * 0.92), 0.68, 1.32);
}
fn bodyAxes(i : u32) -> mat3x3f {
  var q = bodyQuat(i);
  let qn2 = dot(q, q);
  if (!(qn2 > 1.0e-10) || qn2 > 1.0e10) { q = vec4f(0.0, 0.0, 0.0, 1.0); }
  else { q *= inverseSqrt(qn2); }
  var up = qRotate(q, vec3f(0.0, 1.0, 0.0));
  if (dot(up, up) < 1e-6) { up = vec3f(0.0, 1.0, 0.0); } else { up = normalize(up); }
  var fwd = qRotate(q, vec3f(0.0, 0.0, 1.0));
  if (dot(fwd, fwd) < 1e-6) { fwd = vec3f(0.0, 0.0, 1.0); } else { fwd = normalize(fwd); }
  var right = cross(up, fwd);
  if (dot(right, right) < 1e-6) { right = vec3f(1.0, 0.0, 0.0); } else { right = normalize(right); }
  fwd = normalize(cross(right, up));
  return mat3x3f(right, up, fwd);
}
fn bodySurfaceWorld(ro: vec3f, rd: vec3f, index: u32, r: f32) -> BodySurfaceHit {
  let b = bodyPos(index);
  let axes = bodyAxes(index);
  let delta = ro - b.xyz;
  let localRo = vec3f(dot(delta, axes[0]), dot(delta, axes[1]), dot(delta, axes[2]));
  let localRd = normalize(vec3f(dot(rd, axes[0]), dot(rd, axes[1]), dot(rd, axes[2])));
  let surface = bodySurfaceLocal(localRo, localRd, r, b.w > 0.0, bodyVel(index).w < 0.0);
  let n = surface.normal;
  return BodySurfaceHit(surface.distance, normalize(axes[0] * n.x + axes[1] * n.y + axes[2] * n.z), surface.albedo, surface.roughness);
}
fn occluderShadow(p : vec3f) -> f32 {
  let L = sunDir();
  var sh = 0.0;
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    if (abs(b.w) > 0.01) { sh = max(sh, diskShadow(p, b.xyz, abs(b.w), L)); }
  }
  let nRock = rockCount();
  for (var i = 0u; i < nRock; i++) {
    let rk = rocks[i];
    if (rk.w > 0.0) { sh = max(sh, diskShadow(p, rk.xyz, rk.w, L)); }
  }
  if (ENV.light.z > 0.5) {
    let nS = solidCount();
    for (var s = 0u; s < nS; s++) {
      let sp = solids[s];
      if (sp.w > 0.5) { sh = max(sh, diskShadow(p, sp.xyz, 6.0, L) * 0.45); }
    }
  }
  return clamp(sh, 0.0, 1.0);
}
/** Godrays bornés : 10 échantillons, occluders corps+rochers (pas le cluster). */
fn sunShafts(ro : vec3f, rd : vec3f, tmax : f32) -> vec3f {
  let L = sunDir();
  let align = pow(max(dot(rd, L), 0.0), 8.0) * smoothstep(0.0, 0.38, rd.y);
  if (align < 0.010) { return vec3f(0.0); }
  var acc = 0.0;
  let nS = 10.0;
  for (var i = 1; i <= 10; i++) {
    let t = max(tmax, 8.0) * (f32(i) - 0.28) / nS;
    let p = ro + rd * t;
    var sh = 0.0;
    let nBody = bodyCount();
    for (var b = 0u; b < nBody; b++) {
      let bd = bodyPos(b);
      if (abs(bd.w) > 0.01) { sh = max(sh, diskShadow(p, bd.xyz, abs(bd.w), L)); }
    }
    let nRock = rockCount();
    for (var k = 0u; k < nRock; k++) {
      let rk = rocks[k];
      if (rk.w > 0.0) { sh = max(sh, diskShadow(p, rk.xyz, rk.w, L)); }
    }
    acc += 1.0 - clamp(sh, 0.0, 1.0) * 0.82;
  }
  return vec3f(0.62, 0.84, 0.70) * align * (acc / nS) * 0.48 * keyI();
}
/** Godrays de lampes : 2 lampes × 5 échantillons, diskShadow (pas une shadow map). */
fn lampShafts(ro : vec3f, rd : vec3f, tmax : f32) -> vec3f {
  var outC = vec3f(0.0);
  let nL = min(lampN(), 2u);
  for (var i = 0u; i < nL; i++) {
    let a = lamps[i * 3u];
    let b = lamps[i * 3u + 1u];
    let colL = lamps[i * 3u + 2u];
    let toL = a.xyz - ro;
    let dist = length(toL);
    if (dist < 6.0 || b.x < 0.04) { continue; }
    let Ldir = toL / dist;
    let alignPow = select(11.0, 5.0, a.w >= 2.5);
    let align = pow(max(dot(rd, Ldir), 0.0), alignPow);
    if (align < 0.014) { continue; }
    var spot = 1.0;
    if (a.w < 1.5) {
      let aim = normalize(b.yzw);
      let ang = degrees(acos(clamp(dot(-Ldir, aim), -1.0, 1.0)));
      spot = 1.0 - smoothstep(colL.x * 0.55, colL.x, ang);
    }
    if (spot < 0.02) { continue; }
    var acc = 0.0;
    let nS = 5.0;
    for (var s = 1; s <= 5; s++) {
      let t = max(tmax, 8.0) * (f32(s) - 0.32) / nS;
      let p = ro + rd * t;
      acc += 1.0 - lampBlocked(p, normalize(a.xyz - p)) * 0.82;
    }
    let att = b.x / (1.0 + (dist / 180.0) * (dist / 180.0));
    outC += colL.yzw * align * (acc / nS) * select(0.24, 0.34, a.w >= 2.5) * att * spot;
  }
  return outC;
}

/** Intersection rayon–capsule (tube néon immersible). Renvoie (t, paramètre_axe), t < 0 si miss. */
fn rayCapsuleHit(ro : vec3f, rd : vec3f, pa : vec3f, pb : vec3f, ra : f32) -> vec2f {
  let ba = pb - pa;
  let oa = ro - pa;
  let baba = dot(ba, ba);
  let bard = dot(ba, rd);
  let baoa = dot(ba, oa);
  let rdoa = dot(rd, oa);
  let oaoa = dot(oa, oa);
  let a = baba - bard * bard;
  let b = baba * rdoa - baoa * bard;
  let c = baba * oaoa - baoa * baoa - ra * ra * baba;
  let h = b * b - a * c;
  if (h >= 0.0) {
    let t = (-b - sqrt(h)) / max(a, 1e-6);
    let y = baoa + t * bard;
    if (y > 0.0 && y < baba) { return vec2f(t, y / max(baba, 1e-6)); }
    let oc = select(ro - pb, oa, y <= 0.0);
    let b2 = dot(rd, oc);
    let c2 = dot(oc, oc) - ra * ra;
    let h2 = b2 * b2 - c2;
    if (h2 > 0.0) { return vec2f(-b2 - sqrt(h2), select(1.0, 0.0, y <= 0.0)); }
  }
  return vec2f(-1.0, 0.0);
}

/** Halo volumétrique analytique des néons (kind 3) et LEDs (kind 4) dans le volume d'eau. */
fn underwaterEmitterGlow(ro : vec3f, rd : vec3f, tLimit : f32) -> vec3f {
  var glow = vec3f(0.0);
  let nL = lampN();
  if (nL == 0u) { return glow; }
  for (var i = 0u; i < nL; i++) {
    let a = lamps[i * 3u];
    if (a.w < 2.5) { continue; }
    let b = lamps[i * 3u + 1u];
    let col = lamps[i * 3u + 2u];
    if (b.x < 0.04) { continue; }
    var d = 1e9;
    var tClosest = 0.0;
    if (a.w < 3.5) {
      let axis = neonAxis3D(b);
      let pa = a.xyz - axis * 42.0;
      let pb = a.xyz + axis * 42.0;
      let ba = pb - pa;
      let ao = ro - pa;
      let rr = dot(rd, rd);
      let bb = dot(ba, ba);
      let rb = dot(rd, ba);
      let det = max(rr * bb - rb * rb, 1e-4);
      let t = clamp((rb * dot(ba, ao) - bb * dot(rd, ao)) / det, 0.0, min(tLimit, 1200.0));
      let s = clamp((dot(ba, (ro + rd * t) - pa)) / max(bb, 1e-4), 0.0, 1.0);
      let qRay = ro + rd * t;
      let qSeg = pa + ba * s;
      d = length(qRay - qSeg);
      tClosest = t;
    } else {
      let t = clamp(dot(a.xyz - ro, rd), 0.0, min(tLimit, 1200.0));
      d = length((ro + rd * t) - a.xyz);
      tClosest = t;
    }
    if (tClosest > 2.0 && tClosest < tLimit + 18.0) {
      let rad = select(34.0, 44.0, a.w < 3.5);
      let core = exp(-d / (rad * 0.24)) * 0.34;
      let aura = exp(-d / rad) * 0.20;
      let spread = exp(-d / (rad * 2.4)) * 0.075;
      glow += col.yzw * (core + aura + spread) * min(b.x, 2.8);
    }
  }
  return glow;
}
fn bodyWaterY(world : vec3f) -> f32 {
  var waterY = waterLevelY(ENV.bmin.xyz, ENV.bmax.xyz);
  if (hfAvailable()) { waterY += hfHeightAt(world.xz); }
  return waterY;
}
fn bodyWaterContact(world : vec3f) -> f32 {
  var contact = 0.0;
  let waterY = bodyWaterY(world);
  let pixelWorld = 2.0 * length(world - R.camPos.xyz) * R.camPos.w / max(round(R.fwd.w), 1.0);
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let r = abs(b.w) * clusterScale(i);
    if (r <= 0.01) { continue; }
    let delta = world - b.xyz;
    if (dot(delta, delta) > r * r * 3.24) { continue; }
    let axes = bodyAxes(i);
    let local = vec3f(dot(delta, axes[0]), dot(delta, axes[1]), dot(delta, axes[2]));
    let board = bodyVel(i).w < 0.0;
    var distance = bodyVisualSdLocal(local, r, b.w > 0.0);
    if (board) { distance = surfboardSd(local, r); }
    // Même iso-contour pixel que heightfield : la bande monde allumait un
    // anneau SDF. La tolérance sdfWidth reste pour l’auto-occlusion mesh/SDF.
    let sdfWidth = max(max(1.0, r * 0.055), pixelWorld * 0.65);
    let contour = bodyContactIsoPx(distance, pixelWorld);
    if (contour <= 0.001) { continue; }
    // La bande SDF dépasse la géométrie visible : sans ce test une surface
    // arrière cachée dessine un halo détaché au-delà de la silhouette du corps.
    var localNormal = normalize(local);
    if (b.w > 0.0) { localNormal = duckNormalLocal(local, r); }
    if (board) { localNormal = surfboardNormal(local); }
    let normal = axes[0] * localNormal.x + axes[1] * localNormal.y + axes[2] * localNormal.z;
    let facing = smoothstep(0.0, 0.20, dot(normal, normalize(R.camPos.xyz - world)));
    if (facing <= 0.001) { continue; }
    if (R.camPos.y < waterY) {
      contact = max(contact, contour * facing * bodyWaterlineBand(world.y, waterY, r));
      continue;
    }
    // La hauteur médiane seule dessine des bandes détachées derrière une aile
    // ou près du bec. Projeter le point proche sur la géométrie visible permet
    // de partager le vrai franchissement corps/eau, avec auto-occlusion.
    let closest = world - normal * distance;
    let toClosest = closest - R.camPos.xyz;
    let closestDepth = length(toClosest);
    let closestRay = toClosest / max(closestDepth, 0.001);
    let originDelta = R.camPos.xyz - b.xyz;
    let localOrigin = vec3f(dot(originDelta, axes[0]), dot(originDelta, axes[1]), dot(originDelta, axes[2]));
    let localRay = vec3f(dot(closestRay, axes[0]), dot(closestRay, axes[1]), dot(closestRay, axes[2]));
    let visibleSurface = bodySurfaceLocal(localOrigin, localRay, r, b.w > 0.0, board);
    let visibleDepth = visibleSurface.distance;
    if (visibleDepth <= 0.02 || abs(visibleDepth - closestDepth) > sdfWidth * 2.0) { continue; }
    let visible = R.camPos.xyz + closestRay * visibleDepth;
    let forward = dot(toClosest, R.fwd.xyz);
    if (forward <= 0.02) { continue; }
    let ndc = vec2f(dot(toClosest, R.right.xyz) / R.right.w, dot(toClosest, R.up.xyz))
      / (forward * R.camPos.w) + taaJitterNdc();
    let closestUv = vec2f(ndc.x + 1.0, 1.0 - ndc.y) * 0.5;
    if (any(closestUv < vec2f(0.0)) || any(closestUv > vec2f(1.0))) { continue; }
    let visibleNormal = visibleSurface.normal;
    let worldNormal = axes[0] * visibleNormal.x + axes[1] * visibleNormal.y + axes[2] * visibleNormal.z;
    let surfaceContact = bodyScreenContact(visible, worldNormal, closestUv, closestRay, r, i, false).y;
    contact = max(contact, contour * facing * surfaceContact);
  }
  return contact;
}

/** Liquid representation used for body contact: the calm hybrid sheet and
 * airborne SSFR droplets follow the same classification as final shading. */
fn contactWaterDepth(uv: vec2f) -> f32 {
  let depth = sampleBilateralR(texSm, uv, 0.4, max(S.range, 0.5));
  if (!hfEnabled()) { return depth; }
  let rd = rdOf(ndcOf(uv));
  let sheet = hfRayHit(R.camPos.xyz, rd);
  if (sheet.w < 0.0 || !inTankXZ(sheet.xyz, ENV.bmin.xyz, ENV.bmax.xyz)) { return depth; }
  let world = R.camPos.xyz + rd * depth;
  let sheetY = ENV.hf.y + hfHeightAt(world.xz);
  if (depth > 0.4 && hybridAirborneSplash(depth, sheet.w, world.y, sheetY, S.ptR)) { return depth; }
  return sheet.w;
}

/** The same visible-mesh crossing shades both body and liquid materials. */
fn bodyScreenContact(hp: vec3f, normal: vec3f, uv: vec2f, rd: vec3f, r: f32, index: u32, under: bool) -> vec2f {
  let waterY = bodyWaterY(hp);
  let fallback = vec2f(bodyWetMask(hp.y, waterY, r), bodyWaterlineBand(hp.y, waterY, r));
  if (under) { return fallback; }
  let depth = contactWaterDepth(uv);
  if (depth <= 0.4 || !inTankLiquid(posFromDepth(uv, depth), ENV.bmin.xyz, ENV.bmax.xyz)) { return fallback; }
  let bodyDepth = length(hp - R.camPos.xyz);
  let gap = depth - bodyDepth;
  let slope = max(abs(rd.y), 0.20);
  let pixelWorld = 2.0 * bodyDepth * R.camPos.w / max(round(R.fwd.w), 1.0);
  var contact = bodyContactIsoPx(gap, pixelWorld);
  let body = bodyPos(index);
  let axes = bodyAxes(index);
  let localOriginDelta = R.camPos.xyz - body.xyz;
  let localOrigin = vec3f(dot(localOriginDelta, axes[0]), dot(localOriginDelta, axes[1]), dot(localOriginDelta, axes[2]));
  let board = bodyVel(index).w < 0.0;
  let pixel = 1.5 / max(round(vec2f(R.up.w, R.fwd.w)), vec2f(1.0));
  let diagonal = pixel * 0.70710678;
  let offsets = array<vec2f, 8>(
    vec2f(pixel.x, 0.0), vec2f(-pixel.x, 0.0), vec2f(0.0, pixel.y), vec2f(0.0, -pixel.y),
    diagonal, -diagonal, vec2f(diagonal.x, -diagonal.y), vec2f(-diagonal.x, diagonal.y)
  );
  for (var i = 0u; i < 8u; i++) {
    let neighborUv = uv + offsets[i];
    let neighborRay = rdOf(ndcOf(neighborUv));
    let neighborWater = contactWaterDepth(neighborUv);
    if (neighborWater <= 0.4) { continue; }
    // A tangent-plane rejection is not conservative near a concave silhouette.
    // Use the first visible surface for both sides of the crossing.
    let localNeighbor = vec3f(dot(neighborRay, axes[0]), dot(neighborRay, axes[1]), dot(neighborRay, axes[2]));
    let exactBody = bodyTraceLocal(localOrigin, localNeighbor, r, body.w > 0.0, board);
    if (exactBody <= 0.02) { continue; }
    let neighborGap = neighborWater - exactBody;
    if (gap * neighborGap > 0.0) { continue; }
    // Depth can jump by tens of world units at displaced water. Its linear
    // gap ratio is not the screen distance to that jump. Locate the interface
    // in pixels before applying the fixed contact width.
    var lo = uv;
    var hi = neighborUv;
    var loGap = gap;
    var valid = true;
    for (var refine = 0u; refine < 6u; refine++) {
      let mid = (lo + hi) * 0.5;
      let midRay = rdOf(ndcOf(mid));
      let midWater = contactWaterDepth(mid);
      let localMid = vec3f(dot(midRay, axes[0]), dot(midRay, axes[1]), dot(midRay, axes[2]));
      let midBody = bodyTraceLocal(localOrigin, localMid, r, body.w > 0.0, board);
      if (midWater <= 0.4 || midBody <= 0.02) { valid = false; break; }
      let midGap = midWater - midBody;
      if ((midGap < 0.0) == (loGap < 0.0)) { lo = mid; loGap = midGap; }
      else { hi = mid; }
    }
    if (valid) {
      let distancePx = length(((lo + hi) * 0.5 - uv) * round(vec2f(R.up.w, R.fwd.w)));
      contact = max(contact, bodyContactIsoPx(distancePx, 1.0));
    }
  }
  let wet = 1.0 - smoothstep(-r * 0.23, r * 0.36, gap * slope);
  return vec2f(wet, contact);
}

fn bodyWakeFoam(world : vec3f) -> f32 {
  var f = 0.0;
  let waterY = bodyWaterY(world);
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let r = abs(b.w) * clusterScale(i);
    if (r <= 0.01) { continue; }
    let axes = bodyAxes(i);
    f = max(f, bodyDirectedWake(world, b.xyz, r, bodyVel(i).xyz, axes[2], waterY));
  }
  return f;
}
fn wallMeniscus(world : vec3f, bmin : vec3f, bmax : vec3f) -> f32 {
  let dx = min(world.x - bmin.x, bmax.x - world.x);
  let dz = min(world.z - bmin.z, bmax.z - world.z);
  let wall = 1.0 - smoothstep(0.6, 8.5, min(dx, dz));
  let yBand = 1.0 - smoothstep(5.0, 18.0, abs(world.y - waterLevelY(bmin, bmax)));
  return wall * yBand;
}

fn foamUnion(a : f32, b : f32) -> f32 {
  let aa = clamp(a, 0.0, 1.0);
  let bb = clamp(b, 0.0, 1.0);
  return 1.0 - (1.0 - aa) * (1.0 - bb);
}

fn slab(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f, best : f32) -> f32 {
  let t = rayBox(ro, rd, cmin, cmax);
  if (t > 0.0 && (best < 0.0 || t < best)) { return t; }
  return best;
}

fn cutaway(outward : vec3f, wallC : vec3f, cam : vec3f) -> bool {
  // Mur dont l'extérieur contient la caméra : on le retire (bac ouvert façon aquarium).
  if (ENV.sun.z > 0.5) { return false; }
  return dot(outward, cam - wallC) > 12.0;
}

fn tankWall(ro : vec3f, rd : vec3f, bmin : vec3f, bmax : vec3f) -> f32 {
  let cam = R.camPos.xyz;
  let midY = (bmin.y + bmax.y) * 0.5;
  let midX = (bmin.x + bmax.x) * 0.5;
  let midZ = (bmin.z + bmax.z) * 0.5;
  var t = -1.0;
  if (!cutaway(vec3f(-1.0, 0.0, 0.0), vec3f(bmin.x, midY, midZ), cam)) {
    t = slab(ro, rd, vec3f(bmin.x - WALL, bmin.y, bmin.z - WALL), vec3f(bmin.x, bmax.y, bmax.z + WALL), t);
  }
  if (!cutaway(vec3f(1.0, 0.0, 0.0), vec3f(bmax.x, midY, midZ), cam)) {
    t = slab(ro, rd, vec3f(bmax.x, bmin.y, bmin.z - WALL), vec3f(bmax.x + WALL, bmax.y, bmax.z + WALL), t);
  }
  if (!cutaway(vec3f(0.0, 0.0, -1.0), vec3f(midX, midY, bmin.z), cam)) {
    t = slab(ro, rd, vec3f(bmin.x, bmin.y, bmin.z - WALL), vec3f(bmax.x, bmax.y, bmin.z), t);
  }
  if (!cutaway(vec3f(0.0, 0.0, 1.0), vec3f(midX, midY, bmax.z), cam)) {
    t = slab(ro, rd, vec3f(bmin.x, bmin.y, bmax.z), vec3f(bmax.x, bmax.y, bmax.z + WALL), t);
  }
  return t;
}

/** Verre en overlay : ne pas écrire tHit avant l'eau, sinon le bac fermé masque le liquide. */
fn applyGlass(ro : vec3f, rd : vec3f, bmin : vec3f, bmax : vec3f, tGlass : f32, tHit : f32, colIn : vec3f) -> vec3f {
  if (tGlass <= 0.02 || tGlass >= tHit) { return colIn; }
  let hp = ro + rd * tGlass;
  var n = boxNormal(hp, bmin - vec3f(WALL, 0.0, WALL), bmax + vec3f(WALL, 0.0, WALL));
  if (dot(n, rd) > 0.0) { n = -n; }
  let localWater = waterLevelY(bmin, bmax) + select(0.0, hfHeightAt(hp.xz), hfAvailable());
  let wetPane = hp.y <= localWater + 1.5;
  let cameraWetBlend = cameraWaterBlend(ro, bmin, bmax);
  let cosI = clamp(abs(dot(n, -rd)), 0.0, 1.0);
  // Air/verre : F0≈4 %. Eau/verre : F0≈0,36 %. L'ancien overlay allait
  // jusqu'à 64 % d'opacité et fabriquait la grosse frange blanche du bassin.
  let f0 = mix(0.04, 0.0036, cameraWetBlend);
  let primaryF = f0 + (1.0 - f0) * pow(1.0 - cosI, 5.0);
  // La face opposée touche l'eau sous la ligne d'eau lorsque la caméra est
  // dans l'air, et touche l'air lorsque la caméra est immergée. Les deux
  // interfaces restent donc présentes, dans les deux sens de traversée.
  let secondaryF0 = mix(select(0.04, 0.0036, wetPane), 0.04, cameraWetBlend);
  let secondaryF = secondaryF0 + (1.0 - secondaryF0) * pow(1.0 - cosI, 5.0);
  let F = clamp(1.0 - (1.0 - primaryF) * (1.0 - secondaryF), 0.0, 0.88);
  // Épaisseur physique du verre flotté (n=1.52, Beer-Lambert) + arêtes/tranche émeraude.
  let topRim = 1.0 - smoothstep(0.5, 4.0, abs(hp.y - bmax.y));
  let cornerDist = max(
    min(abs(hp.x - (bmin.x - WALL)), abs(hp.x - (bmax.x + WALL))),
    min(abs(hp.z - (bmin.z - WALL)), abs(hp.z - (bmax.z + WALL)))
  );
  let cornerEdge = 1.0 - smoothstep(1.0, WALL * 1.15, cornerDist);
  let edgeFactor = max(topRim, cornerEdge * 0.72);
  let waterline = 1.0 - smoothstep(0.4, 3.8, abs(hp.y - localWater));
  let tint = glassSlabTransmittance(cosI, WALL, edgeFactor);
  let trans = colIn * tint;
  let glass = mix(trans, envMap(reflect(rd, n)), F);
  let spec = pow(max(dot(reflect(rd, n), sunDir()), 0.0), 180.0);
  let dayFactor = smoothstep(0.22, 0.65, keyI());
  let nightFactor = 1.0 - dayFactor;
  let rDir = reflect(rd, n);
  let winRefl = smoothstep(0.35, 0.85, dot(rDir, normalize(vec3f(-0.78, 0.34, 0.52)))) * dayFactor;
  let roomRefl = smoothstep(0.25, 0.88, dot(rDir, normalize(vec3f(0.74, 0.28, -0.60)))) * nightFactor;
  let rimGlow = vec3f(0.05, 0.32, 0.27) * edgeFactor * (0.42 + 0.58 * primaryF) * max(keyI(), 0.25);
  let meniscusGlint = vec3f(0.38, 0.78, 0.90) * waterline * (0.18 + 0.36 * primaryF) * max(keyI(), 0.22);
  let roomGlint = (vec3f(0.22, 0.27, 0.32) * winRefl + vec3f(0.30, 0.18, 0.08) * roomRefl) * primaryF;
  return glass + vec3f(0.32, 0.38, 0.42) * spec * primaryF + rimGlow + meniscusGlint + roomGlint;
}

fn selBody(i : u32) -> bool { return abs(ENV.sun.w - (f32(i) + 1.0)) < 0.45; }
fn selRock(i : u32) -> bool { return abs(ENV.sun.w - (10.0 + f32(i))) < 0.45; }
fn selTap() -> bool { return abs(ENV.sun.w - 50.0) < 0.45; }
fn selLamp(i : u32) -> bool { return abs(ENV.sun.w - (80.0 + f32(i))) < 0.45; }
fn selRim(n : vec3f, rd : vec3f, on : bool) -> vec3f {
  if (!on) { return vec3f(0.0); }
  let fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.4);
  return vec3f(0.22, 0.82, 1.0) * (0.18 + 0.82 * fres);
}

/** Réflexion de scène : mêmes surfaces orientées et matériaux que la vue
 * directe, avec l'environnement préfiltré lorsqu'aucun objet n'est touché. */
fn ssrScene(ro : vec3f, rd : vec3f, tmax : f32, roughness : f32) -> vec3f {
  var tHit = tmax;
  var col = envSkyRough(rd, roughness);
  var hit = false;
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let r0 = abs(b.w);
    if (r0 < 0.01) { continue; }
    let duck = b.w > 0.0;
    let r = r0 * clusterScale(i);
    let surface = bodySurfaceWorld(ro, rd, i, r);
    let t = surface.distance;
    if (t > 0.04 && t < tHit) {
      tHit = t;
      hit = true;
      let hp = ro + rd * t;
      var n = surface.normal;
      if (dot(n, rd) > 0.0) { n = -n; }
      let wet = bodyWetMask(hp.y, bodyWaterY(hp), r);
      let albedo = mix(surface.albedo, surface.albedo * vec3f(0.32, 0.48, 0.55), wet * 0.68);
      let bodyRoughness = mix(surface.roughness, 0.12, wet * 0.72);
      col = pbrMaterialView(hp, n, albedo, bodyRoughness, 0.02, -rd);
    }
  }
  // The high spout lies beyond the old 240-unit near-object reflection range.
  // A nearer reflected body still occludes it along this same reflected ray.
  let tapHit = sceneAssetSurface(ro, rd, select(max(tmax, 1000.0), tHit, hit));
  if (tapHit.distance > 0.04) {
    tHit = tapHit.distance;
    col = sceneAssetMaterial(tapHit, rd, sunDir(), keyI(), fillI());
    hit = true;
  }
  if (!hit) { return envSkyRough(rd, roughness); }
  return col;
}

/** Lèvre d'écume sur le plan de coupe (bac ouvert). */
fn cutPlaneFoam(world : vec3f, bmin : vec3f, bmax : vec3f) -> f32 {
  if (ENV.sun.z > 0.5) { return 0.0; }
  let cam = R.camPos.xyz;
  let midY = (bmin.y + bmax.y) * 0.5;
  let midX = (bmin.x + bmax.x) * 0.5;
  let midZ = (bmin.z + bmax.z) * 0.5;
  var d = 1e5;
  if (cutaway(vec3f(-1.0, 0.0, 0.0), vec3f(bmin.x, midY, midZ), cam)) { d = min(d, abs(world.x - bmin.x)); }
  if (cutaway(vec3f(1.0, 0.0, 0.0), vec3f(bmax.x, midY, midZ), cam)) { d = min(d, abs(world.x - bmax.x)); }
  if (cutaway(vec3f(0.0, 0.0, -1.0), vec3f(midX, midY, bmin.z), cam)) { d = min(d, abs(world.z - bmin.z)); }
  if (cutaway(vec3f(0.0, 0.0, 1.0), vec3f(midX, midY, bmax.z), cam)) { d = min(d, abs(world.z - bmax.z)); }
  let inY = step(bmin.y - 2.0, world.y) * step(world.y, bmax.y + 2.0);
  // A cut boundary only meets the free surface near the local waterline.
  // The former inY-only mask painted foam down the whole submerged wall.
  let surfaceBand = 1.0 - smoothstep(5.0, 18.0, abs(world.y - bodyWaterY(world)));
  return (1.0 - smoothstep(0.5, 12.0, d)) * inY * surfaceBand;
}

fn inTankXZ(p : vec3f, bmin : vec3f, bmax : vec3f) -> bool {
  return p.x >= bmin.x && p.x <= bmax.x && p.z >= bmin.z && p.z <= bmax.z;
}

/** Liquide visible : intérieur du bac, plus le filet du robinet au-dessus du bord. */
fn inTankLiquid(p : vec3f, bmin : vec3f, bmax : vec3f) -> bool {
  if (p.x < bmin.x || p.x > bmax.x || p.z < bmin.z || p.z > bmax.z) { return false; }
  if (p.y < bmin.y) { return false; }
  if (p.y <= bmax.y + 3.0) { return true; }
  if (ENV.tap.w < 0.5 || p.y > bmax.y + 90.0) { return false; }
  let npos = ENV.tap.xyz + vec3f(0.0, -24.0, -38.0);
  let d = p.xz - npos.xz;
  return dot(d, d) < 484.0;
}

fn ndcOf(uvFb : vec2f) -> vec2f {
  return vec2f(uvFb.x, 1.0 - uvFb.y) * 2.0 - 1.0;
}
fn taaJitterNdc() -> vec2f {
  let size = max(round(vec2f(R.up.w, R.fwd.w)), vec2f(1.0));
  let jitterPx = vec2f(R.up.w, R.fwd.w) - size;
  return jitterPx * 2.0 / size;
}
fn rdOf(ndc : vec2f) -> vec3f {
  let tanF = R.camPos.w;
  let aspect = R.right.w;
  let rayNdc = ndc - taaJitterNdc();
  return normalize(R.fwd.xyz + R.right.xyz * rayNdc.x * tanF * aspect + R.up.xyz * rayNdc.y * tanF);
}
fn posFromDepth(uvFb : vec2f, depth : f32) -> vec3f {
  return R.camPos.xyz + rdOf(ndcOf(uvFb)) * depth;
}

/** Upsample bilatéral 2×2 : préserve les silhouettes d'un champ demi-résolution. */
fn sampleBilateralR(tex: texture_2d<f32>, uv: vec2f, empty: f32, lim: f32) -> f32 {
  let dim = vec2f(textureDimensions(tex));
  let p = uv * dim - vec2f(0.5);
  let f = fract(p);
  // textureGather retourne les quatre mêmes texels que l'ancien double
  // parcours 2x2 : BL, BR, TR, TL pour les poids ci-dessous.
  let samples = textureGather(0, tex, samp, uv);
  let weights = vec4f(
    (1.0 - f.x) * f.y,
    f.x * f.y,
    f.x * (1.0 - f.y),
    (1.0 - f.x) * (1.0 - f.y)
  );
  var guide = 0.0;
  var gScore = -1.0;
  for (var i = 0u; i < 4u; i++) {
    let s = samples[i];
    let w = weights[i];
    if (s > empty && w >= gScore) { guide = s; gScore = w; }
  }
  if (gScore < 0.0) { return 0.0; }
  var acc = 0.0;
  var wsum = 0.0;
  let rangeLim = max(lim, 0.5);
  for (var i = 0u; i < 4u; i++) {
    let s = samples[i];
    if (s <= empty) { continue; }
    let gate = 1.0 - smoothstep(rangeLim * 0.35, rangeLim, abs(s - guide));
    let w = weights[i] * gate;
    acc += s * w;
    wsum += w;
  }
  if (wsum < 1e-4) { return guide; }
  return acc / wsum;
}

// Depth and provenance travel together. The categorical clipping owner is
// selected from one texel; only depths of that same owner are interpolated.
fn sampleSurfaceField(tex: texture_2d<f32>, uv: vec2f, lim: f32) -> vec3f {
  let dim = vec2i(textureDimensions(tex));
  let p = uv * vec2f(dim) - vec2f(0.5);
  let base = vec2i(floor(p));
  let f = fract(p);
  let offsets = array<vec2i, 4>(vec2i(0, 0), vec2i(1, 0), vec2i(0, 1), vec2i(1, 1));
  let weights = array<f32, 4>((1.0-f.x)*(1.0-f.y), f.x*(1.0-f.y), (1.0-f.x)*f.y, f.x*f.y);
  var values: array<vec4f, 4>;
  var guide = vec4f(0.0);
  var score = -1.0;
  for (var i = 0u; i < 4u; i++) {
    values[i] = textureLoad(tex, clamp(base + offsets[i], vec2i(0), dim - 1), 0);
    if (values[i].r > 0.4 && weights[i] >= score) { guide = values[i]; score = weights[i]; }
  }
  if (score < 0.0) { return vec3f(0.0); }
  let owner = clamp(round(guide.b), 0.0, 2.0);
  var depth = 0.0;
  var weight = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let value = values[i];
    if (value.r <= 0.4 || round(value.b) != owner) { continue; }
    let w = weights[i] * (1.0 - smoothstep(max(lim, 0.5)*0.35, max(lim, 0.5), abs(value.r-guide.r)));
    depth += value.r*w; weight += w;
  }
  return vec3f(select(guide.r, depth/max(weight, 1e-4), weight > 1e-4), clamp(guide.g, 0.0, 1.0), owner);
}

struct ResolvedSurface {
  valid: bool,
  depth: f32,
  point: vec3f,
  sheetWeight: f32,
  splash: f32,
  owner: f32,
  rawWeight: f32,
  simpleSheet: bool,
}
fn resolveSurface(ro: vec3f, rd: vec3f, raw: vec3f, filtered: vec3f, opaqueDepth: f32) -> ResolvedSurface {
  let bmin = ENV.bmin.xyz;
  let bmax = ENV.bmax.xyz;
  let rawPoint = ro + rd * raw.x;
  let wallDistance = min(min(rawPoint.x-bmin.x, bmax.x-rawPoint.x), min(rawPoint.z-bmin.z, bmax.z-rawPoint.z));
  let boundaryUse = (1.0-smoothstep(0.5,10.0,wallDistance))*smoothstep(1.5,16.0,abs(filtered.x-raw.x));
  let sameOwner = raw.z == filtered.z;
  let rawWeight = select(1.0, max(boundaryUse, raw.y), sameOwner);
  let depth = mix(filtered.x, raw.x, rawWeight);
  let point = ro + rd*depth;
  let sheetY = bodyWaterY(point);
  // Exact solid clips (1) and locally certified bulk wall support (2) are
  // volume boundaries, never the exposed cap of an air interface.
  let solidContact = raw.z > 0.5;
  // The optical bulk was already entered through this wet solid face. A later
  // particle cap still inside that bulk cannot create a second air entry.
  // A dry wall entry, the open top, and a free hit before the tank stay free.
  let tankInterval = rayAabbInterval(ro,rd,bmin,bmax);
  let entry = ro + rd*tankInterval.x;
  let solidEntry = min(min(abs(entry.x-bmin.x),abs(entry.x-bmax.x)),
    min(min(abs(entry.z-bmin.z),abs(entry.z-bmax.z)),abs(entry.y-bmin.y))) < 0.02;
  let wetEntry = tankInterval.y > tankInterval.x && tankInterval.x > 0.08
    && tankInterval.x < depth-0.02 && solidEntry
    && entry.y >= bmin.y && entry.y < bodyWaterY(entry);
  let internalCap = hfAvailable() && wetEntry && inTankXZ(point,bmin,bmax)
    && point.y > bmin.y && point.y < sheetY;
  let candidate = raw.x > 0.4 && filtered.x > 0.4 && inTankLiquid(point,bmin,bmax)
    && !solidContact && !internalCap;
  var result = ResolvedSurface(candidate && depth < opaqueDepth, depth, point, 0.0, 1.0, raw.z, rawWeight, false);
  let underwater = camUnderwater(ro, bmin, bmax);
  if (hfEnabled() || underwater || ((solidContact || internalCap) && hfAvailable())) {
    var sheet = vec4f(0.0, 0.0, 0.0, -1.0);
    if (hfAvailable()) { sheet = hfRayHit(ro,rd); }
    else if (rd.y > 1e-8) {
      let t = (waterLevelY(bmin,bmax)-ro.y)/rd.y;
      sheet = vec4f(ro+rd*t,t);
    }
    let sheetOk = sheet.w >= 0.0 && sheet.w < opaqueDepth && inTankXZ(sheet.xyz,bmin,bmax);
    if (sheetOk && (!candidate || !hybridAirborneSplash(depth,sheet.w,point.y,sheetY,S.ptR))) {
      result = ResolvedSurface(true,sheet.w,sheet.xyz,1.0,0.0,0.0,0.0,underwater || !candidate);
    } else if (!sheetOk && point.y-sheetY <= hybridOnSheetBand(S.ptR)) {
      result.valid = false;
    }
  }
  return result;
}

/** Niveau de la surface libre : heightfield si actif, sinon estimation
 *  volumique CPU (ENV.hf.w) ; repli sur le haut du bac si rien n'est fourni. */
fn waterLevelY(bmin : vec3f, bmax : vec3f) -> f32 {
  if (hfAvailable()) { return ENV.hf.y; }
  if (ENV.hf.w > bmin.y + 0.5) { return min(ENV.hf.w, bmax.y); }
  return bmax.y - 2.0;
}
/** Fondu sur 10 unités autour de la surface : les termes volumiques entrent
 * progressivement pendant que la caméra franchit l'interface. */
fn cameraWaterBlend(cam : vec3f, bmin : vec3f, bmax : vec3f) -> f32 {
  if (!inTankXZ(cam, bmin, bmax) || cam.y <= bmin.y + 2.0) { return 0.0; }
  let waterY = waterLevelY(bmin, bmax);
  return 1.0 - smoothstep(waterY - 6.0, waterY + 4.0, cam.y);
}
/** Caméra immergée = sous la surface libre, pas simplement dans la boîte du bac
 *  (sinon brouillard, Beer et poussières s'appliquaient aussi au-dessus de l'eau). */
fn camUnderwater(cam : vec3f, bmin : vec3f, bmax : vec3f) -> bool {
  return inTankXZ(cam, bmin, bmax) && cam.y > bmin.y && cam.y < bodyWaterY(cam);
}

// The transition blend affects continuous effects, never the incident IOR.
// In particular, an outside camera can reach the underside after crossing
// a transparent wall; an airborne drop seen from below still starts in air.
struct WaterInterface {
  normal: vec3f,
  eta: f32,
  cosI: f32,
  k: f32,
  waterToAir: bool,
  direction: vec3f,
}
fn resolveWaterInterface(world: vec3f, shadingNormal: vec3f, rd: vec3f, bmin: vec3f, bmax: vec3f) -> WaterInterface {
  let incident = world - rd * 0.05;
  // SSFR may place its top skin below the guide. Being inside that guide is
  // insufficient to identify an exit: use its geometric normal toward air,
  // before face orientation or reconstruction changes to the shading normal.
  var airNormal = vec3f(0.0, 1.0, 0.0);
  if (hfAvailable()) { airNormal = hfNormalAt(world.xz); }
  let waterToAir = inTankXZ(incident, bmin, bmax)
    && incident.y > bmin.y && incident.y < bodyWaterY(incident)
    && dot(rd, airNormal) > 0.0;
  return waterInterfaceForSide(shadingNormal,rd,waterToAir);
}
fn waterInterfaceForSide(shadingNormal: vec3f, rd: vec3f, waterToAir: bool) -> WaterInterface {
  var n = normalize(shadingNormal);
  if (dot(n, -rd) < 0.0) { n = -n; }
  let eta = select(1.0 / max(S.ior, 1.01), max(S.ior, 1.01), waterToAir);
  let cosI = clamp(dot(n, -rd), 0.0, 1.0);
  let k = 1.0 - eta * eta * (1.0 - cosI * cosI);
  var direction = reflect(rd, n);
  if (k > 0.0) { direction = normalize(eta * rd + (eta * cosI - sqrt(k)) * n); }
  return WaterInterface(n, eta, cosI, k, waterToAir, direction);
}
fn resolvePrimaryWaterInterface(world: vec3f, shadingNormal: vec3f, rd: vec3f, bmin: vec3f, bmax: vec3f, depth: f32) -> WaterInterface {
  // A zero primary hit exists only for a certified entry from the exact air
  // boundary. An offset sample across another cell cannot turn it into TIR.
  if (depth == 0.0) { return waterInterfaceForSide(shadingNormal,rd,false); }
  return resolveWaterInterface(world,shadingNormal,rd,bmin,bmax);
}

fn viewBeer(dist : f32) -> vec3f {
  let t = max(dist, 0.0) * 0.022 * max(S.wBeer, 0.0);
  return exp(-vec3f(S.sigmaR * 1.40, S.sigmaG * 1.05, S.sigmaB * 0.62) * t * 14.0);
}
fn underwaterScatter(rd : vec3f) -> vec3f {
  let upward = smoothstep(-0.72, 0.78, rd.y);
  let sunPhase = pow(max(dot(rd, sunDir()), 0.0), 10.0) * keyI();
  let base = mix(vec3f(0.008, 0.036, 0.066), vec3f(0.020, 0.086, 0.132), upward);
  return base + vec3f(0.018, 0.030, 0.024) * sunPhase;
}
/** Variation volumique continue : suffisamment large pour donner de la
 * profondeur, sans réintroduire les gros paquets de particules visuels. */
fn underwaterVolumeVariation(ro : vec3f, rd : vec3f, dist : f32) -> vec3f {
  let path = min(max(dist, 0.0), 420.0);
  let pMid = ro + rd * path * 0.55;
  let wave = 0.5 + 0.5 * sin(
    pMid.x * 0.031 + pMid.z * 0.024
    + sin(pMid.z * 0.013 - ENV.bmax.w * 0.12) * 1.7
  );
  let focused = pow(clamp(wave, 0.0, 1.0), 5.0)
    * exp(-max(waterLevelY(ENV.bmin.xyz, ENV.bmax.xyz) - pMid.y, 0.0) * 0.007);
  let broad = 0.5 + 0.5 * sin(
    pMid.x * 0.019 + pMid.z * 0.015 + ENV.bmax.w * 0.10
  ) * sin(pMid.y * 0.044 - pMid.z * 0.011);
  let reach = 1.0 - exp(-path * 0.012);
  return (vec3f(0.020, 0.060, 0.086) * focused
    + vec3f(0.006, 0.020, 0.030) * broad) * reach;
}
fn motes(ro : vec3f, rd : vec3f, tmax : f32) -> vec3f {
  var acc = 0.0;
  // Petits volumes locaux, pas une valeur constante par cellule : le précédent
  // hash créait des plaques de plusieurs dizaines de pixels sous l'eau.
  let tq = floor(ENV.bmax.w * 3.0) * 0.35;
  for (var i = 1; i <= 6; i++) {
    let t = max(tmax, 8.0) * (f32(i) - 0.18) / 6.0;
    let p = ro + rd * t;
    let cell = max(t * 0.010, 0.30);
    let q = p / cell;
    let id = floor(q);
    let seed = hash21(id.xz + vec2f(id.y * 0.73, tq));
    let center = vec3f(
      0.18 + 0.64 * hash21(id.xy + vec2f(17.1, tq)),
      0.18 + 0.64 * hash21(id.yz + vec2f(41.7, tq)),
      0.18 + 0.64 * hash21(id.xz + vec2f(73.4, tq))
    );
    let dotShape = 1.0 - smoothstep(0.045, 0.115, length(fract(q) - center));
    acc += dotShape * smoothstep(0.78, 0.96, seed);
  }
  return vec3f(0.62, 0.78, 0.88) * acc * 0.035;
}

fn heatDepth(d : f32) -> vec3f {
  let u = clamp(d / 1600.0, 0.0, 1.0);
  return vec3f(u, u * 0.45 + 0.1, 1.0 - u * 0.85);
}

// Terme : normale depuis le depth. Une goutte isolée retombe sur −rd.
fn depthNormal(tex: texture_2d<f32>, uvFb : vec2f, depth : f32, rd : vec3f) -> vec3f {
  let dim = vec2f(textureDimensions(tex));
  let texel = 1.25 / max(dim, vec2f(1.0));
  let limN = max(S.range, 0.5);
  let center = sampleSurfaceField(tex, uvFb, limN);

  let r = sampleSurfaceField(tex, uvFb + vec2f(texel.x, 0.0), limN);
  let l = sampleSurfaceField(tex, uvFb - vec2f(texel.x, 0.0), limN);
  let u = sampleSurfaceField(tex, uvFb + vec2f(0.0, texel.y), limN);
  let d = sampleSurfaceField(tex, uvFb - vec2f(0.0, texel.y), limN);
  let dR = select(0.0,r.x,r.z == center.z);
  let dL = select(0.0,l.x,l.z == center.z);
  let dU = select(0.0,u.x,u.z == center.z);
  let dD = select(0.0,d.x,d.z == center.z);
  // An isolated drop cannot span a depth jump larger than its diameter.
  let lim = mix(max(S.range, 0.5) * 2.5, max(S.ptR * 2.0, 1.0), center.y);
  var dx : vec3f;
  if (dR > 0.4 && abs(dR - depth) < lim && (dL <= 0.4 || abs(dR-depth) <= abs(dL-depth))) {
    dx = posFromDepth(uvFb + vec2f(texel.x, 0.0), dR) - posFromDepth(uvFb, depth);
  } else if (dL > 0.4 && abs(dL - depth) < lim) {
    dx = posFromDepth(uvFb, depth) - posFromDepth(uvFb - vec2f(texel.x, 0.0), dL);
  } else {
    dx = R.right.xyz * (texel.x * max(depth, 1.0) * R.camPos.w * R.right.w * 2.0);
  }
  var dy : vec3f;
  if (dU > 0.4 && abs(dU - depth) < lim && (dD <= 0.4 || abs(dU-depth) <= abs(dD-depth))) {
    dy = posFromDepth(uvFb + vec2f(0.0, texel.y), dU) - posFromDepth(uvFb, depth);
  } else if (dD > 0.4 && abs(dD - depth) < lim) {
    dy = posFromDepth(uvFb, depth) - posFromDepth(uvFb - vec2f(0.0, texel.y), dD);
  } else {
    dy = -R.up.xyz * (texel.y * max(depth, 1.0) * R.camPos.w * 2.0);
  }
  let c = cross(dx, dy);
  if (dot(c, c) < 1e-10) { return -rd; }
  var n = normalize(c);
  if (dot(n, -rd) < 0.0) { n = -n; }
  return n;
}

fn F0FromIor(ior : f32) -> f32 {
  let a = (1.0 - ior) / (1.0 + ior);
  return a * a;
}
fn termFresnel(n : vec3f, V : vec3f) -> f32 {
  let F0 = F0FromIor(max(S.ior, 1.01));
  return F0 + (1.0 - F0) * pow(1.0 - max(dot(n, V), 0.0), 5.0);
}
/** Fresnel conscient du milieu : TIR eau→air (water-optics / Snell). */
fn termFresnelSide(n : vec3f, V : vec3f, waterToAir : bool, kSnell : f32) -> f32 {
  if (!waterToAir) { return termFresnel(n, V); }
  if (kSnell <= 0.0) { return 1.0; }
  let eta = max(S.ior, 1.01);
  let ci = clamp(dot(n, V), 0.0, 1.0);
  let ct = sqrt(kSnell);
  let rs = (eta * ci - ct) / (eta * ci + ct);
  let rp = (ci - eta * ct) / (ci + eta * ct);
  return 0.5 * (rs * rs + rp * rp);
}
/** Éteint le scintillement des bandes non résolues (fwidth, water-optics). */
fn filterNormal(n : vec3f, rd : vec3f) -> vec3f {
  let sparkle = clamp(length(fwidth(n)) * 2.4, 0.0, 1.0);
  return normalize(mix(n, -rd, sparkle * 0.68));
}
/** Tonemap AgX (sans bascule cyan→violet sur les hautes lumières d'eau) + bloom HDR local. */
fn filmicOut(hdr : vec3f) -> vec3f {
  let lum = dot(hdr, vec3f(0.2126, 0.7152, 0.0722));
  let glow = max(lum - 1.05, 0.0) * max(ENV.light.w, 0.0);
  return agxTonemap(hdr * (1.0 + glow * 0.30));
}

fn opticalDepth(th : f32, geometric : bool) -> f32 {
  let scaled = max(th * S.wThick, 0.0);
  // La paire avant/arrière est une vraie distance monde. L'ancien champ
  // additif reste logarithmique car il surcompte les noyaux superposés.
  let exactPath = scaled * 0.18 * S.wBeer;
  let additivePath = log(1.0 + scaled / max(S.ptR, 1.0)) * 14.0 * S.wBeer;
  return select(additivePath, exactPath, geometric);
}

fn termBeer(th : f32, geometric : bool) -> vec3f {
  let t = opticalDepth(th, geometric);
  return exp(-vec3f(S.sigmaR, S.sigmaG, S.sigmaB) * t);
}

fn termSpecular(n : vec3f, V : vec3f) -> vec3f {
  let slope = clamp(1.0 - abs(n.y), 0.0, 1.0);
  return sheetSolarSpecFrom(n, V, sunDir(), slope, S.wSpec, keyI());
}

fn termFoam(depthRaw : f32, depthSm : f32, rawOwner: f32, filteredOwner: f32) -> f32 {
  if (rawOwner != filteredOwner) { return 0.0; }
  return smoothstep(14.0, 60.0, abs(depthRaw - depthSm));
}
/** Écume de crête : laplacien de profondeur (proxy Jacobien, spectral-ocean). */
fn termCrest(uvFb : vec2f, depth : f32) -> f32 {
  let dim = vec2f(textureDimensions(texSm));
  let texel = 2.0 / max(dim, vec2f(1.0));
  let lim = max(S.range, 0.5);
  let center = sampleSurfaceField(texSm, uvFb, lim);
  let r = sampleSurfaceField(texSm, uvFb + vec2f(texel.x, 0.0), lim);
  let l = sampleSurfaceField(texSm, uvFb - vec2f(texel.x, 0.0), lim);
  let u = sampleSurfaceField(texSm, uvFb + vec2f(0.0, texel.y), lim);
  let d = sampleSurfaceField(texSm, uvFb - vec2f(0.0, texel.y), lim);
  if (center.z != 0.0 || r.z != center.z || l.z != center.z || u.z != center.z || d.z != center.z) { return 0.0; }
  let dR = r.x; let dL = l.x; let dU = u.x; let dD = d.x;
  if (min(min(dR, dL), min(dU, dD)) < 0.4) { return 0.0; }
  let lap = abs((dR + dL + dU + dD) - 4.0 * depth);
  return smoothstep(5.0, 22.0, lap);
}

fn wallTileUV(hp : vec3f, wn : vec3f) -> vec2f {
  if (abs(wn.x) > 0.7) { return hp.zy / ${SCENE_TILE_MAP_WORLD_3D.toFixed(1)}; }
  if (abs(wn.z) > 0.7) { return hp.xy / ${SCENE_TILE_MAP_WORLD_3D.toFixed(1)}; }
  return hp.xz / ${SCENE_TILE_MAP_WORLD_3D.toFixed(1)};
}
fn wallCausticCol(hp : vec3f, wn : vec3f) -> vec3f {
  let albS = textureSampleLevel(scenePbrColor, scenePbrSampler, wallTileUV(hp, wn), 0, clamp(log2(max(length(hp - R.camPos.xyz) * 0.006, 1.0)), 0.0, 10.0));
  let wet = mix(albS.rgb, vec3f(0.38, 0.54, 0.62), 0.58);
  let cau = select(vec3f(termCaustics(hp, wn)), sampleForwardCausticRgb(hp), forwardCausticActive()) * objectCaustic(hp);
  // Une caustique module la lumière reçue, pas l'albedo seul. La paroi vue
  // par réfraction restait auparavant aussi claire de nuit que de jour.
  // Même éclairage diffus/environnement que le fond, dans l'espace linéaire.
  let irradiance = lampDiffuse(hp, wn) * (1.0 / 3.14159265) + hdrEnv(wn) * 0.22;
  return wet * irradiance * cau * lampCaustics(hp);
}

fn sceneHitCol(world : vec3f, rdir : vec3f, bmin : vec3f, bmax : vec3f, uv : vec2f, inWater: bool, background: vec3f) -> vec3f {
  var best = 1e7;
  var col = background;
  // Objets vus à travers la surface (réfraction) et dans le TIR (rebond).
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let r0 = abs(b.w);
    if (r0 < 0.01) { continue; }
    let duck = b.w > 0.0;
    let r = r0 * clusterScale(i);
    let surface = bodySurfaceWorld(world, rdir, i, r);
    let t = surface.distance;
    if (t > 0.04 && t < best) {
      best = t;
      let hp = world + rdir * t;
      var n = surface.normal;
      if (dot(n, rdir) > 0.0) { n = -n; }
      let wet = bodyWetMask(hp.y, bodyWaterY(hp), r);
      let albedo = mix(surface.albedo, surface.albedo * vec3f(0.32, 0.48, 0.55), wet * 0.68);
      let bodyRoughness = mix(surface.roughness, 0.12, wet * 0.72);
      col = pbrMaterialView(hp, n, albedo, bodyRoughness, 0.02, -rdir);
    }
  }
  let nRock = rockCount();
  for (var i = 0u; i < nRock; i++) {
    let rk = rocks[i];
    if (rk.w <= 0.0) { continue; }
    let t = raySphere(world, rdir, rk.xyz, rk.w);
    if (t > 0.04 && t < best) {
      best = t;
      let hp = world + rdir * t;
      var n = normalize(hp - rk.xyz);
      if (dot(n, rdir) > 0.0) { n = -n; }
      let speckle = 0.82 + 0.18 * hash21(hp.xz * 0.08);
      var rcol = vec3f(0.28, 0.24, 0.20) * speckle;
      let wetR = 1.0 - smoothstep(rk.y + rk.w * 0.05, rk.y + rk.w * 0.55, hp.y);
      rcol = mix(rcol, rcol * vec3f(0.45, 0.55, 0.58), wetR * 0.5);
      col = pbrMaterialView(hp, n, rcol, mix(0.82, 0.34, wetR), 0.0, -rdir);
    }
  }
  var hitKind = 0u;
  var hitP = vec3f(0.0);
  var hitN = vec3f(0.0, 1.0, 0.0);
  if (inWater && abs(rdir.y) > 1e-4) {
    let t = (bmin.y - world.y) / rdir.y;
    if (t > 0.02 && t < best) {
      let hp = world + rdir * t;
      if (inTankXZ(hp, bmin, bmax)) {
        best = t; hitKind = 1u; hitP = hp;
      }
    }
  }
  if (inWater && !invisibleTank() && abs(rdir.x) > 1e-4) {
    let tx = (bmax.x - world.x) / rdir.x;
    let hpx = world + rdir * tx;
    if (tx > 0.02 && tx < best && hpx.y >= bmin.y && hpx.y <= bmax.y && hpx.z >= bmin.z && hpx.z <= bmax.z) {
      best = tx; hitKind = 2u; hitP = hpx; hitN = vec3f(-1.0, 0.0, 0.0);
    }
    let txn = (bmin.x - world.x) / rdir.x;
    let hpxn = world + rdir * txn;
    if (txn > 0.02 && txn < best && hpxn.y >= bmin.y && hpxn.y <= bmax.y && hpxn.z >= bmin.z && hpxn.z <= bmax.z) {
      best = txn; hitKind = 2u; hitP = hpxn; hitN = vec3f(1.0, 0.0, 0.0);
    }
  }
  if (inWater && !invisibleTank() && abs(rdir.z) > 1e-4) {
    let tz = (bmax.z - world.z) / rdir.z;
    let hpz = world + rdir * tz;
    if (tz > 0.02 && tz < best && hpz.y >= bmin.y && hpz.y <= bmax.y && hpz.x >= bmin.x && hpz.x <= bmax.x) {
      best = tz; hitKind = 2u; hitP = hpz; hitN = vec3f(0.0, 0.0, -1.0);
    }
    let tzn = (bmin.z - world.z) / rdir.z;
    let hpzn = world + rdir * tzn;
    if (tzn > 0.02 && tzn < best && hpzn.y >= bmin.y && hpzn.y <= bmax.y && hpzn.x >= bmin.x && hpzn.x <= bmax.x) {
      best = tzn; hitKind = 2u; hitP = hpzn; hitN = vec3f(0.0, 0.0, 1.0);
    }
  }
  let refractedTap = sceneAssetSurface(world, rdir, best);
  if (refractedTap.distance > 0.04) {
    best = refractedTap.distance;
    hitKind = 0u;
    col = sceneAssetMaterial(refractedTap, rdir, sunDir(), keyI(), fillI());
  } else if (hitKind == 1u) {
    col = floorCol(hitP);
  } else if (hitKind == 2u) {
    col = wallCausticCol(hitP, hitN);
  }
  if (best < 1e6) {
    let path = immersedPathLength(world, world + rdir * best, bmin, waterLevelY(bmin, bmax), bmax);
    col = waterRadianceLinear(col, path);
  }
  return col;
}

fn interiorHitCol(world : vec3f, rdir : vec3f, bmin : vec3f, bmax : vec3f, uv : vec2f) -> vec3f {
  return sceneHitCol(world, rdir, bmin, bmax, uv, true, sky(rdir));
}

fn tapSplashFoam(world : vec3f, bmax : vec3f) -> f32 {
  if (ENV.tap.w < 0.5) { return 0.0; }
  let npos = ENV.tap.xyz + vec3f(0.0, -24.0, -38.0);
  let d = length(world.xz - npos.xz);
  let yBand = 1.0 - smoothstep(8.0, 28.0, abs(world.y - bmax.y));
  return (1.0 - smoothstep(6.0, 22.0, d)) * yBand;
}

fn termRefract(world : vec3f, n : vec3f, rd : vec3f, bmin : vec3f, bmax : vec3f, uv : vec2f) -> vec3f {
  let optical = resolveWaterInterface(world, n, rd, bmin, bmax);
  return termRefractResolved(world, optical, rd, bmin, bmax, uv);
}
fn termRefractResolved(world: vec3f, optical: WaterInterface, rd: vec3f, bmin: vec3f, bmax: vec3f, uv: vec2f) -> vec3f {
  let fromBelow = optical.waterToAir;
  let rdir = optical.direction;
  if (fromBelow) {
    // The compositor weights reflection once. A transmitted ray exists
    // only inside Snell's window and carries only the air-side radiance.
    if (optical.k <= 0.0) { return vec3f(0.0); }
    var trans = sky(rdir) * vec3f(1.08, 1.02, 0.90);
    if (S.renderLod < 0.5 && optical.k < 0.35) {
      // Analytical Snell dispersion derivative dT/dEta near Snell's window rim.
      let dT = snellDispersionShift(rd, optical.normal, optical.eta, optical.cosI, optical.k);
      let rim = exp(-optical.k * 14.0) * 0.55;
      let rR = normalize(rdir - dT * 0.0040);
      let rB = normalize(rdir + dT * 0.0055);
      trans.r = mix(trans.r, sky(rR).r * 1.08, rim);
      trans.b = mix(trans.b, sky(rB).b * 0.90, rim);
    }
    trans += vec3f(1.0, 0.95, 0.82) * pow(max(dot(rdir, sunDir()), 0.0), 72.0) * 0.72 * keyI();
    return sceneHitCol(world + rdir * 0.05, rdir, bmin, bmax, uv, false, trans);
  }
  return interiorHitCol(world, rdir, bmin, bmax, uv);
}

fn termAbsorb(world : vec3f, beer : vec3f) -> vec3f {
  let albedo = vec3f(0.12, 0.46, 0.60) * (0.70 + 0.30 * clamp(world.y / 220.0 + 0.4, 0.25, 1.0));
  // In-scattering : l'eau épaisse tend vers l'albedo, elle ne devient pas noire.
  return albedo * (vec3f(1.0) - beer) * S.wAbsorb;
}

fn isolateView(
  depthRaw : f32, depthSm : f32, th : f32,
  n : vec3f, F : f32, beer : vec3f,
  spec : vec3f, refr : vec3f, absorb : vec3f, foam : f32,
  foamSilhouette : f32, foamCrest : f32, foamWake : f32,
  foamMeniscus : f32, foamCutPlane : f32, foamTap : f32,
  wallSheet : f32, opaqueOverlap : f32
) -> vec3f {
  if (S.view == 1u) { return heatDepth(depthRaw); }
  if (S.view == 2u) { return heatDepth(depthSm); }
  if (S.view == 3u) { return vec3f(clamp(th / 240.0, 0.0, 1.0)); }
  if (S.view == 4u) { return n * 0.5 + 0.5; }
  if (S.view == 5u) { return vec3f(clamp(F, 0.0, 1.0)); }
  if (S.view == 6u) { return beer; }
  if (S.view == 7u) { return spec * 4.0; }
  if (S.view == 8u) { return refr; }
  if (S.view == 9u) { return absorb; }
  if (S.view == 10u) { return vec3f(clamp(foam, 0.0, 1.0)); }
  if (S.view == 11u) { return vec3f(1.0); }
  if (S.view == 13u) { return vec3f(clamp(foamSilhouette, 0.0, 1.0)); }
  if (S.view == 14u) { return vec3f(clamp(foamCrest, 0.0, 1.0)); }
  if (S.view == 15u) { return vec3f(clamp(foamWake, 0.0, 1.0)); }
  if (S.view == 16u) { return vec3f(clamp(foamMeniscus, 0.0, 1.0)); }
  if (S.view == 17u) { return vec3f(clamp(foamCutPlane, 0.0, 1.0)); }
  if (S.view == 18u) { return vec3f(clamp(foamTap, 0.0, 1.0)); }
  if (S.view == 19u) { return vec3f(clamp(wallSheet, 0.0, 1.0)); }
  if (S.view == 20u) { return vec3f(clamp(opaqueOverlap, 0.0, 1.0)); }
  if (S.view == 21u) { return spec; }
  if (S.view == 22u) { return beer; }
  if (S.view == 23u) { return vec3f(select(0.0, 1.0, hfEnabled()), 0.0, clamp(wallSheet, 0.0, 1.0)); }
  return vec3f(0.0);
}

struct FOut { @location(0) col: vec4f, ${writeOpaqueDistance ? '@location(1) opaqueDistance: vec4f,' : ''} };
fn shadeColor(distance: f32, color: vec4f) -> FOut {
  return FOut(color${writeOpaqueDistance ? ', vec4f(min(distance, 65504.0), 0, 0, 0)' : ''});
}
@fragment fn fs(in: VSOut) -> FOut {
  let ndc = in.uv * 2.0 - 1.0;
  let rd = rdOf(ndc);
  let ro = R.camPos.xyz;
  let uv = vec2f(in.uv.x, 1.0 - in.uv.y);
  let bmin = ENV.bmin.xyz;
  let bmax = ENV.bmax.xyz;

  var tHit = 1e7;
  var col = envSkyRough(rd, 0.14) * select(1.0, 0.12, waterBallStudio());
  let underBlend = cameraWaterBlend(ro, bmin, bmax);
  let under = camUnderwater(ro, bmin, bmax);

  // sol du bac (y = bmin.y). Vu d'en dessous : fond vitré, on voit l'eau / le ciel.
  let fromBelow = ro.y < bmin.y && rd.y > 0.0;
  if (abs(rd.y) > 1e-4 && !fromBelow) {
    let tPlane = (bmin.y - ro.y) / rd.y;
    if (tPlane > 0.02) {
      let hp = ro + rd * tPlane;
      let inside = inTankXZ(hp, bmin, bmax);
      if (ENV.bmin.w > 0.5 || !inside) {
        tHit = tPlane;
        col = floorCol(hp);
      } else {
        tHit = tPlane;
        col = vec3f(0.02, 0.03, 0.04);
      }
    }
  } else if (fromBelow) {
    col = mix(sky(rd), vec3f(0.45, 0.62, 0.68), 0.07);
  }

  if (!fromBelow && !invisibleTank()) {
    let pad = 44.0;
    let tApr = rayBox(ro, rd, vec3f(bmin.x - pad, -20.0, bmin.z - pad), vec3f(bmax.x + pad, -0.5, bmax.z + pad));
    if (tApr > 0.02 && tApr < tHit) {
      let hp = ro + rd * tApr;
      var n = boxNormal(hp, vec3f(bmin.x - pad, -20.0, bmin.z - pad), vec3f(bmax.x + pad, -0.5, bmax.z + pad));
      if (dot(n, rd) > 0.0) { n = -n; }
      col = apronCol(hp, n);
      tHit = tApr;
    }
    let tRoom = select(-1.0, studioHit(ro, rd), ENV.sun.z < 0.5);
    if (tRoom > 0.02 && tRoom < tHit) {
      let hp = ro + rd * tRoom;
      var n = studioNormal(hp);
      if (dot(n, rd) > 0.0) { n = -n; }
      col = plasterCol(hp, n);
      tHit = tRoom;
    }
  }

  let tGlass = select(tankWall(ro, rd, bmin, bmax), -1.0, invisibleTank());

  // Opaques d'abord : l'eau les composite ensuite (on les voit à travers / ils émergent).
  var contactBodyDepth = 1e7;
  var contactBodyMask = 0.0;
  let nBody = bodyCount();
  for (var i = 0u; i < nBody; i++) {
    let b = bodyPos(i);
    let r0 = abs(b.w);
    if (r0 < 0.01) { continue; }
    let r = r0 * clusterScale(i);
    let duck = b.w > 0.0;
    let surface = bodySurfaceWorld(ro, rd, i, r);
    let t = surface.distance;
    let nHit = surface.normal;
    var albedo = surface.albedo;
    if (t > 0.02 && t < tHit) {
      let hp = ro + rd * t;
      var n = nHit;
      if (dot(n, n) < 0.01) { n = normalize(hp - b.xyz); }
      if (dot(n, rd) > 0.0) { n = -n; }
      let screenContact = bodyScreenContact(hp, n, uv, rd, r, i, under);
      let wet = screenContact.x;
      let contactLine = screenContact.y;
      contactBodyDepth = t;
      contactBodyMask = contactLine;
      albedo = mix(albedo, albedo * vec3f(0.32, 0.48, 0.55), max(wet * 0.68, contactLine * 0.78));
      albedo *= mix(vec3f(1.0), select(vec3f(termCaustics(hp, n)), sampleForwardCausticRgb(hp), forwardCausticActive()), wet * 0.62);
      if (selBody(i)) { albedo = mix(albedo, vec3f(0.45, 0.92, 1.0), 0.22); }
      let bodyRoughness = mix(surface.roughness, 0.12, wet * 0.72);
      col = pbrMaterial(hp, n, albedo, bodyRoughness, 0.02) + selRim(n, rd, selBody(i));
      tHit = t;
    }
  }

  if (ENV.light.z > 0.5) {
    let nS = solidCount();
    let rs = 5.6;
    for (var s = 0u; s < nS; s++) {
      let sp = solids[s];
      if (sp.w < 0.5) { continue; }
      let tS = raySphere(ro, rd, sp.xyz, rs);
      if (tS > 0.02 && tS < tHit) {
        let hp = ro + rd * tS;
        var n = normalize(hp - sp.xyz);
        if (dot(n, rd) > 0.0) { n = -n; }
        let bi = min(u32(sp.w - 0.5), ${MAX_BODIES}u - 1u);
        let duckS = bodyPos(bi).w > 0.0;
        var albedo = select(vec3f(0.78, 0.24, 0.18), vec3f(0.92, 0.78, 0.22), duckS);
        albedo *= 0.78 + 0.22 * hash21(sp.xz * 0.21);
        col = albedo * (0.30 + lampDiffuse(hp, n))
          + vec3f(0.14) * pow(max(dot(reflect(rd, n), sunDir()), 0.0), 28.0) * keyI();
        tHit = tS;
      }
    }
  }

  let nRock = rockCount();
  for (var i = 0u; i < nRock; i++) {
    let rk = rocks[i];
    if (rk.w <= 0.0) { continue; }
    let t = raySphere(ro, rd, rk.xyz, rk.w);
    if (t > 0.02 && t < tHit) {
      let hp = ro + rd * t;
      var n = normalize(hp - rk.xyz);
      if (dot(n, rd) > 0.0) { n = -n; }
      let speckle = 0.82 + 0.18 * hash21(hp.xz * 0.08);
      var rcol = vec3f(0.28, 0.24, 0.20) * speckle;
      let moss = smoothstep(0.12, 0.55, vnoise(hp.xz * 0.11)) * (1.0 - smoothstep(rk.w * 0.15, rk.w * 0.85, hp.y - (rk.y - rk.w)));
      rcol = mix(rcol, vec3f(0.18, 0.28, 0.14), moss * 0.45);
      let wetR = 1.0 - smoothstep(rk.y + rk.w * 0.05, rk.y + rk.w * 0.55, hp.y);
      rcol = mix(rcol, rcol * vec3f(0.45, 0.55, 0.58), wetR * 0.5);
      rcol *= mix(vec3f(1.0), select(vec3f(termCaustics(hp, n)), sampleForwardCausticRgb(hp), forwardCausticActive()), wetR * 0.52);
      if (selRock(i)) { rcol = mix(rcol, vec3f(0.45, 0.92, 1.0), 0.20); }
      col = pbrMaterial(hp, n, rcol, mix(0.82, 0.34, wetR), 0.0) + selRim(n, rd, selRock(i));
      tHit = t;
    }
  }

${rasterPrimary ? `  // The raster pass applied the same visibility rules and kept the nearest of
  // the frame and the tap; only analytic geometry remains to compare.
  let rasterPx = vec2i(in.pos.xy);
  let raster = textureLoad(rasterHit, rasterPx, 0);
  if (raster.y > 0.5 && raster.x > 0.02 && raster.x < tHit) {
    let rasterN = textureLoad(rasterNormal, rasterPx, 0);
    let rasterHitInfo = TapHit(raster.x, rasterN.xyz, textureLoad(rasterAlbedo, rasterPx, 0).rgb, raster.z, raster.w, rasterN.w);
    // tapMaterial and sceneAssetMaterial shade both kinds alike (kind ${SCENE_RASTER_KIND.tap} is the tap).
    col = sceneAssetMaterial(rasterHitInfo, rd, sunDir(), keyI(), fillI());
    tHit = raster.x;
  }` : `  if (!invisibleTank() || ENV.extra.z < 0.5) {
    if (!invisibleTank()) {
      let frameHit = tankAssetSurface(ro, rd, tHit);
      if (frameHit.distance > 0.02) {
        col = sceneAssetMaterial(frameHit, rd, sunDir(), keyI(), fillI());
        tHit = frameHit.distance;
      }
    }
    if (!invisibleTank() || ENV.tap.w > 0.5) {
      let tapHit = tapSurface(ro, rd, tHit);
      if (tapHit.distance > 0.02) {
        col = tapMaterial(tapHit, rd, sunDir(), keyI(), fillI());
        tHit = tapHit.distance;
      }
    }
  }`}

  // L4 : pas de sphère émissive monde pour spot/point (kind 1 & 2).
  // Les tubes néon (kind 3) et LEDs submersibles (kind 4) ont un boîtier lumineux physique.
  let nLPhys = lampN();
  for (var li = 0u; li < nLPhys; li++) {
    let a = lamps[li * 3u];
    if (a.w < 2.5) { continue; }
    let b = lamps[li * 3u + 1u];
    let colL = lamps[li * 3u + 2u];
    let power = max(b.x, 0.0);
    if (a.w < 3.5) {
      let axis = neonAxis3D(b);
      let pa = a.xyz - axis * 42.0;
      let pb = a.xyz + axis * 42.0;
      let hit = rayCapsuleHit(ro, rd, pa, pb, 4.2);
      if (hit.x > 0.02 && hit.x < tHit) {
        tHit = hit.x;
        let hp = ro + rd * hit.x;
        let q = pa + (pb - pa) * clamp(hit.y, 0.0, 1.0);
        let n = normalize(hp - q);
        let isCap = hit.y < 0.07 || hit.y > 0.93;
        if (isCap) {
          col = pbrMaterial(hp, n, vec3f(0.08, 0.10, 0.13), 0.28, 0.85) + selRim(n, rd, selLamp(li));
        } else {
          let fres = pow(1.0 - max(dot(n, -rd), 0.0), 1.6);
          let core = mix(vec3f(1.0), colL.yzw, 0.32 + 0.55 * fres);
          col = core * (0.45 + power * 1.45) + selRim(n, rd, selLamp(li));
        }
      }
    } else {
      let oc = ro - a.xyz;
      let bb = dot(oc, rd);
      let rad = 6.2;
      let cc = dot(oc, oc) - rad * rad;
      let dd = bb * bb - cc;
      if (dd > 0.0) {
        let t = -bb - sqrt(dd);
        if (t > 0.02 && t < tHit) {
          tHit = t;
          let hp = ro + rd * t;
          let n = normalize(hp - a.xyz);
          let rim = 1.0 - max(dot(n, -rd), 0.0);
          let lens = mix(vec3f(1.0), colL.yzw, 0.30 + 0.65 * rim);
          let bezel = smoothstep(0.66, 0.88, rim);
          col = mix(lens * (0.40 + power * 1.55), vec3f(0.08, 0.11, 0.15), bezel) + selRim(n, rd, selLamp(li));
        }
      }
    }
  }

  let tOpaque = tHit;
  let colOpaque = col;

  // Une caméra immergée résout aussi sa sortie via resolveSurface : le champ
  // SSFR front-only n'y suffit pas. Final et diagnostics partagent ce choix.

  let depthRawFast = textureSampleLevel(texRaw, samp, uv, 0.0).r;
  let isolation = clamp(textureSampleLevel(texSm, samp, uv, 0.0).g, 0.0, 1.0);
  let needWater = depthRawFast > 0.4 || under || S.view != 0u;
  let limUp = max(S.range, 0.5);
  var depthRaw = 0.0;
  var depthSm = 0.0;
  var depthBack = 0.0;
  var thSamp = 0.0;
  var rawField = vec3f(0.0);
  var smoothField = vec3f(0.0);
  if (needWater) {
    rawField = sampleSurfaceField(texRaw, uv, limUp);
    smoothField = sampleSurfaceField(texSm, uv, limUp);
    depthRaw = rawField.x;
    depthSm = smoothField.x;
    depthBack = sampleBilateralR(texBack, uv, 0.4, max(limUp * 2.0, S.ptR * 8.0));
    thSamp   = sampleBilateralR(texTh, uv, 0.01, max(S.ptR, 1.0));
  }
  // Select material ownership and occlusion once, before every diagnostic.
  let surface = resolveSurface(ro, rd, rawField, smoothField, tOpaque);
  let surfaceDepth = surface.depth;
  let worldW = surface.point;
  let isWater = surface.valid;
  let sheetWeight = surface.sheetWeight;
  let splash = surface.splash;
  if (S.view == 24u) {
    return shadeColor(tOpaque, vec4f(heatDepth(depthBack), 1.0));
  }
  if (S.view == 12u) {
    let opaque = select(vec3f(0.0), heatDepth(tOpaque), tOpaque < 1e6);
    return shadeColor(tOpaque, vec4f(opaque, 1.0));
  }
  if (S.view == 25u || S.view == 26u) {
    // Isoler exactement les termes visibles utilisés par les matériaux du
    // flotteur et de l'eau, en conservant l'occlusion du rendu final.
    let bodyContact = select(0.0, contactBodyMask, contactBodyDepth == tOpaque);
    var waterContact = 0.0;
    if (isWater && surfaceDepth < tOpaque && contactBodyDepth != tOpaque) { waterContact = bodyWaterContact(worldW); }
    if (S.view == 26u) { return shadeColor(tOpaque, vec4f(bodyContact, waterContact, 0.0, 1.0)); }
    return shadeColor(tOpaque, vec4f(vec3f(max(bodyContact, waterContact)), 1.0));
  }
  // Match the normal's depth/owner source; derivatives stay in uniform flow.
  var nSrc = -rd;
  var nRaw = -rd;
  if (needWater) {
    nRaw = depthNormal(texRaw, uv, depthRaw, rd);
    let nSm = depthNormal(texSm, uv, depthSm, rd);
    nSrc = normalize(mix(nSm, nRaw, surface.rawWeight));
  }
  let nWater = filterNormal(nSrc, rd);
  var surfaceComposed = false;
  if (isWater) {
    var world = ro + rd * surfaceDepth;
    var n = nWater;
    var microExtraRoughness = 0.0;
    if (sheetWeight > 0.01) {
      var nH = hfNormalAt(world.xz);
      if (S.view == 0u && S.renderLod < 0.5) {
        let cap = capillaryMicroSlope(world.xz, ENV.bmax.w, surfaceDepth);
        nH = normalize(nH + vec3f(-cap.x, 0.0, -cap.y));
        microExtraRoughness = cap.z * sheetWeight;
      }
      if (dot(nH, -rd) < 0.0) { nH = -nH; }
      n = normalize(mix(n, nH, sheetWeight));
    }
    let V = -rd;
    let pairThickness = max(depthBack - surfaceDepth, 0.0);
    // Un max arrière global est exact dans le volume continu du bassin. Pour
    // une goutte devant le bassin, il engloberait aussi la poche d'air : le
    // champ additif local sert alors de garde-fou et de repli.
    let pairLimit = max(S.ptR * 8.0, thSamp * 1.60);
    let pairValid = depthBack > surfaceDepth + 0.5
      && thSamp > 0.01
      && pairThickness <= pairLimit;
    var th = select(thSamp, pairThickness, pairValid);
    var geometricTh = pairValid;
    if (sheetWeight > 0.01 && abs(rd.y) > 1e-4) {
      let tFloor = (bmin.y - ro.y) / rd.y;
      if (tFloor > surfaceDepth + 0.5) {
        th = mix(th, tFloor - surfaceDepth, sheetWeight);
        geometricTh = geometricTh || sheetWeight > 0.5;
      }
    }
    let beer = termBeer(th, geometricTh);
    let absorb = termAbsorb(world, beer);
    let foamCrest = termCrest(uv, depthSm) * 0.55 * (1.0 - sheetWeight) * (1.0 - isolation);
    let foamWake = bodyWakeFoam(world) * 0.9;
    var bodyContact = contactBodyMask;
    if (contactBodyDepth != tOpaque) { bodyContact = bodyWaterContact(world); }
    let meniscusRaw = wallMeniscus(world, bmin, bmax);
    let foamMeniscus = meniscusRaw * 0.22 * (1.0 - sheetWeight);
    let foamCutPlane = cutPlaneFoam(world, bmin, bmax) * 0.40;
    let foamTap = tapSplashFoam(world, bmax) * 0.7;
    let wallSheet = meniscusRaw * (1.0 - smoothstep(0.25, 0.65, abs(n.y)));
    let foamSilhouette = hybridFoamSilhouette(termFoam(depthRaw, depthSm, rawField.z, smoothField.z), sheetWeight, wallSheet);
    var foam = foamUnion(foamSilhouette, foamCrest);
    foam = foamUnion(foam, foamWake);
    foam = foamUnion(foam, foamMeniscus);
    foam = foamUnion(foam, foamCutPlane);
    foam = foamUnion(foam, foamTap) * clamp(S.wFoam, 0.0, 1.0);
    if (hfAvailable() && !hfEnabled() && sheetWeight < 0.5) {
      let nHf = hfNormalAt(world.xz);
      let sheetY = ENV.hf.y + hfHeightAt(world.xz);
      let splashSsfr = clamp(smoothstep(5.0, 20.0, abs(world.y - sheetY)) + foam * 0.55 + wallSheet * 0.4, 0.0, 1.0);
      n = normalize(mix(nHf, n, splashSsfr));
    }
    n = mix(n, nRaw, clamp(wallSheet, 0.0, 1.0) * 0.72 * (1.0 - sheetWeight));
    if (dot(n, n) < 0.01) { n = nWater; } else { n = normalize(n); }
    let optical = resolvePrimaryWaterInterface(world, n, rd, bmin, bmax, surfaceDepth);
    n = optical.normal;
    let waterToAir = optical.waterToAir;
    let kSnell = optical.k;
    let totalInternalReflection = waterToAir && kSnell <= 0.0;
    let F2 = select(termFresnelSide(n, V, waterToAir, kSnell) * S.wFresnel, 1.0, totalInternalReflection);
    let spec2 = termSpecular(n, V);
    let refr2 = termRefractResolved(world, optical, rd, bmin, bmax, uv) * mix(1.0, ssfrNormalFocus(n), 1.0 - sheetWeight);
    let opaqueOverlap = select(0.0, 1.0, tOpaque < 1e6 && surfaceDepth >= tOpaque - 0.5);
    let bodyShade = occluderShadow(world);
    let wrap = (0.52 + 0.48 * clamp(dot(lampDiffuse(world, n), vec3f(0.33)), 0.0, 1.6)) * (1.0 - 0.42 * bodyShade);
    let refl = reflect(rd, n);
    let reflectionRoughness = select(
      clamp(0.055 + foam * 0.28 + microExtraRoughness, 0.04, 0.36),
      clamp(0.055 + microExtraRoughness, 0.04, 0.24),
      surface.simpleSheet
    );
    var ssr: vec3f;
    if (waterToAir) {
      ssr = interiorHitCol(world + n * select(0.05, 0.4, under && surface.simpleSheet), refl, bmin, bmax, uv);
    } else {
      ssr = ssrScene(
        world + n * 0.85,
        refl,
        select(min(240.0, select(240.0, tOpaque, tOpaque < 1e6)), 240.0, surface.simpleSheet),
        reflectionRoughness
      );
    }
    if (S.view == 21u) { return shadeColor(tOpaque, vec4f(ssr, 1.0)); }
    if (S.view == 22u) {
      return shadeColor(tOpaque, vec4f(viewBeer(surfaceDepth) + motes(ro, rd, min(surfaceDepth, 380.0)), 1.0));
    }
    if (S.view == 23u) {
      return shadeColor(tOpaque, vec4f(sheetWeight, splash, clamp(wallSheet, 0.0, 1.0), 1.0));
    }
    if (S.view != 0u) {
      return shadeColor(tOpaque, vec4f(isolateView(
        depthRaw, depthSm, th * S.wThick, n, F2, beer,
        spec2, refr2 * S.wRefr, absorb, foam,
        foamSilhouette, foamCrest, foamWake, foamMeniscus, foamCutPlane, foamTap,
        wallSheet, opaqueOverlap
      ), 1.0));
    }
    {
      let gap = max(tOpaque - surfaceDepth, 0.0);
      let poke = 1.0 - smoothstep(2.0, 20.0, gap);
      let vbPath = exp(-vec3f(S.sigmaR, S.sigmaG, S.sigmaB) * gap * 0.032 * max(S.wBeer, 0.15));
      let through = colOpaque * vbPath + absorb * (vec3f(1.0) - vbPath);
      let Fcl = clamp(F2, 0.0, 1.0);
      let seeThrough = clamp(0.10 + 0.40 * (1.0 - beer.g) * (1.0 - smoothstep(8.0, 48.0, gap)), 0.0, 0.55);
      var wcol = mix(absorb * wrap + refr2 * beer * S.wRefr, through, seeThrough);
      wcol += hdrEnv(n) * 0.08 * (1.0 - Fcl);
      wcol = mix(wcol, ssr, Fcl);
      wcol += spec2 * Fcl;
      wcol += lampSpec(world, n, rd) * Fcl;
      let crestThin = exp(-max(th, 0.0) / max(S.ptR * 7.0, 1.0));
      wcol += vec3f(0.045, 0.16, 0.145) * crestThin * (1.0 - clamp(foam, 0.0, 1.0));
      wcol = mix(wcol, vec3f(0.9, 0.95, 0.98), clamp(foam, 0.0, 1.0) * hybridFoamAlbedoMix(sheetWeight));
      wcol *= 1.0 - bodyShade * 0.30;
      wcol = mix(wcol, colOpaque, poke * 0.92);
      // Ligne d'eau sombre issue de la même SDF que l'objet visible. Elle
      // subsiste au repos, contrairement à l'écume de sillage.
      wcol = mix(wcol, wcol * vec3f(0.50, 0.68, 0.73), bodyContact * 0.38);
      // The guide composes outgoing rays before the incident-volume integral.
      // TIR also takes this path so screen-space transmission and foam cannot
      // replace any of the reflected radiance past the critical angle.
      if (surface.simpleSheet || totalInternalReflection) { wcol = mix(refr2, ssr, Fcl) + spec2 * Fcl; }
      let useTankBoxVol = !invisibleTank() && ENV.extra.z < 0.5;
      let pathW = select(0.0, immersedPathLength(ro, world, bmin, waterLevelY(bmin, bmax), bmax), useTankBoxVol);
      wcol = waterRadianceLinear(wcol, pathW);
      if (under && useTankBoxVol && pathW > 0.02) {
          wcol += underwaterVolumeVariation(ro, rd, pathW) * underBlend;
          wcol += sunShafts(ro, rd, min(pathW, 380.0)) * underBlend;
          wcol += lampShafts(ro, rd, min(pathW, 380.0)) * underBlend;
          wcol += motes(ro, rd, min(pathW, 380.0)) * underBlend;
      }
      col = wcol;
      tHit = surfaceDepth;
      surfaceComposed = true;
    }
  }
  // Keep the final-volume continuation independent of the surface branch.
  if (S.view != 0u && !isWater) {
    return shadeColor(tOpaque, vec4f(0.03, 0.03, 0.04, 1.0));
  }
  let useBoxFinal = !invisibleTank() && ENV.extra.z < 0.5;
  if (S.view == 0u && !surfaceComposed && useBoxFinal) {
    let hitP = ro + rd * min(tHit, 1e6);
    let path = immersedPathLength(ro, hitP, bmin, waterLevelY(bmin, bmax), bmax);
    if (path > 0.02) {
      col = waterRadianceLinear(col, path);
    }
  }
  if (under && S.view == 0u && !surfaceComposed) {
    let hitP = ro + rd * min(tHit, 1e6);
    let farPath = select(0.0, immersedPathLength(ro, hitP, bmin, waterLevelY(bmin, bmax), bmax), useBoxFinal);
    if (farPath > 0.02) {
      let far = min(farPath, 420.0);
      col += underwaterVolumeVariation(ro, rd, far) * underBlend;
      col += sunShafts(ro, rd, far) * underBlend;
      col += lampShafts(ro, rd, far) * underBlend;
      col += motes(ro, rd, far) * underBlend;
    }
  }

  if (S.view == 0u) {
    col += underwaterEmitterGlow(ro, rd, tOpaque);
  }
  col = applyGlass(ro, rd, bmin, bmax, tGlass, tHit, col);
  if (S.view == 0u) { col = filmicOut(col); }

  return shadeColor(tOpaque, vec4f(col, 1.0));
}`;
}

export const shade3Program = shadeProgramWithTargets(false);
