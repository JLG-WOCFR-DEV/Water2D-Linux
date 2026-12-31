// ---------- geometry ----------
fn boxHit(origin: vec3f, direction: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let inv = 1.0 / direction;
  let t0 = (lo - origin) * inv;
  let t1 = (hi - origin) * inv;
  let tMin = min(t0, t1);
  let tMax = max(t0, t1);
  return vec2f(max(max(tMin.x, tMin.y), tMin.z), min(min(tMax.x, tMax.y), tMax.z));
}
// Bocal rond: the tank is the glass sphere inscribed in the (cubic) tank bounds, its shell tankMin.w thick outwards.
// Written into the shader of each scene (index.ts, waterShader), so that a box tank compiles nothing of the round ones.
const TANK_SHAPE = 0u; // 0 box, 1 sphere, 2 cylinder
// What the picture may meet, a bit each (finalPicture.ts): the final picture is compiled for what its scene uses, or a first
// visit waits half a minute for the driver. Every other program keeps them all.
const USES = 255u;
const USES_BODIES = (USES & 1u) != 0u;
const USES_BOXES = (USES & 2u) != 0u; // fixed boxes and the wave maker's plate
const USES_LIGHTS = (USES & 4u) != 0u; // light in the water, LEDs, lamp, plankton
const USES_JETS = (USES & 8u) != 0u; // lit jets and nozzles
const USES_VIEWS = (USES & 16u) != 0u; // the solver's values in the water
const USES_LIQUIDS = (USES & 32u) != 0u; // dye, salt, oil, honey
const USES_OPEN = (USES & 64u) != 0u; // water without its glass box, the desk scenes
const USES_LASER = (USES & 128u) != 0u;
fn bowl() -> bool { return TANK_SHAPE == 1u; }
// K4, round vessel: an open upright cylinder of glass inscribed in the tank bounds, on a thick clear base.
fn vessel() -> bool { return TANK_SHAPE == 2u; }
fn insideVessel(p: vec3f) -> bool { let off = p.xz - bowlCentre().xz; return dot(off, off) < bowlRadius() * bowlRadius(); }
// From the inside's floor down to the table: the glass under the tank.
fn baseThickness() -> f32 { return F.tankMin.w * select(1.0, 2.5, vessel()); }
fn diorama() -> bool { return USES_OPEN && F.viewFlags.x > 0.5; }
// Left of the divider the water stays plain, for comparison.
var<private> plainSide: bool = false;
fn vizMode() -> u32 { if (!USES_VIEWS) { return 0u; } return select(u32(max(F.viewFlags.y, 0.0) + 0.5), 0u, plainSide); }
fn bowlCentre() -> vec3f { return 0.5 * (F.tankMin.xyz + F.tankMax.xyz); }
fn bowlRadius() -> f32 { return 0.5 * (F.tankMax.x - F.tankMin.x); }
// Near and far distances of the ray to a sphere; near > far when it misses.
fn sphereHit(origin: vec3f, direction: vec3f, centre: vec3f, radius: f32) -> vec2f {
  let oc = origin - centre;
  let b = dot(oc, direction);
  let h = b * b - (dot(oc, oc) - radius * radius);
  if (h < 0.0) { return vec2f(1.0, -1.0); }
  let s = sqrt(h);
  return vec2f(-b - s, -b + s);
}
// The same for an upright cylinder about the vessel's axis, between two heights.
fn vesselHit(origin: vec3f, direction: vec3f, radius: f32, lo: f32, hi: f32) -> vec2f {
  let oc = origin.xz - bowlCentre().xz;
  let a = dot(direction.xz, direction.xz); let b = dot(oc, direction.xz); let c = dot(oc, oc) - radius * radius;
  var span = vec2f(-1e9, 1e9);
  if (a > 1e-9) {
    let h = b * b - a * c;
    if (h < 0.0) { return vec2f(1.0, -1.0); }
    let s = sqrt(h); span = vec2f(-b - s, -b + s) / a;
  } else if (c > 0.0) { return vec2f(1.0, -1.0); }
  let t = (vec2f(lo, hi) - origin.y) / select(direction.y, 1e-9, abs(direction.y) < 1e-9);
  return vec2f(max(span.x, min(t.x, t.y)), min(span.y, max(t.x, t.y)));
}
// Where a ray is inside the tank, and the outward normal of the face it meets there.
fn tankSpan(origin: vec3f, direction: vec3f) -> vec2f {
  if (vessel()) { return vesselHit(origin, direction, bowlRadius(), F.tankMin.y, F.tankMax.y); }
  return boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
}
// K5: over the rim there is no glass, and the water is traced on through the air the solver holds: a cylinder as wide as
// the glass and the drawn water's edge, VESSEL_AIR high (VESSEL_HEADROOM_METRES, liquid/apic/layout.ts).
const VESSEL_AIR = 0.06;
fn vesselAir(origin: vec3f, direction: vec3f) -> vec2f {
  return vesselHit(origin, direction, bowlRadius() + F.tankMin.w + 1.5 * F.particle.w, F.tankMax.y, F.tankMax.y + VESSEL_AIR);
}
// Where a ray in the tank, or in the air over a round vessel, comes out of the two together. A line crosses the rim's
// height once: by the open top it goes from one to the other, anywhere else it stops there.
fn traceSpan(origin: vec3f, direction: vec3f) -> vec2f {
  if (!vessel()) { return tankSpan(origin, direction); }
  let rim = (F.tankMax.y - origin.y) / select(direction.y, 1e-9, abs(direction.y) < 1e-9);
  let above = origin.y > F.tankMax.y || (origin.y == F.tankMax.y && direction.y > 0.0);
  var span = tankSpan(origin, direction);
  if (above) { span = vesselAir(origin, direction); }
  if (rim < 0.0 || span.y < rim - 1e-5 || !insideVessel(origin + direction * rim)) { return span; }
  if (above) { return vec2f(span.x, max(rim, tankSpan(origin, direction).y)); }
  return vec2f(span.x, max(rim, vesselAir(origin, direction).y));
}
fn vesselFace(p: vec3f, lo: f32, radius: f32) -> vec3f {
  let off = p.xz - bowlCentre().xz; let r = max(length(off), 1e-6);
  let flat = min(abs(p.y - lo), abs(F.tankMax.y - p.y));
  if (abs(radius - r) < flat) { return vec3f(off.x / r, 0.0, off.y / r); }
  return vec3f(0.0, select(-1.0, 1.0, abs(p.y - lo) > abs(F.tankMax.y - p.y)), 0.0);
}
fn tankFace(p: vec3f) -> vec3f {
  if (vessel()) { return vesselFace(p, F.tankMin.y, bowlRadius()); }
  return faceNormal(p, F.tankMin.xyz, F.tankMax.xyz);
}
fn outerLo() -> vec3f { return F.tankMin.xyz - F.tankMin.w; }
fn outerHi() -> vec3f { return F.tankMax.xyz + vec3f(F.tankMin.w, 0.0, F.tankMin.w); }
fn faceNormal(point: vec3f, lo: vec3f, hi: vec3f) -> vec3f {
  let distance = min(abs(point - lo), abs(hi - point));
  if (distance.x <= min(distance.y, distance.z)) { return vec3f(select(1.0, -1.0, abs(point.x - lo.x) < abs(hi.x - point.x)), 0.0, 0.0); }
  if (distance.y <= distance.z) { return vec3f(0.0, select(1.0, -1.0, abs(point.y - lo.y) < abs(hi.y - point.y)), 0.0); }
  return vec3f(0.0, 0.0, select(1.0, -1.0, abs(point.z - lo.z) < abs(hi.z - point.z)));
}
// The pane a solid is cut by. Along the foot of the pane the floor is as near: it is not what one sees.
fn paneNormal(point: vec3f) -> vec3f {
  return faceNormal(vec3f(point.x, max(point.y, F.tankMin.y + 0.004), point.z), F.tankMin.xyz, F.tankMax.xyz);
}
fn frameAtPoint(point: vec3f) -> bool {
  let edges = step(min(abs(point - outerLo()), abs(outerHi() - point)), vec3f(F.glass.z));
  return edges.x + edges.y + edges.z >= 2.0;
}
// Exact unpolarised Fresnel for traced glass and liquid interfaces. Schlick with the incident
// cosine alone misses the rise towards the critical angle when leaving the denser medium.
fn interfaceFresnel(cosine: f32, n1: f32, n2: f32) -> f32 {
  let c = clamp(cosine, 0.0, 1.0); let sin2 = (n1 / n2) * (n1 / n2) * (1.0 - c * c);
  if (sin2 >= 1.0) { return 1.0; }
  let ct = sqrt(1.0 - sin2);
  let rs = (n1 * c - n2 * ct) / max(n1 * c + n2 * ct, 1e-8);
  let rp = (n2 * c - n1 * ct) / max(n2 * c + n1 * ct, 1e-8);
  return 0.5 * (rs * rs + rp * rp);
}
// Schlick for surface highlights and other single-lobe estimates.
fn dielectricFresnel(cosine: f32, n1: f32, n2: f32) -> f32 {
  let ratio = (n1 - n2) / (n1 + n2);
  let r0 = ratio * ratio;
  return r0 + (1.0 - r0) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
}

// O3 level marks: dark enamel ticks fired onto the front and back panes, as on a measuring jug, one per stepMetres
// (F.levelMarks.x) from the floor, longer every n-th (F.levelMarks.y) and numbered there in centimetres. Each scale
// stands at an x of the tank frame (F.levelScales). Coverage in [0, 1] at a point of the outer glass whose outward
// normal is n; the ticks keep at least about a pixel's width at any distance.
fn levelMarkCoverage(p: vec3f, n: vec3f) -> f32 {
  if (F.levelMarks.w < 0.5 || abs(n.z) < 0.5 || diorama() || bowl() || vessel()) { return 0.0; }
  let h = p.y - F.tankMin.y;
  let stepM = F.levelMarks.x;
  let k = round(h / stepM);
  if (k < 1.0 || k * stepM > F.tankMax.y - F.tankMin.y - 0.002) { return 0.0; }
  let px = max(distance(p, F.eye.xyz) * 2.0 * F.invProj[1][1] * F.viewport.w, 1e-5);
  let v = h - k * stepM;
  let major = (u32(k) % u32(max(F.levelMarks.y, 1.0))) == 0u;
  let halfLength = select(0.003, 0.0065, major);
  let line = max(0.00035, 0.5 * px);
  let facing = sign(n.z); // seen from behind, the scale reads the right way round as well
  var coverage = 0.0;
  for (var i = 0u; i < u32(F.levelMarks.z); i++) {
    let scale = F.levelScales[i / 2u];
    let odd = (i & 1u) == 1u;
    let u = facing * (p.x - select(scale.x, scale.z, odd));
    let tick = (1.0 - smoothstep(line, line + px, abs(v))) * (1.0 - smoothstep(halfLength, halfLength + px, abs(u)));
    coverage = max(coverage, tick);
    if (major) {
      let side = facing * select(scale.y, scale.w, odd);
      coverage = max(coverage, levelLabel(u, v, side, halfLength, u32(round(k * stepM * 100.0))));
    }
  }
  return coverage;
}
// A number of centimetres in a 3 x 5 pixel font, beside a tick (u along the pane, v up from the tick, metres).
fn levelLabel(u: f32, v: f32, side: f32, halfLength: f32, value: u32) -> f32 {
  let glyphs = array<u32, 10>(0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu);
  let pixel = 0.0013;
  let gap = 0.0022;
  var digits = 1u;
  if (value >= 10u) { digits = 2u; }
  if (value >= 100u) { digits = 3u; }
  let width = (4.0 * f32(digits) - 1.0) * pixel;
  var lx = u - (halfLength + gap);
  if (side < 0.0) { lx = u + halfLength + gap + width; }
  let ly = 2.5 * pixel - v;
  if (lx < 0.0 || lx >= width || ly < 0.0 || ly >= 5.0 * pixel) { return 0.0; }
  let d = u32(lx / (4.0 * pixel));
  let cx = lx - f32(d) * 4.0 * pixel;
  if (cx >= 3.0 * pixel) { return 0.0; }
  var digit = value;
  for (var j = d + 1u; j < digits; j++) { digit = digit / 10u; }
  digit = digit % 10u;
  let bit = 14u - (u32(ly / pixel) * 3u + u32(cx / pixel));
  return f32((glyphs[digit] >> bit) & 1u);
}
