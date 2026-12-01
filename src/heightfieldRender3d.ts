import { SceneAsset3D, TAP_ASSET_WGSL, duckUnitTriangles, surfboardUnitTriangles } from './tapAsset3d';
import { perspectiveViewProjection3D } from './camera3d';
import { ENV_SKY_WGSL } from './env3d';
import type { FluidRenderer3D } from './fluidRenderer3d';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { checkedRenderTargetAllocation3D, checkRenderTargetBudget3D, configureCanvasSwapchain, heightfieldRenderTargetBytes3D } from './renderTargetAllocation3d';
import type { HeightfieldRenderSource3D } from './heightfieldSurface3d';
import {
  bakeIblIrr,
  bakeIblSpec,
  bakeIblSpecMipChain,
  encodeRgba16Float,
  encodeRgba16FloatRows,
  IBL_IRR_H,
  IBL_IRR_W,
  IBL_SPEC_H,
  IBL_SPEC_MIP_COUNT,
  IBL_SPEC_W,
} from './ibl';
import { camBasis, ssfrParticleLod, writeR3P, type SsfrParticleLod } from './render3d';
import { WhitewaterOverlay3D, type WhitewaterLayer3D } from './whitewaterOverlay3d';
import { fitRenderSize, MAX_LIGHTS } from './renderSafety';
import { LOCAL_LIGHTS_3D_WGSL } from './localLights3d';
import { CAUSTIC_SUN_FADE_WGSL } from './lightingAmbiance3d';
import { SHEET_SOLAR_SPEC_WGSL } from './sheetSpecular3d';
import { SSFR_DEFAULTS, type SsfrTerms } from './ssfr';
import { BODY_SDF_WGSL } from './shaders/3d/bodySdf';
import { WATER_CONTACT_WGSL } from './waterContact3d';
import { MESH_WATERLINE_WGSL, packMeshWaterlineBuffer, WATERLINE_BUFFER_FLOATS, type WaterlineBody } from './meshWaterline3d';
import { WATER_MEDIUM_WGSL } from './waterMedium3d';

export const heightfieldSurfaceProgram = /* wgsl */`
struct Camera {
  vp: mat4x4f,
  eyeTan: vec4f,
  rightAspect: vec4f,
  upCanvasW: vec4f,
  fwdCanvasH: vec4f,
}
struct Params {
  grid: vec4f,
  domain: vec4f,
  optics: vec4f,
  scene: vec4f,
  light: vec4f,
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read> waveState: array<vec2f>;
@group(0) @binding(3) var<storage, read> bodies: array<vec4f>;
@group(0) @binding(4) var iblSamp: sampler;
@group(0) @binding(5) var iblSpec: texture_2d<f32>;
@group(0) @binding(6) var iblIrr: texture_2d<f32>;
@group(0) @binding(7) var cauSamp: sampler;
@group(0) @binding(8) var cauTex: texture_2d<f32>;
@group(0) @binding(9) var sceneTex: texture_2d<f32>;
@group(0) @binding(10) var<storage, read> waterline: array<vec4f>;
@group(0) @binding(11) var<storage, read> lamps: array<vec4f>;
${ENV_SKY_WGSL}
${CAUSTIC_SUN_FADE_WGSL}
${SHEET_SOLAR_SPEC_WGSL}
${TAP_ASSET_WGSL}
${BODY_SDF_WGSL}
${WATER_CONTACT_WGSL}
${MESH_WATERLINE_WGSL}
${WATER_MEDIUM_WGSL}
${LOCAL_LIGHTS_3D_WGSL}

fn lampCountHf() -> u32 { return min(${MAX_LIGHTS}u, u32(max(params.light.y, 0.0))); }
fn localAssetLightHf(hit: TapHit, world: vec3f, incident: vec3f) -> vec3f {
  let fresnel = mix(vec3f(0.045), hit.color, hit.metallic);
  return hit.color * (1.0 - hit.metallic) * localLampDiffuse3D(world, hit.normal, lampCountHf())
    + fresnel * localLampSpec3D(world, hit.normal, incident, lampCountHf());
}
fn localLampBlocked3D(world: vec3f, direction: vec3f, distance: f32) -> f32 {
  for (var i = 0u; i < min(u32(params.scene.x), 8u); i++) {
    if (abs(bodies[i * 4u].w) <= 0.01) { continue; }
    let hit = bodySurfaceWorldHf(world + direction * 0.05, direction, i);
    if (hit.distance > 0.1 && hit.distance < distance) { return 1.0; }
  }
  return 0.0;
}

fn waveAt(x: u32, z: u32, n: u32) -> f32 {
  return waveState[min(z, n - 1u) * n + min(x, n - 1u)].x;
}
fn sunDir() -> vec3f { return envSunDir(params.scene.y, params.scene.z); }
fn sheetBodyShade(p : vec3f) -> f32 {
  let L = sunDir();
  var sh = 0.0;
  let nBody = min(u32(max(params.scene.x, 0.0)), 8u);
  for (var i = 0u; i < nBody; i++) {
    let b = bodies[i * 4u];
    let r = abs(b.w);
    if (r <= 0.01) { continue; }
    let toC = b.xyz - p;
    if (dot(toC, L) < 1.0) { continue; }
    let closest = p + L * dot(toC, L);
    let d = length(b.xyz - closest);
    sh = max(sh, 1.0 - smoothstep(r * 0.72, r * 1.55, d));
  }
  return clamp(sh, 0.0, 1.0);
}
fn quadCorner(vertexIndex: u32) -> vec2u {
  let corners = array<vec2u, 6>(
    vec2u(0u, 0u), vec2u(1u, 0u), vec2u(0u, 1u),
    vec2u(0u, 1u), vec2u(1u, 0u), vec2u(1u, 1u)
  );
  return corners[vertexIndex % 6u];
}
fn tiledBottom(uv: vec2f, caustic: f32) -> vec3f {
  let world = vec3f(mix(params.grid.z, params.grid.w, uv.x), params.domain.w,
    mix(params.domain.x, params.domain.y, uv.y));
  let tile = sceneTileMaps(world, camera.eyeTan.xyz, 0);
  return sceneTileLight(world, camera.eyeTan.xyz, sunDir(), params.scene.w, params.light.x, 0)
    * caustic * envEdgeAo(uv)
    + tile.color * localLampDiffuse3D(world, vec3f(0.0, 1.0, 0.0), lampCountHf())
    + localLampSpec3D(world, vec3f(0.0, 1.0, 0.0), normalize(world - camera.eyeTan.xyz), lampCountHf()) * 0.045;
}
/** Décor studio analytique vu au travers d'une paroi. Le rayon part juste à
 * l'extérieur du bassin et rencontre le sol, le plafond ou un mur du studio ;
 * le verre ne se résume donc pas à un échantillon uniforme du ciel. */
fn transmittedStudio(ro : vec3f, rd : vec3f) -> vec3f {
  let room = 580.0;
  let ceiling = 420.0;
  var best = 1.0e7;
  var hit = vec3f(0.0);
  var normal = vec3f(0.0, 1.0, 0.0);
  if (rd.y < -1.0e-4) {
    let t = (-0.5 - ro.y) / rd.y;
    if (t > 0.02 && t < best) { best = t; hit = ro + rd * t; normal = vec3f(0.0, 1.0, 0.0); }
  }
  if (rd.y > 1.0e-4) {
    let t = (ceiling - ro.y) / rd.y;
    if (t > 0.02 && t < best) { best = t; hit = ro + rd * t; normal = vec3f(0.0, -1.0, 0.0); }
  }
  if (abs(rd.x) > 1.0e-4) {
    let side = select(-room, room, rd.x > 0.0);
    let t = (side - ro.x) / rd.x;
    if (t > 0.02 && t < best) {
      best = t; hit = ro + rd * t; normal = vec3f(-sign(rd.x), 0.0, 0.0);
    }
  }
  if (abs(rd.z) > 1.0e-4) {
    let side = select(-room, room, rd.z > 0.0);
    let t = (side - ro.z) / rd.z;
    if (t > 0.02 && t < best) {
      best = t; hit = ro + rd * t; normal = vec3f(0.0, 0.0, -sign(rd.z));
    }
  }
  if (best >= 1.0e6) { return envSkyRough(rd, 0.12); }
  let floorHit = normal.y > 0.5;
  let grid = abs(fract(hit.xz / 46.0) - vec2f(0.5));
  let grout = select(0.34, 1.0, min(grid.x, grid.y) > 0.035);
  let plaster = vec3f(0.56, 0.59, 0.60)
    * (0.92 + 0.08 * sin(hit.x * 0.008 + hit.z * 0.011));
  let floorColor = sceneTileMaps(hit, ro, 1).color;
  let albedo = select(plaster, floorColor, floorHit);
  let key = max(params.scene.w, 0.0);
  let nSun = max(dot(normal, sunDir()), 0.0);
  return albedo * (envIrr(normal) * 0.34 + vec3f(key * (0.18 + 0.62 * nSun)));
}
fn sampleCaustic(uv: vec2f) -> f32 {
  let sheet = clamp(textureSampleLevel(cauTex, cauSamp, clamp(uv, vec2f(0.001), vec2f(0.999)), 0.0).r, 0.28, 3.2);
  return tankCausticFromSheet(sheet, params.optics.w, causticSunFadeFrom(params.scene.z, params.scene.w));
}
fn heightfieldWaterAttenuation(distance: f32) -> vec3f {
  return exp(-vec3f(0.010, 0.0048, 0.0022) * max(distance, 0.0) * params.optics.y);
}

/** Micro-ondes uniquement optiques : elles cassent l'aplat d'une nappe calme
 * sans gonfler la géométrie ni fabriquer de grosses particules. Les trois
 * directions et vitesses évitent le motif sinusoïdal unique. */
fn microWaterNormal(world: vec3f, macroNormal: vec3f) -> vec3f {
  let t = params.domain.z;
  let d0 = normalize(vec2f(0.91, 0.41));
  let d1 = normalize(vec2f(-0.38, 0.93));
  let d2 = normalize(vec2f(0.63, -0.78));
  let slope = d0 * (cos(dot(world.xz, d0) * 0.071 + t * 1.18) * 0.030)
    + d1 * (cos(dot(world.xz, d1) * 0.109 - t * 0.86) * 0.020)
    + d2 * (cos(dot(world.xz, d2) * 0.163 + t * 1.53) * 0.011);
  return normalize(macroNormal + vec3f(-slope.x, 0.0, -slope.y));
}

fn heightfieldBodyWake(world: vec3f) -> f32 {
  var wake = 0.0;
  let waterY = heightfieldWaterAt(world.xz);
  let count = min(u32(params.scene.x), 8u);
  for (var i = 0u; i < count; i++) {
    let body = bodies[i * 4u];
    let r = abs(body.w);
    if (r <= 0.01) { continue; }
    let axes = bodyAxesHf(i);
    wake = max(wake, bodyDirectedWake(
      world, body.xyz, r, bodies[i * 4u + 1u].xyz, axes[2], waterY
    ));
  }
  return wake;
}

fn contactPixelWorld(world: vec3f) -> f32 {
  let depth = length(world - camera.eyeTan.xyz);
  return 2.0 * depth * camera.eyeTan.w / max(round(camera.fwdCanvasH.w), 1.0);
}

fn heightfieldPlanarContact(world: vec3f, index: u32) -> f32 {
  let body = bodies[index * 4u];
  let r = abs(body.w);
  if (r <= 0.01) { return 0.0; }
  let planar = vec3f(world.x, params.grid.y, world.z);
  let pixelWorld = contactPixelWorld(planar);
  if (body.w > 0.0 || bodies[index * 4u + 1u].w < 0.0) {
    return bodyContactIsoPx(meshWaterlineDistance(world, index), pixelWorld);
  }
  let axes = bodyAxesHf(index);
  let delta = planar - body.xyz;
  let local = vec3f(dot(delta, axes[0]), dot(delta, axes[1]), dot(delta, axes[2]));
  let circle = bodyVisualSdLocal(local, r, false);
  return bodyContactIsoPx(length(vec2f(circle, world.y - params.grid.y)), pixelWorld);
}

fn heightfieldBodyContact(world: vec3f) -> f32 {
  var contact = 0.0;
  let count = min(u32(params.scene.x), 8u);
  for (var i = 0u; i < count; i++) {
    contact = max(contact, heightfieldPlanarContact(world, i));
  }
  return contact;
}

fn bodySurfaceWorldHf(ro: vec3f, rd: vec3f, index: u32) -> BodySurfaceHit {
  let body = bodies[index * 4u];
  let axes = bodyAxesHf(index);
  let delta = ro - body.xyz;
  let localRo = vec3f(dot(delta, axes[0]), dot(delta, axes[1]), dot(delta, axes[2]));
  let localRd = normalize(vec3f(dot(rd, axes[0]), dot(rd, axes[1]), dot(rd, axes[2])));
  let surface = bodySurfaceLocal(localRo, localRd, abs(body.w), body.w > 0.0, bodies[index * 4u + 1u].w < 0.0);
  let n = surface.normal;
  return BodySurfaceHit(surface.distance, normalize(axes[0] * n.x + axes[1] * n.y + axes[2] * n.z), surface.albedo, surface.roughness);
}
fn heightfieldBodyMaterial(hit: vec3f, normal: vec3f, albedo: vec3f, V: vec3f, r: f32, dryRoughness: f32, index: u32) -> vec3f {
  let waterY = heightfieldWaterAt(hit.xz);
  let wet = bodyWetMask(hit.y, waterY, r);
  let contact = heightfieldPlanarContact(hit, index);
  let cauUv = vec2f(
    (hit.x - params.grid.z) / max(params.grid.w - params.grid.z, 1.0),
    (hit.z - params.domain.x) / max(params.domain.y - params.domain.x, 1.0)
  );
  let cau = sampleCaustic(cauUv);
  let base = mix(albedo, albedo * vec3f(0.34, 0.50, 0.58), max(wet * 0.66, contact * 0.78))
    * mix(1.0, cau, wet * 0.58);
  let NoV = max(dot(normal, V), 0.0);
  let roughness = mix(dryRoughness, 0.12, wet * 0.72);
  let F0 = vec3f(0.045);
  let F = F0 + (vec3f(1.0) - F0) * pow(1.0 - NoV, 5.0);
  let key = max(params.scene.w, 0.0);
  let diffuse = base * (envIrr(normal) * 0.30 + vec3f(key * (0.16 + 0.78 * max(dot(normal, sunDir()), 0.0))));
  return diffuse + envSkyRough(reflect(-V, normal), roughness) * F
    + base * localLampDiffuse3D(hit, normal, lampCountHf())
    + localLampSpec3D(hit, normal, -V, lampCountHf()) * F;
}
// Radiance linéaire : chaque segment immergé est intégré avant tonemapping.
// La réflexion parcourt objet → surface puis surface → œil ; compter seulement
// le second trajet laisse les flotteurs réfléchis artificiellement saturés.
fn heightfieldWaterRadiance(radiance: vec3f, distance: f32) -> vec3f {
  let attenuation = exp(-vec3f(0.010, 0.0048, 0.0022) * max(distance, 0.0) * params.optics.y);
  return radiance * attenuation + vec3f(0.018, 0.085, 0.145) * (vec3f(1.0) - attenuation);
}
fn heightfieldUnderwaterComposite(color: vec3f, distance: f32) -> vec3f {
  return heightfieldWaterRadiance(color, distance);
}
fn heightfieldCameraWaterPath(hit: vec3f) -> f32 {
  let eye = camera.eyeTan.xyz;
  let bmin = vec3f(params.grid.z, params.domain.w, params.domain.x);
  let bmax = vec3f(params.grid.w, params.grid.y + 36.0, params.domain.y);
  return immersedPathLength(eye, hit, bmin, params.grid.y, bmax);
}
fn heightfieldInTankXz() -> bool {
  return camera.eyeTan.x >= params.grid.z && camera.eyeTan.x <= params.grid.w
    && camera.eyeTan.z >= params.domain.x && camera.eyeTan.z <= params.domain.y;
}
fn heightfieldCameraUnderwater() -> bool {
  return heightfieldInTankXz()
    && camera.eyeTan.y > params.domain.w
    && camera.eyeTan.y < params.grid.y;
}
fn heightfieldCameraImmersion() -> f32 {
  if (!heightfieldInTankXz()) { return 0.0; }
  return 1.0 - smoothstep(params.grid.y - 6.0, params.grid.y + 4.0, camera.eyeTan.y);
}
fn heightfieldSceneReflection(ro: vec3f, rd: vec3f, maxDistance: f32, background: vec3f, underwater: bool) -> vec3f {
  var color = background;
  var nearest = maxDistance;
  let count = min(u32(params.scene.x), 8u);
  for (var i = 0u; i < count; i++) {
    let body = bodies[i * 4u];
    if (abs(body.w) <= 0.01) { continue; }
    let surface = bodySurfaceWorldHf(ro, rd, i);
    if (surface.distance <= 0.04 || surface.distance >= nearest) { continue; }
    nearest = surface.distance;
    let n = select(surface.normal, -surface.normal, dot(surface.normal, rd) > 0.0);
    color = heightfieldBodyMaterial(ro + rd * nearest, n, surface.albedo, -rd, abs(body.w), surface.roughness, i);
  }
  let tapHit = sceneAssetSurface(ro, rd, nearest);
  if (tapHit.distance > 0.04) {
    nearest = tapHit.distance;
    color = sceneAssetMaterial(tapHit, rd, sunDir(), params.scene.w, params.light.x)
      + localAssetLightHf(tapHit, ro + rd * nearest, rd);
  }
  if (underwater) { return heightfieldWaterRadiance(color, nearest); }
  return color;
}

struct WaterVert {
  world: vec3f,
  normal: vec3f,
  uv: vec2f,
  curvature: f32,
}
struct SurfaceVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) curvature: f32,
}

fn waterVert(vertexIndex: u32) -> WaterVert {
  let n = u32(params.grid.x);
  let cells = n - 1u;
  let cellIndex = vertexIndex / 6u;
  let corner = quadCorner(vertexIndex);
  let gx = cellIndex % cells + corner.x;
  let gz = cellIndex / cells + corner.y;
  let h = waveAt(gx, gz, n);
  let hL = waveAt(select(gx, gx - 1u, gx > 0u), gz, n);
  let hR = waveAt(min(gx + 1u, n - 1u), gz, n);
  let hD = waveAt(gx, select(gz, gz - 1u, gz > 0u), n);
  let hU = waveAt(gx, min(gz + 1u, n - 1u), n);
  let uv = vec2f(f32(gx), f32(gz)) / f32(n - 1u);
  let dx = (params.grid.w - params.grid.z) / f32(n - 1u);
  let dz = (params.domain.y - params.domain.x) / f32(n - 1u);
  var out: WaterVert;
  out.world = vec3f(
    mix(params.grid.z, params.grid.w, uv.x),
    params.grid.y + h,
    mix(params.domain.x, params.domain.y, uv.y)
  );
  out.normal = normalize(vec3f((hL - hR) / max(dx, 1e-4), 2.0, (hD - hU) / max(dz, 1e-4)));
  out.uv = uv;
  out.curvature = hL + hR + hD + hU - 4.0 * h;
  return out;
}

@vertex fn vsWater(@builtin(vertex_index) vertexIndex: u32) -> SurfaceVertex {
  let water = waterVert(vertexIndex);
  var out: SurfaceVertex;
  out.position = camera.vp * vec4f(water.world, 1.0);
  out.world = water.world;
  out.normal = water.normal;
  out.uv = water.uv;
  out.curvature = water.curvature;
  return out;
}

struct CausticVert {
  @builtin(position) position: vec4f,
  @location(0) surface: vec3f,
  @location(1) hit: vec3f,
};
@vertex fn vsCaustic(@builtin(vertex_index) vertexIndex: u32) -> CausticVert {
  let water = waterVert(vertexIndex);
  let n = microWaterNormal(water.world, water.normal);
  let eta = 1.0 / max(params.optics.x, 1.01);
  var rd = refract(-sunDir(), n, eta);
  if (dot(rd, rd) < 1e-6) { rd = -sunDir(); }
  let floorY = params.domain.w;
  let t = (water.world.y - floorY) / max(abs(rd.y), 0.08) * sign(-rd.y);
  let hit = water.world + rd * max(t, 0.0);
  let uv = vec2f(
    (hit.x - params.grid.z) / max(params.grid.w - params.grid.z, 1.0),
    (hit.z - params.domain.x) / max(params.domain.y - params.domain.x, 1.0)
  );
  var out: CausticVert;
  out.position = vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
  out.surface = water.world;
  out.hit = hit;
  return out;
}
@fragment fn fsCaustic(in: CausticVert) -> @location(0) vec4f {
  let oldArea = length(cross(dpdx(in.surface), dpdy(in.surface)));
  let newArea = length(cross(dpdx(in.hit), dpdy(in.hit)));
  let ratio = clamp(oldArea / max(newArea, 1e-8), 0.05, 8.0);
  let v = ratio * 0.22;
  return vec4f(v, v, v, 1.0);
}

@fragment fn fsWater(in: SurfaceVertex) -> @location(0) vec4f {
  let n = microWaterNormal(in.world, normalize(in.normal));
  let view = normalize(camera.eyeTan.xyz - in.world);
  let incident = -view;
  let bodyWake = heightfieldBodyWake(in.world);
  let bodyContact = heightfieldBodyContact(in.world);
  if (params.optics.z == 25.0) { return vec4f(vec3f(bodyContact), 1.0); }
  let reflectionRoughness = clamp(
    0.045 + smoothstep(0.015, 0.18, abs(in.curvature)) * 0.22 + bodyWake * 0.10,
    0.04, 0.32
  );
  let depth = max(in.world.y - params.domain.w, 0.0);
  let span = max(vec2f(params.grid.w - params.grid.z, params.domain.y - params.domain.x), vec2f(1.0));
  let underwater = heightfieldCameraUnderwater();
  let faceN = select(n, -n, underwater);
  let eta = select(1.0 / max(params.optics.x, 1.01), max(params.optics.x, 1.01), underwater);
  let refracted = refract(incident, faceN, eta);
  let cosI = max(dot(faceN, view), 0.0);
  let totalInternalReflection = underwater && waterToAirTir(cosI, params.optics.x);
  let fresnelBase = 0.0204;
  var fresnel = fresnelBase + (1.0 - fresnelBase) * pow(1.0 - cosI, 5.0);
  if (totalInternalReflection) { fresnel = 1.0; }
  let localSpecular = localLampSpec3D(in.world, faceN, incident, lampCountHf());
  let solarSlope = clamp(length(faceN.xz) + smoothstep(0.015, 0.18, abs(in.curvature)), 0.0, 1.0);
  let solar = sheetSolarSpecFrom(faceN, view, sunDir(), solarSlope, params.light.z, params.scene.w);
  if (params.optics.z == 7.0) { return vec4f(envFilmic(solar + localSpecular) * fresnel, 1.0); }

  if (underwater) {
    let reflected = reflect(incident, faceN);
    let tBottom = depth / max(-reflected.y, 0.08);
    let reflectedUv = in.uv + reflected.xz * tBottom / span;
    let reflectedCaustic = sampleCaustic(reflectedUv);
    let reflectedFloorDetailed = tiledBottom(reflectedUv, reflectedCaustic);
    let reflectedFloorAverage = vec3f(0.48, 0.55, 0.56) * (0.74 + reflectedCaustic * 0.16);
    // La sous-face n'est pas un miroir parfait. À incidence rasante, garder le
    // damier analytique produit des courbes topographiques noires ; sa moyenne
    // préfiltrée représente une réflexion microfacette bien plus naturelle.
    let reflectedFloor = mix(
      reflectedFloorDetailed,
      reflectedFloorAverage,
      smoothstep(0.28, 0.72, 1.0 - cosI)
    );
    var exitDir = refracted;
    if (totalInternalReflection || dot(exitDir, exitDir) < 1e-6) { exitDir = reflected; }
    var throughSurface = envSkyRough(normalize(exitDir), reflectionRoughness);
    if (!totalInternalReflection) {
      // Même scène que la réflexion (corps + robinet), décalée vers l'air :
      // le robinet seul laissait le canard émergé invisible dans la fenêtre de Snell.
      throughSurface = heightfieldSceneReflection(
        in.world - faceN * 0.08, normalize(exitDir), 1e6, throughSurface, false
      );
    }
    let sceneReflection = heightfieldSceneReflection(in.world + faceN * 0.08, reflected, tBottom, reflectedFloor, true);
    if (params.optics.z == 21.0) { return vec4f(envFilmic(sceneReflection), 1.0); }
    var colorUnder = mix(throughSurface, sceneReflection, fresnel);
    let waterPath = heightfieldCameraWaterPath(in.world);
    colorUnder = heightfieldWaterRadiance(colorUnder, waterPath);
    let specUnder = solar;
    colorUnder += specUnder * fresnel * 0.35;
    colorUnder += localSpecular * fresnel;
    let transmittedRipple = 0.96 + 0.10 * pow(max(dot(n, sunDir()), 0.0), 16.0);
    colorUnder *= transmittedRipple;
    colorUnder = mix(colorUnder, vec3f(0.30, 0.47, 0.53), bodyWake * 0.07);
    colorUnder = mix(colorUnder, colorUnder * vec3f(0.54, 0.72, 0.76), bodyContact * 0.30);
    colorUnder *= 1.0 - sheetBodyShade(in.world) * 0.30;
    return vec4f(envFilmic(colorUnder), 1.0);
  }

  let reflected = reflect(incident, faceN);
  let reflection = heightfieldSceneReflection(
    in.world + faceN * 0.08, reflected, 1000.0, envSkyRough(reflected, reflectionRoughness), false
  );
  if (params.optics.z == 21.0) { return vec4f(envFilmic(reflection), 1.0); }
  let bottomUv = in.uv + refracted.xz * depth / span;
  let caustic = sampleCaustic(bottomUv);
  // Réfraction écran : la première passe contient le bassin, le décor et les
  // objets. Contrairement au précédent échantillonnage du seul carrelage, un
  // canard ou une balle immergés restent donc visibles à travers l'interface.
  let screenSize = max(vec2f(camera.upCanvasW.w, camera.fwdCanvasH.w), vec2f(1.0));
  let screenUv = in.position.xy / screenSize;
  let screenNormal = vec2f(
    dot(faceN, camera.rightAspect.xyz),
    -dot(faceN, camera.upCanvasW.xyz)
  );
  let distortion = screenNormal * (0.006 + min(depth, 300.0) * 0.00003)
    * (0.72 + min(abs(in.curvature) * 3.0, 0.65));
  let sceneUv = clamp(screenUv + distortion, vec2f(0.001), vec2f(0.999));
  let refractedScene = textureSampleLevel(sceneTex, cauSamp, sceneUv, 0.0).rgb;
  // La prépasse a déjà intégré le chord immergé (R3) avant tonemapping.
  // Une seconde Beer écran, avec d'autres σ, cyanisait la nappe et
  // contredisait le même objet vu à travers la paroi.
  let refraction = refractedScene;
  let reflectedDisplay = envFilmic(reflection + solar + localSpecular);
  var color = mix(refraction, reflectedDisplay, fresnel);
  // La nappe calme reçoit surtout une variation de rugosité : une teinte trop
  // forte transforme les bras du sillage en deux traits blancs artificiels.
  color = mix(color, vec3f(0.68, 0.78, 0.80), bodyWake * 0.12);
  color = mix(color, color * vec3f(0.50, 0.68, 0.73), bodyContact * 0.38);
  color *= 1.0 - sheetBodyShade(in.world) * 0.30;
  return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0);
}

struct BottomVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) world: vec3f,
}
@vertex fn vsBottom(@builtin(vertex_index) vertexIndex: u32) -> BottomVertex {
  let uv = vec2f(quadCorner(vertexIndex));
  let world = vec3f(
    mix(params.grid.z, params.grid.w, uv.x),
    params.domain.w,
    mix(params.domain.x, params.domain.y, uv.y)
  );
  var out: BottomVertex;
  out.position = camera.vp * vec4f(world, 1.0);
  out.uv = uv;
  out.world = world;
  return out;
}
@fragment fn fsBottom(in: BottomVertex) -> @location(0) vec4f {
  if (params.optics.z == 25.0 || params.optics.z == 21.0 || params.optics.z == 7.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  var color = tiledBottom(in.uv, sampleCaustic(in.uv));
  let waterPath = heightfieldCameraWaterPath(in.world);
  color = mix(color, heightfieldUnderwaterComposite(color, waterPath), step(1e-3, waterPath));
  return vec4f(envFilmic(color), 1.0);
}

struct WallVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) world: vec3f,
  @location(2) normal: vec3f,
}
@vertex fn vsWall(@builtin(vertex_index) vertexIndex: u32) -> WallVertex {
  let wall = vertexIndex / 6u;
  let c = vec2f(quadCorner(vertexIndex));
  let minX = params.grid.z; let maxX = params.grid.w;
  let minZ = params.domain.x; let maxZ = params.domain.y;
  let y0 = params.domain.w; let y1 = tapParams.tankOrigin.y + 300.0 * tapParams.tankScale.y;
  var world = vec3f(0.0);
  var n = vec3f(0.0, 0.0, 1.0);
  if (wall == 0u) { world = vec3f(minX, mix(y0, y1, c.y), mix(minZ, maxZ, c.x)); n = vec3f(1.0, 0.0, 0.0); }
  else if (wall == 1u) { world = vec3f(maxX, mix(y0, y1, c.y), mix(minZ, maxZ, c.x)); n = vec3f(-1.0, 0.0, 0.0); }
  else if (wall == 2u) { world = vec3f(mix(minX, maxX, c.x), mix(y0, y1, c.y), minZ); n = vec3f(0.0, 0.0, 1.0); }
  else { world = vec3f(mix(minX, maxX, c.x), mix(y0, y1, c.y), maxZ); n = vec3f(0.0, 0.0, -1.0); }
  var out: WallVertex;
  out.position = camera.vp * vec4f(world, 1.0);
  out.uv = c;
  out.world = world;
  out.normal = n;
  return out;
}
@fragment fn fsWall(in: WallVertex) -> @location(0) vec4f {
  if (params.optics.z == 25.0 || params.optics.z == 21.0 || params.optics.z == 7.0) { return vec4f(0.0); }
  var n = normalize(in.normal);
  let view = normalize(camera.eyeTan.xyz - in.world);
  if (dot(n, view) < 0.0) { n = -n; }
  let immersion = heightfieldCameraImmersion();
  let underwater = heightfieldCameraUnderwater();
  let cosI = clamp(dot(n, view), 0.0, 1.0);
  let wetPane = in.world.y <= params.grid.y + 1.5;
  let primaryF0 = mix(0.04, 0.0036, immersion);
  let primaryF = primaryF0 + (1.0 - primaryF0) * pow(1.0 - cosI, 5.0);
  // Deux faces parallèles : depuis l'eau, la seconde interface verre/air reste
  // visible même si l'interface eau/verre réfléchit peu à incidence normale.
  // Depuis l'air, la face opposée est verre/eau sur la partie immergée et
  // verre/air au-dessus de la ligne d'eau.
  let secondaryF0 = mix(select(0.04, 0.0036, wetPane), 0.04, immersion);
  let secondaryF = secondaryF0 + (1.0 - secondaryF0) * pow(1.0 - cosI, 5.0);
  var F = clamp(1.0 - (1.0 - primaryF) * (1.0 - secondaryF), 0.0, 0.92);
  let cau = sampleCaustic(vec2f(
    (in.world.x - params.grid.z) / max(params.grid.w - params.grid.z, 1.0),
    (in.world.z - params.domain.x) / max(params.domain.y - params.domain.x, 1.0)
  ));
  let wet = vec3f(0.42, 0.56, 0.62) * (0.55 + 0.45 * cau) * envEdgeAo(in.uv);
  let incident = -view;
  var exitDir = incident;
  if (underwater) {
    let through = refract(incident, n, max(params.optics.x, 1.01));
    if (dot(through, through) > 1e-6) { exitDir = normalize(through); }
    else { F = 1.0; exitDir = reflect(incident, n); }
  }
  let waterPath = heightfieldCameraWaterPath(in.world);
  let attenuation = heightfieldWaterAttenuation(waterPath);
  var exterior = transmittedStudio(in.world + exitDir * 2.0, exitDir) * attenuation
    + vec3f(0.014, 0.070, 0.120) * (vec3f(1.0) - attenuation);
  let submergedDepth = clamp(
    (params.grid.y - in.world.y) / max(params.grid.y - params.domain.w, 1.0),
    0.0, 1.0
  );
  let paneWave = 0.5 + 0.5 * sin(
    in.world.x * 0.031 + in.world.z * 0.024
    + sin(in.world.y * 0.041 - params.domain.z * 0.10) * 1.5
  );
  let paneCaustic = pow(clamp(paneWave, 0.0, 1.0), 6.0)
    * exp(-submergedDepth * 2.4) * immersion;
  let underwaterGrade = mix(
    vec3f(0.70, 0.84, 0.94),
    vec3f(0.48, 0.70, 0.88),
    submergedDepth
  );
  exterior *= mix(vec3f(1.0), underwaterGrade, immersion);
  // Le studio peut contenir un plafond HDR très clair. Vu au travers d'une
  // longueur d'eau puis de deux interfaces de verre, ce pan ne doit jamais
  // devenir un rectangle blanc sans matière.
  let transmittedLimit = vec3f(0.22, 0.42, 0.62);
  exterior = mix(exterior, min(exterior, transmittedLimit), immersion * 0.92);
  let volumeVariation = 0.92 + 0.08 * sin(
    in.world.x * 0.018 - in.world.z * 0.023 + in.world.y * 0.031 + params.domain.z * 0.13
  );
  exterior *= mix(1.0, volumeVariation, immersion);
  exterior += vec3f(0.018, 0.050, 0.068) * paneCaustic;
  let transmission = mix(wet, exterior, immersion);
  var reflection = envSkyRough(reflect(incident, n), 0.08);
  reflection = mix(reflection, wet * 1.15 + vec3f(0.012, 0.042, 0.065), immersion * 0.55);
  var glass = mix(transmission, reflection, F);
  // À incidence rasante F peut approcher 1 et court-circuiter la borne de
  // transmission ci-dessus. La réflexion reste elle aussi vue au travers du
  // volume d'eau : on la borne spectralement avant le tonemapping.
  let immersedGlassLimit = vec3f(0.16, 0.34, 0.54);
  glass = mix(glass, min(glass, immersedGlassLimit), immersion * 0.94);
  glass *= mix(1.0, volumeVariation, immersion);
  let paneEdgeDistance = min(
    min(in.uv.x, 1.0 - in.uv.x),
    min(in.uv.y, 1.0 - in.uv.y)
  );
  let paneEdge = 1.0 - smoothstep(0.006, 0.025, paneEdgeDistance);
  glass = mix(glass, vec3f(0.025, 0.070, 0.105), paneEdge * 0.72);
  // Dehors, la paroi est une couche transparente dessinée après l'eau : elle
  // ajoute teinte et Fresnel sans masquer la surface. Immergée, elle est la
  // frontière vers le studio extérieur et doit donc remplacer l'arrière-plan.
  let paneAlpha = mix(clamp(0.07 + F * 0.62, 0.07, 0.58), 1.0, immersion);
  return vec4f(envFilmic(glass), paneAlpha);
}

struct SkyVertex { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vsSky(@builtin(vertex_index) vertexIndex: u32) -> SkyVertex {
  let c = vec2f(quadCorner(vertexIndex)) * 2.0 - 1.0;
  var out: SkyVertex;
  out.position = vec4f(c, 0.999, 1.0);
  out.uv = c;
  return out;
}
@fragment fn fsSky(in: SkyVertex) -> @location(0) vec4f {
  if (params.optics.z == 25.0 || params.optics.z == 21.0 || params.optics.z == 7.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let tanF = camera.eyeTan.w;
  let aspect = camera.rightAspect.w;
  let rd = normalize(camera.fwdCanvasH.xyz + camera.rightAspect.xyz * in.uv.x * tanF * aspect
    + camera.upCanvasW.xyz * in.uv.y * tanF);
  return vec4f(envFilmic(envSky(rd)), 1.0);
}

struct TapFragment { @location(0) color: vec4f, @builtin(frag_depth) depth: f32 }
@fragment fn fsTap(in: SkyVertex) -> TapFragment {
  if (params.optics.z == 25.0 || params.optics.z == 21.0 || params.optics.z == 7.0) { discard; }
  let rd = normalize(camera.fwdCanvasH.xyz + camera.rightAspect.xyz * in.uv.x * camera.eyeTan.w * camera.rightAspect.w
    + camera.upCanvasW.xyz * in.uv.y * camera.eyeTan.w);
  let hit = sceneAssetSurface(camera.eyeTan.xyz, rd, 1e6);
  if (hit.distance <= 0.0) { discard; }
  let world = camera.eyeTan.xyz + rd * hit.distance;
  let clip = camera.vp * vec4f(world, 1.0);
  if (clip.w <= 0.0) { discard; }
  let color = sceneAssetMaterial(hit, rd, sunDir(), params.scene.w, params.light.x)
    + localAssetLightHf(hit, world, rd);
  return TapFragment(vec4f(envFilmic(heightfieldWaterRadiance(color, heightfieldCameraWaterPath(world))),1.0), clamp(clip.z/clip.w,0.0,1.0));
}

struct BodyVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) world: vec3f,
  @location(2) centerRadius: vec4f,
  @location(3) @interpolate(flat) instanceIndex: u32,
}
@vertex fn vsBody(@builtin(vertex_index) vertexIndex: u32,
                  @builtin(instance_index) instanceIndex: u32) -> BodyVertex {
  let body = bodies[instanceIndex * 4u];
  let corner = vec2f(quadCorner(vertexIndex)) * 2.0 - 1.0;
  let radius = abs(body.w);
  let scale = select(1.0, 1.62, body.w > 0.0 || bodies[instanceIndex * 4u + 1u].w < 0.0);
  let world = body.xyz + (camera.rightAspect.xyz * corner.x + camera.upCanvasW.xyz * corner.y) * radius * scale;
  var out: BodyVertex;
  out.position = camera.vp * vec4f(world, 1.0);
  out.uv = corner;
  out.world = world;
  out.centerRadius = vec4f(body.xyz, body.w);
  out.instanceIndex = instanceIndex;
  return out;
}
fn qRotateBody(q : vec4f, v : vec3f) -> vec3f {
  let u = q.xyz;
  return v + 2.0 * cross(u, cross(u, v) + q.w * v);
}
fn bodyAxesHf(i : u32) -> mat3x3f {
  var q = bodies[i * 4u + 3u];
  let qn2 = dot(q, q);
  if (!(qn2 > 1e-10) || qn2 > 1e10) { q = vec4f(0.0, 0.0, 0.0, 1.0); }
  else { q *= inverseSqrt(qn2); }
  var up = normalize(qRotateBody(q, vec3f(0.0, 1.0, 0.0)));
  var fwd = normalize(qRotateBody(q, vec3f(0.0, 0.0, 1.0)));
  var right = normalize(cross(up, fwd));
  fwd = normalize(cross(right, up));
  return mat3x3f(right, up, fwd);
}
fn bodySphereHit(ro : vec3f, rd : vec3f, c : vec3f, r : f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - dot(oc, oc) + r * r;
  if (h < 0.0) { return -1.0; }
  let s = sqrt(h);
  let t0 = -b - s;
  let t1 = -b + s;
  return select(t1, t0, t0 > 0.002);
}
fn bodyEllipsoidHit(
  ro : vec3f, rd : vec3f, c : vec3f,
  ax : vec3f, ay : vec3f, az : vec3f, radii : vec3f,
) -> f32 {
  let oc = ro - c;
  let o = vec3f(dot(oc, ax), dot(oc, ay), dot(oc, az)) / radii;
  let d = vec3f(dot(rd, ax), dot(rd, ay), dot(rd, az)) / radii;
  let A = dot(d, d);
  let B = 2.0 * dot(o, d);
  let C = dot(o, o) - 1.0;
  let disc = B * B - 4.0 * A * C;
  if (disc < 0.0 || A < 1e-12) { return -1.0; }
  let s = sqrt(disc);
  let t0 = (-B - s) / (2.0 * A);
  let t1 = (-B + s) / (2.0 * A);
  return select(t1, t0, t0 > 0.002);
}
fn bodyEllipsoidNormal(
  hp : vec3f, c : vec3f,
  ax : vec3f, ay : vec3f, az : vec3f, radii : vec3f,
) -> vec3f {
  let q = hp - c;
  return normalize(
    ax * dot(q, ax) / (radii.x * radii.x)
    + ay * dot(q, ay) / (radii.y * radii.y)
    + az * dot(q, az) / (radii.z * radii.z)
  );
}
fn heightfieldWaterAt(xz : vec2f) -> f32 {
  let n = u32(params.grid.x);
  let uv = clamp(vec2f(
    (xz.x - params.grid.z) / max(params.grid.w - params.grid.z, 1.0),
    (xz.y - params.domain.x) / max(params.domain.y - params.domain.x, 1.0)
  ), vec2f(0.0), vec2f(1.0));
  let ij = vec2u(round(uv * f32(n - 1u)));
  return params.grid.y + waveAt(ij.x, ij.y, n);
}
struct BodyOut {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}
@fragment fn fsBody(in: BodyVertex) -> BodyOut {
  let i = in.instanceIndex;
  let body = bodies[i * 4u];
  let r = abs(body.w);
  let duck = body.w > 0.0;
  let ro = camera.eyeTan.xyz;
  let rd = normalize(in.world - ro);
  let surface = bodySurfaceWorldHf(ro, rd, i);
  let t = surface.distance;
  var normal = surface.normal;
  if (t < 0.002) { discard; }
  let hit = ro + rd * t;
  if (dot(normal, rd) > 0.0) { normal = -normal; }
  let contactLine = heightfieldPlanarContact(hit, i);
  if (params.optics.z == 25.0 || params.optics.z == 21.0 || params.optics.z == 7.0) {
    let contactClip = camera.vp * vec4f(hit, 1.0);
    let debug = select(0.0, contactLine, params.optics.z == 25.0);
    return BodyOut(vec4f(vec3f(debug), 1.0), contactClip.z / max(contactClip.w, 1e-6));
  }
  let V = normalize(ro - hit);
  let color = heightfieldBodyMaterial(hit, normal, surface.albedo, V, r, surface.roughness, i);
  let clip = camera.vp * vec4f(hit, 1.0);
  var out: BodyOut;
  out.color = vec4f(envFilmic(heightfieldWaterRadiance(color, heightfieldCameraWaterPath(hit))), 1.0);
  out.depth = clip.z / max(clip.w, 1e-6);
  return out;
}`;

/** Surface d'eau calme : maillage 256² alimenté par l'état d'onde GPU persistant. */
export class HeightfieldRenderer3D implements FluidRenderer3D {
  readonly kind = 'heightfield' as const;
  readonly canvas: HTMLCanvasElement;
  readonly device: GPUDevice;
  readonly ctx: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  lastErr: string | null = null;
  ptR = 15;
  wallAdhesion = 0.45;
  blurIterations = 2;
  cfIterations = 3;
  ssfr: SsfrTerms = { ...SSFR_DEFAULTS };
  yaw = 0.62;
  pitch = -0.36;
  dist = 820;
  target: [number, number, number] = [0, 118, 0];
  flyEye: [number, number, number] | null = null;
  cssW = 0;
  cssH = 0;
  bw = 0;
  bh = 0;
  resolutionLimited = false;
  ssfrFullResolutionPixelBudget = 500_000;
  particleLodStrideOverride = 0;
  lastParticleLod: SsfrParticleLod = ssfrParticleLod(0);
  bloomAmt = 0.6;
  bloomOk = false;
  indirectBuf: GPUBuffer | null = null;
  headlessSet = false;
  frameColorTex: GPUTexture | null = null;
  _renderPassCount = 0;

  private readonly profiler: GpuPassProfiler;
  private cameraBuffer!: GPUBuffer;
  private paramsBuffer!: GPUBuffer;
  private lightBuffer!: GPUBuffer;
  private lightCount = 0;
  private layout!: GPUBindGroupLayout;
  private skyPipeline!: GPURenderPipeline;
  private tapPipeline!: GPURenderPipeline;
  private sceneAsset!: SceneAsset3D;
  private waterPipeline!: GPURenderPipeline;
  private bottomPipeline!: GPURenderPipeline;
  private wallPipeline!: GPURenderPipeline;
  private bodyPipeline!: GPURenderPipeline;
  private causticPipeline!: GPURenderPipeline;
  private bindGroup?: GPUBindGroup;
  private whitewaterBuffer?: GPUBuffer;
  private readonly whitewater = new Map<WhitewaterLayer3D, WhitewaterOverlay3D>();
  private causticBindGroup?: GPUBindGroup;
  private sceneCaptureBindGroup?: GPUBindGroup;
  private dummyCauTex!: GPUTexture;
  private dummySceneTex!: GPUTexture;
  private source?: HeightfieldRenderSource3D;
  private bodyBuffer?: GPUBuffer;
  private dummyBodyBuffer!: GPUBuffer;
  private waterlineBuffer!: GPUBuffer;
  private depthTexture?: GPUTexture;
  private sceneDepthTexture?: GPUTexture;
  private sceneColorTexture?: GPUTexture;
  private offscreenTexture?: GPUTexture;
  private causticTexture?: GPUTexture;
  private iblSamp!: GPUSampler;
  private cauSamp!: GPUSampler;
  private iblSpecTex!: GPUTexture;
  private iblIrrTex!: GPUTexture;
  private _iblKey = '';
  private offscreen = false;
  private readonly cameraData = new Float32Array(32);
  private readonly paramsData = new Float32Array(20);
  private readonly view = new Float32Array(16);
  private readonly projection = new Float32Array(16);
  private readonly vp = new Float32Array(16);
  private readonly deviceErrorHandler: (event: GPUUncapturedErrorEvent) => void;

  static async create(canvas: HTMLCanvasElement, device: GPUDevice, signal?: AbortSignal): Promise<HeightfieldRenderer3D> {
    signal?.throwIfAborted();
    const renderer = new HeightfieldRenderer3D(canvas, device);
    try { await renderer.init(signal); signal?.throwIfAborted(); } catch (error) { renderer.destroy(); throw error; }
    return renderer;
  }

  constructor(canvas: HTMLCanvasElement, device: GPUDevice) {
    this.canvas = canvas;
    this.device = device;
    this.profiler = new GpuPassProfiler(device, 8);
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.deviceErrorHandler = event => {
      this.lastErr = (event.error && event.error.message) || String(event.error || event);
    };
    device.addEventListener?.('uncapturederror', this.deviceErrorHandler);
  }

  private async init(signal?: AbortSignal): Promise<void> {
    await this.profiler.allocate(signal);
    await configureCanvasSwapchain(this.device, this.ctx, [{
      device: this.device, format: this.format, alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    }], signal);
    this.sceneAsset = await SceneAsset3D.acquire(this.device, signal);
    signal?.throwIfAborted();
    const shader = this.device.createShaderModule({ label: 'heightfield.surface', code: heightfieldSurfaceProgram });
    const info = await shader.getCompilationInfo();
    signal?.throwIfAborted();
    const error = info.messages.find(message => message.type === 'error');
    if (error) throw new Error(`heightfield render ${error.lineNum}:${error.linePos} ${error.message}`);
    await this.allocateOwnedBuffers(signal);
    await this.allocatePipelines(shader, signal);
    this.iblSamp = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat', addressModeV: 'clamp-to-edge',
    });
    this.cauSamp = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    await this.allocateFixedTextures(signal);
  }

  /** Pipelines du heightfield. Pas de plafond en octets. */
  async allocatePipelines(shader: GPUShaderModule, signal?: AbortSignal): Promise<void> {
    if (this.skyPipeline && this.causticPipeline) return;
    signal?.throwIfAborted();
    const pipelines = await checkedRenderTargetAllocation3D(this.device, () => {
    const layoutGroup = this.device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 7, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 10, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 11, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
    ] });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [layoutGroup, this.sceneAsset.layout] });
    const common = {
      layout,
      primitive: { topology: 'triangle-list' as const },
      depthStencil: { format: 'depth24plus' as const, depthWriteEnabled: true, depthCompare: 'less' as const },
    };
    const skyPipeline = this.device.createRenderPipeline({
      label: 'heightfield.sky',
      layout,
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
      vertex: { module: shader, entryPoint: 'vsSky' },
      fragment: { module: shader, entryPoint: 'fsSky', targets: [{ format: this.format }] },
    });
    const tapPipeline = this.device.createRenderPipeline({
      label: 'heightfield.tap', ...common,
      vertex: { module: shader, entryPoint: 'vsSky' },
      fragment: { module: shader, entryPoint: 'fsTap', targets: [{ format: this.format }] },
    });
    const bottomPipeline = this.device.createRenderPipeline({
      label: 'heightfield.bottom',
      ...common,
      vertex: { module: shader, entryPoint: 'vsBottom' },
      fragment: { module: shader, entryPoint: 'fsBottom', targets: [{ format: this.format }] },
    });
    const wallPipeline = this.device.createRenderPipeline({
      label: 'heightfield.wall',
      layout,
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },
      vertex: { module: shader, entryPoint: 'vsWall' },
      fragment: {
        module: shader,
        entryPoint: 'fsWall',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
    });
    const waterPipeline = this.device.createRenderPipeline({
      label: 'heightfield.water',
      ...common,
      vertex: { module: shader, entryPoint: 'vsWater' },
      fragment: { module: shader, entryPoint: 'fsWater', targets: [{ format: this.format }] },
    });
    const bodyPipeline = this.device.createRenderPipeline({
      label: 'heightfield.body',
      ...common,
      vertex: { module: shader, entryPoint: 'vsBody' },
      fragment: { module: shader, entryPoint: 'fsBody', targets: [{ format: this.format }] },
    });
    const causticPipeline = this.device.createRenderPipeline({
      label: 'heightfield.caustic',
      layout,
      primitive: { topology: 'triangle-list' },
      vertex: { module: shader, entryPoint: 'vsCaustic' },
      fragment: {
        module: shader, entryPoint: 'fsCaustic',
        targets: [{
          format: 'rgba16float',
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
    });
    return {
      layout: layoutGroup, skyPipeline, tapPipeline, bottomPipeline, wallPipeline, waterPipeline, bodyPipeline, causticPipeline,
    };
    }, () => {}, signal);
    this.layout = pipelines.layout;
    this.skyPipeline = pipelines.skyPipeline;
    this.tapPipeline = pipelines.tapPipeline;
    this.bottomPipeline = pipelines.bottomPipeline;
    this.wallPipeline = pipelines.wallPipeline;
    this.waterPipeline = pipelines.waterPipeline;
    this.bodyPipeline = pipelines.bodyPipeline;
    this.causticPipeline = pipelines.causticPipeline;
  }

  /** Buffers propres au heightfield. Hors plafond 384/768 et hors buffers de simulation. */
  async allocateOwnedBuffers(signal?: AbortSignal): Promise<void> {
    if (this.cameraBuffer && this.paramsBuffer && this.lightBuffer && this.dummyBodyBuffer && this.waterlineBuffer) return;
    signal?.throwIfAborted();
    const created: GPUBuffer[] = [];
    const make = (descriptor: GPUBufferDescriptor): GPUBuffer => {
      const buffer = this.device.createBuffer(descriptor);
      created.push(buffer);
      return buffer;
    };
    const uniformUsage = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const owned = await checkedRenderTargetAllocation3D(this.device, () => ({
      cameraBuffer: make({ label: 'heightfield.camera', size: 128, usage: uniformUsage }),
      paramsBuffer: make({ label: 'heightfield.params', size: 96, usage: uniformUsage }),
      lightBuffer: make({ label: 'heightfield.lights', size: MAX_LIGHTS * 48, usage: storage }),
      dummyBodyBuffer: make({ size: 64, usage: storage }),
      waterlineBuffer: make({
        label: 'heightfield.waterline', size: WATERLINE_BUFFER_FLOATS * 4, usage: storage,
      }),
    }), () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const buffer of created) buffer.destroy(); throw error; }
    this.cameraBuffer = owned.cameraBuffer;
    this.paramsBuffer = owned.paramsBuffer;
    this.lightBuffer = owned.lightBuffer;
    this.dummyBodyBuffer = owned.dummyBodyBuffer;
    this.waterlineBuffer = owned.waterlineBuffer;
  }

  /** IBL, caustique 512 et textures factices. Hors du plafond 384/768. */
  async allocateFixedTextures(signal?: AbortSignal): Promise<void> {
    if (this.iblSpecTex && this.iblIrrTex && this.causticTexture && this.dummyCauTex && this.dummySceneTex) return;
    signal?.throwIfAborted();
    const created: GPUTexture[] = [];
    const make = (descriptor: GPUTextureDescriptor): GPUTexture => {
      const texture = this.device.createTexture(descriptor);
      created.push(texture);
      return texture;
    };
    const iblUsage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    const fixed = await checkedRenderTargetAllocation3D(this.device, () => {
      const spec = make({
        size: [IBL_SPEC_W, IBL_SPEC_H], format: 'rgba16float',
        mipLevelCount: IBL_SPEC_MIP_COUNT, usage: iblUsage,
      });
      const irr = make({ size: [IBL_IRR_W, IBL_IRR_H], format: 'rgba16float', usage: iblUsage });
      const caustic = make({
        size: [512, 512], format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      const dummyCau = make({
        size: [1, 1], format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      const dummyScene = make({
        size: [1, 1], format: this.format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      const clear = new Uint16Array(128);
      clear[0] = clear[1] = clear[2] = 0x3c00;
      clear[3] = 0x3c00;
      this.device.queue.writeTexture({ texture: dummyCau }, clear, { bytesPerRow: 256 }, [1, 1]);
      return { spec, irr, caustic, dummyCau, dummyScene };
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const texture of created) texture.destroy(); throw error; }
    this.iblSpecTex = fixed.spec;
    this.iblIrrTex = fixed.irr;
    this.causticTexture = fixed.caustic;
    this.dummyCauTex = fixed.dummyCau;
    this.dummySceneTex = fixed.dummyScene;
    this.setIbl(129, 59, 1, 0.42);
  }

  private setIbl(az: number, el: number, keyI: number, fillI: number): void {
    const key = az.toFixed(1) + ',' + el.toFixed(1) + ',' + keyI.toFixed(2) + ',' + fillI.toFixed(2);
    if (key === this._iblKey) return;
    this._iblKey = key;
    const specF = bakeIblSpec(az, el, keyI, fillI);
    const specMips = bakeIblSpecMipChain(specF);
    const irr = encodeRgba16Float(bakeIblIrr(specF, IBL_SPEC_W, IBL_SPEC_H));
    for (let level = 0; level < specMips.length; level++) {
      const mip = specMips[level];
      const encoded = encodeRgba16FloatRows(mip.data, mip.width, mip.height);
      this.device.queue.writeTexture(
        { texture: this.iblSpecTex, mipLevel: level },
        encoded.data,
        { bytesPerRow: encoded.bytesPerRow },
        [mip.width, mip.height],
      );
    }
    this.device.queue.writeTexture({ texture: this.iblIrrTex }, irr, { bytesPerRow: IBL_IRR_W * 8 }, [IBL_IRR_W, IBL_IRR_H]);
  }

  attachHeightfield(source: HeightfieldRenderSource3D): void {
    this.source = source;
    this.rebuildBindGroup();
    this.attachWhitewaterOverlays();
  }

  private rebuildBindGroup(): void {
    if (!this.source || !this.causticTexture) return;
    const shared = [
      { binding: 0, resource: { buffer: this.cameraBuffer } },
      { binding: 1, resource: { buffer: this.paramsBuffer } },
      { binding: 2, resource: { buffer: this.source.stateBuffer } },
      { binding: 3, resource: { buffer: this.bodyBuffer ?? this.dummyBodyBuffer } },
      { binding: 10, resource: { buffer: this.waterlineBuffer } },
      { binding: 11, resource: { buffer: this.lightBuffer } },
      { binding: 4, resource: this.iblSamp },
      { binding: 5, resource: this.iblSpecTex.createView() },
      { binding: 6, resource: this.iblIrrTex.createView() },
      { binding: 7, resource: this.cauSamp },
    ];
    this.bindGroup = this.device.createBindGroup({ layout: this.layout, entries: [
      ...shared,
      { binding: 8, resource: this.causticTexture.createView() },
      { binding: 9, resource: (this.sceneColorTexture ?? this.dummySceneTex).createView() },
    ] });
    this.causticBindGroup = this.device.createBindGroup({ layout: this.layout, entries: [
      ...shared,
      { binding: 8, resource: this.dummyCauTex.createView() },
      { binding: 9, resource: this.dummySceneTex.createView() },
    ] });
    this.sceneCaptureBindGroup = this.device.createBindGroup({ layout: this.layout, entries: [
      ...shared,
      { binding: 8, resource: this.causticTexture.createView() },
      // Une texture attachée ne peut pas être simultanément liée en lecture.
      { binding: 9, resource: this.dummySceneTex.createView() },
    ] });
  }

  async resize(cssW: number, cssH: number, dpr: number, signal?: AbortSignal): Promise<void> {
    const fitted = fitRenderSize(cssW, cssH, dpr, this.device.limits.maxTextureDimension2D);
    signal?.throwIfAborted();
    if (this.bw === fitted.width && this.bh === fitted.height) {
      this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
      this.resolutionLimited = fitted.limited;
      return;
    }
    const bw = fitted.width, bh = fitted.height;
    checkRenderTargetBudget3D(
      this.bw ? heightfieldRenderTargetBytes3D(this.bw, this.bh, this.offscreen) : 0,
      heightfieldRenderTargetBytes3D(bw, bh, this.offscreen),
    );
    const old = [this.depthTexture, this.sceneDepthTexture, this.sceneColorTexture, this.offscreenTexture];
    const created: GPUTexture[] = [];
    const make = (descriptor: GPUTextureDescriptor) => {
      const texture = this.device.createTexture(descriptor);
      created.push(texture);
      return texture;
    };
    const stage = await checkedRenderTargetAllocation3D(this.device, () => {
      const next = Object.create(this) as HeightfieldRenderer3D;
      next.bw = bw; next.bh = bh;
      next.depthTexture = make({ size: [bw, bh], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      next.sceneDepthTexture = make({ size: [bw, bh], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      next.sceneColorTexture = make({
        size: [bw, bh], format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      if (this.offscreen) next.offscreenTexture = make({
        size: [bw, bh], format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
      next.rebuildBindGroup();
      return next;
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { for (const texture of created) texture.destroy(); throw error; }
    this.depthTexture = stage.depthTexture;
    this.sceneDepthTexture = stage.sceneDepthTexture;
    this.sceneColorTexture = stage.sceneColorTexture;
    this.offscreenTexture = stage.offscreenTexture;
    this.bindGroup = stage.bindGroup;
    this.causticBindGroup = stage.causticBindGroup;
    this.sceneCaptureBindGroup = stage.sceneCaptureBindGroup;
    this.cssW = fitted.cssWidth; this.cssH = fitted.cssHeight;
    this.resolutionLimited = fitted.limited;
    this.bw = bw; this.bh = bh;
    this.canvas.width = bw; this.canvas.height = bh;
    for (const texture of old) texture?.destroy();
  }

  attachParticles(_buffer: GPUBuffer): void {}
  attachBodies(buffer: GPUBuffer): void { this.bodyBuffer = buffer; this.rebuildBindGroup(); }
  updateMeshWaterline(bodies: WaterlineBody[], waterLevel: number): void {
    if (!this.waterlineBuffer) return;
    const packed = packMeshWaterlineBuffer(bodies, waterLevel, duckUnitTriangles(), surfboardUnitTriangles());
    this.device.queue.writeBuffer(this.waterlineBuffer, 0, packed.buffer, packed.byteOffset, packed.byteLength);
  }
  attachWhitewater(buffer: GPUBuffer): void {
    this.whitewaterBuffer = buffer;
    this.attachWhitewaterOverlays();
  }
  /** Whitewater follows the displayed waves, so it binds the current wave state. */
  private attachWhitewaterOverlays(): void {
    if (!this.whitewaterBuffer) return;
    const surface = this.source ? { params: this.paramsBuffer, state: this.source.stateBuffer } : undefined;
    for (const overlay of this.whitewater.values()) overlay.attach(this.whitewaterBuffer, surface);
  }
  attachSolids(_buffer: GPUBuffer): void {}
  attachRocks(_buffer: GPUBuffer): void {}
  attachAniso(_buffer: GPUBuffer): void {}
  attachSurfaceSelection(_indexBuffer: GPUBuffer, _indirectBuffer: GPUBuffer): void {}
  setSurfaceSelectionCounts(_selectedCount: number, _surfaceCount: number, _interiorStride: number): void {}
  setLights(data: Float32Array, count: number): void {
    this.lightCount = Math.max(0, Math.min(MAX_LIGHTS, count | 0, Math.floor(data.length / 12)));
    const packed = new Float32Array(MAX_LIGHTS * 12);
    packed.set(data.subarray(0, this.lightCount * 12));
    this.device.queue.writeBuffer(this.lightBuffer, 0, packed);
  }

  async setHeadless(signal?: AbortSignal): Promise<void> {
    if (this.bw < 8 || this.bh < 8) throw new Error('setHeadless doit être appelé après resize');
    signal?.throwIfAborted();
    if (this.offscreen && this.offscreenTexture) {
      this.headlessSet = true;
      return;
    }
    checkRenderTargetBudget3D(
      heightfieldRenderTargetBytes3D(this.bw, this.bh, false),
      heightfieldRenderTargetBytes3D(this.bw, this.bh, true),
    );
    const previous = this.offscreenTexture;
    const created: GPUTexture[] = [];
    const candidate = await checkedRenderTargetAllocation3D(this.device, () => {
      const texture = this.makeOffscreenTexture();
      created.push(texture);
      return texture;
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) { candidate.destroy(); throw error; }
    this.offscreenTexture = candidate;
    this.offscreen = true;
    this.headlessSet = true;
    if (previous && previous !== candidate) previous.destroy();
  }

  frame(count: number, time: number, env: Float32Array<ArrayBuffer> | null, maxPass = 99): void {
    if (!this.bindGroup || !this.sceneCaptureBindGroup || !this.source || !this.depthTexture
        || !this.sceneDepthTexture || !this.sceneColorTexture || this.bw < 1 || this.bh < 1 || maxPass < 1) return;
    this.lastParticleLod = { ...ssfrParticleLod(count), renderedCount: 0 };
    const camera = this._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const vp = perspectiveViewProjection3D(camera, this.bw / this.bh, tanF, this.view, this.projection, this.vp);
    writeR3P(this.cameraData, vp, camera, tanF, this.bw / this.bh, this.bw, this.bh);
    const sunAz = env?.[12] ?? 129;
    const sunEl = env?.[13] ?? 59;
    const keyI = env?.[16] ?? 1;
    const fillI = env?.[17] ?? 0.42;
    this.setIbl(sunAz, sunEl, keyI, fillI);
    const floorY = Number.isFinite(env?.[5]) ? env![5] : 0;
    this.sceneAsset.update(env);
    this.paramsData.set([
      this.source.resolution, this.source.waterLevel, this.source.minX, this.source.maxX,
      this.source.minZ, this.source.maxZ, time, floorY,
      1.333, 1, this.ssfr.view, this.ssfr.wCaustics,
      Math.min(8, Math.max(0, Math.trunc(env?.[20] ?? 0))), sunAz, sunEl, keyI,
      fillI, this.lightCount, this.ssfr.wSpec, 0,
    ]);
    this.device.queue.writeBuffer(this.cameraBuffer, 0, this.cameraData);
    this.device.queue.writeBuffer(this.paramsBuffer, 0, this.paramsData);
    const encoder = this.device.createCommandEncoder();
    this.profiler.beginFrame();
    const waterVerts = (this.source.resolution - 1) ** 2 * 6;
    const cauPass = encoder.beginRenderPass(this.profiler.renderPassDescriptor('heightfieldCaustics', {
      colorAttachments: [{
        view: this.causticTexture!.createView(),
        clearValue: { r: 0.38, g: 0.38, b: 0.38, a: 1 },
        loadOp: 'clear', storeOp: 'store',
      }],
    }));
    cauPass.setBindGroup(0, this.causticBindGroup ?? this.bindGroup);
    cauPass.setBindGroup(1, this.sceneAsset.bindGroup);
    cauPass.setPipeline(this.causticPipeline);
    cauPass.draw(waterVerts);
    cauPass.end();
    const drawOpaqueScene = (pass: GPURenderPassEncoder) => {
      pass.setBindGroup(1, this.sceneAsset.bindGroup);
      pass.setPipeline(this.skyPipeline);
      pass.draw(6);
      pass.setPipeline(this.tapPipeline);
      pass.draw(6);
      pass.setPipeline(this.bottomPipeline);
      pass.draw(6);
      if (this.paramsData[12] > 0){
        pass.setPipeline(this.bodyPipeline);
        pass.draw(6, this.paramsData[12]);
      }
    };
    const scenePass = encoder.beginRenderPass(this.profiler.renderPassDescriptor('heightfieldSceneCapture', {
      colorAttachments: [{
        view: this.sceneColorTexture.createView(),
        clearValue: { r: 0.04, g: 0.08, b: 0.14, a: 1 },
        loadOp: 'clear', storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.sceneDepthTexture.createView(), depthClearValue: 1,
        depthLoadOp: 'clear', depthStoreOp: 'discard',
      },
    }));
    scenePass.setBindGroup(0, this.sceneCaptureBindGroup);
    drawOpaqueScene(scenePass);
    // Underwater bubbles join the captured scene, so the water surface refracts
    // and tints them like the floor behind them.
    const showWhitewater = this.ssfr.view === 0;
    if (showWhitewater) this.whitewaterOverlay('underwater')?.draw(scenePass);
    scenePass.end();
    const colorTexture = this.offscreen ? this.offscreenTexture! : this.ctx.getCurrentTexture();
    this.frameColorTex = colorTexture;
    const pass = encoder.beginRenderPass(this.profiler.renderPassDescriptor('heightfieldRender', {
      colorAttachments: [{
        view: colorTexture.createView(),
        clearValue: { r: 0.04, g: 0.08, b: 0.14, a: 1 },
        loadOp: 'clear', storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthTexture.createView(), depthClearValue: 1,
        depthLoadOp: 'clear', depthStoreOp: 'discard',
      },
    }));
    pass.setBindGroup(0, this.bindGroup);
    drawOpaqueScene(pass);
    pass.setPipeline(this.waterPipeline);
    pass.draw(waterVerts);
    // Spray, surface foam and floating bubbles, depth-tested against the water.
    if (showWhitewater && this.whitewaterOverlay('aboveWater')?.draw(pass)) {
      pass.setBindGroup(0, this.bindGroup);
      pass.setBindGroup(1, this.sceneAsset.bindGroup);
    }
    pass.setPipeline(this.wallPipeline);
    pass.draw(24);
    pass.end();
    this._renderPassCount = 3;
    this.profiler.resolve(encoder);
    this.device.queue.submit([encoder.finish()]);
  }

  get gpuTimestampSupported(): boolean { return this.profiler.supported; }
  readGpuProfile(): Promise<GpuPassTiming[] | null> { return this.profiler.read(); }
  _camBasis(): { eye: number[]; fwd: number[]; right: number[]; up: number[] } {
    return camBasis(this.yaw, this.pitch, this.dist, this.target, this.flyEye);
  }

  destroy(): void {
    this.device.removeEventListener?.('uncapturederror', this.deviceErrorHandler);
    this.profiler.destroy();
    this.cameraBuffer?.destroy();
    this.paramsBuffer?.destroy();
    this.lightBuffer?.destroy();
    this.dummyBodyBuffer?.destroy();
    this.waterlineBuffer?.destroy();
    this.depthTexture?.destroy();
    this.sceneDepthTexture?.destroy();
    this.sceneColorTexture?.destroy();
    this.offscreenTexture?.destroy();
    this.causticTexture?.destroy();
    this.iblSpecTex?.destroy();
    this.iblIrrTex?.destroy();
    this.dummyCauTex?.destroy();
    this.dummySceneTex?.destroy();
    this.sceneAsset?.release();
    this.bindGroup = undefined;
    this.sceneCaptureBindGroup = undefined;
  }

  private whitewaterOverlay(layer: WhitewaterLayer3D): WhitewaterOverlay3D | undefined {
    if (!this.whitewaterBuffer || !this.cameraBuffer) return undefined;
    let overlay = this.whitewater.get(layer);
    if (!overlay) {
      overlay = new WhitewaterOverlay3D(this.device, {
        format: this.format, camera: this.cameraBuffer, layer, depthFormat: 'depth24plus', surface: true,
      });
      this.whitewater.set(layer, overlay);
      this.attachWhitewaterOverlays();
    }
    return overlay;
  }

  private makeOffscreenTexture(): GPUTexture {
    return this.device.createTexture({
      size: [this.bw, this.bh], format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  }
}
