/**
 * Forward-projected differential-area caustic map (Evan Wallace / threejs-water method).
 *
 * Rasterizes a virtual grid of the water surface into a 512×512 additive RGBA16F
 * caustic texture in ONE instanced draw call (3 instances = R, G, B Cauchy dispersion).
 * Because overlapping refracted triangles sum additively with hardware dpdx/dpdy
 * `oldArea / newArea`, wave crests fold light into razor-sharp luminous caustic webs
 * instead of single-ray inverse-projected approximations.
 */

import { ENV3_WGSL } from './envUniform3d';
import { HEIGHTFIELD_GUIDE_WGSL } from './shaders/3d/heightfieldGuide';
import { CAUSTIC_SUN_FADE_WGSL } from './lightingAmbiance3d';

export const CAUSTIC_MAP_SIZE_3D = 512;
export const CAUSTIC_MESH_CELLS_3D = 112;
export const CAUSTIC_VERTEX_COUNT_3D = CAUSTIC_MESH_CELLS_3D * CAUSTIC_MESH_CELLS_3D * 6;

/** CPU reference oracle for differential-area caustic brightness conservation. */
export function forwardCausticBrightness(oldArea: number, newArea: number, maxGain = 4.2): number {
  if (!Number.isFinite(oldArea) || oldArea <= 0) return 0;
  const safeNew = Math.max(Number.isFinite(newArea) ? newArea : 0, oldArea * 0.08 + 1e-8);
  return Math.min(maxGain, Math.max(0, oldArea / safeNew));
}

export const causticMap3Program = /* wgsl */`
${ENV3_WGSL}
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
@group(0) @binding(0) var<uniform> ENV : Env;
@group(0) @binding(1) var<uniform> S   : Ssfr;
@group(0) @binding(2) var<storage, read> waveState : array<vec2f>;
${HEIGHTFIELD_GUIDE_WGSL}
${CAUSTIC_SUN_FADE_WGSL}

const GRID_N : u32 = ${CAUSTIC_MESH_CELLS_3D}u;

struct VSOut {
  @builtin(position) pos : vec4f,
  @location(0) oldPos    : vec2f,
  @location(1) newPos    : vec2f,
  @location(2) @interpolate(flat) channel : u32,
  @location(3) edgeFade  : f32,
};

fn sunDir() -> vec3f {
  let az = ENV.sun.x * 0.01745329252;
  let el = ENV.sun.y * 0.01745329252;
  let ce = cos(el);
  return normalize(vec3f(ce * cos(az), sin(el), ce * sin(az)));
}

fn projectRayToFloor(sxz : vec2f, sy : f32, n : vec3f, L : vec3f, eta : f32, floorY : f32) -> vec2f {
  let rd = refract(-L, n, eta);
  if (dot(rd, rd) < 1e-6 || rd.y >= -0.08) { return sxz; }
  let t = max(0.0, (sy - floorY) / (-rd.y));
  return sxz + rd.xz * t;
}

@vertex
fn vs(@builtin(vertex_index) vi : u32, @builtin(instance_index) inst : u32) -> VSOut {
  var o : VSOut;
  o.channel = inst;
  let fade = causticSunFadeFrom(ENV.sun.y, ENV.light.x);
  let L = sunDir();
  if (!hfAvailable() || S.wCaustics <= 0.001 || fade <= 0.001 || L.y < 0.04) {
    o.pos = vec4f(2.0, 2.0, 0.0, 1.0);
    o.oldPos = vec2f(0.0);
    o.newPos = vec2f(0.0);
    o.edgeFade = 0.0;
    return o;
  }

  let quad = vi / 6u;
  let corner = vi % 6u;
  let qx = quad % GRID_N;
  let qz = quad / GRID_N;
  var dx = 0u;
  var dz = 0u;
  if (corner == 1u || corner == 3u || corner == 4u) { dx = 1u; }
  if (corner == 2u || corner == 4u || corner == 5u) { dz = 1u; }

  let u = f32(qx + dx) / f32(GRID_N);
  let v = f32(qz + dz) / f32(GRID_N);
  let bmin = ENV.bmin.xz;
  let bmax = ENV.bmax.xz;
  let span = max(bmax - bmin, vec2f(1.0));
  let sxz = bmin + vec2f(u, v) * span;

  let iorBase = max(S.ior, 1.01);
  var ior = iorBase;
  if (inst == 0u) { ior = max(iorBase - 0.0060, 1.005); }
  else if (inst == 2u) { ior = iorBase + 0.0075; }
  let eta = 1.0 / ior;

  let waterY = ENV.hf.y;
  let floorY = ENV.bmin.y;
  let sy = waterY + hfHeightAt(sxz);
  // Amplify wave normal gently for crisper visible caustic filaments at shallow ripples.
  let nRaw = hfNormalAt(sxz);
  let n = normalize(vec3f(nRaw.x * 1.15, max(nRaw.y, 0.25), nRaw.z * 1.15));

  let flatHit = projectRayToFloor(sxz, waterY, vec3f(0.0, 1.0, 0.0), L, eta, floorY);
  let waveHit = projectRayToFloor(sxz, sy, n, L, eta, floorY);

  // Normalize floor coordinates into [0, 1] texture UV centered on the tank floor.
  let flatShift = flatHit - sxz;
  let uvFloor = (waveHit - flatShift - bmin) / span;
  let clip = vec2f(uvFloor.x * 2.0 - 1.0, 1.0 - uvFloor.y * 2.0);

  let border = min(min(u, 1.0 - u), min(v, 1.0 - v));
  o.pos = vec4f(clip, 0.0, 1.0);
  o.oldPos = flatHit;
  o.newPos = waveHit;
  o.edgeFade = smoothstep(0.0, 0.035, border);
  return o;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4f {
  // Differential area conservation (Evan Wallace / threejs-water):
  // Brightness = original area / refracted projected area.
  let oldDx = dpdx(in.oldPos);
  let oldDy = dpdy(in.oldPos);
  let newDx = dpdx(in.newPos);
  let newDy = dpdy(in.newPos);
  let oldArea = abs(oldDx.x * oldDy.y - oldDx.y * oldDy.x);
  let newArea = abs(newDx.x * newDy.y - newDx.y * newDy.x);
  if (oldArea <= 1e-8) { discard; }
  let intensity = clamp(oldArea / max(newArea, oldArea * 0.08 + 1e-6), 0.0, 4.2) * in.edgeFade;
  var rgb = vec3f(0.0);
  if (in.channel == 0u) { rgb.r = intensity; }
  else if (in.channel == 1u) { rgb.g = intensity; }
  else { rgb.b = intensity; }
  return vec4f(rgb, 0.0);
}
`;
