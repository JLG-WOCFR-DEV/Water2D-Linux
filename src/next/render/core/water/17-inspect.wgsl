// ---------- the views for looking at the simulation itself: clay, particles, mesh, wetness ----------
// After the views of Intertidal (jeantimex, MIT, https://github.com/jeantimex/Intertidal, consulted 2026-12-27): the same
// instant without glass, refraction or reflection, so that a fault of the water is not taken for one of the light. Each
// answers one question: is the shape right (clay), where is the water really (particles), how fine is it (mesh), what has
// it touched (wetness). Drawn by a pipeline of its own, compiled the first time one is asked for (WaterRenderer.ts).
const INSPECT_CLAY = 1u;
const INSPECT_PARTICLES = 2u;
const INSPECT_MESH = 3u;
const INSPECT_WETNESS = 4u;
fn inspectMode() -> u32 { return u32(F.inspect.x + 0.5); }
const SEEN_NOTHING = 0u;
const SEEN_WATER = 1u;
const SEEN_ROCK = 2u;
const SEEN_SOLID = 3u; // boxes, plate, nozzles, floor, tap
const SEEN_BODY = 4u;
struct Seen { what: u32, t: f32, normal: vec3f, index: u32 }
fn opaqueBoxHit(origin: vec3f, direction: vec3f) -> vec2f {
  var best = vec2f(1e9, -1.0);
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    if (obstacleGlass(i)) { continue; }
    let half = F.obstacles[3u * i + 1u].xyz;
    let t = boxHit(obstacleLocal(i, origin), quatRotate(quatConj(F.obstacles[3u * i + 2u]), direction), -half, half);
    if (t.y > max(t.x, 0.0) && max(t.x, 1e-5) < best.x) { best = vec2f(max(t.x, 1e-5), f32(i)); }
  }
  return best;
}
// The next pane of an aquarium inside the tank left after `start`: where the ray enters it, leaves it, and which it is.
fn nextPane(origin: vec3f, direction: vec3f, start: f32) -> vec3f {
  var best = vec3f(1e9, 1e9, 0.0);
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    if (!obstacleGlass(i)) { continue; }
    let half = F.obstacles[3u * i + 1u].xyz;
    let t = boxHit(obstacleLocal(i, origin), quatRotate(quatConj(F.obstacles[3u * i + 2u]), direction), -half, half);
    if (t.y > max(t.x, start) && t.x < best.x) { best = vec3f(t, f32(i)); }
  }
  return best;
}
// The first thing on a straight ray: `throughWater` looks past the water.
fn firstSeen(pixel: vec2f, eye: vec3f, direction: vec3f, throughWater: bool) -> Seen {
  var seen = Seen(SEEN_NOTHING, 1e9, vec3f(0.0, 1.0, 0.0), 0u);
  if (F.tapFlags.x > 0.5) {
    let tap = textureLoad(tapDepth, vec2i(pixel), 0).x;
    if (tap < 1e5) { seen = Seen(SEEN_SOLID, tap, -direction, 0u); }
  }
  let nozzle = nozzleHit(eye, direction);
  if (nozzle < seen.t) { seen = Seen(SEEN_SOLID, nozzle, -direction, 0u); }
  let body = bodyHit(eye, direction);
  if (body.y >= 0.0 && body.x < seen.t) {
    let i = u32(body.y);
    seen = Seen(SEEN_BODY, body.x, bodyNormal(i, bodyVisual(bodies[i]), bodyLocal(i, eye + direction * body.x), vec3f(0.0)), i);
  }
  var span = tankSpan(eye, direction);
  if (bowl()) { span = sphereHit(eye, direction, bowlCentre(), bowlRadius()); }
  if (span.y <= max(span.x, 0.0)) { return seen; }
  let begin = max(span.x, 0.0);
  let start = eye + direction * (begin + 1e-4);
  let rock = rockHit(start, direction);
  if (begin + rock < seen.t) {
    let p = start + direction * rock;
    var n = rockSlope(p);
    if (rockDistance(p) < -0.0012) { n = tankFace(p); }
    seen = Seen(SEEN_ROCK, begin + rock, n, 0u);
  }
  let box = opaqueBoxHit(start, direction);
  if (begin + box.x < seen.t) { let p = start + direction * box.x; seen = Seen(SEEN_SOLID, begin + box.x, glassFace(u32(box.y), p), u32(box.y)); }
  let plate = plateHit(start, direction);
  if (begin + plate < seen.t) { seen = Seen(SEEN_SOLID, begin + plate, faceNormal(start + direction * plate, plateLo(), plateHi()), 0u); }
  if (!bowl() && direction.y < 0.0 && span.y < seen.t && abs(eye.y + direction.y * span.y - F.tankMin.y) < 1e-3) { seen = Seen(SEEN_SOLID, span.y, vec3f(0.0, 1.0, 0.0), 0u); }
  if (throughWater) { return seen; }
  let limit = min(seen.t, span.y) - begin;
  if (limit <= 0.0) { return seen; }
  if (span.x > 0.0 && wet(start + direction * 0.25 * F.volumeMin.w) && insideObstacle(start, 0.0) < 0) {
    // Water against the glass: its flat side.
    var n = tankFace(start);
    if (bowl()) { n = normalize(start - bowlCentre()); }
    return Seen(SEEN_WATER, begin, n, 0u);
  }
  if (span.x <= 0.0 && wet(start)) { return seen; } // the eye under water sees what is in it
  // From pane to pane: the field goes on inside the glass, for the surface to meet it level (resolve, 01-density.wgsl), and
  // marched there it drew the table aquariums' water rounded off like soap (29 December).
  var at = 0.0;
  for (var k = 0; k < 8; k++) {
    let pane = nextPane(start, direction, at);
    let stop = min(limit, max(pane.x, at));
    if (stop > at) {
      let t = marchSurface(start + direction * at, direction, stop - at, false);
      if (t >= 0.0) { return Seen(SEEN_WATER, begin + at + t, waterNormal(start + direction * (at + t)), 0u); }
    }
    at = pane.y + 1e-4;
    if (pane.x >= limit || at >= limit) { break; }
    let q = start + direction * at;
    if (wet(q) && insideObstacle(q, 0.0) < 0) { return Seen(SEEN_WATER, begin + at, glassFace(u32(pane.z), q), 0u); }
  }
  return seen;
}
fn inspectLight(n: vec3f, direction: vec3f) -> f32 {
  let key = max(dot(n, normalize(vec3f(-0.45, 0.8, 0.4))), 0.0);
  return 0.24 + 0.22 * (0.5 + 0.5 * n.y) + 0.5 * key + 0.1 * abs(dot(n, direction));
}
// The solver's cells drawn on whatever lies at p: a line where the surface crosses from one to the next.
fn cellLines(p: vec3f, n: vec3f, distance: f32) -> f32 {
  let pixel = distance * 2.0 * F.viewport.w / max(F.proj[1][1], 1e-3);
  let g = (solverAt(p) - F.particle.xyz) / F.particle.w;
  let gap = abs(fract(g + 0.5) - 0.5) * F.particle.w;
  var line = 0.0;
  for (var a = 0; a < 3; a++) {
    let across = sqrt(max(1.0 - n[a] * n[a], 0.0)); // 0: the plane of the cells lies in the surface, and has no line there
    if (across < 0.2) { continue; }
    line = max(line, (1.0 - smoothstep(0.35, 1.35, gap[a] / (across * pixel))) * smoothstep(0.2, 0.45, across));
  }
  return line * smoothstep(2.5, 6.0, F.particle.w / pixel);
}
fn filmOn(seen: Seen, p: vec3f) -> f32 {
  if (ROCKY && seen.what == SEEN_ROCK) { return rockFilm(p); }
  if (seen.what == SEEN_BODY) { return wetnessAt(seen.index, bodyLocal(seen.index, p)); }
  if (seen.what == SEEN_SOLID && beachOn() && seen.index == 0u) { return beachFilm(obstacleLocal(0u, p), p.z); }
  return 0.0;
}
// Metres of water under a point of the surface, straight down.
fn waterUnder(p: vec3f) -> f32 {
  let step = F.volumeMin.w;
  let most = p.y - F.tankMin.y;
  var above = 0.0;
  for (var i = 1; i < 64; i++) {
    let deep = min(f32(i) * step, most);
    if (dryBelow(p, deep)) {
      var below = deep;
      for (var k = 0; k < 5; k++) { let middle = 0.5 * (above + below); if (dryBelow(p, middle)) { below = middle; } else { above = middle; } }
      return above;
    }
    above = deep;
    if (deep >= most) { break; }
  }
  return above;
}
fn dryBelow(p: vec3f, deep: f32) -> bool {
  let q = p - vec3f(0.0, deep, 0.0);
  return insideObstacle(q, 0.0) >= 0 || !wet(q);
}
@fragment
fn inspectFs(@builtin(position) fragment: vec4f) -> CompositeOut {
  let eye = F.eye.xyz;
  let direction = cameraDirection(fragment.xy);
  let mode = inspectMode();
  let seen = firstSeen(fragment.xy, eye, direction, mode == INSPECT_PARTICLES);
  let vignette = 1.0 - 0.45 * length((fragment.xy * F.viewport.zw - 0.5) * vec2f(1.0, 0.8));
  if (seen.what == SEEN_NOTHING) {
    let back = select(select(vec3f(0.035, 0.042, 0.05), vec3f(0.012, 0.014, 0.018), mode == INSPECT_PARTICLES), vec3f(0.17), mode == INSPECT_CLAY);
    return CompositeOut(vec4f(back * vignette, 1.0), vec2f(1e6));
  }
  let p = eye + direction * seen.t;
  var n = seen.normal;
  if (dot(n, direction) > 0.0) { n = -n; }
  let light = inspectLight(n, direction);
  var colour = vec3f(0.0);
  if (mode == INSPECT_CLAY) {
    // One matter for everything; hollows are darker, by the water or the stone found just above the surface.
    var open = 1.0;
    if (seen.what == SEEN_WATER) { open = 1.0 - 0.75 * clamp(density(p + n * 1.7 * F.volumeMin.w) / F.volumeDims.w, 0.0, 1.0); }
    if (ROCKY && seen.what == SEEN_ROCK) { open = rockOpenness(p, n); }
    let tone = array<f32, 5>(0.0, 0.62, 0.3, 0.3, 0.42)[seen.what];
    colour = vec3f(tone, tone * 0.985, tone * 0.96) * light * open;
  } else if (mode == INSPECT_PARTICLES) {
    colour = vec3f(0.036, 0.038, 0.042) * light;
  } else if (mode == INSPECT_MESH) {
    let base = array<vec3f, 5>(vec3f(0.0), vec3f(0.03, 0.25, 0.32), vec3f(0.13, 0.115, 0.1), vec3f(0.1), vec3f(0.3, 0.2, 0.08))[seen.what];
    let ink = array<vec3f, 5>(vec3f(0.0), vec3f(0.42, 0.85, 0.88), vec3f(0.36, 0.3, 0.24), vec3f(0.24), vec3f(0.7, 0.5, 0.2))[seen.what];
    colour = mix(base * light * 1.3, ink, 0.85 * cellLines(p, n, seen.t));
  } else {
    if (seen.what == SEEN_WATER) {
      let deep = 1.0 - exp(-waterUnder(p - n * 0.5 * F.volumeMin.w) / 0.05);
      colour = mix(vec3f(0.5, 0.78, 0.62), vec3f(0.01, 0.15, 0.36), deep) * light * 1.1;
    } else {
      colour = mix(vec3f(0.055, 0.05, 0.05), vec3f(0.95, 0.36, 0.035), filmOn(seen, p)) * light;
    }
  }
  // Sprites hide behind the solids; no water stands in their way.
  return CompositeOut(vec4f(colour, 1.0), vec2f(seen.t, 1e6));
}
// Particles: the solver's own, as beads the size of a quarter cell, then what is only drawn (spray, foam, bubbles).
struct BeadOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) colour: vec3f, @location(2) @interpolate(flat) away: f32 }
fn noBead() -> BeadOut { var out: BeadOut; out.clip = vec4f(2.0, 2.0, 2.0, 1.0); return out; }
@vertex
fn beadVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> BeadOut {
  let stride = u32(F.tapFlags.w);
  let centre = shownAt(F.particle.xyz + particles[i * stride].xyz * F.particle.w);
  if (any(centre < F.tankMin.xyz - 0.5)) { return noBead(); }
  let speed = length(particles[i * stride + 1u].xyz) * F.particle.w;
  var out: BeadOut;
  out.uv = spriteCorner(v);
  out.clip = billboard(centre, 0.2 * F.particle.w, out.uv);
  // Dark blue at rest, bright from 1 m/s; green, the ones the drawn surface leaves out.
  let quick = smoothstep(0.02, 1.0, speed);
  out.colour = mix(vec3f(0.012, 0.05, 0.16), vec3f(0.25, 0.75, 1.0), quick);
  if (density(centre) < F.volumeDims.w) { out.colour = vec3f(0.12, 0.62, 0.16); }
  out.away = distance(centre, F.eye.xyz);
  return out;
}
@vertex
fn sparkVs(@builtin(vertex_index) v: u32, @builtin(instance_index) live: u32) -> BeadOut {
  let d = diffuseRead[diffuseLiveRead[live]];
  if (d.pos.w <= 0.0) { return noBead(); }
  let kind = diffuseKind(d);
  var out: BeadOut;
  out.uv = spriteCorner(v);
  out.away = distance(d.pos.xyz, F.eye.xyz);
  out.clip = billboard(d.pos.xyz, max(0.0011, 1.1 * out.away * 2.0 * F.viewport.w / max(F.proj[1][1], 1e-3)), out.uv);
  out.colour = mix(vec3f(0.95, 0.24, 0.03), vec3f(1.0, 0.75, 0.15), smoothstep(0.2, 2.0, length(d.vel.xyz))); // spray
  if (kind == 1.0) { out.colour = mix(vec3f(0.35, 0.8, 0.66), vec3f(1.0), smoothstep(0.0, 2.5, d.pos.w)); } // foam, white while young
  if (kind == 2.0) { out.colour = vec3f(0.62, 0.2, 0.95); } // bubbles
  if (kind == 4.0) { out.colour = vec3f(0.5, 0.42, 0.25); } // mist
  return out;
}
@fragment
fn beadFs(in: BeadOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || in.away > textureLoad(sceneDepth, vec2i(in.clip.xy), 0).x) { discard; }
  return vec4f(in.colour * (0.45 + 0.55 * sqrt(1.0 - r2)), 1.0);
}
