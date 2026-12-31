// ---------- A laser in the water: a beam a millimetre wide, or a fan of them ----------
// The light volume (15-light) has cells of about a centimetre: a beam would be lost in it. Its light is split in two, after
// M. Moroz, "Fast real-time volumetric fog caustics: R3V", 30 December 2026,
// https://michaelmoroz.github.io/Fast-Real-Time-Volumetric-Fog-Caustics-R3V/ (formulas; written anew here):
//  - the beam itself is integrated along the eye's ray in closed form, sharp at any distance; in a fan the light between
//    two neighbouring rays is spread evenly between them, so that waves draw their caustics in it;
//  - what the water scatters once more falls off as 1/h round the beam. The volume holds it blurred, K(h), without its peak;
//    the eye's ray adds the missing 1/h - K(h), which is nil from LASER_BLUR cells on.
// castLaser follows the rays through the drawn water, once a frame. Nothing here is read by the solver.
const LASER_RAYS = 64u;
const LASER_LEGS = 4u; // straight stretches of a ray in the water: mirrored under the surface and by the panes
const LASER_FAN_LEGS = 2u;
const LASER_BLUR = 3.0; // R of the article, in cells
const LASER_SPOT = 6.0; // irradiance over pi a spot tends to: beyond, the picture shows white anyway, and the glare drowns the tank
struct LaserPaths {
  points: array<vec4f, 320>, // per ray, LASER_LEGS + 1 places (tank frame, m), w: optical depth of the water up to there
  power: array<vec4f, 64>,   // per ray, the share of its light in each leg; 0: no such leg
}
@group(0) @binding(88) var<uniform> laser: LaserPaths;
@group(0) @binding(89) var<storage, read_write> laserOut: LaserPaths;

fn laserOn() -> bool { return USES_LASER && F.laserColour.w > 0.5; }
fn laserRays() -> u32 { return u32(F.laserColour.w + 0.5); }
fn laserPoint(ray: u32, k: u32) -> vec4f { return laser.points[ray * (LASER_LEGS + 1u) + k]; }

fn erfOf(x: f32) -> f32 {
  // S. Winitzki, "A handy approximation for the error function and its inverse", 2008: within 1.3e-4.
  let s = x * x; let a = 0.147;
  return sign(x) * sqrt(1.0 - exp(-s * (4.0 / PI + a * s) / (1.0 + a * s)));
}
// Light per metre across at the eye's ray, of a beam of unit power spread evenly from d1 to d2 and blurred by w.
fn laserSpread(d1: f32, d2: f32, w: f32) -> f32 {
  let wide = d1 - d2;
  if (abs(wide) < 0.05 * w) { let d = 0.5 * (d1 + d2); return exp(-0.5 * d * d / (w * w)) / (sqrt(2.0 * PI) * w); }
  return 0.5 * (erfOf(d1 / (sqrt(2.0) * w)) - erfOf(d2 / (sqrt(2.0) * w))) / wide;
}
// Half a pixel at this distance from the eye: a beam thinner than that is drawn as wide, and as much fainter.
fn laserWidth(distance: f32) -> f32 { return length(vec2f(F.laserAxis.w, 0.5 * distance * F.invProj[1][1] * 2.0 * F.viewport.w)); }

// Integrals over x of 1/h - K(h) and of x (1/h - K(h)), h^2 = d2 + x^2 (F0 and F1 of the article).
fn laserPeak(x: f32, d2: f32, blur: f32) -> vec2f {
  let e = d2 / (blur * blur); let y = x * x / (blur * blur); let u = e + y;
  return vec2f(
    asinh(x / sqrt(d2)) - x / blur * (3.75 - 5.0 * (e + y / 3.0) + 2.25 * (e * e + 2.0 * e * y / 3.0 + y * y / 5.0)),
    sqrt(d2 + x * x) - blur * u * (1.875 - 1.25 * u + 0.375 * u * u));
}
fn laserBlur() -> f32 { let c = lightCell(); return LASER_BLUR * max(c.x, max(c.y, c.z)); }
// The angle a leg takes up seen from a point at h from its line, z along it.
fn laserAngle(h: f32, z: f32, len: f32) -> f32 { return atan((len - z) / h) + atan(z / h); }

// Light sent to the eye along a water segment, by matter that scatters `matter` per metre.
fn laserAlong(origin: vec3f, direction: vec3f, travelled: f32, transmission: vec3f, matter: vec3f) -> vec3f {
  let n = laserRays(); let fan = n > 1u; let legs = select(LASER_LEGS, LASER_FAN_LEGS, fan);
  let perMetre = log(max(transmission, vec3f(1e-6))) / max(travelled, 1e-6);
  let before = distance(origin, F.eye.xyz); // close to the light's path: the eye looks straight in, but for the refraction
  var sharp = vec3f(0.0); var peak = vec3f(0.0);
  for (var k = 0u; k < legs; k++) {
    var a0 = vec3f(0.0); var u0 = vec3f(0.0); var d0 = 0.0; var power0 = 0.0; var len0 = 0.0; var depth0 = vec2f(0.0);
    for (var i = 0u; i < n; i++) {
      let begin = laserPoint(i, k); let to = laserPoint(i, k + 1u); let power = laser.power[i][k];
      let along = to.xyz - begin.xyz; let len = length(along); let u = along / max(len, 1e-6);
      let across = cross(direction, u); let sine = max(length(across), 1e-3);
      let d = dot(begin.xyz - origin, across) / sine;
      let depth = vec2f(begin.w, to.w);
      var share = 0.0; var a = begin.xyz; var way = u; var reach = len; var loss = depth; var other = d;
      if (!fan) { share = power; }
      else if (i > 0u && power > 0.0 && power0 > 0.0 && dot(u, u0) > 0.8) {
        share = 0.5 * (power + power0) / f32(n - 1u); other = d0;
      }
      let limit = 4.0 * laserWidth(before + travelled);
      let near = select(limit, max(limit, laserBlur()), !fan);
      if (share > 0.0 && len > 1e-5 && !((d > near && other > near) || (d < -near && other < -near))) {
        if (fan) {
          let f = clamp(d0 / select(d0 - d, 1e-9, abs(d0 - d) < 1e-9), 0.0, 1.0);
          a = mix(a0, begin.xyz, f); reach = mix(len0, len, f); way = normalize(mix(u0, u, f)); loss = mix(depth0, depth, f);
        }
        // Where the two rays pass closest: t along the eye's, s along the light's.
        let normal = cross(direction, way); let nn = max(dot(normal, normal), 1e-6); let off = a - origin;
        let t = dot(cross(off, way), normal) / nn; let s = dot(cross(off, direction), normal) / nn;
        let w = laserWidth(before + clamp(t, 0.0, travelled));
        let slant = max(sqrt(nn), 2.0 * w / reach); // looked at from its end, a beam is no longer than it is
        if (t > 0.0 && t < travelled && s > 0.0 && s < reach) {
          let kept = exp(perMetre * t - mix(loss.x, loss.y, s / reach));
          sharp += kept * (share * laserSpread(other, d, w) / slant * phase(dot(way, -direction), F.lightMedium.w));
        }
        if (!fan) {
          // The peak of the light scattered twice, which the volume has not: in two halves, the rest being linear in each.
          let blur = laserBlur(); let d2 = d * d + w * w; let widest = blur * blur - d2;
          if (widest > 0.0) {
            let half = sqrt(widest);
            let lo = max(-half, -t * slant); let hi = min(half, (travelled - t) * slant);
            let cosine = dot(direction, way);
            for (var side = 0u; side < 2u; side++) {
              let x0 = select(max(lo, 0.0), lo, side == 0u); let x1 = select(hi, min(hi, 0.0), side == 0u);
              if (x1 <= x0) { continue; }
              var ends = array<vec3f, 2>();
              for (var j = 0u; j < 2u; j++) {
                let x = select(x0, x1, j == 1u); let z = s + x / slant * cosine; let h = sqrt(d2 + x * x);
                ends[j] = exp(perMetre * (t + x / slant) - mix(loss.x, loss.y, clamp(z / reach, 0.0, 1.0))) * laserAngle(h, z, reach);
              }
              let slope = (ends[1] - ends[0]) / (x1 - x0); let level = ends[0] - slope * x0;
              let area = laserPeak(x1, d2, blur) - laserPeak(x0, d2, blur);
              peak += max(level * area.x + slope * area.y, vec3f(0.0)) * (power / slant);
            }
          }
        }
      }
      a0 = begin.xyz; u0 = u; d0 = d; power0 = power; len0 = len; depth0 = depth;
    }
  }
  return F.laserColour.rgb * matter * (sharp + peak * F.lightMedium.rgb / (16.0 * PI * PI));
}
// Irradiance over pi on a surface in the water, where a beam meets it.
fn laserOnSurface(p: vec3f, n: vec3f) -> vec3f {
  if (!laserOn()) { return vec3f(0.0); }
  let rays = laserRays(); let fan = rays > 1u; let legs = select(LASER_LEGS, LASER_FAN_LEGS, fan);
  let w = laserWidth(distance(p, F.eye.xyz));
  var sum = 0.0;
  for (var k = 0u; k < legs; k++) {
    var q0 = vec3f(0.0); var u0 = vec3f(0.0); var power0 = 0.0;
    for (var i = 0u; i < rays; i++) {
      let begin = laserPoint(i, k); let to = laserPoint(i, k + 1u); let power = laser.power[i][k];
      let len = distance(begin.xyz, to.xyz); let u = (to.xyz - begin.xyz) / max(len, 1e-6);
      let z = dot(p - begin.xyz, u); let q = begin.xyz + u * z - p; // from the surface to the beam, across it
      let facing = max(-dot(u, n), 0.0) * exp(-mix(begin.w, to.w, clamp(z / max(len, 1e-6), 0.0, 1.0)));
      let within = z > 0.0 && z < len + 4.0 * w && power > 0.0;
      if (within && !fan) { sum += power * facing * exp(-0.5 * dot(q, q) / (w * w)) / (2.0 * PI * w * w); }
      if (within && i > 0u && power0 > 0.0 && dot(u, u0) > 0.8) {
        // Between two rays: even from one to the other, a beam's width across.
        let side = q - q0; let wide = length(side); let e = side / max(wide, 1e-7);
        let out = q - e * dot(q, e);
        let level = exp(-0.5 * dot(out, out) / (w * w)) / (sqrt(2.0 * PI) * w);
        sum += 0.5 * (power + power0) / f32(rays - 1u) * facing * level * laserSpread(dot(q, e), dot(q0, e), w);
      }
      q0 = q; u0 = u; power0 = select(0.0, power, z > 0.0);
    }
  }
  let lit = F.laserColour.rgb * (sum / PI);
  return lit / (1.0 + max(lit.r, max(lit.g, lit.b)) / LASER_SPOT);
}
// What the water scatters of the beam, at a cell: blurred, K(h) in place of 1/h.
fn laserHalo(p: vec3f) -> vec3f {
  let n = laserRays(); let fan = n > 1u; let legs = select(LASER_LEGS, LASER_FAN_LEGS, fan);
  let skip = select(1u, 4u, fan); // a fan is smooth at this scale: one ray in four stands for its neighbours
  let blur = laserBlur(); var sum = 0.0;
  for (var i = 0u; i < n; i += skip) {
    for (var k = 0u; k < legs; k++) {
      let power = laser.power[i][k];
      if (power <= 0.0) { break; }
      let begin = laserPoint(i, k); let to = laserPoint(i, k + 1u);
      let len = max(distance(begin.xyz, to.xyz), 1e-6); let u = (to.xyz - begin.xyz) / len;
      let z = dot(p - begin.xyz, u); let h = max(length(p - begin.xyz - u * z), 1e-5);
      let y = h * h / (blur * blur);
      let falloff = select(1.0 / h, (3.75 - 5.0 * y + 2.25 * y * y) / blur, h < blur);
      sum += power * exp(-mix(begin.w, to.w, clamp(z / len, 0.0, 1.0))) * laserAngle(h, z, len) * falloff;
    }
  }
  return F.laserColour.rgb * F.lightMedium.rgb * (sum * f32(skip) / f32(n) / (4.0 * PI));
}

// ---------- the pointer ----------
const LASER_BODY = vec2f(0.08, 0.008); // length, radius (m)
fn laserHit(origin: vec3f, direction: vec3f) -> f32 {
  if (!lightOn() || !laserOn()) { return 1e9; }
  return cylinderHit(origin, direction, F.laserPlace.xyz - F.laserAxis.xyz * LASER_BODY.x, F.laserAxis.xyz, LASER_BODY.x, LASER_BODY.y);
}
fn shadeLaser(p: vec3f, direction: vec3f) -> vec3f {
  let off = p - F.laserPlace.xyz; let along = dot(off, F.laserAxis.xyz); let radial = off - along * F.laserAxis.xyz;
  var n = normalize(radial + vec3f(1e-7, 0.0, 0.0));
  if (length(radial) < 0.97 * LASER_BODY.y) {
    n = F.laserAxis.xyz * sign(along + 0.5 * LASER_BODY.x);
    if (along > -0.5 * LASER_BODY.x && length(radial) < 0.3 * LASER_BODY.y) { return normalize(F.laserColour.rgb + 1e-6) * 4.0; }
  }
  return shadeSurfacePbr(n, -direction, vec3f(0.16, 0.165, 0.17), 0.9, 0.38);
}

// ---------- its way through the water ----------
fn laserLoss(p: vec3f) -> f32 {
  var loss = F.absorb.rgb;
  if (F.dyeDims.w > 0.5) { let c = dyeAt(p); loss += INK_CYAN * c.r + INK_MAGENTA * c.g + INK_YELLOW * c.b; }
  if (F.materialDims.w > 0.5) { let m = materialsAt(p); loss += OIL_ABSORB * m.r + HONEY_ABSORB * m.g; }
  let colour = F.laserColour.rgb; // of one wavelength: one absorption, that of its colour
  return dot(loss, colour) / max(colour.r + colour.g + colour.b, 1e-6);
}
@compute @workgroup_size(1)
fn castLaser(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; let n = laserRays();
  if (i >= LASER_RAYS) { return; }
  var share = vec4f(0.0); var place = F.laserPlace.xyz; var depth = 0.0; var leg = 0u;
  let first = i * (LASER_LEGS + 1u);
  if (i < n) {
    let axis = F.laserAxis.xyz;
    // The fan opens in the upright plane of its axis, or along the tank when it points straight down.
    var side = vec3f(0.0, 1.0, 0.0) - axis * axis.y;
    if (dot(side, side) < 1e-3) { side = vec3f(1.0, 0.0, 0.0) - axis * axis.x; }
    side = normalize(side);
    let turn = select(0.0, (2.0 * f32(i) / f32(max(n, 2u) - 1u) - 1.0) * F.laserPlace.w, n > 1u);
    var direction = axis * cos(turn) + side * sin(turn);
    var origin = place; var power = 1.0;
    var box = tankSpan(origin, direction);
    if (box.x < box.y && box.y > 0.0) {
      let inside = box.x <= 0.0;
      if (bodyHit(origin, direction).x < box.x) { power = 0.0; }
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
      place = origin;
      let stride = 0.8 * F.volumeMin.w;
      for (var event = 0; event < 8 && power > 1e-3 && leg < LASER_LEGS; event++) {
        box = tankSpan(origin, direction);
        let limit = max(min(box.y, min(bodyHit(origin, direction).x, solidHit(origin, direction))), 0.0);
        let stopped = limit < box.y - 1e-5;
        var t = 0.0; var crossed = false;
        for (var step = 0; step < 240; step++) {
          var next = min(t + stride, limit);
          if (next < limit && wet(origin + direction * next) != inWater) {
            crossed = true;
            var lo = t;
            for (var k = 0; k < 10; k++) { let m = 0.5 * (lo + next); if (wet(origin + direction * m) != inWater) { next = m; } else { lo = m; } }
          }
          if (inWater) { depth += laserLoss(origin + direction * (0.5 * (t + next))) * (next - t); }
          t = next;
          if (crossed || t >= limit) { break; }
        }
        let p = origin + direction * t;
        if (inWater) {
          if (leg == 0u) { laserOut.points[first] = vec4f(place, 0.0); }
          share[leg] = power; leg++;
          laserOut.points[first + leg] = vec4f(p, depth);
        }
        if (crossed) {
          let outward = rippledNormal(p, waterNormal(p));
          var facing = select(outward, -outward, inWater);
          if (dot(facing, direction) > 0.0) { facing = -facing; }
          let n1 = select(1.0, WATER_IOR, inWater); let n2 = select(WATER_IOR, 1.0, inWater);
          let bent = refract(direction, facing, n1 / n2);
          if (dot(bent, bent) < 1e-8) { direction = reflect(direction, facing); }
          else if (inWater) { break; } // out of the water: nothing shows it in the air
          else { power *= 1.0 - interfaceFresnel(dot(-direction, facing), n1, n2); direction = normalize(bent); inWater = true; }
          place = p; origin = p + direction * 0.3 * F.volumeMin.w;
          continue;
        }
        if (stopped || !inWater || p.y <= F.tankMin.y + 1e-4) { break; }
        let inward = -tankFace(p);
        if (abs(dot(inward, direction)) > COS_CRITICAL) { break; }
        direction = reflect(direction, inward); origin = p + inward * 1e-4;
      }
    }
  }
  laserOut.power[i] = share;
}
