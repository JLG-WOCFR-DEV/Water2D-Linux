// ---------- The light inside the water: on with a lamp, LEDs, milk or the glow ----------
// One volume over the tank, refreshed every frame, that the view, the
// floor and the objects all read. Two parts in one 3D texture (lightAtlas), so that the composite binds a single one:
//  - fine cells: the light of the sun that crosses them (rgb, irradiance), and of the lamp (a, its target's irradiance as
//    1), from photons refracted by the drawn surface (castLight): shafts, caustics in depth, shadows of the objects and
//    of the ink; the lamp's light on the floor is kept apart, four texels a cell, in the slices behind;
//  - cells twice as wide: the light born or sent back inside the tank (glowing water, scattering, the lit floor), as its
//    fluence and its net flux, gathered by cones (gatherLight). It reads the volume of the frame before, so that light
//    bounces once more every frame.
//  - fine cells again, behind: the light that reaches each cell straight from the LEDs and the neons (castEmitters).
// Nothing here is read by the solver.
@group(0) @binding(71) var lightAtlas: texture_3d<f32>;
@group(0) @binding(72) var lightOut: texture_storage_3d<rgba16float, write>;
@group(0) @binding(73) var<storage, read_write> lightAcc: array<atomic<u32>>; // per fine cell: r, g, b, lamp; then the lamp's floor map (fixed point)
@group(0) @binding(74) var lightEmit: texture_3d<f32>; // light born per metre (radiance), and what is opaque; mip chain
@group(0) @binding(75) var lightEmitOut: texture_storage_3d<rgba16float, write>;
@group(0) @binding(76) var lightEmitFrom: texture_3d<f32>;

const LIGHT_SCALE = 65536.0;
const LOOK_DAYLIGHT = 0.5;
const COS_CRITICAL = 0.6613; // sqrt(1 - 1 / 1.333^2): flatter on a pane or on the surface, light stays in the water
fn lightOn() -> bool { return USES_LIGHTS && F.lightGrid.w > 0.5; }
fn lightDims() -> vec3f { return F.lightGrid.xyz; }
fn lightCell() -> vec3f { return (F.tankMax.xyz - F.tankMin.xyz) / F.lightGrid.xyz; }
fn atlasDims() -> vec3f { return vec3f(textureDimensions(lightAtlas)); }

// The sun's light through a point of the tank, per colour (the irradiance on a disc facing the ray).
fn beams(p: vec3f) -> vec4f {
  let at = clamp((p - F.tankMin.xyz) / lightCell(), vec3f(0.5), lightDims() - 0.5);
  return textureSampleLevel(lightAtlas, clampSampler, at / atlasDims(), 0.0);
}
fn sunFluence(p: vec3f) -> vec3f { return beams(p).rgb; }
// ---------- the lamp ----------
fn spotOn() -> bool { return USES_LIGHTS && F.spotColour.w > 0.0; }
// Its irradiance on a disc facing it, in air, its target's as 1.
fn spotReach(p: vec3f) -> f32 {
  let away = p - F.spotPlace.xyz; let d2 = max(dot(away, away), 1e-4);
  return smoothstep(F.spotPlace.w, F.spotAxis.w, dot(away * inverseSqrt(d2), F.spotAxis.xyz)) * F.spotColour.w / d2;
}
// The way its light goes at a point of the water, as through a level surface over it.
fn spotDirection(p: vec3f) -> vec3f {
  let straight = normalize(p - F.spotPlace.xyz);
  return select(straight, refract(straight, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR), straight.y < -1e-3);
}
// The lamp itself: an enamelled shade, a cone open downwards round its bulb, hung on a cord. Distance along a ray, 1e9 on
// a miss, as for the other objects drawn.
const LAMP_LIP = 0.012;     // the shade's rim below the bulb (m)
const LAMP_HEIGHT = 0.065;
const LAMP_WIDE = 0.045;    // radii of the rim and of the top
const LAMP_NARROW = 0.013;
const LAMP_BULB = 0.016;
const LAMP_SLOPE = (LAMP_NARROW - LAMP_WIDE) / LAMP_HEIGHT;
fn lampDrawn() -> bool { return lightOn() && spotOn(); }
fn lampTop() -> vec3f { return F.spotPlace.xyz - F.spotAxis.xyz * (LAMP_HEIGHT - LAMP_LIP); }
fn lampShadeHit(origin: vec3f, direction: vec3f) -> f32 {
  let up = -F.spotAxis.xyz; let reached = origin - (F.spotPlace.xyz - up * LAMP_LIP);
  let climb = dot(direction, up); let height = dot(reached, up);
  let across = direction - climb * up; let off = reached - height * up;
  let radius = LAMP_WIDE + LAMP_SLOPE * height; let widen = LAMP_SLOPE * climb;
  let a = dot(across, across) - widen * widen; let b = dot(across, off) - widen * radius; let c = dot(off, off) - radius * radius;
  let disc = b * b - a * c;
  if (disc < 0.0 || abs(a) < 1e-9) { return 1e9; }
  let first = (-b - sqrt(disc)) / a; let second = (-b + sqrt(disc)) / a;
  for (var k = 0u; k < 2u; k++) {
    let t = select(max(first, second), min(first, second), k == 0u);
    let h = height + t * climb;
    if (t > 1e-4 && h >= 0.0 && h <= LAMP_HEIGHT) { return t; }
  }
  return 1e9;
}
fn lampBulbHit(origin: vec3f, direction: vec3f) -> f32 {
  let span = sphereHit(origin, direction, F.spotPlace.xyz, LAMP_BULB);
  return select(1e9, span.x, span.x > 1e-4 && span.x < span.y);
}
fn lampHit(origin: vec3f, direction: vec3f) -> f32 {
  let pointer = laserHit(origin, direction);
  if (!lampDrawn()) { return pointer; }
  let top = lampTop(); let up = vec3f(0.0, 1.0, 0.0);
  let cap = cylinderHit(origin, direction, top, -F.spotAxis.xyz, 0.014, LAMP_NARROW);
  let cord = cylinderHit(origin, direction, top, up, 4.0, 0.0016);
  return min(pointer, min(min(cap, cord), min(lampShadeHit(origin, direction), lampBulbHit(origin, direction))));
}
fn shadeLamp(origin: vec3f, direction: vec3f, t: f32) -> vec3f {
  if (!USES_LIGHTS) { return vec3f(0.0); }
  let p = origin + direction * t;
  if (laserHit(origin, direction) <= t) { return shadeLaser(p, direction); }
  if (lampBulbHit(origin, direction) <= t) { return F.spotColour.rgb * 9.0; } // far under its true radiance: bloom does the rest
  let up = -F.spotAxis.xyz; let reached = p - (F.spotPlace.xyz - up * LAMP_LIP);
  let height = dot(reached, up); let off = reached - height * up;
  let radial = off / max(length(off), 1e-6);
  if (lampShadeHit(origin, direction) <= t) {
    let n = normalize(radial - LAMP_SLOPE * up);
    // Inside: white enamel lit by the bulb.
    if (dot(n, direction) > 0.0) { return F.spotColour.rgb * mix(1.6, 0.7, clamp(height / LAMP_HEIGHT, 0.0, 1.0)); }
    return shadeSurfacePbr(n, -direction, vec3f(0.07, 0.19, 0.17), 0.0, 0.3);
  }
  return shadeSurfacePbr(radial, -direction, vec3f(0.05), 0.0, 0.5);
}
// ---------- LEDs and neons in the water ----------
// Each sends its light the same way all round, weakened by the square of the distance and by the water. Until the volume is
// on, waterLightsDiffuse and waterLightVolumeGlow stand in for them (06-shading).
const LED_INTENSITY = 0.028;  // radiance x m2 at intensity 1, set by eye beside the earlier light at 12 cm
const NEON_INTENSITY = 0.044;
fn emittersOn() -> bool { return lightOn() && waterLightCount() > 0u; }
fn cellsLit() -> bool { return emittersOn() || laserOn(); } // whether castEmitters writes its cells
struct Emitter { light: vec3f, towards: vec3f, distance: f32 } // irradiance on a disc facing it, in clear air
fn emitterLight(i: u32, centre: vec3f, axis: vec3f, p: vec3f) -> Emitter {
  let kind = F.waterLights[3u * i].w; let size = F.waterLights[3u * i + 1u].w; let colour = F.waterLights[3u * i + 2u];
  let delta = centre - p;
  if (kind < 1.5) {
    let d2 = max(dot(delta, delta), size * size);
    return Emitter(colour.rgb * (colour.w * LED_INTENSITY / d2), normalize(delta), sqrt(d2));
  }
  // A line of points, added up along its length.
  let half = max(size, 0.02); let along = -dot(delta, axis); let radius = neonRadius(kind);
  let h = sqrt(max(dot(delta, delta) - along * along, radius * radius));
  let sum = (atan((half - along) / h) + atan((half + along) / h)) / h;
  let near = delta + axis * clamp(along, -half, half);
  return Emitter(colour.rgb * (colour.w * NEON_INTENSITY / (2.0 * half) * sum), normalize(near), max(length(near), radius));
}
fn emitterAxis(i: u32) -> vec3f { return normalize(F.waterLights[3u * i + 1u].xyz + vec3f(1e-6, 0.0, 0.0)); }
fn emitterLit(i: u32) -> bool { return F.waterLights[3u * i + 2u].w > 0.001 && F.waterLights[3u * i].w < 2.5; }
// Clear of the lamp's own body, which would hide it.
fn emitterSeen(p: vec3f, to: Emitter) -> f32 {
  if (solidHit(p, to.towards) < to.distance) { return 0.0; }
  return bodyShadowWithin(p, to.towards, 0xffffffffu, to.distance);
}
// Irradiance over pi on a surface in the water, straight from them.
fn emittersOnSurface(p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0u; i < waterLightCount(); i++) {
    if (!emitterLit(i)) { continue; }
    let to = emitterLight(i, F.waterLights[3u * i].xyz, emitterAxis(i), p);
    let facing = dot(n, to.towards);
    if (facing <= 0.0) { continue; }
    sum += to.light * exp(-F.absorb.rgb * to.distance) * (facing * emitterSeen(p + n * 2e-3, to));
  }
  return sum / PI;
}
fn emitterSlices() -> f32 { let d = lightDims(); return 1.5 * d.z + ceil(16.0 * d.z / d.y); }
fn emittersAt(p: vec3f) -> vec3f {
  let at = clamp((p - F.tankMin.xyz) / lightCell(), vec3f(0.5), lightDims() - 0.5) + vec3f(0.0, 0.0, emitterSlices());
  return textureSampleLevel(lightAtlas, clampSampler, at / atlasDims(), 0.0).rgb;
}
@compute @workgroup_size(4, 4, 4)
fn castEmitters(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= vec3u(lightDims()))) { return; }
  let p = F.tankMin.xyz + (vec3f(id) + 0.5) * lightCell();
  var sum = vec3f(0.0);
  for (var i = 0u; i < waterLightCount(); i++) {
    if (!emitterLit(i)) { continue; }
    let to = emitterLight(i, F.waterLights[3u * i].xyz, emitterAxis(i), p);
    var loss = F.absorb.rgb * to.distance;
    if (F.dyeDims.w > 0.5) {
      for (var k = 0u; k < 6u; k++) {
        let c = dyeAt(p + to.towards * (to.distance * (f32(k) + 0.5) / 6.0));
        loss += (INK_CYAN * c.r + INK_MAGENTA * c.g + INK_YELLOW * c.b) * (to.distance / 6.0);
      }
    }
    sum += to.light * exp(-loss) * emitterSeen(p, to);
  }
  if (laserOn() && wet(p)) { sum += laserHalo(p); }
  textureStore(lightOut, id + vec3u(0u, 0u, u32(emitterSlices())), vec4f(sum, 0.0));
}
// What the panes and the underside of the surface mirror of them past the critical angle, as lamps set behind each, over
// a level surface: fluence, and `flux` towards where it comes from.
fn emitterImages(p: vec3f, flux: ptr<function, vec3f>) -> vec3f {
  var sum = vec3f(0.0);
  let sides = select(5u, 1u, vessel()); // a round wall mirrors no lamp as a flat one does: its light is gathered only
  for (var i = 0u; i < waterLightCount(); i++) {
    if (!emitterLit(i)) { continue; }
    let centre = F.waterLights[3u * i].xyz; let axis = emitterAxis(i);
    let level = columnHeight(centre.x, centre.z);
    for (var side = 0u; side < sides; side++) {
      var normal = vec3f(0.0, 1.0, 0.0); var plane = level;
      if (side == 1u) { normal = vec3f(1.0, 0.0, 0.0); plane = F.tankMin.x; }
      if (side == 2u) { normal = vec3f(1.0, 0.0, 0.0); plane = F.tankMax.x; }
      if (side == 3u) { normal = vec3f(0.0, 0.0, 1.0); plane = F.tankMin.z; }
      if (side == 4u) { normal = vec3f(0.0, 0.0, 1.0); plane = F.tankMax.z; }
      let mirroredCentre = centre + normal * (2.0 * (plane - dot(centre, normal)));
      let to = emitterLight(i, mirroredCentre, axis - normal * (2.0 * dot(axis, normal)), p);
      let total = 1.0 - smoothstep(COS_CRITICAL - 0.06, COS_CRITICAL, abs(dot(to.towards, normal)));
      if (total <= 0.0 || (side == 0u && p.y > level)) { continue; }
      let light = to.light * exp(-F.absorb.rgb * to.distance) * total;
      sum += light; *flux += to.towards * max(light.r, max(light.g, light.b));
    }
  }
  return sum;
}
fn floorMapSize() -> vec2u { return 4u * vec2u(F.lightGrid.xz); }
fn floorMapTexel(at: vec2i) -> vec3u {
  let size = floorMapSize(); let d = vec3u(lightDims());
  let c = vec2u(clamp(at, vec2i(0), vec2i(size) - 1));
  let i = c.y * size.x + c.x;
  return vec3u(i % d.x, (i / d.x) % d.y, d.z + d.z / 2u + i / (d.x * d.y));
}
// Irradiance over pi of the lamp on the floor, through the water: its caustics.
fn spotFloor(p: vec3f) -> vec3f {
  let at = (p.xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz) * vec2f(floorMapSize()) - 0.5;
  let base = floor(at); let f = at - base; let c = vec2i(base);
  let near = mix(textureLoad(lightAtlas, floorMapTexel(c), 0).r, textureLoad(lightAtlas, floorMapTexel(c + vec2i(1, 0)), 0).r, f.x);
  let far = mix(textureLoad(lightAtlas, floorMapTexel(c + vec2i(0, 1)), 0).r, textureLoad(lightAtlas, floorMapTexel(c + vec2i(1, 1)), 0).r, f.x);
  return F.spotColour.rgb / PI * mix(near, far, f.y);
}
// On a surface of the water's inside: the volume carries the shadows and the focusing.
fn spotOnBody(p: vec3f, n: vec3f) -> vec3f {
  return F.spotColour.rgb / PI * beams(p + n * 1.2 * lightCell().x).a * max(-dot(n, spotDirection(p)), 0.0);
}
// In air: on the table, on what stands out of the water. The tank and its water stand in the way of the table.
fn spotInAir(p: vec3f, n: vec3f) -> vec3f {
  let to = normalize(F.spotPlace.xyz - p);
  return F.spotColour.rgb / PI * spotReach(p) * max(dot(n, to), 0.0) * bodyShadow(p + n * 2e-3, to);
}
fn innerLight(p: vec3f, column: f32) -> vec3f {
  let dims = 0.5 * lightDims();
  var at = clamp((p - F.tankMin.xyz) / (2.0 * lightCell()), vec3f(0.5), dims - 0.5);
  at += vec3f(column * dims.x, 0.0, lightDims().z);
  return textureSampleLevel(lightAtlas, clampSampler, at / atlasDims(), 0.0).rgb;
}
// Irradiance over pi on a surface of normal n, from the inner light alone. Fluence and net flux rebuild it (non-linear
// L1, after Geomerics): exact for light from everywhere and for a single ray.
fn innerIrradiance(p: vec3f, n: vec3f) -> vec3f {
  let fluence = innerLight(p, 0.0); let flux = innerLight(p, 1.0);
  let level = max(max(fluence.r, fluence.g), fluence.b);
  let strength = length(flux);
  if (level <= 1e-7 || strength <= 1e-9) { return fluence * (0.25 / PI); }
  let k = clamp(strength / level, 0.0, 0.98);
  let q = 0.5 * (1.0 + dot(n, flux / strength));
  let a = (1.0 - k) / (1.0 + k); let e = 1.0 + 2.0 * k;
  return fluence * (0.25 / PI) * (a + (1.0 - a) * (e + 1.0) * pow(max(q, 0.0), e));
}

// Henyey-Greenstein, 1/sr.
fn phase(cosine: f32, g: f32) -> f32 { return (1.0 - g * g) / (4.0 * PI * pow(max(1.0 + g * g - 2.0 * g * cosine, 1e-4), 1.5)); }
fn sunIrradiance() -> vec3f { return select(vec3f(0.0), F.sunLight.rgb * (0.9 * PI), F.sunLight.w > 0.5); }
// Light sent towards the eye along a water segment: what the suspended matter scatters (F.lightMedium, 1/m), and the
// dissolved matter of the look, which used to be a flat colour: here it takes the light of the place, so that it has
// shafts and shadows. `transmission` is the whole segment's.
fn lightAlong(origin: vec3f, direction: vec3f, travelled: f32, transmission: vec3f) -> vec3f {
  let room = 0.5 * (ambientLight(vec3f(0.0, 1.0, 0.0)) + ambientLight(vec3f(0.0, -1.0, 0.0)));
  let sun = sunIrradiance();
  // The look's colour is that of a tank in daylight: a dark room dims it, a lit one shows it as it was.
  let day = room + sun / (4.0 * PI);
  let look = F.scatter.rgb * F.scatter.w * (F.absorb.g - F.lightMedium.g) / max(max(max(day.r, day.g), day.b), LOOK_DAYLIGHT);
  let matter = F.lightMedium.rgb + look;
  if (travelled <= 1e-4 || all(matter <= vec3f(0.0))) { return vec3f(0.0); }
  let incoming = refract(-lightDirection(), vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR);
  let towardsEye = phase(dot(incoming, -direction), F.lightMedium.w);
  let lamp = spotOn(); let emitters = cellsLit();
  let shafts = lamp || F.sunLight.w > 0.5; // without them the light is smooth: longer steps, one reading less
  // K6: glowing water hides the shafts: its own light, smoother still, is read every third cell
  let cell = min(lightCell().x, min(lightCell().y, lightCell().z));
  let count = clamp(u32(ceil(travelled / select(select(1.8 * cell, cell, shafts), 3.0 * cell, glowing()))), 1u, 64u);
  let ds = travelled / f32(count);
  let loss = pow(max(transmission, vec3f(1e-6)), vec3f(1.0 / f32(count)));
  var reach = sqrt(loss); var light = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let p = origin + direction * ((f32(i) + 0.5) * ds);
    var here = innerLight(p, 0.0) / (4.0 * PI) + room;
    if (shafts) {
      let beam = beams(p);
      here += beam.rgb * towardsEye;
      if (lamp) { here += F.spotColour.rgb * beam.a * phase(dot(spotDirection(p), -direction), F.lightMedium.w); }
    }
    if (emitters) { here += emittersAt(p) / (4.0 * PI); }
    light += reach * here;
    reach *= loss;
  }
  light *= matter * ds;
  if (laserOn()) { light += laserAlong(origin, direction, travelled, transmission, matter); }
  return light;
}

// ---------- photons: from a plane facing the sun (id.z = 0), and from the lamp (id.z = 1) ----------
fn addLight(p: vec3f, light: vec3f, lamp: bool) {
  let c = vec3i(floor((p - F.tankMin.xyz) / lightCell()));
  let d = vec3i(lightDims());
  if (any(c < vec3i(0)) || any(c >= d)) { return; }
  let at = 4u * u32((c.z * d.y + c.y) * d.x + c.x);
  let v = vec3u(light * LIGHT_SCALE + 0.5);
  if (lamp) { atomicAdd(&lightAcc[at + 3u], v.g); return; }
  atomicAdd(&lightAcc[at], v.r); atomicAdd(&lightAcc[at + 1u], v.g); atomicAdd(&lightAcc[at + 2u], v.b);
}
fn addFloor(p: vec3f, flux: f32) {
  let size = floorMapSize(); let span = F.tankMax.xz - F.tankMin.xz;
  let c = clamp(vec2i(floor((p.xz - F.tankMin.xz) / span * vec2f(size))), vec2i(0), vec2i(size) - 1);
  let d = vec3u(lightDims());
  atomicAdd(&lightAcc[4u * d.x * d.y * d.z + u32(c.y) * size.x + u32(c.x)], u32(flux * f32(size.x * size.y) / (span.x * span.y) * LIGHT_SCALE + 0.5));
}
@compute @workgroup_size(8, 8)
fn castLight(@builtin(global_invocation_id) id: vec3u) {
  let side = F.lightRays.x;
  let lamp = id.z == 1u;
  if (select(F.sunLight.w < 0.5, !spotOn(), lamp)) { return; }
  let toSun = lightDirection();
  let u = normalize(cross(select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(toSun.y) > 0.9), toSun));
  let v = cross(toSun, u);
  let centre = 0.5 * (F.tankMin.xyz + F.tankMax.xyz); let half = 0.5 * (F.tankMax.xyz - F.tankMin.xyz);
  let reach = vec2f(dot(abs(u), half), dot(abs(v), half));
  let cell = (vec2f(id.xy) + F.lightRays.yz) / side * 2.0 - 1.0;
  var origin = centre + u * (cell.x * reach.x) + v * (cell.y * reach.y) + toSun * 4.0 * length(half);
  var direction = -toSun;
  let volume = lightCell().x * lightCell().y * lightCell().z;
  var power = vec3f(4.0 * reach.x * reach.y / (side * side) / volume); // per metre walked in a cell, the source as 1
  if (lamp) {
    let uv = (vec2f(id.xy) + F.lightRays.yz) / side;
    let c = 1.0 - uv.x * (1.0 - F.spotPlace.w); let s = sqrt(max(1.0 - c * c, 0.0)); let a = 2.0 * PI * uv.y;
    let axis = F.spotAxis.xyz;
    let e = normalize(cross(select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(axis.y) > 0.9), axis));
    origin = F.spotPlace.xyz; direction = axis * c + (e * cos(a) + cross(axis, e) * sin(a)) * s;
    power = vec3f(smoothstep(F.spotPlace.w, F.spotAxis.w, c) * 2.0 * PI * (1.0 - F.spotPlace.w) * F.spotColour.w / (side * side) / volume);
  }
  var box = tankSpan(origin, direction);
  if (box.x >= box.y || box.y <= 0.0) { return; }
  let inside = box.x <= 0.0; // the lamp hangs in the tank
  origin += direction * max(box.x, 0.0);
  let entry = tankFace(origin);
  var inWater = false;
  if (inside) { inWater = wet(origin); }
  else if (entry.y < 0.5) {
    let through = 1.0 - interfaceFresnel(abs(dot(entry, direction)), 1.0, F.glass.x);
    power *= through * through;
    inWater = wet(origin + direction * 0.25 * F.volumeMin.w);
    if (inWater) { direction = refract(direction, entry, 1.0 / WATER_IOR); }
  }
  origin += direction * 1e-5;
  // A step no longer than a cell, the first one of its own length for each photon and frame: walking in step, they left
  // the light of one layer of cells in the next.
  let stride = min(0.8 * F.volumeMin.w, min(lightCell().x, min(lightCell().y, lightCell().z)));
  let walked = stride * fract(F.lightRays.w + dot(vec2f(id.xy), vec2f(0.7548777, 0.5698403)));
  for (var event = 0; event < 6; event++) {
    box = tankSpan(origin, direction);
    let limit = max(min(box.y, min(bodyHit(origin, direction).x, solidHit(origin, direction))), 0.0);
    let stopped = limit < box.y - 1e-5;
    var t = 0.0; var crossed = false;
    for (var i = 0; i < 160; i++) {
      var next = min(t + select(stride, walked + 1e-6, i == 0), limit);
      if (next < limit && wet(origin + direction * next) != inWater) {
        // The step ends at the surface, found by halves.
        crossed = true;
        var lo = t;
        for (var k = 0; k < 5; k++) { let m = 0.5 * (lo + next); if (wet(origin + direction * m) != inWater) { next = m; } else { lo = m; } }
      }
      let middle = origin + direction * (0.5 * (t + next));
      let ds = next - t;
      if (inWater) {
        var loss = F.absorb.rgb;
        if (F.dyeDims.w > 0.5) { let c = dyeAt(middle); loss += INK_CYAN * c.r + INK_MAGENTA * c.g + INK_YELLOW * c.b; }
        if (F.materialDims.w > 0.5) { let m = materialsAt(middle); loss += OIL_ABSORB * m.r + HONEY_ABSORB * m.g; }
        let kept = exp(-loss * ds);
        addLight(middle, power * sqrt(kept) * ds, lamp);
        power *= kept;
      } else { addLight(middle, power * ds, lamp); }
      t = next;
      if (crossed || t >= limit) { break; }
    }
    let p = origin + direction * t;
    if (crossed) {
      let outward = rippledNormal(p, waterNormal(p));
      var facing = select(outward, -outward, inWater);
      if (dot(facing, direction) > 0.0) { facing = -facing; }
      let n1 = select(1.0, WATER_IOR, inWater); let n2 = select(WATER_IOR, 1.0, inWater);
      let bent = refract(direction, facing, n1 / n2);
      if (dot(bent, bent) < 1e-8) { direction = reflect(direction, facing); }
      else { power *= 1.0 - interfaceFresnel(dot(-direction, facing), n1, n2); direction = normalize(bent); inWater = !inWater; }
      let skipped = 0.3 * F.volumeMin.w; // clear of the crossing, its light kept
      addLight(p + direction * (walked / stride) * skipped, power * skipped, lamp);
      origin = p + direction * skipped;
      continue;
    }
    if (lamp && !stopped && p.y <= F.tankMin.y + 1e-4) { addFloor(p, power.g * volume); }
    if (stopped || !inWater || p.y <= F.tankMin.y + 1e-4 || max(power.r, max(power.g, power.b)) < 1e-6) { return; }
    // A pane from the water: out of it, or mirrored past the critical angle.
    let inward = -tankFace(p);
    if (abs(dot(inward, direction)) > COS_CRITICAL) { return; }
    direction = reflect(direction, inward); origin = p + inward * 1e-4;
  }
}
@compute @workgroup_size(4, 4, 4)
fn resolveSun(@builtin(global_invocation_id) id: vec3u) {
  let d = vec3u(lightDims());
  if (any(id >= d)) { return; }
  let at = 4u * ((id.z * d.y + id.y) * d.x + id.x);
  let seen = vec3f(f32(atomicLoad(&lightAcc[at])), f32(atomicLoad(&lightAcc[at + 1u])), f32(atomicLoad(&lightAcc[at + 2u]))) / LIGHT_SCALE * sunIrradiance();
  let before = textureLoad(lightAtlas, vec3i(id), 0);
  textureStore(lightOut, id, mix(before, vec4f(seen, f32(atomicLoad(&lightAcc[at + 3u])) / LIGHT_SCALE), F.lightField.x));
}
// The lamp's floor map, each texel smoothed over its neighbours (1 2 1) and over the frames.
@compute @workgroup_size(8, 8)
fn resolveFloor(@builtin(global_invocation_id) id: vec3u) {
  let size = floorMapSize(); let d = vec3u(lightDims());
  if (any(id.xy >= size)) { return; }
  var sum = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let c = clamp(vec2i(id.xy) + vec2i(x, y), vec2i(0), vec2i(size) - 1);
    let w = select(1.0, 2.0, x == 0) * select(1.0, 2.0, y == 0);
    sum += w * f32(atomicLoad(&lightAcc[4u * d.x * d.y * d.z + u32(c.y) * size.x + u32(c.x)]));
  }}
  let texel = floorMapTexel(vec2i(id.xy));
  let before = textureLoad(lightAtlas, texel, 0).r;
  textureStore(lightOut, texel, vec4f(mix(before, sum / (16.0 * LIGHT_SCALE), F.lightField.x), 0.0, 0.0, 0.0));
}

// ---------- light born in the water ----------
// Radiance born per metre: the glow, and what the suspended matter scatters of the light already there.
@compute @workgroup_size(4, 4, 4)
fn bornLight(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= vec3u(lightDims()))) { return; }
  let p = F.tankMin.xyz + (vec3f(id) + 0.5) * lightCell();
  if (insideBody(p) || insideObstacle(p, 0.0) >= 0) { textureStore(lightEmitOut, id, vec4f(0.0, 0.0, 0.0, 1.0)); return; }
  var born = vec3f(0.0);
  if (wet(p) && (!vessel() || insideVessel(p))) {
    let beam = beams(p);
    var here = beam.rgb + beam.a * F.spotColour.rgb + innerLight(p, 0.0);
    if (cellsLit()) { here += emittersAt(p); }
    born = F.lightMedium.rgb * here / (4.0 * PI);
    if (glowing()) { born += glowSource(p); }
  }
  textureStore(lightEmitOut, id, vec4f(born, 0.0));
}
@compute @workgroup_size(4, 4, 4)
fn halveLight(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(lightEmitOut); let source = textureDimensions(lightEmitFrom);
  if (any(id >= size)) { return; }
  var sum = vec4f(0.0);
  for (var k = 0u; k < 8u; k++) { sum += textureLoad(lightEmitFrom, min(2u * id + vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u), source - 1u), 0); }
  textureStore(lightEmitOut, id, sum / 8.0);
}
// The lit floor's radiance, towards everywhere.
fn floorRadiance(p: vec3f) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  let incoming = refract(-lightDirection(), up, 1.0 / WATER_IOR);
  let sun = select(vec3f(0.0), sunFluence(p) * max(-incoming.y, 0.0) / PI, F.sunLight.w > 0.5);
  let lamp = select(vec3f(0.0), beams(p).a * F.spotColour.rgb * max(-spotDirection(p).y, 0.0) / PI, spotOn());
  let emitters = select(vec3f(0.0), emittersAt(p) * (0.5 / PI), cellsLit()); // from half way up the sky on average
  return F.floorColour.rgb * (innerIrradiance(p, up) + sun + lamp + emitters);
}
// Light arriving at `start` from a cone of half-angle atan(spread). Panes and surface mirror what meets them flatter
// than the critical angle: the path is folded back into the tank.
fn coneLight(start: vec3f, direction: vec3f, spread: f32, fromWater: bool) -> vec3f {
  let size = F.tankMax.xyz - F.tankMin.xyz; let cell = lightCell(); let fine = min(cell.x, min(cell.y, cell.z));
  let far = 2.5 * length(size);
  var t = 0.0; var kept = vec3f(1.0); var light = vec3f(0.0);
  var begun = start; var aim = direction; // turned at each reflection off a round wall
  var mirrorAt = 1e9; // height of the water surface that sent the path back down
  for (var i = 0u; i < u32(F.lightField.z); i++) {
    let wide = max(2.0 * fine, 2.0 * spread * t);
    let dt = F.lightField.w * wide;
    let free = begun + aim * (t + 0.5 * dt);
    var p = free;
    if (p.y > mirrorAt) { p.y = 2.0 * mirrorAt - p.y; }
    if (vessel()) {
      let middle = bowlCentre().xz; let off = p.xz - middle; let r = length(off);
      if (r > bowlRadius()) {
        let normal = off / r;
        if (abs(dot(aim.xz, normal)) > COS_CRITICAL) { break; }
        let turned = reflect(aim.xz, normal); let back = middle + normal * max(2.0 * bowlRadius() - r, 0.0);
        aim = vec3f(turned.x, aim.y, turned.y); p = vec3f(back.x, p.y, back.y);
        let base = back - turned * (t + 0.5 * dt); begun = vec3f(base.x, begun.y, base.y);
      }
    } else {
      let q = p.xz - F.tankMin.xz;
      let out = (q < vec2f(0.0)) | (q > size.xz);
      if ((out.x && abs(direction.x) > COS_CRITICAL) || (out.y && abs(direction.z) > COS_CRITICAL)) { break; }
      let turn = q - 2.0 * size.xz * floor(q / (2.0 * size.xz));
      p = vec3f(F.tankMin.x + size.x - abs(turn.x - size.x), p.y, F.tankMin.z + size.z - abs(turn.y - size.z));
    }
    if (p.y < F.tankMin.y) { light += kept * floorRadiance(vec3f(p.x, F.tankMin.y, p.z)); break; }
    if (p.y > F.tankMax.y) { break; }
    if (!wet(p)) {
      if (fromWater && direction.y > 0.0 && mirrorAt > 1e8) {
        if (direction.y > COS_CRITICAL) { break; }
        mirrorAt = p.y - 0.5 * direction.y * dt; p.y = 2.0 * mirrorAt - p.y;
      } else if (!fromWater && direction.y > 0.0) { break; }
    }
    let here = textureSampleLevel(lightEmit, clampSampler, (p - F.tankMin.xyz) / size, log2(wide / fine));
    let loss = exp(-F.absorb.rgb * dt);
    light += kept * sqrt(loss) * here.rgb * dt;
    kept *= loss * (1.0 - clamp(here.a * dt / wide * 1.5, 0.0, 1.0));
    t += dt;
    if (t > far || max(kept.r, max(kept.g, kept.b)) < 0.01) { break; }
  }
  return light;
}
@compute @workgroup_size(4, 4, 4)
fn gatherLight(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec3u(0.5 * lightDims());
  if (any(id >= dims)) { return; }
  let p = F.tankMin.xyz + (vec3f(id) + 0.5) * 2.0 * lightCell();
  let count = F.lightField.y;
  let fromWater = wet(p);
  // Directions spread evenly over the sphere, each the axis of a cone of 4 pi / count.
  let share = 1.0 - 2.0 / count; let spread = sqrt(1.0 - share * share) / share;
  var fluence = vec3f(0.0); var flux = vec3f(0.0);
  for (var i = 0.0; i < count; i += 1.0) {
    let y = 1.0 - (2.0 * i + 1.0) / count; let r = sqrt(1.0 - y * y); let a = 2.399963 * i;
    let direction = vec3f(r * cos(a), y, r * sin(a));
    let light = coneLight(p, direction, spread, fromWater);
    fluence += light; flux += direction * max(light.r, max(light.g, light.b));
  }
  let solid = 4.0 * PI / count;
  if (emittersOn() && fromWater) { var images = vec3f(0.0); fluence += emitterImages(p, &images) / solid; flux += images / solid; }
  let blend = F.lightField.x;
  let base = vec3u(0u, 0u, u32(lightDims().z)) + id;
  let next = base + vec3u(dims.x, 0u, 0u);
  textureStore(lightOut, base, vec4f(mix(textureLoad(lightAtlas, base, 0).rgb, fluence * solid, blend), 0.0));
  // `flux` points to where the light comes from.
  textureStore(lightOut, next, vec4f(mix(textureLoad(lightAtlas, next, 0).rgb, flux * solid, blend), 0.0));
}
