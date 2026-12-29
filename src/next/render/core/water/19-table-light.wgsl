// ---------- the sun through the tank, onto the table ----------
// One ray of the sun for each point of a lattice on the table round the tank, followed through the glass and the water as
// the eye's rays are: it lands somewhere else, a little weaker, or never (the tiled floor stops it, and so does the pane,
// from within, for light come down through a flat surface). The quads of the lattice are then drawn where their corners
// landed, each with the light it had over the area it covers now (as the floor's caustics, 06-shading). So the shadow of
// the water and the light it gathers beyond the glass are one and the same reckoning. The map shares the texture of the
// floor's caustics: the final picture is at its sixteen textures. r = the sun's light relative to bare table,
// g = the same times the metres of water crossed, for its colour.
struct Landing { at: vec2f, light: f32, water: f32, path: u32 } // path: what the ray went through; 0: nothing
@group(0) @binding(86) var<storage, read_write> landings: array<Landing>;
@group(0) @binding(87) var<storage, read> landed: array<Landing>;
const SUN_RAYS = 352u; // a side
const TABLE_TEXELS = 384.0; // a side of the table's part of the map
const GLASS_RIM_LIGHT = 0.35; // left of the sun behind the glass seen on its edge (visual choice)
const PATH_LOST = 0xffffffffu;
fn tableSunOn() -> bool { return F.tableSun.z > 0.0; }

fn sunRay(aim: vec2f) -> Landing {
  let foot = F.tankMin.y - baseThickness();
  let down = -lightDirection();
  let begin = vec3f(aim.x, foot, aim.y) - down * 8.0;
  let wide = bowlRadius() + F.tankMin.w;
  var span = vec2f(0.0);
  if (bowl()) { span = sphereHit(begin, down, bowlCentre(), wide); }
  else if (vessel()) { span = vesselHit(begin, down, wide, foot, F.tankMax.y); }
  else { span = boxHit(begin, down, outerLo(), outerHi()); }
  if (span.x >= span.y) { return Landing(aim, 1.0, 0.0, 0u); }
  let lost = Landing(aim, 0.0, 0.0, PATH_LOST);
  let rim = Landing(aim, GLASS_RIM_LIGHT, 0.0, 1u);
  let point = begin + down * span.x;
  var face = vec3f(0.0);
  if (bowl()) { face = normalize(point - bowlCentre()); }
  else if (vessel()) { face = vesselFace(point, foot, wide); }
  else { face = faceNormal(point, outerLo(), outerHi()); }
  var origin = point + down * 1e-4; var direction = down; var inWater = false; var light = 1.0; var path = 2u;
  if (face.y > 0.5 && !bowl()) {
    let inside = select(all(point.xz > F.tankMin.xz) && all(point.xz < F.tankMax.xz), insideVessel(point), vessel());
    if (!inside) { return rim; }
    inWater = wet(origin);
  } else {
    if (!bowl() && point.y < F.tankMin.y) { return rim; }
    let dry = throughShell(point, down, face, 1.0, 1.0);
    inWater = wetAtGlass(dry.origin + dry.direction * 0.25 * F.volumeMin.w);
    let pane = throughShell(point, down, face, 1.0, n1Of(inWater));
    if (pane.reflectance >= 1.0) { return lost; }
    origin = pane.origin; direction = pane.direction; light = 1.0 - pane.reflectance;
    let within = tankSpan(origin, direction);
    if (within.x > 1e-3 || within.y <= 0.0) { return rim; } // by the corner, along the glass
    path = 3u + select(u32(face.x > 0.5) + 2u * u32(face.z > 0.5) + 4u * u32(abs(face.x) > 0.5), 0u, bowl() || vessel());
  }
  let nudge = 0.6 * F.volumeMin.w;
  var water = 0.0;
  for (var event = 0; event < 7; event++) {
    var box = tankSpan(origin, direction);
    if (bowl()) { box = sphereHit(origin, direction, bowlCentre(), bowlRadius()); }
    let limit = max(box.y, 0.0);
    if (solidHit(origin, direction) < limit) { return lost; }
    let t = marchSurface(origin, direction, limit, inWater);
    let crossed = select(limit, t, t >= 0.0);
    if (inWater) { water += crossed; }
    let p = origin + direction * crossed;
    if (t >= 0.0) {
      // The surface as the floor's caustics have it: level within a cell and a half of the glass.
      var wall = min(min(p.x - F.tankMin.x, F.tankMax.x - p.x), min(p.z - F.tankMin.z, F.tankMax.z - p.z));
      if (vessel()) { wall = bowlRadius() - distance(p.xz, bowlCentre().xz); }
      if (bowl()) { wall = bowlRadius() - distance(p, bowlCentre()); }
      var n = normalize(mix(vec3f(0.0, 1.0, 0.0), waterNormal(p), smoothstep(0.5 * F.volumeMin.w, 1.5 * F.volumeMin.w, wall)));
      if (R.grid.w > 0.5) { n = levelNormal(p, n); let slope = rippleSlope(p, n); n = normalize(n + vec3f(-slope.x, 0.0, -slope.y)); }
      let facing = select(n, -n, dot(n, direction) > 0.0);
      let n1 = n1Of(inWater); let n2 = n1Of(!inWater);
      let through = refract(direction, facing, n1 / n2);
      if (dot(through, through) < 1e-8) { direction = reflect(direction, facing); path = path * 5u + 1u; }
      else {
        light *= 1.0 - interfaceFresnel(dot(-direction, facing), n1, n2);
        direction = normalize(through); inWater = !inWater; path = path * 5u + 2u;
      }
      origin = p + direction * nudge;
      continue;
    }
    if (!bowl() && (p.y <= F.tankMin.y + 1e-4 || p.y >= F.tankMax.y - 1e-4)) { return lost; } // the floor, or out by the top
    var inward = -tankFace(p);
    if (bowl()) { inward = normalize(bowlCentre() - p); }
    let pane = throughShell(p, direction, inward, n1Of(inWater), 1.0);
    if (pane.reflectance >= 1.0) { direction = pane.reflection; origin = p + direction * 1e-4; path = path * 5u + 3u; continue; }
    if (pane.direction.y > -0.02) { return lost; } // over the table, into the room
    let fall = (pane.origin.y - foot) / -pane.direction.y;
    path = path * 5u + 4u;
    if (!bowl() && !vessel()) { path = path * 5u + u32(inward.x > 0.5) + 2u * u32(inward.z > 0.5) + 2u * u32(abs(inward.x) > 0.5); }
    return Landing(pane.origin.xz + pane.direction.xz * max(fall, 0.0), light * (1.0 - pane.reflectance), water, path);
  }
  return lost;
}
@compute @workgroup_size(8, 8)
fn castTableSun(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(SUN_RAYS))) { return; }
  // The lattice covers the shadow closely; its outer ring stands at the edge of the lit part, across bare table.
  var aim = F.sunRays.xy + vec2f(id.xy) * F.sunRays.zw;
  aim = select(aim, F.tableSun.xy, id.xy == vec2u(0u));
  aim = select(aim, F.tableSun.xy + F.tableSun.zw, id.xy == vec2u(SUN_RAYS - 1u));
  landings[id.y * SUN_RAYS + id.x] = sunRay(aim);
}

struct TableLight {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) gathered: f32,
  @location(1) light: f32,
  @location(2) water: f32,
}
/** Two rays next to each other that are one beam: they went the same way, or came out side by side all the same. */
fn oneBeam(a: Landing, b: Landing) -> bool {
  if (a.path == PATH_LOST || b.path == PATH_LOST) { return false; }
  return a.path == b.path || distance(a.at, b.at) < 1.7 * max(F.sunRays.z, F.sunRays.w);
}
/** The edge of a beam falls to nothing over two cells of the lattice, or its cells would show as steps. */
fn withinBeam(ray: Landing, at: vec2u) -> f32 {
  if (any(at < vec2u(2u)) || any(at > vec2u(SUN_RAYS - 3u))) { return 1.0; }
  let i = at.y * SUN_RAYS + at.x;
  for (var ring = 1u; ring < 3u; ring++) {
    let across = oneBeam(ray, landed[i - ring]) && oneBeam(ray, landed[i + ring]);
    if (!across || !oneBeam(ray, landed[i - ring * SUN_RAYS]) || !oneBeam(ray, landed[i + ring * SUN_RAYS])) { return 0.5 * f32(ring - 1u); }
  }
  return 1.0;
}
@vertex
fn tableSunVs(@builtin(vertex_index) index: u32) -> TableLight {
  let quad = index / 6u;
  let cell = vec2u(quad % (SUN_RAYS - 1u), quad / (SUN_RAYS - 1u));
  var corners = array<vec2u, 3>(cell, cell + vec2u(1u, 0u), cell + vec2u(0u, 1u));
  if (index % 6u >= 3u) { corners = array<vec2u, 3>(cell + vec2u(1u, 0u), cell + 1u, cell + vec2u(0u, 1u)); }
  var rays = array<Landing, 3>();
  for (var k = 0; k < 3; k++) { rays[k] = landed[corners[k].y * SUN_RAYS + corners[k].x]; }
  let one = oneBeam(rays[0], rays[1]) && oneBeam(rays[1], rays[2]) && oneBeam(rays[2], rays[0]);
  if (!one) { return TableLight(vec4f(2.0, 2.0, 0.0, 1.0), 0.0, 0.0, 0.0); }
  let own = rays[index % 3u];
  let texel = F.tableSun.zw / TABLE_TEXELS;
  let ab = (rays[1].at - rays[0].at) / texel; let ac = (rays[2].at - rays[0].at) / texel;
  let covers = 0.5 * abs(ab.x * ac.y - ab.y * ac.x); // texels
  // A beam gathered into almost nothing is drawn a quarter of a texel wide, with the light it has.
  let had = 0.5 * F.sunRays.z * F.sunRays.w / (texel.x * texel.y);
  let least = 0.25 * min(had, 1.0);
  let grown = select(1.0, sqrt(least / max(covers, 0.02 * least)), covers < least && max(dot(ab, ab), dot(ac, ac)) < 9.0);
  let bare = rays[0].path + rays[1].path + rays[2].path == 0u;
  let gathered = select(min(had / max(covers * grown * grown, 0.02 * least), 40.0), 1.0, bare);
  let middle = (rays[0].at + rays[1].at + rays[2].at) / 3.0;
  let uv = (middle + (own.at - middle) * grown - F.tableSun.xy) / F.tableSun.zw;
  let light = own.light * withinBeam(own, corners[index % 3u]);
  return TableLight(vec4f(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y, 0.0, 1.0), gathered, light, own.water);
}
@fragment
fn tableSunFs(in: TableLight) -> @location(0) vec4f {
  let light = in.gathered * in.light;
  return vec4f(light, light * in.water, 0.0, 0.0);
}

fn tableSunTap(uv: vec2f) -> vec2f {
  let size = vec2f(textureDimensions(causticMap)); let o = 1.0 / size; // the sun is half a degree wide: no edge of its light is sharp here
  let at = clamp(uv, vec2f(1.6 / TABLE_TEXELS), vec2f(1.0 - 1.6 / TABLE_TEXELS)) * F.sunMap.zw + vec2f(0.0, F.sunMap.y);
  return 0.25 * (textureSampleLevel(causticMap, clampSampler, at + o, 0.0) + textureSampleLevel(causticMap, clampSampler, at - o, 0.0)
    + textureSampleLevel(causticMap, clampSampler, at + vec2f(o.x, -o.y), 0.0) + textureSampleLevel(causticMap, clampSampler, at + vec2f(-o.x, o.y), 0.0)).rg;
}
// The sun's light on a point of the table (tank frame) relative to bare table, coloured by the water it came through and,
// where that gathers it, by dispersion (as on the tank's floor, causticRGB).
fn tableSun(p: vec3f) -> vec3f {
  if (!tableSunOn()) { return vec3f(1.0); }
  let uv = (p.xz - F.tableSun.xy) / F.tableSun.zw;
  if (any(uv <= vec2f(0.0)) || any(uv >= vec2f(1.0))) { return vec3f(1.0); }
  let green = tableSunTap(uv);
  if (green.y <= 1e-4) { return vec3f(green.x); }
  let away = lightDirection().xz;
  let shift = away / max(length(away), 1e-4) * (0.95 / TABLE_TEXELS);
  let red = tableSunTap(uv + shift).x; let blue = tableSunTap(uv - shift).x;
  return vec3f(red, green.x, blue) * exp(-F.absorb.rgb * green.y / max(green.x, 1e-4));
}
