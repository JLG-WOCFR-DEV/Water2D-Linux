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
@compute @workgroup_size(64)
fn updateWetness(@builtin(global_invocation_id) id: vec3u) {
  let texels = WET_LON * WET_LAT;
  if (id.x >= 8u * texels) { return; }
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
