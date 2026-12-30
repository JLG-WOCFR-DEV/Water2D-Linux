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
fn bodyCount() -> u32 { if (!USES_BODIES) { return 0u; } return u32(F.tankMax.w); }
fn obstacleTotal() -> u32 { if (!USES_BOXES) { return 0u; } return min(u32(F.obstacleCount.x), MAX_OBSTACLES); }
fn bodyHit(origin: vec3f, direction: vec3f) -> vec2f {
  var best = vec2f(1e9, -1.0);
  for (var i = 0u; i < bodyCount(); i++) {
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
      let d = shapeDistance(visual, bodyLocal(i, origin + direction * t)) * r * (1.0 - length(poses[i].squash.xyz));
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
fn nozzleCount() -> u32 { if (!USES_JETS) { return 0u; } return min(u32(F.jetCounts.y), MAX_JETS); }
fn jetCount() -> u32 { if (!USES_JETS) { return 0u; } return min(u32(F.jetCounts.x), MAX_JETS); }
fn nozzleHit(origin: vec3f, direction: vec3f) -> f32 {
  var best = 1e9;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    best = min(best, cylinderHit(origin, direction, base.xyz, axis.xyz, axis.w, base.w));
    // wall.w: the flange's size against the default; 0: none.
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
const NOZZLE_BORE = 0.8; // Nozzle.ts
fn shadeNozzle(p: vec3f, direction: vec3f) -> vec3f {
  // The surface the point lies on: the closest tube or flange of the drawn nozzles.
  var n = vec3f(0.0, 1.0, 0.0); var nearest = 1e9; var inside = 0.0;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    let tube = cylinderSurface(p, base.xyz, axis.xyz, axis.w, base.w);
    let flange = cylinderSurface(p, base.xyz, wall.xyz, F.nozzleFlange.y * wall.w, F.nozzleFlange.x * wall.w);
    if (abs(tube.x) < nearest) {
      nearest = abs(tube.x); n = tube.yzw; inside = 0.0;
      // The end is open: its rim is chrome, the bore behind it dark.
      let q = p - base.xyz; let h = dot(q, axis.xyz);
      if (h > axis.w - 1e-4) { inside = 1.0 - smoothstep(NOZZLE_BORE - 0.04, NOZZLE_BORE + 0.04, length(q - h * axis.xyz) / base.w); }
    }
    if (wall.w > 0.0 && abs(flange.x) < nearest) { nearest = abs(flange.x); n = flange.yzw; inside = 0.0; }
  }
  // Polished chrome, as the tap (tapFs).
  return shadeSurfacePbr(n, -direction, vec3f(0.92, 0.92, 0.94), 1.0, 0.18) * (1.0 - 0.94 * inside);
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
// The same for a fixed solid of the tank: shadowed by the objects, lit through the water.
fn shadeWall(p: vec3f, n: vec3f, v: vec3f, colour: vec3f, metallic: f32, roughness: f32, inWater: bool) -> vec3f {
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  let alpha = max(roughness * roughness, 0.002);
  let f0 = mix(vec3f(solidF0(inWater)), colour, metallic);
  let specular = envBrdf(f0, roughness, nv);
  let light = solidLight(p, n, inWater, 1.0, 1.0);
  var lit = colour * (1.0 - metallic) * (1.0 - specular) * light.diffuse + glossyRadiance(reflect(-v, n), alpha) * specular;
  if (F.sunLight.w > 0.5) {
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(v, normalize(light.toward + v)), 0.0, 1.0), 5.0);
    lit += light.sun * PI * fresnel * ggxLobe(n, v, light.toward, alpha);
  }
  return lit;
}
// Sand. Soaked, it is darker; just left by the water, it still holds a film that mirrors the sky, gone in two or three seconds,
// long before the sand is dry again. Under water there is no such film: water on both sides.
fn shadeSand(p: vec3f, n: vec3f, direction: vec3f, damp: f32, inWater: bool, cut: bool) -> vec3f {
  let grain = valueNoise(p * 900.0);
  let albedo = vec3f(0.78, 0.66, 0.47) * (0.85 + 0.3 * grain) * mix(1.0, 0.62, damp);
  let light = solidLight(p, n, inWater, 1.0, 1.0);
  let film = select(smoothstep(0.55, 0.97, damp), 0.0, inWater || cut);
  if (film <= 0.0) { return albedo * light.diffuse; }
  // The film follows the ripples of the sand, less and less as it sinks between the grains.
  let bump = noiseSlope(p, 120.0) * 0.0004 * (1.3 - film);
  let m = normalize(n - (bump - dot(bump, n) * n));
  let v = -direction;
  let rough = mix(0.5, 0.12, film); let alpha = rough * rough;
  let specular = envBrdf(vec3f(0.02), rough, clamp(dot(m, v), 1e-3, 1.0)) * film;
  var lit = albedo * (1.0 - specular) * light.diffuse + glossyRadiance(reflect(direction, m), alpha) * specular;
  if (F.sunLight.w > 0.5) { lit += light.sun * PI * 0.02 * film * ggxLobe(m, v, light.toward, alpha); }
  return lit;
}
// P10 wave maker: a vertical plate across the tank's left end, its wet face at tank.min.x + offset; the space behind it
// is prescribed solid (no water to draw). Light grey acrylic, matte with a touch of gloss.
fn plateLo() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x - F.waveMaker.y, F.tankMin.y, F.tankMin.z); }
fn plateHi() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x, F.tankMax.y, F.tankMax.z); }
fn plateHit(origin: vec3f, direction: vec3f) -> f32 {
  if (!USES_BOXES || F.waveMaker.z < 0.5) { return 1e9; }
  let t = boxHit(origin, direction, plateLo(), plateHi());
  return select(1e9, t.x, t.y > max(t.x, 0.0) && t.x > 1e-5);
}
fn shadePlate(p: vec3f, direction: vec3f) -> vec3f {
  if (!USES_BOXES) { return vec3f(0.0); }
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
  for (var i = 0u; i < obstacleTotal(); i++) {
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
  if (insideRock(p, margin)) { return i32(ROCK_ID); }
  for (var i = 0u; i < obstacleTotal(); i++) {
    let sd = obstacleSignedDist(i, p);
    if (sd <= margin) {
      let score = abs(sd);
      if (score < bestDist) { bestDist = score; best = i32(i); }
    }
  }
  return best;
}
fn shadeObstacle(i: u32, p: vec3f, direction: vec3f, waterBefore: bool) -> vec3f {
  if (ROCKY && i == ROCK_ID) { return shadeRock(p, direction, waterBefore); }
  if (!USES_BOXES) { return vec3f(0.0); }
  let half = F.obstacles[3u * i + 1u].xyz;
  let rot = F.obstacles[3u * i + 2u];
  let q = obstacleLocal(i, p);
  let slack = half - abs(q);
  var n: vec3f;
  let cut = min(slack.x, min(slack.y, slack.z)) > 0.6 * F.volumeMin.w; // by a pane
  if (cut) { n = paneNormal(p); }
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
  // Cut by a pane or flat against it, nothing comes between: that side is dry, whatever the water at the same height.
  let gap = min(abs(p - F.tankMin.xyz), abs(F.tankMax.xyz - p));
  let pressed = dot(vec2f(gap.x, gap.z) * abs(n.xz), vec2f(1.0)) < 0.001 && abs(n.y) < 0.1;
  let inWater = waterBefore && !cut && !pressed;
  let mat = obstacleMaterial(i);
  if (mat == 2u) {
    // Dark wet slate: crisp contrast behind foam, bubbles and caustics.
    let cleft = fbm(q * 28.0 + vec3f(0.0, 3.1, 0.0));
    let layer = valueNoise(vec3f(q.xz * 22.0, q.y * 120.0));
    let base = vec3f(0.11, 0.12, 0.14) * (0.82 + 0.36 * cleft) * (0.9 + 0.2 * layer);
    let albedo = base * select(1.0, 0.52, inWater);
    return shadeWall(p, n, -direction, albedo, 0.0, select(0.58, 0.16, inWater), inWater);
  }
  if (mat == 3u) {
    // White glazed ceramic / pool mosaic: reveals chromatic RGB caustic filaments.
    let uv = select(select(q.xy, q.xz, abs(n.y) > 0.5), q.yz, abs(n.x) > 0.5);
    let cell = fract(uv / 0.035);
    let tile = step(0.055, cell.x) * step(0.055, cell.y) * step(cell.x, 0.945) * step(cell.y, 0.945);
    let glaze = mix(vec3f(0.68, 0.70, 0.72), vec3f(0.90, 0.91, 0.89), tile);
    return shadeWall(p, n, -direction, glaze, 0.0, mix(0.65, 0.14, tile), inWater);
  }
  if (mat == 4u) {
    // Frosted sea-green dielectric glass / acrylic with rim sheen and LED edge glow.
    let grain = valueNoise(p * 420.0);
    let rough = 0.34 + 0.08 * grain;
    let base = vec3f(0.72, 0.86, 0.84) * (0.93 + 0.14 * grain);
    let fresnel = dielectricFresnel(max(dot(-direction, n), 0.0), select(1.0, WATER_IOR, inWater), 1.49);
    let room = glossyRadiance(reflect(direction, n), rough * rough);
    let back = solidLight(p, n, inWater, 1.0, 1.0).diffuse * 0.85 + glassLit(p) * 0.55;
    return base * back * (1.0 - fresnel * 0.65) + room * (0.18 + 0.82 * fresnel) * 0.55;
  }
  if (mat == 5u) {
    // Brushed metallic brass with subtle anisotropic grain.
    let streak = valueNoise(vec3f(q.x * 160.0, q.y * 28.0, q.z * 160.0));
    let rough = 0.24 + 0.10 * streak;
    let brass = vec3f(0.86, 0.67, 0.30) * (0.94 + 0.12 * streak);
    return shadeWall(p, n, -direction, brass, 1.0, rough, inWater);
  }
  // Sand: warm grains, darker once wet (below the water it was drawn through).
  var damp = select(0.0, 1.0, inWater);
  if (beachOn() && !inWater && i == 0u) { damp = beachFilm(q, p.z); }
  if (topsOn() && !inWater) { damp = topFilm(p, n); }
  if (F.obstacles[3u * i].w < -0.5) { // K8: the gate, red paint
    return vec3f(0.55, 0.09, 0.05) * (0.98 + 0.045 * valueNoise(p * 900.0)) * solidLight(p, n, inWater, 1.0, 1.0).diffuse;
  }
  return shadeSand(p, n, direction, damp, inWater, cut || pressed);
}
fn solidHit(origin: vec3f, direction: vec3f) -> f32 { return min(rockHit(origin, direction), min(plateHit(origin, direction), obstacleHit(origin, direction))); }
fn shadeSolid(p: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  if (!USES_BOXES && !ROCKY) { return vec3f(0.0); }
  let i = insideObstacle(p, 1e-3);
  if (i >= 0 && !(F.waveMaker.z > 0.5 && all(p >= plateLo() - 1e-4) && all(p <= plateHi() + 1e-4))) { return shadeObstacle(u32(i), p, direction, inWater); }
  return shadePlate(p, direction);
}
// Desk scene: the world's floor is the table, and its glass aquarium walls are fixed boxes marked as glass.
fn deskFloor() -> bool { return USES_OPEN && F.obstacleCount.y > 0.5; }
fn obstacleGlass(i: u32) -> bool { return USES_BOXES && i < MAX_OBSTACLES && abs(F.obstacles[3u * i].w - 1.0) < 0.25; }
fn obstacleMaterial(i: u32) -> u32 { return u32(round(F.obstacles[3u * i].w)); }
// A ray through the aquarium's glass (V1): bent where it goes in and where it comes out, and turned back inside by total
// reflection as often as it takes. That is what shows a thick pane: its cut edges carry light down centimetres of glass
// and come out green, its corners double the water behind, its faces hold two reflections of the room. A ray sent straight
// on, as before, left no edge to see and made the water look like a block of jelly.
struct GlassPass { origin: vec3f, direction: vec3f, reflected: vec3f, transmittance: vec3f, inWater: bool }
struct GlassFace { normal: vec3f, t: f32, box: u32 }
const GLASS_IOR = 1.5;
// Per metre: soda-lime glass lets green and some blue through, its iron takes the red (visual choice, not a measurement).
// The faces stay nearly clear; light carried along the pane by total reflection comes out of the cut edge blue-green.
const GLASS_ABSORB = vec3f(5.0, 1.1, 1.7);
const GLASS_EDGE_DEPTH = 2.4; // the edge's colour is that of this many times the glass the ray crossed there
const GLASS_EDGE_LIGHT = vec3f(0.05, 0.24, 0.19); // visual choice
const GLASS_BOUNCES = 5; // total reflections followed inside the glass
const GLASS_ARRIS = 0.0009; // m: width of the polished bevel along a free edge
// The face of box i that the point p on its surface belongs to, outwards.
fn glassFace(i: u32, p: vec3f) -> vec3f {
  let gap = abs(abs(obstacleLocal(i, p)) - F.obstacles[3u * i + 1u].xyz);
  let side = sign(obstacleLocal(i, p));
  var face = vec3f(0.0, 0.0, side.z);
  if (gap.x <= gap.y && gap.x <= gap.z) { face = vec3f(side.x, 0.0, 0.0); }
  else if (gap.y <= gap.z) { face = vec3f(0.0, side.y, 0.0); }
  return quatRotate(F.obstacles[3u * i + 2u], face);
}
fn inGlass(p: vec3f) -> bool {
  for (var k = 0u; k < obstacleTotal(); k++) {
    if (obstacleGlass(k) && obstacleSignedDist(k, p) <= 0.0) { return true; }
  }
  return false;
}
// Where a ray inside the glass leaves it. The walls touch or overlap at the corners: they are one piece of glass.
fn glassExit(p: vec3f, direction: vec3f) -> GlassFace {
  var out = GlassFace(vec3f(0.0, 1.0, 0.0), 0.0, 0u);
  var last = 0u;
  for (var round = 0; round < 2; round++) {
    for (var k = 0u; k < obstacleTotal(); k++) {
      if (!obstacleGlass(k)) { continue; }
      let half = F.obstacles[3u * k + 1u].xyz;
      let span = boxHit(obstacleLocal(k, p), quatRotate(quatConj(F.obstacles[3u * k + 2u]), direction), -half, half);
      if (span.y > max(span.x, 0.0) && span.x <= out.t + 5e-4 && span.y > out.t) { out.t = span.y; last = k; }
    }
  }
  out.normal = glassFace(last, p + direction * out.t);
  out.box = last;
  return out;
}
// Share of the pixel on the bevel of a free edge near p, on the face of normal n of box i, and the bevel's own normal.
fn glassArris(i: u32, p: vec3f, n: vec3f) -> vec4f {
  let local = obstacleLocal(i, p);
  let half = F.obstacles[3u * i + 1u].xyz;
  let q = F.obstacles[3u * i + 2u];
  let pixel = max(distance(p, F.eye.xyz) * 2.0 * F.invProj[1][1] * F.viewport.w, 1e-5);
  var best = vec4f(n, 0.0);
  var beyond = p;
  for (var a = 0; a < 3; a++) {
    let out = quatRotate(q, axisVector(a) * sign(local[a]));
    if (abs(dot(out, n)) > 0.5) { continue; }
    let gap = half[a] - abs(local[a]);
    let share = clamp((GLASS_ARRIS - gap) / pixel + 0.5, 0.0, 1.0) * min(GLASS_ARRIS / pixel, 1.0);
    if (share > best.w) { best = vec4f(normalize(n + out), share); beyond = p + out * (gap + 0.002) - n * 0.001; }
  }
  // No edge at the foot of the glass, nor where the next wall goes on.
  if (best.w <= 0.0 || p.y - F.tankMin.y < 0.002 || inGlass(beyond)) { best.w = 0.0; }
  return best;
}
fn axisVector(a: i32) -> vec3f { return vec3f(f32(a == 0), f32(a == 1), f32(a == 2)); }
// What gives a used pane away (V1): drops of hard water dried where splashes reach, under the rim, and a faint uneven
// film. Share of the light the face stops at p and sends back white. All of it procedural, and fixed to the glass.
fn glassMarks(p: vec3f, n: vec3f, top: f32) -> f32 {
  if (abs(n.y) > 0.5) { return 0.0; }
  let at = vec2f(select(p.x, p.z, abs(n.x) > 0.5), p.y);
  let face = dot(n, vec3f(3.1, 0.0, 7.7)) + floor(dot(p, abs(n)) * 200.0);
  let pixel = max(distance(p, F.eye.xyz) * 2.0 * F.invProj[1][1] * F.viewport.w, 1e-5);
  let splashed = 1.0 - smoothstep(0.004, 0.034, top - p.y);
  var mark = 0.03 * valueNoise(vec3f(at * vec2f(60.0, 34.0), face));
  for (var k = 0; k < 2; k++) {
    let size = select(0.0056, 0.0032, k == 1);
    let cell = floor(at / size + f32(k) * 0.37);
    let seed = vec3f(cell, face + 11.0 * f32(k));
    if (hash3(seed) > 0.05 + 0.33 * splashed) { continue; }
    let radius = size * mix(0.07, 0.20, hash3(seed + 5.3));
    let centre = mix(vec2f(0.26), vec2f(0.74), vec2f(hash3(seed + 1.7), hash3(seed + 3.1)));
    let away = (length((fract(at / size + f32(k) * 0.37) - centre) * vec2f(1.0, 0.86)) * size - radius) / max(pixel, 1.5e-4);
    let inside = clamp(0.5 - away, 0.0, 1.0);
    let ring = inside * clamp(1.0 + away * max(pixel, 1.5e-4) / (0.28 * radius), 0.0, 1.0);
    mark = max(mark, (0.03 * inside + 0.13 * ring) * mix(0.35, 1.0, splashed) * min(1.0, 2.0 * radius / pixel));
  }
  return mark;
}
// Drawn glass is not optically flat: a few thousandths of a radian, over centimetres, make reflections and what is
// behind swim as the eye moves.
fn glassWave(p: vec3f, n: vec3f) -> vec3f {
  let across = sin(p.zxy * vec3f(83.0, 71.0, 97.0) + 2.0 * sin(p.yzx * vec3f(41.0, 53.0, 37.0) + vec3f(1.1, 4.0, 2.3)));
  return normalize(n + 0.004 * (across - n * dot(across, n)));
}
// The lamps in the water shine into the glass too, and what total reflection keeps there only comes out where the pane
// ends or is not smooth: its cut edges, its joints and the drops dried on it glow in the lamps' colours, the faces do
// not. It travels far, so it fades slowly with the distance to the lamp (visual choice).
fn glassLit(p: vec3f) -> vec3f {
  var lit = vec3f(0.0);
  for (var k = 0u; k < waterLightCount(); k++) {
    let lamp = F.waterLights[3u * k + 2u];
    let away = waterLightSource(k, p) - p;
    lit += lamp.rgb * lamp.w / (1.0 + dot(away, away) / 0.0144);
  }
  return lit;
}
fn throughGlassObstacle(i: u32, p: vec3f, direction: vec3f, inWater: bool) -> GlassPass {
  if (!USES_BOXES) { return GlassPass(); }
  let flat = glassFace(i, p);
  var n = glassWave(p, flat);
  let top = F.obstacles[3u * i].y + F.obstacles[3u * i + 1u].y;
  let n1 = select(1.0, WATER_IOR, inWater);
  let lit = glassLit(p);
  // A5: water drops and wet trails on the outer vertical glass faces only (never on inner or top faces).
  var gw = GlassWater(0.0, 0.0, n, 0.0, 0.0);
  if (!inWater) {
    let gFace = glassFaceAt(p, flat);
    if (gFace >= 0) {
      gw = glassWaterAt(u32(gFace), p, flat, direction, distance(p, F.eye.xyz));
      if (gw.cover > 0.0) { n = normalize(mix(n, gw.normal, gw.cover)); }
    }
  }
  let entryIor = mix(GLASS_IOR, WATER_IOR, gw.cover);
  let entry = interfaceFresnel(abs(dot(direction, n)), n1, entryIor);
  // The bevel mirrors another part of the room and lets little through: the bright line along a polished edge.
  let bevel = glassArris(i, p, flat);
  let room = environmentRadiance(reflect(direction, select(n, bevel.xyz, bevel.w > 0.3)));
  let entryRoom = mix(room, deskDaylight(room), gw.cover);
  var reflected = mix(entryRoom * entry, room * 0.35 + ambientGlass(flat) + 1.2 * lit, bevel.w);
  var through = (1.0 - entry) * (1.0 - 0.75 * bevel.w);
  if (gw.cover > 0.0) {
    // Curved droplet rim catches skylight and internal glass lamp light; water absorbs almost nothing over a millimetre.
    let dropRim = pow(1.0 - max(dot(gw.normal, flat), 0.0), 0.65);
    reflected += through * gw.cover * (0.35 * lit + 0.10 * dropRim * diffuseLight(gw.normal) + F.glow.rgb * F.glow.w * gw.light * gw.height * 8.0);
  } else if (gw.damp > 0.0) {
    // Faint glossy wet streak left behind a sliding drop while it dries.
    reflected += through * 0.045 * gw.damp * (room + 0.3 * lit);
  }
  if (flat.y > 0.5) { reflected += through * lit * 0.5; }
  if (!inWater) {
    let marks = glassMarks(p, flat, top) * (1.0 - 0.85 * max(gw.cover, gw.damp));
    reflected += through * marks * (diffuseLight(flat) + lit); through *= 1.0 - marks;
  }
  var at = p - flat * 2e-5;
  var ray = refract(direction, n * -sign(dot(direction, n)), n1 / GLASS_IOR);
  if (dot(ray, ray) < 1e-8) { ray = direction; }
  var path = 0.0;
  var joined = false;
  var box = i;
  for (var bounce = 0; bounce < GLASS_BOUNCES; bounce++) {
    let face = glassExit(at, ray);
    // From one wall into the next: through the silicone that holds them, milky and clear at once.
    if (face.box != box && !joined) {
      joined = true;
      reflected += through * (0.3 * diffuseLight(flat) * vec3f(0.80, 0.94, 0.92) + 0.8 * lit); through *= 0.6;
    }
    box = face.box;
    path += face.t * select(GLASS_EDGE_DEPTH, 1.0, bounce == 0 && abs(dot(face.normal, flat)) > 0.9);
    let leaving = at + ray * face.t;
    let tint = exp(-GLASS_ABSORB * path);
    // The foot of the glass stands on the wood, seen through it.
    if (leaving.y <= F.tankMin.y + 1e-3) {
      return GlassPass(vec3f(leaving.x, F.tankMin.y + 2e-4, leaving.z), ray, reflected, through * tint, false);
    }
    let water = wet(leaving + face.normal * 0.25 * F.volumeMin.w);
    // A5: droplets on the far pane's outer face, seen through the tank from behind.
    var exitNormal = face.normal;
    var gwExit = GlassWater(0.0, 0.0, face.normal, 0.0, 0.0);
    if (!water) {
      let exitFace = glassFaceAt(leaving, face.normal);
      if (exitFace >= 0) {
        gwExit = glassWaterAt(u32(exitFace), leaving, face.normal, ray, distance(leaving, F.eye.xyz));
        if (gwExit.cover > 0.0) { exitNormal = normalize(mix(face.normal, gwExit.normal, gwExit.cover)); }
      }
    }
    let n2 = select(1.0, WATER_IOR, water);
    let bent = refract(ray, -exitNormal, GLASS_IOR / n2);
    if (dot(bent, bent) < 1e-8) {
      ray = reflect(ray, exitNormal);
      at = leaving - face.normal * 2e-5;
      continue;
    }
    let exit = interfaceFresnel(abs(dot(ray, exitNormal)), GLASS_IOR, n2);
    // Through two parallel faces, the second gives the room's reflection again, tinted by both crossings.
    // Down centimetres of glass the room's own light has gone green too: what lights a cut edge even before a dark wall.
    if (bounce > 0) { reflected += through * (0.8 * tint * lit + GLASS_EDGE_LIGHT * diffuseLight(flat) * (1.0 - exp(-12.0 * path))); }
    if (bounce == 0 && dot(face.normal, flat) < -0.9) { reflected += room * exit * through * through * tint * tint; }
    if (gwExit.cover > 0.0) {
      let backRim = pow(1.0 - max(dot(gwExit.normal, face.normal), 0.0), 0.65);
      let backRoom = deskDaylight(environmentRadiance(reflect(ray, -exitNormal)));
      reflected += through * tint * gwExit.cover * (0.30 * exit * backRoom + 0.25 * lit + 0.09 * backRim * diffuseLight(gwExit.normal) + F.glow.rgb * F.glow.w * gwExit.light * gwExit.height * 8.0);
    } else if (gwExit.damp > 0.0) {
      reflected += through * tint * 0.03 * gwExit.damp * (diffuseLight(face.normal) + 0.3 * lit);
    }
    return GlassPass(leaving + bent * 2e-4, normalize(bent), reflected, through * (1.0 - exit) * tint, water);
  }
  // Light that never got out: the glow of the glass itself.
  return GlassPass(at, ray, reflected + through * (ambientGlass(flat) + 0.5 * lit), vec3f(0.0), false);
}
// What the room sends into glass from everywhere, seen through a few centimetres of it.
fn ambientGlass(n: vec3f) -> vec3f { return 0.6 * diffuseLight(n) * exp(-GLASS_ABSORB * 0.12); }
// Soft visibility of the light from p through the bodies (penumbra from the closest approach along the ray). A
// transparent object lets most of the light through (its focusing is not drawn).
fn bodyShadow(p: vec3f, light: vec3f) -> f32 { return bodyShadowExcept(p, light, 0xffffffffu); }
fn bodyShadowExcept(p: vec3f, light: vec3f, skip: u32) -> f32 { return bodyShadowWithin(p, light, skip, 1e9); }
// From a light no farther than `reach`: what is behind it casts no shadow.
fn bodyShadowWithin(p: vec3f, light: vec3f, skip: u32, reach: f32) -> f32 {
  var visibility = 1.0;
  for (var i = 0u; i < bodyCount(); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || i == skip) { continue; }
    let clear = 0.7 * bodyLookOf(i).transmission;
    var seen = 1.0;
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let span = sphereSpan(p, light, c, 2.0 * SHAPE_BOUND * r);
    if (span.x > span.y || span.y <= 0.0 || span.x >= reach) { continue; }
    let visual = bodyVisual(b);
    var t = max(span.x, 0.002);
    for (var k = 0; k < 32; k++) {
      let d = shapeDistance(visual, bodyLocal(i, p + light * t)) * r * (1.0 - length(poses[i].squash.xyz));
      seen = min(seen, clamp(4.0 * d / t, 0.0, 1.0));
      if (d < 0.001 * r) { seen = 0.0; break; }
      t += max(d, 0.01 * r);
      if (t > span.y || t > reach) { break; }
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
// What a pattern paints at a point: albedo (or F0 for a metal), roughness, bump (gradient of the relief, in body
// radii per radius, body frame) that tilts the normal, and metallic override.
struct Surface { albedo: vec3f, roughness: f32, bump: vec3f, metallic: f32 }
// Material of a shape point: 0 duck body (scene colour), 1 beak, 2 eye, 3 oak (scene colour, rings), 4 stone (scene colour, grain),
// 5 buoy red band & beacon, 6 buoy dark iron keel, 7 paddlewheel brass hub.
// A sphere carries the pattern of its material; q is in body radii, body frame.
fn shapeSurface(b: Body, look: Look, visual: u32, q: vec3f) -> Surface {
  let scale = bodyRadius(b) / 0.025; // patterns are authored for a 2.5 cm ball: q x scale is in 2.5 cm units
  var pattern = look.pattern;
  var beak = 0.0; var eye = 0.0; var buoyRed = 0.0; var buoyKeel = 0.0; var hubBrass = 0.0;
  if (visual != 0u) {
    // M4: the parts' boundaries (beak, eyes, buoy stripes, wheel hub) follow the trilinear half-level of each part's indicator.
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
      buoyRed += select(0.0, w, id == 5u); buoyKeel += select(0.0, w, id == 6u); hubBrass += select(0.0, w, id == 7u);
      if (w > nearestWeight) { nearestWeight = w; nearest = id; }
    }
    // The oak cube's and the pebble's baked parts paint them only when the object has no material (an aluminium cube
    // has the oak cube's shape).
    if (pattern == BAKED_PATTERN) { pattern = select(select(0u, 5u, nearest == 4u), 2u, nearest == 3u); }
  }
  let p = q * scale;
  var surface = Surface(b.colour.rgb, look.roughness, vec3f(0.0), look.metallic);
  if (pattern >= 1u && pattern <= 3u) { surface = woodSurface(b.colour.rgb, p, pattern, look.roughness); }
  else if (pattern == 4u) { surface = corkSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 5u) { surface = graniteSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 6u) { surface = iceSurface(b.colour.rgb, p, look.roughness); }
  else { surface.metallic = look.metallic; }
  let toBeak = smoothstep(0.4, 0.6, beak); let toEye = smoothstep(0.4, 0.6, eye);
  let toRed = smoothstep(0.4, 0.6, buoyRed); let toKeel = smoothstep(0.4, 0.6, buoyKeel); let toBrass = smoothstep(0.4, 0.6, hubBrass);
  surface = Surface(mix(surface.albedo, vec3f(0.9, 0.28, 0.03), toBeak), mix(surface.roughness, 0.35, toBeak), surface.bump * (1.0 - toBeak), mix(surface.metallic, 0.0, toBeak));
  surface = Surface(mix(surface.albedo, vec3f(0.01), toEye), mix(surface.roughness, 0.15, toEye), surface.bump * (1.0 - toEye), mix(surface.metallic, 0.0, toEye));
  surface = Surface(mix(surface.albedo, vec3f(0.76, 0.08, 0.05), toRed), mix(surface.roughness, 0.22, toRed), surface.bump * (1.0 - toRed), mix(surface.metallic, 0.0, toRed));
  surface = Surface(mix(surface.albedo, vec3f(0.14, 0.15, 0.17), toKeel), mix(surface.roughness, 0.34, toKeel), surface.bump * (1.0 - toKeel), mix(surface.metallic, 0.6, toKeel));
  return Surface(mix(surface.albedo, vec3f(0.84, 0.64, 0.28), toBrass), mix(surface.roughness, 0.24, toBrass), surface.bump * (1.0 - toBrass), mix(surface.metallic, 1.0, toBrass));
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
  return Surface(colour, clamp(roughness * mix(1.0, 0.8, latewood) + 0.15 * pores, 0.05, 1.0), grain, 0.0);
}
// Cork: a mottle of cells, dark lenticel pits sunk into the surface.
fn corkSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let mottle = fbm(q * 6.0);
  let pits = smoothstep(0.78, 0.86, valueNoise(q * 22.0));
  let colour = base * mix(0.78, 1.12, mottle) * (1.0 - 0.45 * pits) * (0.92 + 0.16 * valueNoise(q * 90.0));
  return Surface(colour, roughness, noiseSlope(q, 22.0) * 0.012 + noiseSlope(q, 90.0) * 0.002, 0.0);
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
  return Surface(colour * (0.9 + 0.2 * valueNoise(q * 140.0)), roughness * mix(1.0, 0.55, max(quartz, biotite)), relief, 0.0);
}
// Ice: clear, with a frost that roughens it in patches (its colour is the tint of the clear ice, its body transmits).
fn iceSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let frost = smoothstep(0.45, 0.75, fbm(q * 3.0));
  return Surface(base, mix(roughness, 0.45, frost), noiseSlope(q, 12.0) * 0.004 * frost, 0.0);
}

