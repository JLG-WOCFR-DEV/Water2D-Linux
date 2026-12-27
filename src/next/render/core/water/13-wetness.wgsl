// ---------- Lot 3: objects stay wet after the water leaves them (presentation only, simulated time) ----------
// Each object carries a small map of how wet its surface is, over the directions of its own frame (WET_LON x WET_LAT,
// equirectangular): 1 where water touches it now, then drying over WET_DRY_SECONDS once out of the water. shadeBody reads
// it in place of the instantaneous "in water" test, so that a pebble lifted out stays dark and glossy for a while and dries
// from its top, the side the water left first. Nothing here reaches the solver.
const WET_LON = 32u;
const WET_LAT = 16u;
const WET_DRY_SECONDS = 9.0; // s, e-folding time of the film (visual choice: a wet stone on a table dries in tens of seconds)
@group(0) @binding(54) var<storage, read_write> wetMap: array<f32>;      // 8 objects x WET_LON x WET_LAT, 0 dry to 1 wet
@group(0) @binding(55) var<storage, read> wetMapRead: array<f32>;
fn wetDirection(lon: u32, lat: u32) -> vec3f {
  let phi = (f32(lon) + 0.5) / f32(WET_LON) * 6.2831853;
  let theta = (f32(lat) + 0.5) / f32(WET_LAT) * 3.1415927;
  return vec3f(sin(theta) * cos(phi), cos(theta), sin(theta) * sin(phi));
}
// Where the ray from the object's centre along `dir` (body frame) leaves its shape, in radius units: bisection on the
// signed distance (the unit sphere for visual 0).
fn wetSurfacePoint(visual: u32, dir: vec3f) -> vec3f {
  if (visual == 0u) { return dir; }
  var lo = 0.0;
  var hi = SHAPE_BOUND;
  for (var k = 0; k < 10; k++) {
    let mid = 0.5 * (lo + hi);
    if (shapeDistance(visual, dir * mid) < 0.0) { lo = mid; } else { hi = mid; }
  }
  return dir * hi;
}
// ---------- R13: the panes stay wet where the water has been (presentation only, simulated time) ----------
// After the water level falls (a wave, a sloshing tank, a draining fountain) real glass is not clean: it holds beads of
// water and the larger ones run down, leaving a trail, until they evaporate. Each of the four side panes carries a map of
// how recently water touched its inner face (GLASS_U x GLASS_V texels over the pane, after the objects' maps in wetMap):
// 1 where water stands against it now, decaying with e-folding GLASS_DRY_SECONDS once it has gone, so that
// -GLASS_DRY_SECONDS * ln(film) is the time since the water left. The beads themselves are procedural, at shading.
const GLASS_U = 96u;
const GLASS_V = 64u;
const GLASS_DRY_SECONDS = 18.0; // s: beads on a vertical pane thin out over tens of seconds (visual choice)
const GLASS_BASE = 8u * WET_LON * WET_LAT;
fn wetGlassOn() -> bool { return fract(F.calmLevel.w * 0.5) >= 0.5 && !bowl() && !vessel() && !diorama(); }
// Pane p (0: -x, 1: +x, 2: -z, 3: +z): a point on its inner face at (u, v) in [0, 1]^2 (u along x or z, v up).
fn glassPoint(pane: u32, uv: vec2f) -> vec3f {
  let lo = F.tankMin.xyz;
  let hi = F.tankMax.xyz;
  let y = mix(lo.y, hi.y, uv.y);
  if (pane < 2u) { return vec3f(select(lo.x, hi.x, pane == 1u), y, mix(lo.z, hi.z, uv.x)); }
  return vec3f(mix(lo.x, hi.x, uv.x), y, select(lo.z, hi.z, pane == 3u));
}
fn updateGlassFilm(index: u32) {
  if (index >= 4u * GLASS_U * GLASS_V) { return; }
  let at = GLASS_BASE + index;
  let dt = F.diffuse.x;
  if (!wetGlassOn()) { wetMap[at] = 0.0; return; }
  if (dt <= 0.0) { return; }
  let pane = index / (GLASS_U * GLASS_V);
  let texel = index % (GLASS_U * GLASS_V);
  let uv = (vec2f(f32(texel % GLASS_U), f32(texel / GLASS_U)) + 0.5) / vec2f(f32(GLASS_U), f32(GLASS_V));
  let p = glassPoint(pane, uv);
  // Half a voxel in from the glass, the same reading as the camera's front-pane test (wetAtGlass).
  let inward = select(select(vec3f(0.0, 0.0, -1.0), vec3f(0.0, 0.0, 1.0), pane == 2u), select(vec3f(-1.0, 0.0, 0.0), vec3f(1.0, 0.0, 0.0), pane == 0u), pane < 2u);
  let touched = wet(p + inward * 0.5 * F.volumeMin.w);
  wetMap[at] = select(wetMap[at] * exp(-dt / GLASS_DRY_SECONDS), 1.0, touched);
}
fn glassFilm(pane: u32, uv: vec2f) -> f32 {
  let x = clamp(uv.x * f32(GLASS_U) - 0.5, 0.0, f32(GLASS_U - 1u));
  let y = clamp(uv.y * f32(GLASS_V) - 0.5, 0.0, f32(GLASS_V - 1u));
  let x0 = u32(floor(x)); let x1 = min(x0 + 1u, GLASS_U - 1u);
  let y0 = u32(floor(y)); let y1 = min(y0 + 1u, GLASS_V - 1u);
  let base = GLASS_BASE + pane * GLASS_U * GLASS_V;
  let a = mix(wetMapRead[base + y0 * GLASS_U + x0], wetMapRead[base + y0 * GLASS_U + x1], fract(x));
  let c = mix(wetMapRead[base + y1 * GLASS_U + x0], wetMapRead[base + y1 * GLASS_U + x1], fract(x));
  return mix(a, c, fract(y));
}
fn glassHash(c: vec2f) -> vec4f {
  let q = vec4f(dot(c, vec2f(127.1, 311.7)), dot(c, vec2f(269.5, 183.3)), dot(c, vec2f(419.2, 371.9)), dot(c, vec2f(53.7, 97.1)));
  return fract(sin(q) * 43758.5453);
}
// What the beads do to a ray crossing the pane: xy = tilt of the water surface the ray leaves through (pane units,
// horizontal and up; 0 off any bead), z = how strongly the bead's rim darkens it (total internal reflection), w = coverage.
struct GlassBeads { tilt: vec2f, rim: f32, cover: f32 }
const BEAD_CELL = 0.0045;      // m between bead sites
const DRIP_COLUMN = 0.009;     // m between drip lanes
const DRIP_SPEED = 0.018;      // m/s, a large bead running down clean glass
fn glassBeads(pane: u32, uv: vec2f, size: vec2f) -> GlassBeads {
  var out = GlassBeads(vec2f(0.0), 0.0, 0.0);
  let film = glassFilm(pane, uv);
  if (film < 0.02 || film > 0.995) { return out; }
  let age = -GLASS_DRY_SECONDS * log(film);
  let metres = uv * size;
  // Static beads: one jittered site per cell, present with a probability and a size that fall as the film dries.
  let cell = floor(metres / BEAD_CELL);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = cell + vec2f(f32(i), f32(j));
      let h = glassHash(c + f32(pane) * 97.0);
      if (h.x > 0.7 * sqrt(film)) { continue; }
      let r = BEAD_CELL * (0.18 + 0.32 * h.y) * (0.55 + 0.45 * film);
      let centre = (c + 0.2 + 0.6 * h.zw) * BEAD_CELL;
      let d = (metres - centre) / r;
      let l = dot(d, d);
      if (l < 1.0) {
        out.tilt = d;
        out.rim = smoothstep(0.78, 1.0, l);
        out.cover = 1.0;
      }
    }
  }
  // Running drops: some lanes carry one drop that set off when the water left its start, and runs down at constant
  // speed leaving a thin trail; it vanishes where it meets standing water (the film is 1 there) or the drying front.
  let lane = floor(metres.x / DRIP_COLUMN);
  let g = glassHash(vec2f(lane, 17.0 + f32(pane)));
  if (g.x < 0.35) {
    let x = (lane + 0.3 + 0.4 * g.y) * DRIP_COLUMN;
    let startV = clamp(uv.y + 0.02 + 0.25 * g.z, 0.0, 1.0);
    let startFilm = glassFilm(pane, vec2f(uv.x, startV));
    if (startFilm > 0.02 && startFilm < 0.995) {
      let run = -GLASS_DRY_SECONDS * log(startFilm);
      let headY = startV * size.y - DRIP_SPEED * (0.6 + 0.8 * g.w) * max(run - 0.4, 0.0);
      let r = 0.0018 + 0.0012 * g.w;
      let dx = (metres.x - x) / r;
      let dy = (metres.y - headY) / (1.4 * r);
      if (dx * dx + dy * dy < 1.0) {
        let d = vec2f(dx, dy);
        out.tilt = d; out.rim = smoothstep(0.78, 1.0, dot(d, d)); out.cover = 1.0;
      } else if (metres.y > headY && metres.y < startV * size.y && abs(dx) < 0.45) {
        // The trail: a flat water ribbon, a faint lens across its width.
        out.tilt = vec2f(dx * 0.35, 0.0); out.rim = 0.0; out.cover = max(out.cover, 0.5);
      }
    }
  }
  return out;
}
// R13 on the camera's front pane: the ray leaves the glass through a bead of water when there is one there.
fn wetGlassEntry(entry: Entry, point: vec3f, flat: vec3f) -> Entry {
  var e = entry;
  if (!wetGlassOn() || abs(flat.y) > 0.5) { return e; }
  let lo = F.tankMin.xyz; let hi = F.tankMax.xyz;
  var pane = 0u; var uv = vec2f(0.0); var size = vec2f(0.0); var tangent = vec3f(0.0);
  let v = (point.y - lo.y) / (hi.y - lo.y);
  if (abs(flat.x) > 0.5) {
    pane = select(0u, 1u, flat.x > 0.0); uv = vec2f((point.z - lo.z) / (hi.z - lo.z), v);
    size = vec2f(hi.z - lo.z, hi.y - lo.y); tangent = vec3f(0.0, 0.0, 1.0);
  } else {
    pane = select(2u, 3u, flat.z > 0.0); uv = vec2f((point.x - lo.x) / (hi.x - lo.x), v);
    size = vec2f(hi.x - lo.x, hi.y - lo.y); tangent = vec3f(1.0, 0.0, 0.0);
  }
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return e; }
  let beads = glassBeads(pane, uv, size);
  if (beads.cover <= 0.0) { return e; }
  // The bead's free surface, facing into the tank: a spherical cap of moderate contact angle.
  let slope = beads.tilt * 0.75;
  let inward = -flat;
  let n = normalize(inward * sqrt(max(1.0 - dot(slope, slope), 0.05)) + tangent * slope.x + vec3f(0.0, 1.0, 0.0) * slope.y);
  // Snell across the flat glass-water face (the same tangential component as the ray already in air), then out through
  // the curved water-air face.
  let inBead = refract(e.direction, -inward, 1.0 / WATER_IOR);
  let out = refract(inBead, -n, WATER_IOR);
  // What the camera sees back off the bead's inner face: the room, reflected (total internal reflection at the rim).
  let f = select(1.0, dielectricFresnel(abs(dot(inBead, n)), WATER_IOR, 1.0), dot(out, out) > 1e-6);
  let highlight = e.weight * 0.6 * f * environmentRadiance(reflect(e.direction, n));
  if (dot(out, out) > 1e-6) { e.direction = normalize(mix(e.direction, out, beads.cover)); }
  e.colour += highlight;
  e.weight *= (1.0 - 0.6 * f) * (1.0 - 0.35 * beads.rim * beads.cover);
  return e;
}
// Plage has one sand box tilted about z. Map its top along the slope and across the width of the flume.
// Read the resolved water just above the grains. This film changes the look only, never the amount of water.
const BEACH_BASE = GLASS_BASE + 4u * GLASS_U * GLASS_V;
const BEACH_U = 256u;
const BEACH_V = 8u;
fn beachOn() -> bool { return (u32(F.calmLevel.w) & 4u) != 0u; }
fn updateBeachFilm(index: u32) {
  if (index >= BEACH_U * BEACH_V || !beachOn()) { return; }
  let uv = (vec2f(f32(index % BEACH_U), f32(index / BEACH_U)) + 0.5) / vec2f(f32(BEACH_U), f32(BEACH_V));
  let half = F.obstacles[1].xyz;
  let rot = F.obstacles[2];
  let z = mix(F.tankMin.z, F.tankMax.z, uv.y);
  let samplePoint = F.obstacles[0].xyz + quatRotate(rot, vec3f((2.0 * uv.x - 1.0) * half.x, half.y + 0.7 * F.volumeMin.w, z - F.obstacles[0].z));
  let at = BEACH_BASE + index;
  let contact = all(samplePoint >= F.tankMin.xyz) && all(samplePoint <= F.tankMax.xyz) && wet(samplePoint);
  wetMap[at] = select(wetMap[at] * exp(-F.diffuse.x / 7.0), 1.0, contact);
}
fn beachFilm(q: vec3f, z: f32) -> f32 {
  let half = F.obstacles[1].xyz;
  // Let moisture penetrate a thin band on the cut viewed through the front glass.
  let edge = 1.0 - smoothstep(0.001, 0.012, half.y - q.y);
  if (edge <= 0.0) { return 0.0; }
  let uv = vec2f(0.5 + 0.5 * q.x / half.x, (z - F.tankMin.z) / (F.tankMax.z - F.tankMin.z));
  let size = vec2f(f32(BEACH_U), f32(BEACH_V));
  let xy = clamp(uv * size - 0.5, vec2f(0.0), size - 1.0);
  let x = u32(xy.x); let x1 = min(x + 1u, BEACH_U - 1u);
  let a = BEACH_BASE + u32(xy.y) * BEACH_U;
  let b = BEACH_BASE + min(u32(xy.y) + 1u, BEACH_V - 1u) * BEACH_U;
  return edge * mix(mix(wetMapRead[a+x], wetMapRead[a+x1], fract(xy.x)),
                     mix(wetMapRead[b+x], wetMapRead[b+x1], fract(xy.x)), fract(xy.y));
}
@compute @workgroup_size(64)
fn updateWetness(@builtin(global_invocation_id) id: vec3u) {
  let texels = WET_LON * WET_LAT;
  if (id.x >= ROCK_FILM_BASE) { updateRockFilm(id.x - ROCK_FILM_BASE); return; }
  if (id.x >= BEACH_BASE) { updateBeachFilm(id.x - BEACH_BASE); return; }
  if (id.x >= 8u * texels) { updateGlassFilm(id.x - 8u * texels); return; }
  let i = id.x / texels;
  let texel = id.x % texels;
  let dt = F.diffuse.x;
  if (i >= u32(F.tankMax.w) || bodies[i].velocity.w < 0.5) { wetMap[id.x] = 0.0; return; }
  if (dt <= 0.0) { return; }
  let b = bodies[i];
  let visual = bodyVisual(b);
  let q = wetSurfacePoint(visual, wetDirection(texel % WET_LON, texel / WET_LON));
  // bodyLocal inverted: body frame (radius units, from the centre of mass) to world.
  let pose = poses[i];
  let o = pose.orientation;
  let offset = vec3f(pose.inverseInertia0.w, pose.inverseInertia1.w, pose.inverseInertia2.w);
  let world = bodyCentre(b) + quatRotate(select(o, vec4f(0.0, 0.0, 0.0, 1.0), dot(o, o) < 0.5), q - offset) * bodyRadius(b);
  let n = quatRotate(select(o, vec4f(0.0, 0.0, 0.0, 1.0), dot(o, o) < 0.5), shapeNormal(visual, q));
  let touched = wet(world + n * 0.5 * F.volumeMin.w);
  wetMap[id.x] = select(wetMap[id.x] * exp(-dt / WET_DRY_SECONDS), 1.0, touched);
}
// How wet object i is at shape-frame point q (bodyLocal, radius units), bilinear over the map.
fn wetnessAt(i: u32, q: vec3f) -> f32 {
  let dir = normalize(q);
  let theta = acos(clamp(dir.y, -1.0, 1.0));
  let phi = atan2(dir.z, dir.x);
  let u = fract(phi / 6.2831853 + 1.0) * f32(WET_LON) - 0.5;
  let v = clamp(theta / 3.1415927 * f32(WET_LAT) - 0.5, 0.0, f32(WET_LAT - 1u));
  let u0 = u32(floor(u + f32(WET_LON))) % WET_LON;
  let u1 = (u0 + 1u) % WET_LON;
  let v0 = u32(floor(v));
  let v1 = min(v0 + 1u, WET_LAT - 1u);
  let fu = fract(u);
  let fv = v - floor(v);
  let base = i * WET_LON * WET_LAT;
  let a = mix(wetMapRead[base + v0 * WET_LON + u0], wetMapRead[base + v0 * WET_LON + u1], fu);
  let c = mix(wetMapRead[base + v1 * WET_LON + u0], wetMapRead[base + v1 * WET_LON + u1], fu);
  return mix(a, c, fv);
}
