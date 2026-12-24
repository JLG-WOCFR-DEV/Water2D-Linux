// ---------- G1a: the water spilled on the desk ----------
// The solver's desk grid (liquid/spill) says how much water each 3.6 mm cell holds; this draws it where the ray meets the
// wood, so that it is seen through the glass and hidden by the objects like the wood itself. Read only, no copy, no
// history: the puddle shown is the one counted at this frame.
//   F.deskWater: x, z of the grid's corner (m), cell (m), cells along x (0: no such water in the scene)
//   F.deskCells: cells along z, metres of height per unit, flight slots, unused
@group(0) @binding(68) var<storage, read> deskVolume: array<u32>;  // units per cell
@group(0) @binding(69) var<storage, read> deskBlocked: array<u32>; // 1 under the glass and the tray's rims
struct DeskWater {
  cover: f32,    // share of the pixel's footprint under water
  height: f32,   // m
  normal: vec3f, // out of the water
}
fn deskWaterOn() -> bool { return F.deskWater.w > 0.5; }
const DESK_BEAD = 0.0009; // m
const DESK_FULL_FILM = 0.0002; // m: a cell with less counts for less in the outline, which so moves on without steps
// The cells' share around a point, each spread over two cells by a round bump: the water's outline is where half of the
// open cells' share is wet. That is the side of the cells along a straight edge, and a disc of about 0.3 cell for a lone one;
// blocked cells count for nothing, so the water runs up to a wall without rounding off.
fn deskWaterAt(p: vec2f, direction: vec3f, distance: f32) -> DeskWater {
  let dry = DeskWater(0.0, 0.0, vec3f(0.0, 1.0, 0.0));
  let dims = vec2i(vec2f(F.deskWater.w, F.deskCells.x));
  let at = (p - F.deskWater.xy) / F.deskWater.z; // cells
  let first = vec2i(floor(at - 0.5)) - 1;
  if (any(first + 3 < vec2i(0)) || any(first >= dims)) { return dry; }
  // Most of the wood is dry, and known to be so from one word per cell.
  var units: array<u32, 16>;
  var any16 = 0u;
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (any(c < vec2i(0)) || any(c >= dims)) { continue; }
    units[k] = deskVolume[c.y * dims.x + c.x];
    any16 |= units[k];
  }
  if (any16 == 0u) { return dry; }
  var open = 0.0; var openSlope = vec2f(0.0);
  var water = 0.0; var waterSlope = vec2f(0.0);
  var level = 0.0; var levelSlope = vec2f(0.0);
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (any(c < vec2i(0)) || any(c >= dims)) { continue; }
    let r = at - (vec2f(c) + 0.5);
    let s = 1.0 - 0.25 * dot(r, r);
    if (s <= 0.0 || deskBlocked[c.y * dims.x + c.x] != 0u) { continue; }
    let s2 = s * s; let s5 = s2 * s2 * s;
    let bump = s5 * s;
    let slope = -3.0 * s5 * r;
    open += bump; openSlope += slope;
    let h = f32(units[k]) * F.deskCells.y;
    let wetness = min(h / DESK_FULL_FILM, 1.0);
    water += bump * wetness; waterSlope += slope * wetness;
    level += bump * wetness * h; levelSlope += slope * wetness * h;
  }
  if (water <= 0.0) { return dry; }
  let share = water / open;
  let shareSlope = (waterSlope - share * openSlope) / open; // per cell
  // The outline's edge over the pixel: its footprint on the wood is longer along the ray.
  let pixel = distance * 2.0 * F.viewport.w / F.proj[1][1] / F.deskWater.z;
  let ground = direction.xz / max(length(direction.xz), 1e-6);
  let blur = pixel * length(vec2f(dot(shareSlope, ground) / max(abs(direction.y), 0.03), dot(shareSlope, vec2f(-ground.y, ground.x))));
  let cover = clamp((share - 0.5) / max(blur, 1e-4) + 0.5, 0.0, 1.0);
  if (cover <= 0.0) { return dry; }
  // From the wood at the outline up to the cells' own level about 4 mm in: 40 degrees or so at the edge of a puddle
  // 1.2 mm deep, as water stands on varnish.
  let meanLevel = level / water;
  let meanSlope = (levelSlope - meanLevel * waterSlope) / water;
  let inside = clamp(2.0 * share - 1.0, 0.0, 1.0);
  let hollow = sqrt(1.0 - inside);
  let profile = 1.0 - hollow * (1.0 - inside);
  let rise = 1.5 * hollow * 2.0 * shareSlope * select(0.0, 1.0, inside > 0.0 && inside < 1.0);
  // Water on wood gathers rather than thins out: the rim of the thinnest drop still stands DESK_BEAD high.
  let tilt = (max(meanLevel, DESK_BEAD) * rise + meanSlope * profile) / F.deskWater.z;
  return DeskWater(cover, meanLevel * profile, normalize(vec3f(-tilt.x, 1.0, -tilt.y)));
}
// What stands on the desk between the puddle and the room it mirrors: the tray's rims, in shadeObstacle's plain colour
// (`hidden` 1 where one is met), and the aquarium's glass, which tints the room behind it
// and glows with the lamps in its water. The objects are left out.
struct DeskMirror { rim: vec3f, hidden: f32, tint: vec3f, lit: vec3f }
fn deskMirror(p: vec3f, direction: vec3f) -> DeskMirror {
  var near = 1e9;
  var facing = vec3f(0.0);
  var glass = 0.0;
  var lit = vec3f(0.0);
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    let q = F.obstacles[3u * i + 2u];
    let half = F.obstacles[3u * i + 1u].xyz;
    let o = obstacleLocal(i, p); let d = quatRotate(quatConj(q), direction);
    let t = boxHit(o, d, -half, half);
    if (t.x <= 0.0 || t.x >= t.y) { continue; }
    if (obstacleGlass(i)) { glass += t.y - t.x; lit = max(lit, 0.4 * glassLit(p + direction * t.x)); continue; }
    if (t.x >= near) { continue; }
    near = t.x;
    let at = o + d * t.x;
    facing = quatRotate(q, step(half * 0.9999, abs(at)) * sign(at));
  }
  let tint = select(vec3f(1.0), 0.8 * exp(-GLASS_ABSORB * glass), glass > 0.0);
  if (near > 1e8) { return DeskMirror(vec3f(0.0), 0.0, tint, lit); }
  return DeskMirror(vec3f(0.78, 0.66, 0.47) * diffuseLight(normalize(facing)), 1.0, tint, vec3f(0.0));
}
// Daylight in the puddle's mirror. The panorama keeps the window at the brightness of a photograph, five times the
// wall; the sky seen through a real one is 20 to 50 times brighter, which is what makes water on a table shine.
const DESK_DAYLIGHT = 5.0;
fn deskDaylight(room: vec3f) -> vec3f {
  return room * (1.0 + (DESK_DAYLIGHT - 1.0) * smoothstep(0.35, 0.65, dot(room, vec3f(0.2126, 0.7152, 0.0722))));
}
// The drops between the tray and the desk have left the solver's particles: added to the lone drops' list (11-jets), they
// go on being drawn as they were before they crossed the rim.
struct DeskFlight { centre: vec3f, units: u32, velocity: vec3f, age: f32 } // liquid/apic/spillTransfer.wgsl Flight
@group(0) @binding(70) var<storage, read> deskFlights: array<DeskFlight>;
@compute @workgroup_size(64)
fn listDeskFlights(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.deskCells.z)) { return; }
  let drop = deskFlights[id.x];
  if (drop.units == 0u) { return; }
  dropParticlesOut[atomicAdd(&jetDraw[13], 1u)] = JetParticle(vec4f(shownAt(drop.centre), 1.0), vec4f(drop.velocity, packedDrop(id.x, 0.0)));
}
