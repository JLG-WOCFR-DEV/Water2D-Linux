/** Shared world-space point/spot/neon/led evaluator. `lamps` uses LIGHT3_STRIDE;
 * callers supply count and visibility for their scene representation. */
export const LOCAL_LIGHTS_3D_WGSL = /* wgsl */`
struct LocalLight3D { direction: vec3f, distance: f32, radiance: vec3f }
fn neonAxis3D(powerAim: vec4f) -> vec3f {
  let horiz = vec3f(powerAim.y, 0.0, powerAim.w);
  let len = length(horiz);
  return select(vec3f(1.0, 0.0, 0.0), horiz / max(len, 1e-5), len > 1e-4);
}
fn sampleLocalLight3D(index: u32, world: vec3f) -> LocalLight3D {
  let position = lamps[index * 3u];
  let powerAim = lamps[index * 3u + 1u];
  let coneColor = lamps[index * 3u + 2u];
  let kind = position.w;
  var src = position.xyz;
  if (kind >= 2.5 && kind < 3.5) {
    // Tube néon immersible : point le plus proche le long du segment lumineux.
    let axis = neonAxis3D(powerAim);
    let proj = clamp(dot(world - position.xyz, axis), -42.0, 42.0);
    src = position.xyz + axis * proj;
  }
  let delta = src - world;
  let distance = length(delta);
  let direction = delta / max(distance, 1e-5);
  let rangeScale = select(140.0, select(165.0, 185.0, kind < 3.5), kind >= 2.5);
  let boost = select(1.0, select(1.38, 1.52, kind < 3.5), kind >= 2.5);
  var power = max(powerAim.x, 0.0) * boost / (1.0 + (distance / rangeScale) * (distance / rangeScale));
  if (distance < 2.0) { power = 0.0; }
  if (kind < 1.5) {
    var aim = vec3f(0.0, -1.0, 0.0);
    if (dot(powerAim.yzw, powerAim.yzw) > 1e-10) { aim = normalize(powerAim.yzw); }
    let angle = degrees(acos(clamp(dot(-direction, aim), -1.0, 1.0)));
    power *= 1.0 - smoothstep(coneColor.x * 0.55, coneColor.x, angle);
  }
  return LocalLight3D(direction, distance, coneColor.yzw * power);
}
fn localLampDiffuse3D(world: vec3f, normal: vec3f, count: u32) -> vec3f {
  var color = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let light = sampleLocalLight3D(i, world);
    if (light.distance < 2.0 || all(light.radiance == vec3f(0.0))) { continue; }
    color += light.radiance * max(dot(normal, light.direction), 0.0)
      * (1.0 - localLampBlocked3D(world, light.direction, light.distance) * 0.70);
  }
  return color;
}
fn localLampSpec3D(world: vec3f, normal: vec3f, incident: vec3f, count: u32) -> vec3f {
  var color = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let light = sampleLocalLight3D(i, world);
    if (light.distance < 2.0 || all(light.radiance == vec3f(0.0))) { continue; }
    color += light.radiance * pow(max(dot(reflect(incident, normal), light.direction), 0.0), 48.0) * 0.55
      * (1.0 - localLampBlocked3D(world, light.direction, light.distance) * 0.55);
  }
  return color;
}
`;
