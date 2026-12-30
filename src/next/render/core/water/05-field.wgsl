// ---------- water field ----------
const BOWL_FIELD_INSET = 2.0; // voxels
const VESSEL_FIELD_INSET = 0.25; // the vessel's wall mirrors the splat (01-density)
fn density(point: vec3f) -> f32 {
  var p = point;
  if (bowl()) {
    // The splat and the blur find no particle beyond the curved glass, and the field dips within two voxels of it (the
    // box tank mirrors the field at its panes instead, 01-density): near the glass the sphere reads it from just inside.
    let d = p - bowlCentre(); let r = length(d); let inner = bowlRadius() - BOWL_FIELD_INSET * F.volumeMin.w;
    if (r > inner) { p = bowlCentre() + d * (inner / r); }
  }
  if (vessel() && p.y < F.tankMax.y) {
    let middle = bowlCentre().xz; let d = p.xz - middle; let r = length(d); let inner = bowlRadius() - VESSEL_FIELD_INSET * F.volumeMin.w;
    if (r > inner) { let q = middle + d * (inner / r); p = vec3f(q.x, p.y, q.y); }
  }
  let uvw = (solverAt(p) - F.volumeMin.xyz) / (F.volumeMin.w * F.volumeDims.xyz);
  return textureSampleLevel(volume, clampSampler, uvw, 0.0).r;
}
// The voxels hold the water a finger past the piston's plate, which is thinner: none is drawn on its dry side.
fn wet(p: vec3f) -> bool { return !(USES_BOXES && F.waveMaker.z > 0.5 && p.x < plateLo().x) && density(p) > F.volumeDims.w; }
// Outward normal of the water (pointing to decreasing density).
fn waterNormal(p: vec3f) -> vec3f {
  let h = F.volumeMin.w;
  let g = vec3f(density(p + vec3f(h, 0, 0)) - density(p - vec3f(h, 0, 0)), density(p + vec3f(0, h, 0)) - density(p - vec3f(0, h, 0)),
    density(p + vec3f(0, 0, h)) - density(p - vec3f(0, 0, h)));
  let length2 = dot(g, g);
  return select(vec3f(0.0, 1.0, 0.0), -g / sqrt(length2), length2 > 1e-12);
}
// First crossing of the iso-level along [0, limit], leaving water if `inWater`, entering it otherwise; -1 if none.
fn marchSurface(origin: vec3f, direction: vec3f, limit: f32, inWater: bool) -> f32 {
  let stepMetres = 0.5 * F.volumeMin.w;
  var previous = 0.0;
  for (var i = 1u; i < 1024u; i++) {
    let t = min(f32(i) * stepMetres, limit);
    if (wet(origin + direction * t) != inWater) {
      var lo = previous; var hi = t;
      for (var k = 0; k < 6; k++) {
        let mid = 0.5 * (lo + hi);
        if (wet(origin + direction * mid) != inWater) { hi = mid; } else { lo = mid; }
      }
      return hi;
    }
    if (t >= limit) { break; }
    previous = t;
  }
  return -1.0;
}
// The oil tracer samples the already two-voxel-blurred density once per voxel, with the same six
// bisections. The half-voxel marcher above remains the exact path for every oil-free frame.
fn marchOilSurface(origin: vec3f, direction: vec3f, limit: f32, inWater: bool) -> f32 {
  let stepMetres = F.volumeMin.w;
  var previous = 0.0;
  for (var i = 1u; i < 1024u; i++) {
    let t = min(f32(i) * stepMetres, limit);
    if (wet(origin + direction * t) != inWater) {
      var lo = previous; var hi = t;
      for (var k = 0; k < 6; k++) {
        let mid = 0.5 * (lo + hi);
        if (wet(origin + direction * mid) != inWater) { hi = mid; } else { lo = mid; }
      }
      return hi;
    }
    if (t >= limit) { break; }
    previous = t;
  }
  return -1.0;
}
// P16c / R6: one invocation per material column, once per frame. The topmost majority-oil sheet's lower
// iso-fraction crossing is linearly interpolated between occupied cell centres (m.a >= 0.5), so 1-cell
// voids inside the oil sheet cannot reset `previous` to 0 and cause spurious height jumps.
// A height field cannot represent overhangs or multiple oil sheets: only the upper sheet is used for optics.
@compute @workgroup_size(8, 8)
fn buildOilColumns(@builtin(global_invocation_id) id: vec3u) {
  let d = vec3u(F.materialDims.xyz);
  if (id.x >= d.x || id.y >= d.z) { return; }
  var previous = 0.0; var prevY = -0.5; var hasPrev = false;
  var height = 0.0; var found = false;
  for (var y = 0u; y < d.y; y++) {
    let m = textureLoad(materials, vec3i(i32(id.x), i32(y), i32(id.y)), 0);
    if (m.a < 0.5) { continue; }
    let oil = m.r;
    let yCenter = f32(y) + 0.5;
    if (oil > 0.5 && previous <= 0.5) {
      let prevCenter = select(f32(y) - 0.5, prevY, hasPrev);
      let t = (0.5 - previous) / max(oil - previous, 1e-6);
      height = F.dyeOrigin.y + mix(prevCenter, yCenter, t) * F.dyeOrigin.w;
      found = true;
    }
    previous = oil;
    prevY = yCenter;
    hasPrev = true;
  }
  textureStore(oilColumnsOut, vec2i(id.xy), vec4f(height, select(0.0, 1.0, found), 0.0, 0.0));
  if (found) { atomicStore(&oilDraws[0], 0u); atomicStore(&oilDraws[4], 3u); }
}
fn oilColumn(p: vec3f) -> vec2f {
  return textureSampleLevel(oilColumns, clampSampler, (p.xz - F.dyeOrigin.xz) / (F.dyeOrigin.w * F.materialDims.xz), 0.0).rg;
}
fn oilAt(p: vec3f) -> bool { return materialsAt(solverLater(p)).r > 0.5; }
fn phaseIor(p: vec3f) -> f32 { return select(WATER_IOR, OIL_IOR, oilAt(p)); }
// Three safeguarded secants of the column surface. Reject dry columns and crossings at the free surface.
fn oilCrossing(origin: vec3f, direction: vec3f, limit: f32) -> f32 {
  let end = origin + direction * limit;
  let a = oilColumn(origin); let b = oilColumn(end);
  var lo = 0.0; var hi = limit; var flo = origin.y - a.x; var fhi = end.y - b.x;
  if (a.y < 0.99 || b.y < 0.99 || flo * fhi >= 0.0) { return -1.0; }
  for (var k = 0; k < 3; k++) {
    let t = mix(lo, hi, clamp(flo / (flo - fhi), 0.05, 0.95));
    let p = origin + direction * t; let column = oilColumn(p); let f = p.y - column.x;
    if (column.y < 0.99) { return -1.0; }
    if (f * flo > 0.0) { lo = t; flo = f; } else { hi = t; fhi = f; }
  }
  let t = mix(lo, hi, clamp(flo / (flo - fhi), 0.0, 1.0));
  let p = origin + direction * t;
  if (t < 0.1 * F.volumeMin.w || !wet(p)) { return -1.0; }
  return t;
}
// Match the normal to the column surface actually intersected: its height and four 2D neighbours replace
// six trilinear material-volume samples. Missing neighbouring columns extend the local height at the edge.
fn oilNormal(p: vec3f) -> vec3f {
  let h = 0.5 * F.dyeOrigin.w; let centre = oilColumn(p).x;
  let xp = oilColumn(p + vec3f(h, 0, 0)); let xm = oilColumn(p - vec3f(h, 0, 0));
  let zp = oilColumn(p + vec3f(0, 0, h)); let zm = oilColumn(p - vec3f(0, 0, h));
  let dx = (select(centre, xp.x, xp.y >= 0.99) - select(centre, xm.x, xm.y >= 0.99)) / (2.0 * h);
  let dz = (select(centre, zp.x, zp.y >= 0.99) - select(centre, zm.x, zm.y >= 0.99)) / (2.0 * h);
  return normalize(vec3f(dx, -1.0, dz));
}
// Water height above a floor point (column march refined by bisection), for the caustic estimate.
fn columnHeight(x: f32, z: f32) -> f32 {
  let stepMetres = 0.5 * F.volumeMin.w;
  let inside = clamp(vec2f(x, z), F.tankMin.xz + 0.5 * F.volumeMin.w, F.tankMax.xz - 0.5 * F.volumeMin.w);
  var lo = F.tankMin.y + 0.25 * F.volumeMin.w;
  for (var i = 0u; i < 256u; i++) {
    let hi = lo + stepMetres;
    if (hi >= F.tankMax.y) { return F.tankMax.y; }
    if (!wet(vec3f(inside.x, hi, inside.y))) {
      var a = lo; var b = hi;
      for (var k = 0; k < 8; k++) {
        let mid = 0.5 * (a + b);
        if (wet(vec3f(inside.x, mid, inside.y))) { a = mid; } else { b = mid; }
      }
      return 0.5 * (a + b);
    }
    lo = hi;
  }
  return lo;
}

