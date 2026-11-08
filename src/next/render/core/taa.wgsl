// G7 temporal antialiasing for the ray-traced composite. The camera projection is jittered by a sub-pixel Halton offset
// each frame; this pass blends the current linear HDR frame with the history reprojected through the previous camera.
// Reprojection uses the opaque depth of each pixel (floor, table, objects); water pixels reproject with the floor seen
// through them, and the 3×3 neighbourhood clamp (Karis, "High-quality temporal supersampling", SIGGRAPH 2014) keeps the
// moving surface from ghosting. Static walls, glass edges and tiles converge; the water keeps a short history.
// F1 temporal upsampling: when the scene is traced below the display size, each display pixel rebuilds its current value
// from the 3×3 jittered scene samples around it (Gaussian fit of Blackman-Harris, as in UE4's TAAU) and takes a share
// of it proportional to how close the nearest sample fell; the history, kept at display size, fills in the rest.
struct Taa {
  prevViewProj: mat4x4f, // previous frame, unjittered
  invViewProj: mat4x4f,  // current frame, unjittered
  eye: vec4f,            // current eye xyz, blend weight (0 resets the history)
  texel: vec4f,          // display: 1/width, 1/height, width, height
  source: vec4f,         // scene: width, height, this frame's jitter in scene pixels (x right, y up)
}
@group(0) @binding(0) var<uniform> T: Taa;
@group(0) @binding(1) var current: texture_2d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var history: texture_2d<f32>;
// Distance from the eye to the first opaque hit (x) and to the first water (y), 1e6 for none (water/*.wgsl CompositeOut).
@group(0) @binding(4) var sceneDepth: texture_2d<f32>;
// The point a pixel shows: the water when it comes first, so that its surface and the foam on it reproject with it.
fn shownDepth(pixel: vec2i) -> f32 { let d = textureLoad(sceneDepth, pixel, 0).xy; return min(d.x, d.y); }

struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> VsOut {
  let points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let p = points[v];
  return VsOut(vec4f(p, 0.0, 1.0), vec2f(0.5 * p.x + 0.5, 0.5 - 0.5 * p.y));
}

struct Current { colour: vec3f, lo: vec3f, hi: vec3f, depth: f32, confidence: f32 }

// Same size: the pixel itself and its 3×3 range, as before F1.
fn currentAtPixel(pixel: vec2i) -> Current {
  let colour = textureLoad(current, pixel, 0).rgb;
  var lo = colour; var hi = colour;
  for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
    let c = textureLoad(current, clamp(pixel + vec2i(dx, dy), vec2i(0), vec2i(T.texel.zw) - 1), 0).rgb;
    lo = min(lo, c); hi = max(hi, c);
  } }
  return Current(colour, lo, hi, shownDepth(pixel), 1.0);
}

// Smaller scene: scene pixel i was traced at i + 0.5 + (jx, -jy) in unjittered scene pixels (y down), see writeFrame.
fn currentUpsampled(uv: vec2f) -> Current {
  let size = vec2i(T.source.xy);
  let ratio = T.source.xy * T.texel.xy; // scene pixels per display pixel, ≤ 1
  let offset = vec2f(T.source.z, -T.source.w);
  let q = uv * T.source.xy;
  let nearest = clamp(vec2i(floor(q - offset)), vec2i(0), size - 1);
  var sum = vec3f(0.0); var total = 0.0; var confidence = 0.0;
  var lo = vec3f(1e9); var hi = vec3f(-1e9); var m1 = vec3f(0.0); var m2 = vec3f(0.0);
  for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
    let i = clamp(nearest + vec2i(dx, dy), vec2i(0), size - 1);
    let c = textureLoad(current, i, 0).rgb;
    let d = (q - (vec2f(i) + 0.5 + offset)) / ratio; // display pixels
    let w = exp(-2.29 * dot(d, d));
    sum += c * w; total += w; confidence = max(confidence, w);
    lo = min(lo, c); hi = max(hi, c); m1 += c; m2 += c * c;
  } }
  // A 3×3 of scene pixels spans several display pixels, so the plain range lets moving spray smear: variance clipping
  // (Salvi, "An excursion in temporal supersampling", GDC 2016) inside the range, γ = 1.
  let mean = m1 / 9.0;
  let sigma = sqrt(max(m2 / 9.0 - mean * mean, vec3f(0.0)));
  return Current(sum / max(total, 1e-6), max(lo, mean - sigma), min(hi, mean + sigma), shownDepth(nearest), confidence);
}

@fragment
fn taaFs(in: VsOut) -> @location(0) vec4f {
  let upsampling = any(T.source.xy != T.texel.zw);
  var now: Current;
  if (upsampling) { now = currentUpsampled(in.uv); } else { now = currentAtPixel(vec2i(in.position.xy)); }
  if (T.eye.w <= 0.0) { return vec4f(now.colour, 1.0); }
  // World point of this pixel's opaque hit, from the unjittered camera.
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let farWorld = T.invViewProj * vec4f(ndc, 1.0, 1.0);
  let direction = normalize(farWorld.xyz / farWorld.w - T.eye.xyz);
  let world = T.eye.xyz + direction * min(now.depth, 50.0);
  let prev = T.prevViewProj * vec4f(world, 1.0);
  if (prev.w <= 1e-6) { return vec4f(now.colour, 1.0); }
  let prevUv = vec2f(0.5 + 0.5 * prev.x / prev.w, 0.5 - 0.5 * prev.y / prev.w);
  if (any(prevUv < vec2f(0.0)) || any(prevUv > vec2f(1.0))) { return vec4f(now.colour, 1.0); }
  // Neighbourhood clamp of the history to the current 3×3 range.
  let reprojected = textureSampleLevel(history, linearClamp, prevUv, 0.0).rgb;
  let past = clamp(reprojected, now.lo, now.hi);
  if (!upsampling) { return vec4f(mix(now.colour, past, T.eye.w), 1.0); }
  // A display pixel that no sample came near this frame leans on its history (never below 8 % new), unless the
  // history had to be clipped: then it is stale (moving water, spray) and the current estimate takes over.
  let clipped = length(reprojected - past) / (length(now.hi - now.lo) + 1e-3);
  let share = max(max((1.0 - T.eye.w) * now.confidence, 0.08), clamp(0.5 * clipped, 0.0, 0.5));
  return vec4f(mix(past, now.colour, share), 1.0);
}
