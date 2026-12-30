// ---------- R1 fine ripples (presentation only, simulated time) ----------
// Ripples finer than the solver grid (1.74 cm at 65 k), after Evan Wallace's WebGL Water: a height field over the tank
// interior, about a millimetre per texel, under the damped wave equation h_tt = c² ∇²h − β h_t at the single phase speed
// of water ripples (ripples.ts). Sources: the pointer, objects crossing the surface, particles plunging into it. The
// composite reads its slopes as a perturbation of the volume's normal on top surfaces. Nothing here reaches the solver.
// Texel: r = height (mm), g = vertical velocity (mm/s), b = 1 where water stands free (0: dry, obstacle, object),
// a = the solver's water level there (m), for the composite.
struct Ripple {
  domain: vec4f,      // tank interior min x, z (m), texel (m), 1 / texel
  grid: vec4f,        // texels x, z, substep (s), enabled (1/0)
  wave: vec4f,        // c² (m²/s²), damping β (1/s), drop capacity, object gain
  surface: vec4f,     // solver column heights (m, −1 dry): origin x, z (m), cell (m), row stride (floats)
  surfaceDims: vec4f, // columns x, z, impact dent (mm per m/s), impact onset (m/s)
  look: vec4f,        // slope gain of the shading (visual choice), share of an object's motion followed this frame,
                      // the least distance (m) it must move this frame to push water aside, kinematic viscosity (m²/s)
  pace: vec4f,        // x: share of a usual picture's time this one covers, 1 but in slow motion (liquid/shownTime.ts)
}
@group(0) @binding(27) var rippleIn: texture_2d<f32>;
@group(0) @binding(28) var rippleOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(29) var<storage, read_write> rippleKick: array<atomic<i32>>; // height change per texel, mm x RIPPLE_FIXED
struct RippleDrops { count: atomic<u32>, pad0: u32, pad1: u32, pad2: u32, items: array<vec4f> } // x, z (m), radius (m), dent (mm)
@group(0) @binding(30) var<storage, read_write> rippleDrops: RippleDrops;
@group(0) @binding(31) var<storage, read> surfaceHeights: array<f32>;
// [i]: object i as the ripples follow it, centre (m) and radius (m; 0 unknown); [8 + i].x: water level around it now.
@group(0) @binding(32) var<storage, read_write> rippleBodies: array<vec4f, 16>;
@group(0) @binding(33) var<uniform> R: Ripple;
// Slopes per ripple texel, once per frame (rippleGradients): ripples (xy, m/m) and the solver's water level (zw, m/m).
@group(0) @binding(37) var rippleSlopesOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(38) var rippleSlopes: texture_2d<f32>;
const RIPPLE_FIXED = 4096.0;
const RIPPLE_MAX_MM = 4.0;
const RIPPLE_IMPACT_MAX_MM = 1.2;
const RIPPLE_BODY_MAX_MM = 1.5;
const RIPPLE_KICK_MAX_MM = 1.0; // drops landing on one texel in one frame, at most

// Water level (m) over a tank point from the solver's column heights, bilinear over wet columns; −1 where all are dry.
fn surfaceAt(xz: vec2f) -> f32 {
  let g = (solverAt(vec3f(xz.x, 0.0, xz.y)).xz - R.surface.xy) / R.surface.z - 0.5;
  let base = vec2i(floor(g)); let f = g - floor(g);
  var height = 0.0; var weight = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1u);
    let c = clamp(base + o, vec2i(0), vec2i(R.surfaceDims.xy) - 1);
    let h = surfaceHeights[u32(c.x) + u32(c.y) * u32(R.surface.w)];
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    if (h >= 0.0 && w > 0.0) { height += h * w; weight += w; }
  }
  return select(-1.0, height / weight, weight > 0.0);
}

// The pointer's drops (written by the CPU) and the particles' (appended by emitDiffuse), one workgroup each.
@compute @workgroup_size(64)
fn splatRippleDrops(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let i = group.x;
  if (i >= min(atomicLoad(&rippleDrops.count), u32(R.wave.z))) { return; }
  let drop = rippleDrops.items[i];
  let centre = (drop.xy - R.domain.xy) * R.domain.w;
  let reach = i32(ceil(drop.z * R.domain.w));
  let side = 2 * reach + 1;
  let dims = vec2i(R.grid.xy);
  for (var k = i32(lane); k < side * side; k += 64) {
    let t = vec2i(floor(centre)) + vec2i(k % side, k / side) - reach;
    if (any(t < vec2i(0)) || any(t >= dims)) { continue; }
    let r = length(vec2f(t) + 0.5 - centre) / (drop.z * R.domain.w);
    if (r >= 1.0) { continue; }
    // A dent with a raised rim at two thirds of its radius: the ring leaves as a crest, a trough and a crest.
    atomicAdd(&rippleKick[u32(t.x + t.y * dims.x)], i32(round(drop.w * cos(1.5 * PI * r) * (0.5 + 0.5 * cos(PI * r)) * RIPPLE_FIXED)));
  }
}

// A particle that crossed the surface downward this frame, from the air, dents the ripples where it entered, if the
// surface there is calm (a breaking crest carries foam, not ripples).
fn rippleImpact(p: vec3f, v: vec3f, dt: f32) {
  let down = -v.y;
  if (R.grid.w < 0.5 || down <= R.surfaceDims.w || density(p) < 0.5 || density(p - v * dt) >= 0.35 || waterNormal(p).y < 0.8) { return; }
  let slot = atomicAdd(&rippleDrops.count, 1u);
  if (slot >= u32(R.wave.z)) { return; }
  rippleDrops.items[slot] = vec4f(p.x, p.z, 0.4 * F.particle.w, -min(R.surfaceDims.z * (down - R.surfaceDims.w), RIPPLE_IMPACT_MAX_MM));
}

// Height (m) of an object's column under the water level at a horizontal point, the object as a sphere whose chord is
// rounded off towards its rim (half-chord r (1 − d²/r²)^1.5 instead of r (1 − d²/r²)^0.5): the true chord is infinitely
// steep there, and the slightest motion would kick single texels.
fn submergedColumn(xz: vec2f, centre: vec3f, radius: f32, level: f32) -> f32 {
  let q = dot(xz - centre.xz, xz - centre.xz) / (radius * radius);
  if (q >= 1.0) { return 0.0; }
  let chord = radius * pow(1.0 - q, 1.5);
  return clamp(level - (centre.y - chord), 0.0, 2.0 * chord);
}

// Water level around each object, from eight columns on a ring just outside it (its own columns hold the object).
@compute @workgroup_size(8)
fn rippleBodyLevels(@builtin(local_invocation_index) i: u32) {
  if (i >= u32(F.tankMax.w) || bodies[i].velocity.w < 0.5) { rippleBodies[8u + i] = vec4f(-1.0); return; }
  let c = bodyCentre(bodies[i]); let ring = 1.3 * bodyRadius(bodies[i]);
  var sum = 0.0; var count = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let angle = f32(k) * 0.25 * PI;
    let h = surfaceAt(c.xz + ring * vec2f(cos(angle), sin(angle)));
    if (h >= 0.0) { sum += h; count += 1.0; }
  }
  rippleBodies[8u + i] = vec4f(select(-1.0, sum / count, count > 0.0), 0.0, 0.0, 0.0);
}
// The ripples follow an object through a low-pass of its centre: the solver's contacts shake a floating object by a
// fraction of a millimetre from one frame to the next, which as a piston would fill the tank with 30 Hz ripples.
fn followedCentre(i: u32) -> vec3f {
  let before = rippleBodies[i];
  return select(bodyCentre(bodies[i]), mix(before.xyz, bodyCentre(bodies[i]), R.look.y), before.w == bodyRadius(bodies[i]));
}
@compute @workgroup_size(8)
fn rippleBodyStore(@builtin(local_invocation_index) i: u32) {
  let present = i < u32(F.tankMax.w) && bodies[i].velocity.w > 0.5;
  rippleBodies[i] = select(vec4f(0.0), vec4f(followedCentre(i), bodyRadius(bodies[i])), present);
}

// Once per frame, before the wave steps: the drops, the water pushed aside by moving objects (the change of their
// submerged column, as in WebGL Water), and where water stands free.
@compute @workgroup_size(8, 8)
fn rippleSources(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec2i(R.grid.xy); let t = vec2i(id.xy);
  if (any(t >= dims)) { return; }
  let xz = R.domain.xy + (vec2f(t) + 0.5) * R.domain.z;
  let here = textureLoad(rippleIn, t, 0);
  var h = here.r + clamp(f32(atomicExchange(&rippleKick[u32(t.x + t.y * dims.x)], 0)) / RIPPLE_FIXED, -RIPPLE_KICK_MAX_MM, RIPPLE_KICK_MAX_MM);
  let level = surfaceAt(xz);
  // Ripples fade within a few frames where the solver's surface is steep (breaking, sloshing): its own detail rules.
  let e = R.surface.z;
  let steepness = length(vec2f(surfaceAt(xz + vec2f(e, 0.0)) - surfaceAt(xz - vec2f(e, 0.0)), surfaceAt(xz + vec2f(0.0, e)) - surfaceAt(xz - vec2f(0.0, e)))) / (2.0 * e);
  var calm = mix(0.6, 1.0, 1.0 - smoothstep(0.25, 0.5, steepness));
  if (R.pace.x != 1.0) { calm = pow(calm, R.pace.x); }
  var free = level >= 0.0 && insideObstacle(vec3f(xz.x, level, xz.y), 0.0) < 0;
  var pushed = 0.0;
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i]; let at = rippleBodies[8u + i].x;
    if (b.velocity.w < 0.5 || at < 0.0) { continue; }
    let c = bodyCentre(b); let r = bodyRadius(b); let before = rippleBodies[i];
    // Only an object really moving pushes water aside (a floating one drifts and bobs at a few mm/s).
    let followed = followedCentre(i);
    if (before.w == r && length(followed - before.xyz) > R.look.z) { pushed -= 1000.0 * (submergedColumn(xz, followed, r, at) - submergedColumn(xz, before.xyz, r, at)); }
    // Under the object where it cuts the water level: its own shape (a cube's tilted square), not its ball.
    let visual = bodyVisual(b);
    if (abs(at - c.y) < select(SHAPE_BOUND, 1.0, visual == 0u) * r && shapeDistance(visual, bodyLocal(i, vec3f(xz.x, at, xz.y))) < 0.0) { free = false; }
  }
  h += clamp(R.wave.w * pushed, -RIPPLE_BODY_MAX_MM, RIPPLE_BODY_MAX_MM);
  // Towards the neighbours' height, never towards zero: along a glass wall the level always reads steep, and pulling the
  // height to zero there cut a step in it each frame. The ripples fed on that step until a weave covered still water
  // (High, S3). Smoothing can only take energy away.
  let around = 0.25 * (rippleNeighbour(t, vec2i(1, 0), here.rg).x + rippleNeighbour(t, vec2i(-1, 0), here.rg).x
    + rippleNeighbour(t, vec2i(0, 1), here.rg).x + rippleNeighbour(t, vec2i(0, -1), here.rg).x);
  let height = mix(around, clamp(h, -RIPPLE_MAX_MM, RIPPLE_MAX_MM), calm);
  textureStore(rippleOut, t, select(vec4f(0.0), vec4f(height, calm * here.g, 1.0, level), free));
}

// A neighbour's height and velocity, or this texel's at a wall or where the water is not free (no gradient: the ripple
// reflects).
fn rippleNeighbour(t: vec2i, offset: vec2i, own: vec2f) -> vec2f {
  let n = t + offset;
  if (any(n < vec2i(0)) || any(n >= vec2i(R.grid.xy))) { return own; }
  let s = textureLoad(rippleIn, n, 0);
  return select(own, s.rg, s.b > 0.5);
}
@compute @workgroup_size(8, 8)
fn rippleStep(@builtin(global_invocation_id) id: vec3u) {
  let t = vec2i(id.xy);
  if (any(t >= vec2i(R.grid.xy))) { return; }
  let here = textureLoad(rippleIn, t, 0);
  if (here.b < 0.5) { textureStore(rippleOut, t, vec4f(0.0)); return; }
  let sum = rippleNeighbour(t, vec2i(1, 0), here.rg) + rippleNeighbour(t, vec2i(-1, 0), here.rg)
    + rippleNeighbour(t, vec2i(0, 1), here.rg) + rippleNeighbour(t, vec2i(0, -1), here.rg);
  let dt = R.grid.z; let laplacian = (sum - 4.0 * here.rg) * R.domain.w * R.domain.w;
  // Restoring force; viscous decay of the amplitude at 2νk² (Lamb, Hydrodynamics, 1932, §348), which is 4ν∇² acting on
  // the velocity: it spares centimetre ripples and kills millimetre ones within hundredths of a second; then a uniform
  // loss for the surface film.
  let v = (here.g + dt * (R.wave.x * laplacian.x + 4.0 * R.look.w * laplacian.y)) * exp(-R.wave.y * dt);
  textureStore(rippleOut, t, vec4f(clamp(here.r + dt * v, -RIPPLE_MAX_MM, RIPPLE_MAX_MM), v, 1.0, here.a));
}

// The volume's normal tilted by the ripples' slopes, on top surfaces only: facing up, and within a cell and a half of
// the solver's water level. Returned unchanged where the ripples are flat, so still water renders exactly as before.
fn rippledNormal(p: vec3f, outward: vec3f) -> vec3f {
  if (R.grid.w < 0.5) { return outward; }
  let level = levelNormal(p, outward);
  let slope = rippleSlope(p, level);
  if (all(slope == vec2f(0.0))) { return level; }
  return normalize(level + vec3f(-R.look.x * slope.x, 0.0, -R.look.x * slope.y));
}
// R13 dynamic meniscus (P3a of guide-opus-v27): water climbs a few millimetres up clean glass. Only the normal is
// tilted, the surface and the level read against the glass do not move. Artistic profile h(d) = a exp(-d / w) against
// each side pane, d the horizontal distance inside the pane: its slope adds (a / w) exp(-d / w) along the pane's
// inward normal, faded out between 2w and 3w, the four panes summed and the sum capped in the corners. The contact line
// follows the water: rising water flattens the meniscus (advancing contact angle), falling water steepens it. Box
// tanks with vertical uniform gravity only, near the solver's level, on top surfaces; faded out under a pixel.
const MENISCUS_WIDTH = 0.003; // m
fn meniscusSlope() -> f32 { return floor(F.calmLevel.w / 16.0) / 1000.0; }
fn meniscusNormal(p: vec3f, outward: vec3f) -> vec3f {
  let slope = meniscusSlope();
  if (slope <= 0.0 || R.grid.w < 0.5 || bowl() || vessel() || diorama() || vizMode() != 0u || F.gravity.w > 0.5) { return outward; }
  if (abs(F.gravity.x) + abs(F.gravity.z) > 1e-3 * abs(F.gravity.y) || F.gravity.y >= 0.0) { return outward; }
  let top = smoothstep(0.55, 0.85, outward.y);
  if (top <= 0.0) { return outward; }
  let lo = p.xz - F.tankMin.xz;
  let hi = F.tankMax.xz - p.xz;
  let reach = 3.0 * MENISCUS_WIDTH;
  if (min(min(lo.x, lo.y), min(hi.x, hi.y)) > reach) { return outward; }
  let uv = (p.xz - R.domain.xy) / (R.grid.xy * R.domain.z);
  let here = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  if (here.b < 0.5) { return outward; }
  let close = 1.0 - smoothstep(0.5 * R.surface.z, 1.5 * R.surface.z, abs(p.y - here.a / here.b));
  if (close <= 0.0) { return outward; }
  let footprint = length(p - F.eye.xyz) * 2.0 * F.viewport.w / max(F.proj[1][1], 1e-3);
  let resolved = smoothstep(0.5, 2.0, MENISCUS_WIDTH / max(footprint, 1e-6));
  if (resolved <= 0.0) { return outward; }
  var tilt = vec2f(0.0);
  let ds = vec4f(lo.x, hi.x, lo.y, hi.y);
  let inward = array<vec2f, 4>(vec2f(1.0, 0.0), vec2f(-1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, -1.0));
  for (var k = 0; k < 4; k++) {
    let d = max(ds[k], 0.0);
    tilt += inward[k] * exp(-d / MENISCUS_WIDTH) * (1.0 - smoothstep(2.0 * MENISCUS_WIDTH, reach, d));
  }
  let rise = fluidVelocity(p - vec3f(0.0, 0.5 * F.volumeMin.w, 0.0)).y;
  tilt *= slope * clamp(1.0 - rise / 0.1, 0.25, 1.6) * top * close * resolved;
  let size = length(tilt);
  if (size > slope * 1.2) { tilt *= slope * 1.2 / size; }
  return normalize(outward + vec3f(tilt.x, 0.0, tilt.y));
}
// On top surfaces, the normal of the solver's water level instead of the density's: the level set is flat to a hundredth
// of a millimetre at rest, while the particles' density ripples by about a millimetre and makes still water look uneven
// in grazing reflections. The level's slope is taken over a cell on each side (continuous across cells); the density's
// normal is kept away from top surfaces (overhangs, drops, the sides of a crest).
fn levelNormal(p: vec3f, outward: vec3f) -> vec3f {
  let weight = smoothstep(0.55, 0.85, outward.y);
  if (R.grid.w < 0.5 || weight <= 0.0) { return outward; }
  let uv = (p.xz - R.domain.xy) / (R.grid.xy * R.domain.z);
  let here = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  if (here.b < 0.5) { return outward; }
  let close = 1.0 - smoothstep(0.5 * R.surface.z, 1.5 * R.surface.z, abs(p.y - here.a / here.b));
  if (close <= 0.0) { return outward; }
  let gradient = textureSampleLevel(rippleSlopes, clampSampler, uv, 0.0).zw;
  return normalize(mix(outward, normalize(vec3f(-gradient.x, 1.0, -gradient.y)), weight * close));
}
// The solver's water level stored with the ripples (a), over the share of free water (b) in the bilinear tap; and that share.
fn levelAt(uv: vec2f) -> vec2f {
  let s = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  return vec2f(s.a / max(s.b, 1e-3), s.b);
}
// The level's slope along one axis over `metres` on each side of uv; one-sided where a side holds no free water, none
// where neither does. A side under an object (or dry) reads as level 0, which tilted the normal steeply all around an
// object: a ring that mirrored it.
fn levelSlope(uv: vec2f, offset: vec2f, metres: f32) -> f32 {
  let here = levelAt(uv); let ahead = levelAt(uv + offset); let behind = levelAt(uv - offset);
  let free = vec3<bool>(behind.y > 0.1, here.y > 0.1, ahead.y > 0.1);
  if (free.x && free.z) { return (ahead.x - behind.x) / (2.0 * metres); }
  if (free.y && free.z) { return (ahead.x - here.x) / metres; }
  if (free.x && free.y) { return (here.x - behind.x) / metres; }
  return 0.0;
}
// The ripples' slope (dh/dx, dh/dz) at a point of the volume's surface, weighted to zero away from top surfaces:
// facing down or steep, or more than a cell and a half from the solver's water level (a bubble, a drop in the air).
fn rippleSlope(p: vec3f, outward: vec3f) -> vec2f {
  let weight = smoothstep(0.55, 0.85, outward.y);
  if (weight <= 0.0) { return vec2f(0.0); }
  let uv = (p.xz - R.domain.xy) / (R.grid.xy * R.domain.z);
  let here = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  if (here.b < 0.5 || abs(p.y - here.a / here.b) > 1.5 * R.surface.z) { return vec2f(0.0); }
  return F.styleWater.y * weight * textureSampleLevel(rippleSlopes, clampSampler, uv, 0.0).xy;
}
// Once per frame after the wave steps: each texel's ripple slope (centred differences) and the slope of the solver's
// level over a cell on each side, so that the composite reads two texels per surface hit instead of nine.
@compute @workgroup_size(8, 8)
fn rippleGradients(@builtin(global_invocation_id) id: vec3u) {
  let t = vec2i(id.xy);
  if (any(t >= vec2i(R.grid.xy))) { return; }
  let last = vec2i(R.grid.xy) - 1;
  let h = vec4f(textureLoad(rippleIn, min(t + vec2i(1, 0), last), 0).r, textureLoad(rippleIn, max(t - vec2i(1, 0), vec2i(0)), 0).r,
    textureLoad(rippleIn, min(t + vec2i(0, 1), last), 0).r, textureLoad(rippleIn, max(t - vec2i(0, 1), vec2i(0)), 0).r);
  let ripple = vec2f(h.x - h.y, h.z - h.w) * 0.001 * 0.5 * R.domain.w;
  let uv = (vec2f(t) + 0.5) / R.grid.xy; let e = R.surface.z / (R.grid.xy * R.domain.z);
  let level = vec2f(levelSlope(uv, vec2f(e.x, 0.0), R.surface.z), levelSlope(uv, vec2f(0.0, e.y), R.surface.z));
  textureStore(rippleSlopesOut, t, vec4f(ripple, level));
}

