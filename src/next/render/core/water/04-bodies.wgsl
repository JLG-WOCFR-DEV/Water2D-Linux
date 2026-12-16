// ---------- bodies: sphere proxies drawn as baked shapes (duck, oak cube, pebble) ----------
const SHAPE_BOUND = 1.8; // radius units from the centre of mass: every baked shape, ballast offset included, fits in it
fn bodyCentre(b: Body) -> vec3f { return F.particle.xyz + b.posRadius.xyz * F.particle.w; }
fn bodyRadius(b: Body) -> f32 { return b.posRadius.w * F.particle.w; }
fn bodyVisual(b: Body) -> u32 {
  let visual = u32(round(b.props.w));
  return select(0u, visual, F.bodyField.w > 0.5 && visual <= u32(F.bodyField.y));
}
// Signed distance in radius units at local point q; the unit sphere for visual 0.
fn shapeDistance(visual: u32, q: vec3f) -> f32 {
  if (visual == 0u) { return length(q) - 1.0; }
  let e = F.bodyField.z;
  let inside = clamp(q, vec3f(-e), vec3f(e));
  let uvw = (inside + e) / (2.0 * e);
  let halfTexel = 0.5 / F.bodyField.x;
  let w = (f32(visual - 1u) + clamp(uvw.z, halfTexel, 1.0 - halfTexel)) / F.bodyField.y;
  return textureSampleLevel(bodyDistance, clampSampler, vec3f(uvw.xy, w), 0.0).r + length(q - inside);
}
fn shapeNormal(visual: u32, q: vec3f) -> vec3f {
  if (visual == 0u) { return normalize(q); }
  let h = 0.04;
  return normalize(vec3f(shapeDistance(visual, q + vec3f(h, 0, 0)) - shapeDistance(visual, q - vec3f(h, 0, 0)),
    shapeDistance(visual, q + vec3f(0, h, 0)) - shapeDistance(visual, q - vec3f(0, h, 0)),
    shapeDistance(visual, q + vec3f(0, 0, h)) - shapeDistance(visual, q - vec3f(0, 0, h))));
}
fn sphereSpan(origin: vec3f, direction: vec3f, centre: vec3f, radius: f32) -> vec2f {
  let oc = origin - centre;
  let half_b = dot(oc, direction);
  let disc = half_b * half_b - (dot(oc, oc) - radius * radius);
  if (disc < 0.0) { return vec2f(1.0, -1.0); }
  let root = sqrt(disc);
  return vec2f(-half_b - root, -half_b + root);
}
// Nearest body along a ray: (t, index), t = 1e9 when none. Spheres analytically, shapes by bounded sphere tracing.
fn bodyHit(origin: vec3f, direction: vec3f) -> vec2f {
  var best = vec2f(1e9, -1.0);
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let visual = bodyVisual(b);
    if (visual == 0u) {
      let span = sphereSpan(origin, direction, c, r);
      if (span.x <= span.y && span.x > 1e-5 && span.x < best.x) { best = vec2f(span.x, f32(i)); }
      continue;
    }
    let span = sphereSpan(origin, direction, c, SHAPE_BOUND * r);
    if (span.x > span.y || span.y < 1e-5 || span.x >= best.x) { continue; }
    var t = max(span.x, 1e-5);
    for (var k = 0; k < 64; k++) {
      let d = shapeDistance(visual, bodyLocal(i, origin + direction * t)) * r;
      if (d < 0.0015 * r) { if (t < best.x) { best = vec2f(t, f32(i)); } break; }
      t += max(d, 0.004 * r);
      if (t > span.y || t >= best.x) { break; }
    }
  }
  return best;
}
// P10 jet nozzle: a capped tube on a capped flange, traced like the objects so that the glass and the water in front
// of it bend and tint it. Distance along a ray to a capped cylinder (base, unit axis, length, radius); 1e9 on a miss.
fn cylinderHit(origin: vec3f, direction: vec3f, base: vec3f, axis: vec3f, len: f32, radius: f32) -> f32 {
  let oc = origin - base;
  let dd = dot(direction, axis); let od = dot(oc, axis);
  let dp = direction - dd * axis; let op = oc - od * axis;
  let a = dot(dp, dp); let b = dot(dp, op); let c = dot(op, op) - radius * radius;
  var best = 1e9;
  if (a > 1e-12) {
    let disc = b * b - a * c;
    if (disc >= 0.0) {
      let t = (-b - sqrt(disc)) / a;
      let h = od + t * dd;
      if (t > 1e-5 && h >= 0.0 && h <= len) { best = t; }
    }
  }
  if (abs(dd) > 1e-9) {
    for (var k = 0; k < 2; k++) {
      let t = (f32(k) * len - od) / dd;
      let q = oc + t * direction;
      if (t > 1e-5 && t < best && length(q - dot(q, axis) * axis) <= radius) { best = t; }
    }
  }
  return best;
}
const MAX_JETS = 4u; // WaterRenderer.MAX_JETS
fn nozzleCount() -> u32 { return min(u32(F.jetCounts.y), MAX_JETS); }
fn jetCount() -> u32 { return min(u32(F.jetCounts.x), MAX_JETS); }
fn nozzleHit(origin: vec3f, direction: vec3f) -> f32 {
  var best = 1e9;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    best = min(best, cylinderHit(origin, direction, base.xyz, axis.xyz, axis.w, base.w));
    // wall.w: the flange's size against the default (R19 scene pipes: smaller, or none).
    if (wall.w > 0.0) { best = min(best, cylinderHit(origin, direction, base.xyz, wall.xyz, F.nozzleFlange.y * wall.w, F.nozzleFlange.x * wall.w)); }
  }
  return best;
}
// Signed distance and outward normal of a capped cylinder at p (x: distance, yzw: normal).
fn cylinderSurface(p: vec3f, base: vec3f, axis: vec3f, len: f32, radius: f32) -> vec4f {
  let q = p - base; let h = dot(q, axis); let radial = q - h * axis;
  let side = length(radial) - radius; let cap = max(-h, h - len);
  if (side > cap) { return vec4f(side, radial / max(length(radial), 1e-6)); }
  return vec4f(cap, select(-axis, axis, h > 0.5 * len));
}
fn shadeNozzle(p: vec3f, direction: vec3f) -> vec3f {
  // The surface the point lies on: the closest tube or flange of the drawn nozzles.
  var n = vec3f(0.0, 1.0, 0.0); var nearest = 1e9;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    let tube = cylinderSurface(p, base.xyz, axis.xyz, axis.w, base.w);
    let flange = cylinderSurface(p, base.xyz, wall.xyz, F.nozzleFlange.y * wall.w, F.nozzleFlange.x * wall.w);
    if (abs(tube.x) < nearest) { nearest = abs(tube.x); n = tube.yzw; }
    if (wall.w > 0.0 && abs(flange.x) < nearest) { nearest = abs(flange.x); n = flange.yzw; }
  }
  // Polished chrome, as the tap (tapFs).
  return shadeSurfacePbr(n, -direction, vec3f(0.92, 0.92, 0.94), 1.0, 0.18);
}
// M2: an untextured surface lit by the panorama (its reflection blurred by the roughness) and the sun's GGX highlight,
// without shadows: the tap and the nozzles. Tank frame.
fn shadeSurfacePbr(n: vec3f, v: vec3f, colour: vec3f, metallic: f32, roughness: f32) -> vec3f {
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  let alpha = max(roughness * roughness, 0.002);
  let f0 = mix(vec3f(0.04), colour, metallic);
  let specular = envBrdf(f0, roughness, nv);
  var result = colour * (1.0 - metallic) * (1.0 - specular) * ambientLight(n) + glossyRadiance(reflect(-v, n), alpha) * specular;
  if (F.sunLight.w > 0.5) {
    let l = lightDirection(); let h = normalize(l + v);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
    result += F.sunLight.rgb * 0.9 * (colour * (1.0 - metallic) * (1.0 - fresnel) * max(dot(n, l), 0.0) + PI * fresnel * ggxLobe(n, v, l, alpha));
  }
  return result;
}
// P10 wave maker: a vertical plate across the tank's left end, its wet face at tank.min.x + offset; the space behind it
// is prescribed solid (no water to draw). Light grey acrylic, matte with a touch of gloss.
fn plateLo() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x - F.waveMaker.y, F.tankMin.y, F.tankMin.z); }
fn plateHi() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x, F.tankMax.y, F.tankMax.z); }
fn plateHit(origin: vec3f, direction: vec3f) -> f32 {
  if (F.waveMaker.z < 0.5) { return 1e9; }
  let t = boxHit(origin, direction, plateLo(), plateHi());
  return select(1e9, t.x, t.y > max(t.x, 0.0) && t.x > 1e-5);
}
fn shadePlate(p: vec3f, direction: vec3f) -> vec3f {
  var n = faceNormal(p, plateLo(), plateHi());
  if (dot(n, direction) > 0.0) { n = -n; }
  let gloss = dielectricFresnel(max(dot(-direction, n), 0.0), 1.0, 1.49) * 0.5;
  return vec3f(0.78, 0.8, 0.82) * diffuseLight(n) * (1.0 - gloss) + environmentRadiance(reflect(direction, n)) * gloss;
}
// P18 fixed obstacles: oriented boxes of the scene (a sand beach), drawn only inside the tank. A ray that starts inside
// one (it crossed the glass into the sand) sees its cut at the glass.
const MAX_OBSTACLES = 8u;
fn quatConj(q: vec4f) -> vec4f { return vec4f(-q.xyz, q.w); }
fn obstacleLocal(i: u32, p: vec3f) -> vec3f { return quatRotate(quatConj(F.obstacles[3u * i + 2u]), p - F.obstacles[3u * i].xyz); }
fn obstacleHit(origin: vec3f, direction: vec3f) -> f32 {
  var best = 1e9;
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    let q = quatConj(F.obstacles[3u * i + 2u]);
    let half = F.obstacles[3u * i + 1u].xyz;
    let t = boxHit(obstacleLocal(i, origin), quatRotate(q, direction), -half, half);
    if (t.y > max(t.x, 0.0)) { best = min(best, max(t.x, 1e-5)); }
  }
  return best;
}
fn obstacleSignedDist(i: u32, p: vec3f) -> f32 {
  let d = abs(obstacleLocal(i, p)) - F.obstacles[3u * i + 1u].xyz;
  return max(d.x, max(d.y, d.z));
}
fn insideObstacle(p: vec3f, margin: f32) -> i32 {
  var best = -1;
  var bestDist = 1e9;
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    let sd = obstacleSignedDist(i, p);
    if (sd <= margin) {
      let score = abs(sd);
      if (score < bestDist) { bestDist = score; best = i32(i); }
    }
  }
  return best;
}
fn shadeObstacle(i: u32, p: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  let half = F.obstacles[3u * i + 1u].xyz;
  let rot = F.obstacles[3u * i + 2u];
  let q = obstacleLocal(i, p);
  let slack = half - abs(q);
  var n: vec3f;
  if (min(slack.x, min(slack.y, slack.z)) > 0.6 * F.volumeMin.w) { n = faceNormal(p, F.tankMin.xyz, F.tankMax.xyz); } // the cut at the glass
  else {
    // Among overlapping/touching boxes (basin walls meeting their floor slab), pick the exposed face facing the ray so
    // coplanar seams never flip onto a neighbour's occluded top face.
    let err = abs(slack);
    let axes = array<vec3f, 3>(vec3f(sign(q.x), 0.0, 0.0), vec3f(0.0, sign(q.y), 0.0), vec3f(0.0, 0.0, sign(q.z)));
    var bestExposed = 1e9;
    var bestAny = 1e9;
    var exposedN = vec3f(0.0, 1.0, 0.0);
    var fallbackN = vec3f(0.0, 1.0, 0.0);
    for (var a = 0; a < 3; a++) {
      let cand = quatRotate(rot, axes[a]);
      if (err[a] < bestAny) { bestAny = err[a]; fallbackN = cand; }
      if (dot(cand, direction) < 0.0 && insideObstacle(p + cand * 0.0006, -0.0001) < 0 && err[a] < bestExposed) {
        bestExposed = err[a];
        exposedN = cand;
      }
    }
    n = select(fallbackN, exposedN, bestExposed < 1e8);
  }
  if (dot(n, direction) > 0.0) { n = -n; }
  // Sand: warm grains, darker once wet (below the water it was drawn through).
  let grain = 0.85 + 0.3 * valueNoise(p * 900.0);
  let albedo = vec3f(0.78, 0.66, 0.47) * grain * select(1.0, 0.62, inWater);
  let light = diffuseLight(n) * select(vec3f(1.0), causticTint(p), inWater);
  return albedo * light;
}
fn solidHit(origin: vec3f, direction: vec3f) -> f32 { return min(plateHit(origin, direction), obstacleHit(origin, direction)); }
fn shadeSolid(p: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  let i = insideObstacle(p, 1e-3);
  if (i >= 0 && !(F.waveMaker.z > 0.5 && all(p >= plateLo() - 1e-4) && all(p <= plateHi() + 1e-4))) { return shadeObstacle(u32(i), p, direction, inWater); }
  return shadePlate(p, direction);
}
// Desk scene: the world's floor is the table, and its glass aquarium walls are fixed boxes marked as glass.
fn deskFloor() -> bool { return F.obstacleCount.y > 0.5; }
fn obstacleGlass(i: u32) -> bool { return F.obstacles[3u * i].w > 0.5; }
struct GlassPass { origin: vec3f, reflected: vec3f, transmittance: vec3f }
// Crossing a glass wall: the room's Fresnel reflection where the ray enters, a faint green tint growing with the glass
// crossed, and the ray continuing straight (a 1.5 cm pane shifts it by a few millimetres, under one cell here).
fn throughGlassObstacle(i: u32, p: vec3f, direction: vec3f, inWater: bool) -> GlassPass {
  let q = F.obstacles[3u * i + 2u];
  let half = F.obstacles[3u * i + 1u].xyz;
  let local = obstacleLocal(i, p);
  let span = boxHit(local, quatRotate(quatConj(q), direction), -half, half);
  let rel = abs(local) / max(half, vec3f(1e-6));
  var faceLocal = vec3f(0.0, 0.0, sign(local.z));
  if (rel.x >= rel.y && rel.x >= rel.z) { faceLocal = vec3f(sign(local.x), 0.0, 0.0); }
  else if (rel.y >= rel.z) { faceLocal = vec3f(0.0, sign(local.y), 0.0); }
  let n = quatRotate(q, faceLocal);
  let f = dielectricFresnel(abs(dot(direction, n)), select(1.0, WATER_IOR, inWater), 1.5);
  // Merge overlapping/touching glass walls (the 90-degree corners of the desk aquarium) into one continuous glass exit
  // so a ray never stalls inside an adjacent overlapping pane.
  var exitT = max(span.y, 0.0);
  let nObs = min(u32(F.obstacleCount.x), MAX_OBSTACLES);
  for (var step = 0; step < 2; step++) {
    for (var k = 0u; k < nObs; k++) {
      if (!obstacleGlass(k)) { continue; }
      let qk = F.obstacles[3u * k + 2u];
      let hk = F.obstacles[3u * k + 1u].xyz;
      let sk = boxHit(obstacleLocal(k, p), quatRotate(quatConj(qk), direction), -hk, hk);
      if (sk.y > max(sk.x, 0.0) && sk.x <= exitT + 1.5e-3 && sk.y > exitT) { exitT = sk.y; }
    }
  }
  let thickness = max(exitT, 0.0);
  let tint = exp(-vec3f(7.0, 1.8, 4.5) * min(thickness, 0.06));
  return GlassPass(p + direction * (thickness + 2e-4), environmentRadiance(reflect(direction, n)) * f, tint * (1.0 - f));
}
// Soft visibility of the light from p through the bodies (penumbra from the closest approach along the ray). A
// transparent object lets most of the light through (its focusing is not drawn).
fn bodyShadow(p: vec3f, light: vec3f) -> f32 { return bodyShadowExcept(p, light, 0xffffffffu); }
fn bodyShadowExcept(p: vec3f, light: vec3f, skip: u32) -> f32 {
  var visibility = 1.0;
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || i == skip) { continue; }
    let clear = 0.7 * bodyLookOf(i).transmission;
    var seen = 1.0;
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let span = sphereSpan(p, light, c, 2.0 * SHAPE_BOUND * r);
    if (span.x > span.y || span.y <= 0.0) { continue; }
    let visual = bodyVisual(b);
    var t = max(span.x, 0.002);
    for (var k = 0; k < 32; k++) {
      let d = shapeDistance(visual, bodyLocal(i, p + light * t)) * r;
      seen = min(seen, clamp(4.0 * d / t, 0.0, 1.0));
      if (d < 0.001 * r) { seen = 0.0; break; }
      t += max(d, 0.01 * r);
      if (t > span.y) { break; }
    }
    visibility = min(visibility, max(seen, clear));
  }
  return visibility;
}
fn hash3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn valueNoise(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), u.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), u.x), u.y),
    mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), u.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
// M1 look of an object's material. An object of no material keeps the pattern its baked shape names (oak, stone).
const BAKED_PATTERN = 255u;
struct Look { roughness: f32, metallic: f32, transmission: f32, pattern: u32, ior: f32, porosity: f32 }
fn bodyLookOf(i: u32) -> Look {
  let a = F.bodyLooks[2u * i]; let b = F.bodyLooks[2u * i + 1u];
  if (b.x < 1.0) { return Look(0.5, 0.0, 0.0, BAKED_PATTERN, 1.5, 0.0); }
  return Look(a.x, a.y, a.z, u32(round(a.w)), b.x, b.y);
}
// What a pattern paints at a point: albedo (or F0 for a metal), roughness, and a bump (gradient of the relief, in body
// radii per radius, body frame) that tilts the normal.
struct Surface { albedo: vec3f, roughness: f32, bump: vec3f }
// Material of a shape point: 0 duck body (scene colour), 1 beak, 2 eye, 3 oak (scene colour, rings), 4 stone (scene colour, grain).
// A sphere carries the pattern of its material; q is in body radii, body frame.
fn shapeSurface(b: Body, look: Look, visual: u32, q: vec3f) -> Surface {
  let scale = bodyRadius(b) / 0.025; // patterns are authored for a 2.5 cm ball: q x scale is in 2.5 cm units
  var pattern = look.pattern;
  var beak = 0.0; var eye = 0.0;
  if (visual != 0u) {
    // M4: the parts' boundaries (beak, eyes) follow the trilinear half-level of each part's indicator over the eight
    // nearest cells, a smooth curve, instead of the cells' staircase.
    let n = i32(F.bodyField.x);
    let g = (q + F.bodyField.z) / (2.0 * F.bodyField.z) * F.bodyField.x - 0.5;
    let corner = vec3i(floor(g)); let f = g - floor(g);
    var nearest = 0u; var nearestWeight = -1.0;
    for (var c = 0u; c < 8u; c++) {
      let o = vec3i(i32(c & 1u), i32((c >> 1u) & 1u), i32(c >> 2u));
      let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1) * select(1.0 - f.z, f.z, o.z == 1);
      let cell = clamp(corner + o, vec3i(0), vec3i(n - 1));
      let id = textureLoad(bodyMaterial, cell + vec3i(0, 0, i32(visual - 1u) * n), 0).r;
      beak += select(0.0, w, id == 1u); eye += select(0.0, w, id == 2u);
      if (w > nearestWeight) { nearestWeight = w; nearest = id; }
    }
    // The oak cube's and the pebble's baked parts paint them only when the object has no material (an aluminium cube
    // has the oak cube's shape).
    if (pattern == BAKED_PATTERN) { pattern = select(select(0u, 5u, nearest == 4u), 2u, nearest == 3u); }
  }
  let p = q * scale;
  var surface = Surface(b.colour.rgb, look.roughness, vec3f(0.0));
  if (pattern >= 1u && pattern <= 3u) { surface = woodSurface(b.colour.rgb, p, pattern, look.roughness); }
  else if (pattern == 4u) { surface = corkSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 5u) { surface = graniteSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 6u) { surface = iceSurface(b.colour.rgb, p, look.roughness); }
  let toBeak = smoothstep(0.4, 0.6, beak); let toEye = smoothstep(0.4, 0.6, eye);
  surface = Surface(mix(surface.albedo, vec3f(0.9, 0.28, 0.03), toBeak), mix(surface.roughness, 0.35, toBeak), surface.bump * (1.0 - toBeak));
  return Surface(mix(surface.albedo, vec3f(0.01), toEye), mix(surface.roughness, 0.15, toEye), surface.bump * (1.0 - toEye));
}
// Fractal value noise, four octaves (0..1).
fn fbm(p: vec3f) -> f32 {
  var sum = 0.0; var amplitude = 0.5; var q = p;
  for (var i = 0; i < 4; i++) { sum += amplitude * valueNoise(q); q = q * 2.03 + vec3f(1.7, 9.2, 4.1); amplitude *= 0.5; }
  return sum / 0.9375;
}
// Gradient of valueNoise(p * frequency) per unit of p, by forward differences (a bump from the noise as relief).
fn noiseSlope(p: vec3f, frequency: f32) -> vec3f {
  let q = p * frequency; let h = 0.25; let c = valueNoise(q);
  return (vec3f(valueNoise(q + vec3f(h, 0, 0)), valueNoise(q + vec3f(0, h, 0)), valueNoise(q + vec3f(0, 0, h))) - c) / h * frequency;
}
// Wood cut from a trunk whose axis runs along the body's z, off to one side: growth rings (pale earlywood, darker
// latewood) wobbling with the grain, fibres stretched along it, scattered pores; oak adds the flecks of its rays.
// Ring spacing and contrast by species (visual choices): pine wide and contrasted, oak finer with rays, balsa faint.
// Latewood is denser and a little glossier; pores are open and rougher.
fn woodSurface(base: vec3f, q: vec3f, species: u32, roughness: f32) -> Surface {
  let spacing = select(select(0.16, 0.11, species == 2u), 0.2, species == 3u);
  let contrast = select(select(0.42, 0.3, species == 2u), 0.1, species == 3u);
  let warped = q + 0.3 * (vec3f(fbm(q * vec3f(1.3, 1.3, 0.35)), fbm(q * vec3f(1.3, 1.3, 0.35) + 7.1), 0.0) - 0.5);
  let radius = length(warped.xy - vec2f(1.6, -2.2));
  let ring = fract(radius / spacing + 0.35 * fbm(q * vec3f(4.0, 4.0, 0.8)));
  let latewood = smoothstep(0.62, 0.9, ring) * (1.0 - smoothstep(0.9, 1.0, ring));
  let fibres = valueNoise(q * vec3f(70.0, 70.0, 3.0)) * 0.6 + valueNoise(q * vec3f(160.0, 160.0, 6.0)) * 0.4;
  let pores = smoothstep(0.82, 0.9, valueNoise(q * vec3f(110.0, 110.0, 9.0))) * select(0.35, 0.6, species == 2u);
  var tone = mix(1.1, 1.0 - contrast, latewood) * (0.9 + 0.2 * fibres) * (1.0 - pores * 0.5);
  if (species == 2u) { // medullary rays: thin pale flecks across the rings
    let ray = smoothstep(0.93, 0.98, valueNoise(vec3f(atan2(warped.y + 2.2, warped.x - 1.6) * 60.0, radius * 6.0, q.z * 2.0)));
    tone *= 1.0 + 0.25 * ray;
  }
  // Latewood is a little redder than earlywood.
  let colour = base * tone * mix(vec3f(1.0), vec3f(1.04, 0.94, 0.86), latewood * contrast * 2.0);
  // Relief: the grain raised across the fibres (a sanded, not polished, surface).
  let grain = noiseSlope(q * vec3f(1.0, 1.0, 0.05), 70.0) * 0.0015;
  return Surface(colour, clamp(roughness * mix(1.0, 0.8, latewood) + 0.15 * pores, 0.05, 1.0), grain);
}
// Cork: a mottle of cells, dark lenticel pits sunk into the surface.
fn corkSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let mottle = fbm(q * 6.0);
  let pits = smoothstep(0.78, 0.86, valueNoise(q * 22.0));
  let colour = base * mix(0.78, 1.12, mottle) * (1.0 - 0.45 * pits) * (0.92 + 0.16 * valueNoise(q * 90.0));
  return Surface(colour, roughness, noiseSlope(q, 22.0) * 0.012 + noiseSlope(q, 90.0) * 0.002);
}
// Granite: grains of three minerals, quartz (grey, glassy), feldspar (the stone's tint, pinkish) and biotite (black),
// a few millimetres across, over a fine grain. Quartz and biotite take a polish the feldspar does not; each grain
// stands a little proud of its neighbours.
fn graniteSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let grain = valueNoise(q * 30.0) * 0.7 + valueNoise(q * 75.0) * 0.3;
  let mineral = valueNoise(q * 18.0 + 3.3);
  let quartz = smoothstep(0.58, 0.64, mineral); let biotite = smoothstep(0.74, 0.78, grain);
  var colour = base * vec3f(1.45, 1.3, 1.25);                     // feldspar, pinkish grey
  colour = mix(colour, vec3f(0.55, 0.56, 0.58), quartz);          // quartz, glassy grey
  colour = mix(colour, vec3f(0.03, 0.03, 0.035), biotite);        // biotite, black flecks
  let relief = noiseSlope(q, 30.0) * 0.006 + noiseSlope(q + 3.3, 18.0) * 0.004;
  return Surface(colour * (0.9 + 0.2 * valueNoise(q * 140.0)), roughness * mix(1.0, 0.55, max(quartz, biotite)), relief);
}
// Ice: clear, with a frost that roughens it in patches (its colour is the tint of the clear ice, its body transmits).
fn iceSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let frost = smoothstep(0.45, 0.75, fbm(q * 3.0));
  return Surface(base, mix(roughness, 0.45, frost), noiseSlope(q, 12.0) * 0.004 * frost);
}

