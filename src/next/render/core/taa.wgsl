// G7 temporal antialiasing for the ray-traced composite. The camera projection is jittered by a sub-pixel Halton offset
// each frame; this pass blends the current linear HDR frame with the history reprojected through the previous camera.
// Reprojection uses the opaque depth of each pixel (floor, table, objects); water pixels reproject with the floor seen
// through them, and the 3×3 neighbourhood clamp (Karis, "High-quality temporal supersampling", SIGGRAPH 2014) keeps the
// moving surface from ghosting. Static walls, glass edges and tiles converge; the water keeps a short history.
struct Taa {
  prevViewProj: mat4x4f, // previous frame, unjittered
  invViewProj: mat4x4f,  // current frame, unjittered
  eye: vec4f,            // current eye xyz, blend weight (0 resets the history)
  texel: vec4f,          // 1/width, 1/height, width, height
}
@group(0) @binding(0) var<uniform> T: Taa;
@group(0) @binding(1) var current: texture_2d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var history: texture_2d<f32>;
@group(0) @binding(4) var sceneDepth: texture_2d<f32>; // distance from the eye to the first opaque hit, 1e6 for none

struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> VsOut {
  let points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let p = points[v];
  return VsOut(vec4f(p, 0.0, 1.0), vec2f(0.5 * p.x + 0.5, 0.5 - 0.5 * p.y));
}

@fragment
fn taaFs(in: VsOut) -> @location(0) vec4f {
  let pixel = vec2i(in.position.xy);
  let colour = textureLoad(current, pixel, 0).rgb;
  if (T.eye.w <= 0.0) { return vec4f(colour, 1.0); }
  // World point of this pixel's opaque hit, from the unjittered camera.
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let farWorld = T.invViewProj * vec4f(ndc, 1.0, 1.0);
  let direction = normalize(farWorld.xyz / farWorld.w - T.eye.xyz);
  let depth = min(textureLoad(sceneDepth, pixel, 0).x, 50.0);
  let world = T.eye.xyz + direction * depth;
  let prev = T.prevViewProj * vec4f(world, 1.0);
  if (prev.w <= 1e-6) { return vec4f(colour, 1.0); }
  let prevUv = vec2f(0.5 + 0.5 * prev.x / prev.w, 0.5 - 0.5 * prev.y / prev.w);
  if (any(prevUv < vec2f(0.0)) || any(prevUv > vec2f(1.0))) { return vec4f(colour, 1.0); }
  // Neighbourhood clamp of the history to the current 3×3 range.
  var lo = colour; var hi = colour;
  for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
    let c = textureLoad(current, clamp(pixel + vec2i(dx, dy), vec2i(0), vec2i(T.texel.zw) - 1), 0).rgb;
    lo = min(lo, c); hi = max(hi, c);
  } }
  let past = clamp(textureSampleLevel(history, linearClamp, prevUv, 0.0).rgb, lo, hi);
  return vec4f(mix(colour, past, T.eye.w), 1.0);
}
