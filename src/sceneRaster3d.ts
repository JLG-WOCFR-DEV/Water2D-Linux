import { ENV3_WGSL } from './envUniform3d';

/**
 * Primary hits of the tank frame and the tap, rasterised before the SSFR shade
 * pass. The shade pass used to traverse both meshes' BVHs for every pixel's
 * primary ray; it now reads this pass's nearest hit instead. Refracted and
 * reflected rays still traverse the BVH.
 *
 * Targets, all at the shade pass resolution:
 * - hit (rgba32float): distance along the view ray, kind, roughness, metallic;
 * - normal (rgba16float): world normal facing the camera, selection flag;
 * - albedo (rgba8unorm-srgb): material colour, texture applied.
 */
export const SCENE_RASTER_FORMATS = ['rgba32float', 'rgba16float', 'rgba8unorm-srgb'] as const;
/**
 * Reversed float depth (1 at the near plane, 0 at infinity) keeps nearly
 * uniform precision with distance. With depth24plus, nearly coincident faces
 * of the frame mesh fought where the BVH resolves them by exact distance.
 */
export const SCENE_RASTER_DEPTH_FORMAT = 'depth32float' as const;
export const SCENE_RASTER_DEPTH_COMPARE = 'greater' as const;
export const SCENE_RASTER_DEPTH_CLEAR = 0;
/** 16 + 8 + 4 colour bytes and 4 depth bytes per pixel. */
export const SCENE_RASTER_BYTES_PER_PIXEL = 32;
/** Values of the hit target's kind channel. */
export const SCENE_RASTER_KIND = { none: 0, tank: 1, tap: 2 } as const;

/**
 * Bindings: group 0 is the camera (R3P), the scene Env and the triangle
 * ranges; group 1 is SceneAsset3D.rasterBindGroup. Instance 0 draws the tank
 * frame, instance 1 the tap.
 */
export const sceneRasterProgram = /* wgsl */ `
struct R3P { vp: mat4x4f, camPos: vec4f, right: vec4f, up: vec4f, fwd: vec4f };
${ENV3_WGSL}
struct RasterRanges { tank: vec2u, tap: vec2u };
struct TapTriangle { a: vec4f, b: vec4f, c: vec4f, na: vec4f, nb: vec4f, nc: vec4f, colorRough: vec4f, metal: vec4f }
struct TapParams { originScale: vec4f, flags: vec4f, tankOrigin: vec4f, tankScale: vec4f, ranges: vec4f, duckRange: vec4f, surfboardRange: vec4f }
@group(0) @binding(0) var<uniform> R : R3P;
@group(0) @binding(1) var<uniform> ENV : Env;
@group(0) @binding(2) var<uniform> ranges : RasterRanges;
@group(1) @binding(1) var<storage, read> tapTriangles: array<TapTriangle>;
@group(1) @binding(2) var<uniform> tapParams: TapParams;
@group(1) @binding(3) var scenePbrSampler: sampler;
@group(1) @binding(6) var sceneBodyAlbedo: texture_2d_array<f32>;

const NEAR = 0.5;

// Same visibility rules as the BVH path of the shade pass.
fn invisibleTank() -> bool { return ENV.extra.x > 0.5; }
fn tankShown() -> bool { return !invisibleTank() && tapParams.tankOrigin.w >= 0.5; }
fn tapShown() -> bool {
  return (!invisibleTank() || ENV.extra.z < 0.5) && (!invisibleTank() || ENV.tap.w > 0.5) && tapParams.flags.x >= 0.5;
}

// The shade pass casts each pixel's ray through ndc - jitter. Projecting with
// + jitter puts a world point on the pixel whose ray hits it.
fn project(world: vec3f) -> vec4f {
  let v = world - R.camPos.xyz;
  let z = dot(v, R.fwd.xyz);
  let size = max(round(vec2f(R.up.w, R.fwd.w)), vec2f(1.0));
  let jitter = (vec2f(R.up.w, R.fwd.w) - size) * 2.0 / size;
  let x = dot(v, R.right.xyz) / (R.camPos.w * R.right.w) + jitter.x * z;
  let y = dot(v, R.up.xyz) / R.camPos.w + jitter.y * z;
  // Reversed infinite projection: depth = NEAR / z.
  return vec4f(x, y, NEAR, z);
}

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) material: vec4f,
  @location(4) @interpolate(flat) extra: vec4f,
};

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) mesh: u32) -> VOut {
  var o: VOut;
  let tap = mesh == 1u;
  let range = select(ranges.tank, ranges.tap, tap);
  let index = vi / 3u;
  if (!select(tankShown(), tapShown(), tap) || index >= range.y) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let tri = tapTriangles[range.x + index];
  let corner = vi % 3u;
  // Per-vertex texture coordinates are packed in the w lanes (see glbMesh).
  var local = tri.a.xyz; var n = tri.na.xyz; var uv = vec2f(tri.a.w, tri.b.w);
  if (corner == 1u) { local = tri.b.xyz; n = tri.nb.xyz; uv = vec2f(tri.c.w, tri.na.w); }
  if (corner == 2u) { local = tri.c.xyz; n = tri.nc.xyz; uv = vec2f(tri.nb.w, tri.nc.w); }
  var world: vec3f;
  if (tap) {
    // Inverse of tapSurface's world-to-model mapping.
    world = tapParams.originScale.xyz + tapParams.originScale.w * vec3f(local.z, local.y, -local.x);
    o.normal = vec3f(n.z, n.y, -n.x);
  } else {
    let scale = max(tapParams.tankScale.xyz, vec3f(0.001));
    world = tapParams.tankOrigin.xyz + local * scale;
    o.normal = n / scale;
  }
  o.pos = project(world);
  o.world = world;
  o.uv = uv;
  if (tap) {
    o.material = vec4f(tri.colorRough.xyz, clamp(tri.colorRough.w, 0.06, 1.0));
    o.extra = vec4f(tri.metal.x, tri.metal.y, ${SCENE_RASTER_KIND.tap}.0, tapParams.flags.y);
  } else {
    // Sleek dark anodized titanium/slate gallery frame instead of dull grey plastic.
    o.material = vec4f(0.068, 0.078, 0.095, 0.24);
    o.extra = vec4f(0.82, 0.0, ${SCENE_RASTER_KIND.tank}.0, 0.0);
  }
  return o;
}

struct FOut { @location(0) hit: vec4f, @location(1) normal: vec4f, @location(2) color: vec4f };
@fragment fn fs(in: VOut) -> FOut {
  let toHit = in.world - R.camPos.xyz;
  let distance = length(toHit);
  var n = normalize(in.normal);
  if (dot(n, toHit) > 0.0) { n = -n; }
  var color = in.material.rgb;
  if (in.extra.y >= 1.0) {
    color *= textureSampleLevel(sceneBodyAlbedo, scenePbrSampler, in.uv, i32(in.extra.y) - 1, 0.0).rgb;
  }
  return FOut(vec4f(distance, in.extra.z, in.material.w, in.extra.x), vec4f(n, in.extra.w), vec4f(color, 1.0));
}
`;

/** WGSL for the shade pass: the raster targets at bindings 20-22 of group 0. */
export const SCENE_RASTER_SHADE_BINDINGS_WGSL = /* wgsl */ `
@group(0) @binding(20) var rasterHit : texture_2d<f32>;
@group(0) @binding(21) var rasterNormal : texture_2d<f32>;
@group(0) @binding(22) var rasterAlbedo : texture_2d<f32>;
`;

/**
 * The raster path is on unless the page URL has primaryraster=0, which keeps
 * the BVH traversal for primary rays (A/B measurements, fallback).
 */
export function primaryRasterRequested3D(search: string | undefined = globalThis.location?.search): boolean {
  return new URLSearchParams(search ?? '').get('primaryraster') !== '0';
}

/** Bytes of the raster targets at a given shade resolution. */
export function sceneRasterBytes3D(width: number, height: number): number {
  return SCENE_RASTER_BYTES_PER_PIXEL * width * height;
}

/** Triangle index ranges [first, count] of the tank frame and the tap meshes. */
export function sceneRasterRanges(tap: readonly [number, number], tank: readonly [number, number]): Uint32Array<ArrayBuffer> {
  return new Uint32Array([tank[0], tank[1], tap[0], tap[1]]);
}
