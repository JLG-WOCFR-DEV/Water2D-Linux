// ---------- environment ----------
fn shIrradiance(n: vec3f) -> vec3f {
  let b = array<f32, 9>(0.282095, 0.488603 * n.y, 0.488603 * n.z, 0.488603 * n.x, 1.092548 * n.x * n.y, 1.092548 * n.y * n.z,
    0.315392 * (3.0 * n.z * n.z - 1.0), 1.092548 * n.x * n.z, 0.546274 * (n.x * n.x - n.y * n.y));
  var e = vec3f(0.0);
  for (var k = 0; k < 9; k++) { e += F.sh[k].xyz * b[k]; }
  return max(e, vec3f(0.0));
}
fn proceduralSky(d: vec3f) -> vec3f {
  let t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  return mix(vec3f(0.55, 0.5, 0.45), vec3f(0.75, 0.82, 0.92), t) + vec3f(4.0) * smoothstep(0.92, 0.97, dot(d, normalize(F.sun.xyz)));
}
// P4: the scene is drawn in the tank's frame (the camera carries the inverse motion), so water, bodies and refraction need
// no change; the room — panorama, irradiance, sun and table — stays put and is looked up in the world frame.
fn rotateYaw(v: vec3f, angle: f32) -> vec3f {
  let c = cos(angle); let s = sin(angle);
  return vec3f(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}
fn tankCentre() -> vec3f { return vec3f(0.5 * (F.tankMin.x + F.tankMax.x), 0.0, 0.5 * (F.tankMin.z + F.tankMax.z)); }
fn toWorldDir(d: vec3f) -> vec3f { return rotateYaw(d, F.tankMotion.w); }
fn toTankDir(d: vec3f) -> vec3f { return rotateYaw(d, -F.tankMotion.w); }
fn toWorldPoint(p: vec3f) -> vec3f { return rotateYaw(p - tankCentre(), F.tankMotion.w) + tankCentre() + F.tankMotion.xyz; }
fn toTankPoint(p: vec3f) -> vec3f { return rotateYaw(p - F.tankMotion.xyz - tankCentre(), -F.tankMotion.w) + tankCentre(); }
// P6: a movable sun over the panorama: a small bright disc (seen in reflections, picked up by the bloom) and a direct
// lambert term, both in the room's frame. Off (w = 0) the image is the panorama's alone, as before.
fn sunDisc(worldDirection: vec3f) -> vec3f {
  if (F.sunLight.w < 0.5) { return vec3f(0.0); }
  return F.sunLight.rgb * 40.0 * smoothstep(0.994, 0.9985, dot(worldDirection, normalize(F.sun.xyz)));
}
fn environmentRadiance(tankDirection: vec3f) -> vec3f {
  let d = toWorldDir(tankDirection);
  if (F.eye.w < 0.5) { return proceduralSky(d); }
  let uv = vec2f(0.5 + atan2(d.x, -d.z) / (2.0 * PI), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  return textureSampleLevel(environment, linearSampler, uv, 0.0).rgb * F.glass.w + sunDisc(d);
}
// Glossy reflection: the panorama's box-filtered mip whose texel spans the GGX lobe (about alpha radians wide).
// The sun is left to the caller's analytic highlight.
fn glossyRadiance(tankDirection: vec3f, alpha: f32) -> vec3f {
  let d = toWorldDir(tankDirection);
  if (F.eye.w < 0.5) { return proceduralSky(d); }
  let uv = vec2f(0.5 + atan2(d.x, -d.z) / (2.0 * PI), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  let lod = clamp(log2(alpha * f32(textureDimensions(environment).x) / (2.0 * PI)), 0.0, f32(textureNumLevels(environment) - 1u));
  return textureSampleLevel(environment, linearSampler, uv, lod).rgb * F.glass.w;
}
fn diffuseLight(tankNormal: vec3f) -> vec3f {
  let n = toWorldDir(tankNormal);
  if (F.eye.w < 0.5) { return vec3f(0.6) + vec3f(0.5) * max(dot(n, normalize(F.sun.xyz)), 0.0); }
  return shIrradiance(n) * F.glass.w + F.sunLight.rgb * F.sunLight.w * 0.9 * max(dot(n, normalize(F.sun.xyz)), 0.0);
}

