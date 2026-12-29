// ---------- G1a: the water spilled on the desk ----------
// The solver's desk grid (liquid/spill) says how much water each 3.6 mm cell holds; this draws it where the ray meets the
// wood, so that it is seen through the glass and hidden by the objects like the wood itself. Read only, no copy, no
// history: the puddle shown is the one counted at this frame.
//   F.deskWater: x, z of the grid's corner (m), cell (m), cells along x (0: no such water in the scene)
//   F.deskCells: cells along z, metres of height per unit, flight slots, unused
@group(0) @binding(68) var<storage, read> deskVolume: array<u32>;  // units per cell
@group(0) @binding(69) var<storage, read> deskBlocked: array<u32>; // bit 0: under the glass and the tray's rims; 1 to 15: how damp the wood is; 16 to 31: K5, the light of its water (spillGlow.wgsl)
struct DeskWater {
  cover: f32,    // share of the pixel's footprint under water
  height: f32,   // m
  normal: vec3f, // out of the water
  light: f32,    // K5: how lit it is, 0 to 1
  damp: f32,     // A3b: of the wood, where the water stood, 0 to 1
}
fn deskWaterOn() -> bool { return F.deskWater.w > 0.5; }
const DESK_BEAD = 0.0009; // m
const DESK_FULL_FILM = 0.0002; // m: a cell with less counts for less in the outline, which so moves on without steps
// The cells' share around a point, each spread over two cells by a round bump: the water's outline is where half of the
// open cells' share is wet. That is the side of the cells along a straight edge, and a disc of about 0.3 cell for a lone one;
// blocked cells count for nothing, so the water runs up to a wall without rounding off.
fn deskWaterAt(p: vec2f, direction: vec3f, distance: f32) -> DeskWater {
  var dry = DeskWater(0.0, 0.0, vec3f(0.0, 1.0, 0.0), 0.0, 0.0);
  let dims = vec2i(vec2f(F.deskWater.w, F.deskCells.x));
  let at = (p - F.deskWater.xy) / F.deskWater.z; // cells
  let first = vec2i(floor(at - 0.5)) - 1;
  if (any(first + 3 < vec2i(0)) || any(first >= dims)) { return dry; }
  // Most of the wood is dry, and known to be so from two words per cell.
  var units: array<u32, 16>;
  var marks: array<u32, 16>;
  var any16 = 0u;
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (any(c < vec2i(0)) || any(c >= dims)) { continue; }
    units[k] = deskVolume[c.y * dims.x + c.x];
    marks[k] = deskBlocked[c.y * dims.x + c.x];
    any16 |= units[k] | (marks[k] & 0xfffeu);
  }
  if (any16 == 0u) { return dry; }
  var open = 0.0; var openSlope = vec2f(0.0);
  var water = 0.0; var waterSlope = vec2f(0.0);
  var level = 0.0; var levelSlope = vec2f(0.0); var light = 0.0;
  var stained = 0.0; var damp = 0.0;
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (any(c < vec2i(0)) || any(c >= dims)) { continue; }
    let r = at - (vec2f(c) + 0.5);
    let s = 1.0 - 0.25 * dot(r, r);
    if (s <= 0.0 || (marks[k] & 1u) != 0u) { continue; }
    let s2 = s * s; let s5 = s2 * s2 * s;
    let bump = s5 * s;
    let slope = -3.0 * s5 * r;
    open += bump; openSlope += slope;
    let h = f32(units[k]) * F.deskCells.y;
    let wetness = min(h / DESK_FULL_FILM, 1.0);
    water += bump * wetness; waterSlope += slope * wetness;
    light += bump * wetness * f32(marks[k] >> 16u) / 65535.0;
    let soaked = (marks[k] >> 1u) & 32767u;
    if (soaked != 0u) { stained += bump; damp += bump * f32(soaked) / 32767.0; }
    level += bump * wetness * h; levelSlope += slope * wetness * h;
  }
  // The stain keeps the outline the water had, a little softer, and pales as a whole while it dries.
  if (stained > 0.0) { dry.damp = smoothstep(0.35, 0.65, stained / open) * damp / stained; }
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
  return DeskWater(cover, meanLevel * profile, normalize(vec3f(-tilt.x, 1.0, -tilt.y)), light / water, dry.damp);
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
  if (vessel()) { // K5: the round glass, crossed twice, and what it holds of the water's light
    let t = vesselHit(p, direction, bowlRadius() + F.tankMin.w, F.tankMin.y - baseThickness(), F.tankMax.y);
    if (t.x > 0.0 && t.x < t.y) {
      let at = p + direction * t.x;
      glass += 2.0 * F.tankMin.w; lit = max(lit, glassGlow(vec3f(at.x, clamp(at.y, F.tankMin.y, F.tankMax.y), at.z), 1.0));
    }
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
// K5: water poured out in a sheet leaves the vessel crowded, and is drawn as one until it has fallen apart: by the smoothed
// surface of the jets (11-jets), in complement of the drops.
const SHEET_CROWD = vec2f(0.15, 0.4);     // share of still water's particles: drops below, a sheet above
const SHEET_SECONDS = vec2f(0.25, 0.45);  // after the rim: a sheet until the first, drops from the second
@group(0) @binding(70) var<storage, read> deskFlights: array<DeskFlight>;
// A5: water on the four outer vertical glass faces (liquid/apic/spillGlass.wgsl).
@group(0) @binding(77) var<storage, read> glassVolume: array<u32>;
@group(0) @binding(78) var<storage, read> glassShown: array<u32>; // bits 0..14: damp wet trail; 16..31: glow light
struct GlassWater {
  cover: f32,
  height: f32,
  normal: vec3f,
  light: f32,
  damp: f32,
}
const GLASS_BEAD = 0.0008;      // m: dome height of a thin drop on vertical glass
const GLASS_FULL_FILM = 0.0002; // m: full outline coverage
fn glassWaterOn() -> bool { return F.deskCells.w > 0.5; }
// Which outer vertical glass face (0:-x, 1:+x, 2:-z, 3:+z) drawn point `p` with outward normal `flat` lies on, or -1.
fn glassFaceAt(p: vec3f, flat: vec3f) -> i32 {
  if (!glassWaterOn() || abs(flat.y) > 0.5) { return -1; }
  let sp = solverAt(p);
  let tol = 0.006;
  if (flat.x < -0.5 && abs(sp.x - F.glassBounds.x) < tol) { return 0; }
  if (flat.x > 0.5 && abs(sp.x - F.glassBounds.z) < tol) { return 1; }
  if (flat.z < -0.5 && abs(sp.z - F.glassBounds.y) < tol) { return 2; }
  if (flat.z > 0.5 && abs(sp.z - F.glassBounds.w) < tol) { return 3; }
  return -1;
}
fn glassWaterAt(face: u32, p: vec3f, flat: vec3f, direction: vec3f, distance: f32) -> GlassWater {
  var dry = GlassWater(0.0, 0.0, flat, 0.0, 0.0);
  let nuZ = i32(F.glassGrid.z);
  let nuX = i32(F.glassGrid.w);
  let nuTotal = 2 * nuZ + 2 * nuX;
  let nv = i32(F.deskCells.w);
  let cellM = F.glassGrid.y;
  let uWidth = select(nuX, nuZ, face < 2u);
  let uStart = select(select(2 * nuZ + nuX, 2 * nuZ, face == 2u), select(nuZ, 0, face == 0u), face < 2u);
  let sp = solverAt(p);
  let uCoord = select(sp.x - F.glassBounds.x, sp.z - F.glassBounds.y, face < 2u);
  let vCoord = sp.y - F.glassGrid.x;
  let at = vec2f(uCoord, vCoord) / cellM;
  let first = vec2i(floor(at - 0.5)) - 1;
  if (first.x + 3 < 0 || first.y + 3 < 0 || first.x >= uWidth || first.y >= nv) { return dry; }
  var units: array<u32, 16>;
  var marks: array<u32, 16>;
  var any16 = 0u;
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (c.x < 0 || c.y < 0 || c.x >= uWidth || c.y >= nv) { continue; }
    let idx = c.y * nuTotal + uStart + c.x;
    units[k] = glassVolume[idx];
    marks[k] = glassShown[idx];
    any16 |= units[k] | marks[k];
  }
  if (any16 == 0u) { return dry; }
  var open = 0.0; var openSlope = vec2f(0.0);
  var water = 0.0; var waterSlope = vec2f(0.0);
  var level = 0.0; var levelSlope = vec2f(0.0);
  var light = 0.0; var stained = 0.0; var damp = 0.0;
  for (var k = 0; k < 16; k++) {
    let c = first + vec2i(k & 3, k >> 2u);
    if (c.x < 0 || c.y < 0 || c.x >= uWidth || c.y >= nv) { continue; }
    let r = at - (vec2f(c) + 0.5);
    let s = 1.0 - 0.25 * dot(r, r);
    if (s <= 0.0) { continue; }
    let s2 = s * s; let s5 = s2 * s2 * s;
    let bump = s5 * s;
    let slope = -3.0 * s5 * r;
    open += bump; openSlope += slope;
    let h = f32(units[k]) * F.deskCells.y;
    let wetness = min(h / GLASS_FULL_FILM, 1.0);
    water += bump * wetness; waterSlope += slope * wetness;
    light += bump * wetness * f32(marks[k] >> 16u) / 65535.0;
    let soaked = marks[k] & 32767u;
    if (soaked != 0u) { stained += bump; damp += bump * f32(soaked) / 32767.0; }
    level += bump * wetness * h; levelSlope += slope * wetness * h;
  }
  if (open <= 0.0) { return dry; }
  if (stained > 0.0) { dry.damp = smoothstep(0.30, 0.65, stained / open) * damp / stained; }
  if (water <= 0.0) { return dry; }
  let share = water / open;
  let shareSlope = (waterSlope - share * openSlope) / open;
  let pixel = distance * 2.0 * F.viewport.w / F.proj[1][1] / cellM;
  let grazing = max(abs(dot(direction, flat)), 0.05);
  let blur = pixel * length(shareSlope) / grazing;
  let cover = clamp((share - 0.48) / max(blur, 1e-4) + 0.5, 0.0, 1.0);
  if (cover <= 0.0) { return dry; }
  let meanLevel = level / water;
  let meanSlope = (levelSlope - meanLevel * waterSlope) / water;
  let inside = clamp(2.0 * share - 0.96, 0.0, 1.0);
  let hollow = sqrt(1.0 - inside);
  let profile = 1.0 - hollow * (1.0 - inside);
  let rise = 1.5 * hollow * 2.0 * shareSlope * select(0.0, 1.0, inside > 0.0 && inside < 1.0);
  let tilt = (max(meanLevel, GLASS_BEAD) * rise + meanSlope * profile) / cellM;
  let uDir = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), face < 2u);
  let nDrop = normalize(flat - uDir * tilt.x - vec3f(0.0, 1.0, 0.0) * tilt.y);
  return GlassWater(cover, meanLevel * profile, nDrop, light / water, dry.damp);
}
@compute @workgroup_size(64)
fn listDeskFlights(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.deskCells.z)) { return; }
  let drop = deskFlights[id.x];
  if (drop.units == 0u) { return; }
  let crowd = f32((drop.units >> 16u) & 255u) / 255.0; let centre = shownAt(drop.centre - drop.velocity * F.tapFlags.y);
  let sheet = smoothstep(SHEET_CROWD.x, SHEET_CROWD.y, crowd) * (1.0 - smoothstep(SHEET_SECONDS.x, SHEET_SECONDS.y, drop.age));
  if (sheet < 1.0) { dropParticlesOut[atomicAdd(&jetDraw[13], 1u)] = JetParticle(vec4f(centre, 1.0 - sheet), vec4f(drop.velocity, packedDrop(id.x, 0.0))); }
  if (sheet <= 0.0) { return; }
  let slot = atomicAdd(&jetDraw[1], 1u);
  if (slot == 0u) { atomicStore(&jetDraw[9], 1u); }
  jetParticlesOut[slot] = JetParticle(vec4f(centre, sheet), vec4f(drop.velocity, -1.0));
}
