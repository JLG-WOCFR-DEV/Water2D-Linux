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
fn bowl() -> bool { return F.frameColour.w > 0.5; }
fn diorama() -> bool { return F.viewFlags.x > 0.5; }
fn vizMode() -> u32 { return u32(max(F.viewFlags.y, 0.0) + 0.5); }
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
fn outerLo() -> vec3f { return F.tankMin.xyz - F.tankMin.w; }
fn outerHi() -> vec3f { return F.tankMax.xyz + vec3f(F.tankMin.w, 0.0, F.tankMin.w); }
fn faceNormal(point: vec3f, lo: vec3f, hi: vec3f) -> vec3f {
  let distance = min(abs(point - lo), abs(hi - point));
  if (distance.x <= min(distance.y, distance.z)) { return vec3f(select(1.0, -1.0, abs(point.x - lo.x) < abs(hi.x - point.x)), 0.0, 0.0); }
  if (distance.y <= distance.z) { return vec3f(0.0, select(1.0, -1.0, abs(point.y - lo.y) < abs(hi.y - point.y)), 0.0); }
  return vec3f(0.0, 0.0, select(1.0, -1.0, abs(point.z - lo.z) < abs(hi.z - point.z)));
}
fn frameAtPoint(point: vec3f) -> bool {
  let edges = step(min(abs(point - outerLo()), abs(outerHi() - point)), vec3f(F.glass.z));
  return edges.x + edges.y + edges.z >= 2.0;
}
fn dielectricFresnel(cosine: f32, n1: f32, n2: f32) -> f32 {
  let r0 = pow((n1 - n2) / (n1 + n2), 2.0);
  return r0 + (1.0 - r0) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
}
