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
  volumeOrigin: vec4f,   // R9: fluid volume min xyz (m), simulated dt this frame (s; 0 when paused)
  volumeExtent: vec4f,   // R9: fluid volume size xyz (m), flags: 1 fluid velocity, 2 edge history (R16), 4 the view of the history, 8 bent rays
  prevEye: vec4f,        // previous eye xyz, tank frame
  tankMin: vec4f,        // the inside of the glass, xyz
  tankMax: vec4f,
}
@group(0) @binding(0) var<uniform> T: Taa;
@group(0) @binding(1) var current: texture_2d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var history: texture_2d<f32>;
// Distance from the eye to the first opaque hit (x) and to the first water (y), 1e6 for none (water/*.wgsl CompositeOut).
@group(0) @binding(4) var sceneDepth: texture_2d<f32>;
// R9: density + fluid velocity (m/s in .gba) from 01-density.wgsl for motion-compensated water reprojection.
@group(0) @binding(5) var volume: texture_3d<f32>;
// The point a pixel shows: the water when it comes first, so that its surface and the foam on it reproject with it.
fn shownDepth(pixel: vec2i) -> vec3f {
  let d = textureLoad(sceneDepth, pixel, 0).xy;
  let water = select(d.y, 1e6, d.y < 0.0); // below zero: noted from inside the tank, for the foam alone
  let isWater = select(0.0, 1.0, water < d.x && water < 1e5);
  return vec3f(min(d.x, water), isWater, select(0.0, d.x - water, isWater > 0.5 && d.x < 1e5));
}

struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> VsOut {
  let points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let p = points[v];
  return VsOut(vec4f(p, 0.0, 1.0), vec2f(0.5 * p.x + 0.5, 0.5 - 0.5 * p.y));
}

struct Current { colour: vec3f, lo: vec3f, hi: vec3f, depth: f32, isWater: bool, confidence: f32, beyond: f32 } // beyond: metres of water to the thing shown, 0: none

// Same size: the pixel itself and its 3×3 range, as before F1.
fn currentAtPixel(pixel: vec2i) -> Current {
  let colour = textureLoad(current, pixel, 0).rgb;
  var lo = colour; var hi = colour;
  for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
    let c = textureLoad(current, clamp(pixel + vec2i(dx, dy), vec2i(0), vec2i(T.texel.zw) - 1), 0).rgb;
    lo = min(lo, c); hi = max(hi, c);
  } }
  let sd = shownDepth(pixel);
  return Current(colour, lo, hi, sd.x, sd.y > 0.5, 1.0, sd.z);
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
  let sd = shownDepth(nearest);
  return Current(sum / max(total, 1e-6), max(lo, mean - sigma), min(hi, mean + sigma), sd.x, sd.y > 0.5, confidence, sd.z);
}

// The history between its pixels, cubic instead of linear: read again every frame while the view turns, a linear one
// blurs a little more each time. Catmull-Rom in five bilinear taps, corners dropped (Jimenez, "Filmic SMAA", SIGGRAPH
// 2016; idea taken from Gelatin, MIT). On a pixel centre it returns the pixel itself: a still view hardly changes.
fn pastAt(uv: vec2f) -> vec3f {
  let size = T.texel.zw;
  let p = uv * size;
  let centre = floor(p - 0.5) + 0.5;
  let f = p - centre;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let near = (centre - 1.0) / size;
  let mid = (centre + w2 / w12) / size;
  let far = (centre + 2.0) / size;
  let weights = array<f32, 5>(w12.x * w0.y, w0.x * w12.y, w12.x * w12.y, w3.x * w12.y, w12.x * w3.y);
  let sum = textureSampleLevel(history, linearClamp, vec2f(mid.x, near.y), 0.0).rgb * weights[0]
    + textureSampleLevel(history, linearClamp, vec2f(near.x, mid.y), 0.0).rgb * weights[1]
    + textureSampleLevel(history, linearClamp, mid, 0.0).rgb * weights[2]
    + textureSampleLevel(history, linearClamp, vec2f(far.x, mid.y), 0.0).rgb * weights[3]
    + textureSampleLevel(history, linearClamp, vec2f(mid.x, far.y), 0.0).rgb * weights[4];
  let total = weights[0] + weights[1] + weights[2] + weights[3] + weights[4];
  return max(sum / total, vec3f(0.0)); // the cubic dips below its samples next to a bright edge
}

fn taaFlag(bit: u32) -> bool { return (u32(T.volumeExtent.w + 0.5) & bit) != 0u; }

// What is under the water does not move on screen as the glass or the surface it is seen through: followed as if it lay
// there, the floor and the objects blurred as soon as the view turned (31 December). The ray is bent once, at the flat
// side of the water it met, and gives the point it shows; that point is then sought where the eye before saw it.
const WATER_IOR = 1.333;
fn bentHistory(met: vec3f, direction: vec3f, beyond: f32) -> vec3f {
  let eye = T.eye.xyz;
  if (all(eye > T.tankMin.xyz) && all(eye < T.tankMax.xyz)) { return met; }
  var axis = 1u; var at = met.y;
  for (var a = 0u; a < 3u; a += 2u) {
    if (eye[a] < T.tankMin[a] && met[a] < T.tankMin[a] + 1.5e-3) { axis = a; at = T.tankMin[a]; }
    if (eye[a] > T.tankMax[a] && met[a] > T.tankMax[a] - 1.5e-3) { axis = a; at = T.tankMax[a]; }
  }
  let side = sign(eye[axis] - at);
  var normal = vec3f(0.0); normal[axis] = side;
  let bent = refract(direction, normal, 1.0 / WATER_IOR);
  let shown = met + bent * beyond;
  // Where the eye before saw it, through the same face: Snell between two flat depths, bisected.
  let up = (T.prevEye[axis] - at) * side; let down = (at - shown[axis]) * side;
  if (up <= 1e-3 || down <= 0.0) { return met; }
  var flat = shown - T.prevEye.xyz; flat[axis] = 0.0;
  let across = length(flat);
  var lo = 0.0; var hi = 1.0;
  for (var i = 0; i < 14; i++) {
    let share = 0.5 * (lo + hi); let x = share * across;
    let s2 = x * x / (x * x + up * up);
    if (x + down * sqrt(s2 / (WATER_IOR * WATER_IOR - s2)) > across) { hi = share; } else { lo = share; }
  }
  var seen = T.prevEye.xyz + flat * (0.5 * (lo + hi)); seen[axis] = at;
  return seen;
}
fn before(p: vec3f) -> vec2f {
  let clip = T.prevViewProj * vec4f(p, 1.0);
  return select(vec2f(-1.0), vec2f(0.5 + 0.5 * clip.x / clip.w, 0.5 - 0.5 * clip.y / clip.w), clip.w > 1e-6);
}
// The outline of the water, where it stops or folds, moves with its side: not so what is seen through it.
fn amidWater(uv: vec2f, depth: f32) -> bool {
  let size = vec2i(textureDimensions(sceneDepth));
  let pixel = vec2i(uv * vec2f(size));
  let around = array<vec2i, 4>(vec2i(-1, 0), vec2i(1, 0), vec2i(0, -1), vec2i(0, 1));
  var sum = 0.0;
  for (var i = 0; i < 4; i++) {
    let near = shownDepth(clamp(pixel + around[i], vec2i(0), size - 1));
    if (near.y < 0.5) { return false; }
    sum += near.x;
  }
  return abs(0.25 * sum - depth) < 0.002 * depth; // flat there: its second difference is that of a plane
}
// How far the past at `uv` lies out of the present's range: which of two histories is the pixel's own.
fn strange(uv: vec2f, now: Current) -> f32 {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 1e6; }
  let past = textureSampleLevel(history, linearClamp, uv, 0.0).rgb;
  return length(past - clamp(past, now.lo, now.hi)) + 0.25 * length(past - now.colour);
}

// The new picture, and how much of it is history.
struct Resolved { picture: vec4f, kept: f32 }
fn resolved(in: VsOut) -> Resolved {
  let upsampling = any(T.source.xy != T.texel.zw);
  var now: Current;
  if (upsampling) { now = currentUpsampled(in.uv); } else { now = currentAtPixel(vec2i(in.position.xy)); }
  let curDepth = min(now.depth, 50.0);
  // R9: encode signed depth in history.a (< 0 water, > 0 opaque) for zero-cost medium & depth rejection.
  let outAlpha = curDepth * select(1.0, -1.0, now.isWater);
  if (T.eye.w <= 0.0) { return Resolved(vec4f(now.colour, outAlpha), 0.0); }
  // World point of this pixel's shown hit, from the unjittered camera.
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let farWorld = T.invViewProj * vec4f(ndc, 1.0, 1.0);
  let direction = normalize(farWorld.xyz / farWorld.w - T.eye.xyz);
  let world = T.eye.xyz + direction * curDepth;

  // R9: back-advect water hits by local fluid velocity (volume.gba, m/s) over simulated dt (0 when paused).
  var prevWorld = world;
  var blend = T.eye.w;
  let useFluid = taaFlag(1u);
  if (useFluid && now.isWater && T.volumeOrigin.w > 1e-6) {
    let uvw = (world - T.volumeOrigin.xyz) / max(T.volumeExtent.xyz, vec3f(1e-4));
    let inVol = all(uvw >= vec3f(0.0)) && all(uvw <= vec3f(1.0));
    let vel = select(vec3f(0.0), textureSampleLevel(volume, linearClamp, uvw, 0.0).gba, inVol);
    let dtSim = min(T.volumeOrigin.w, 0.05);
    prevWorld = world - vel * dtSim;
    let speed = length(vel);
    // Calm water keeps full history (0.85); waves / jets smoothly shed history down to 0.10 to prevent ghosting.
    blend = mix(T.eye.w, 0.10, smoothstep(0.05, 1.4, speed));
  }

  var prevUv = before(prevWorld);
  if (taaFlag(8u) && now.isWater && now.beyond > 0.0 && any(T.prevEye.xyz != T.eye.xyz) && amidWater(in.uv, now.depth)) {
    // Its floor or its surface (foam, a reflection), whichever the past agrees with.
    let through = before(bentHistory(world, direction, now.beyond) + prevWorld - world);
    if (strange(through, now) <= strange(prevUv, now)) { prevUv = through; }
  }
  if (any(prevUv < vec2f(0.0)) || any(prevUv > vec2f(1.0))) { return Resolved(vec4f(now.colour, outAlpha), 0.0); }

  if (useFluid) {
    let prevTexel = clamp(vec2i(prevUv * T.texel.zw), vec2i(0), vec2i(T.texel.zw) - 1);
    let prevSigned = textureLoad(history, prevTexel, 0).a;
    if (prevSigned != 0.0) {
      let prevIsWater = prevSigned < 0.0;
      let prevDepth = abs(prevSigned);
      var fits = prevIsWater == now.isWater && abs(prevDepth - curDepth) <= max(0.035, 0.07 * curDepth);
      if (!fits && taaFlag(2u)) {
        // R16: the jitter moves every contour by a fraction of a pixel, so that an edge pixel changes side from one frame
        // to the next: the history is stale only when nothing in the 3×3 around the pixel matches its medium and depth.
        let size = vec2i(textureDimensions(sceneDepth));
        let scenePixel = vec2i(in.uv * vec2f(size));
        for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) {
          let near = shownDepth(clamp(scenePixel + vec2i(dx, dy), vec2i(0), size - 1));
          let depth = min(near.x, 50.0);
          fits = fits || ((near.y > 0.5) == prevIsWater && abs(prevDepth - depth) <= max(0.035, 0.07 * depth));
        } }
      }
      if (!fits) { return Resolved(vec4f(now.colour, outAlpha), 0.0); }
    }
  }

  // Neighbourhood clamp of the history to the current 3×3 range.
  let reprojected = pastAt(prevUv);
  let past = clamp(reprojected, now.lo, now.hi);
  if (!upsampling) { return Resolved(vec4f(mix(now.colour, past, blend), outAlpha), blend); }
  // A display pixel that no sample came near this frame leans on its history (never below 8 % new), unless the
  // history had to be clipped: then it is stale (moving water, spray) and the current estimate takes over.
  let clipped = length(reprojected - past) / (length(now.hi - now.lo) + 1e-3);
  let share = max(max((1.0 - blend) * now.confidence, 0.08), clamp(0.5 * clipped, 0.0, 0.5));
  return Resolved(vec4f(mix(past, now.colour, share), outAlpha), 1.0 - share);
}
@fragment
fn taaFs(in: VsOut) -> @location(0) vec4f {
  let made = resolved(in);
  if (!taaFlag(4u)) { return made.picture; }
  // The view « Historique » (WaterRenderer.ts draws it beside, never into the history): red where the pictures before
  // were thrown away, from yellow to blue the more of them was kept, over the picture in grey.
  let grey = dot(made.picture.rgb, vec3f(0.2126, 0.7152, 0.0722));
  let kept = made.kept / max(T.eye.w, 0.92);
  var tint = mix(vec3f(0.95, 0.6, 0.05), vec3f(0.03, 0.25, 0.7), smoothstep(0.1, 1.0, kept));
  if (made.kept <= 0.0) { tint = vec3f(0.9, 0.05, 0.03); }
  return vec4f(tint * (0.25 + 0.75 * grey / (1.0 + grey)), 1.0);
}
