// Water balloon membrane (scene.balloon, see balloon.ts); compiled away when USE_MEMBRANE=false.
// A free-slip shell MB.state.y cells thick just outside the water sphere, minus the two caps torn open around the arrow's
// entry (opposite the flight) and exit (along it). Cut into the pressure faces like the fixed obstacles.
override USE_MEMBRANE: bool = false;
struct Membrane { centerRadius: vec4f, flightEntry: vec4f, state: vec4f, kick: vec4f } // see balloon.ts encodeMembrane
@group(0) @binding(43) var<uniform> MB: Membrane;
fn membraneActive() -> bool { return USE_MEMBRANE && MB.state.z > 0.5; }
// Signed distance (cells) to the rubber still standing, negative inside it. The caps are cones about the flight axis;
// r × (opening − angle) is their exact distance near the sphere, which is all the cut needs.
fn membraneDistance(x: vec3f) -> f32 {
  let d = x - MB.centerRadius.xyz; let r = length(d); let half = 0.5 * MB.state.y;
  let shell = abs(r - MB.centerRadius.w - half) - half;
  let entry = acos(clamp(dot(d, -MB.flightEntry.xyz) / max(r, 1e-6), -1.0, 1.0));
  return max(shell, max(r * (MB.flightEntry.w - entry), r * (MB.state.x - (3.14159265 - entry))));
}
// True where the rubber still covers the direction d from the centre.
fn membraneCovers(d: vec3f) -> bool {
  let entry = acos(clamp(dot(normalize(d), -MB.flightEntry.xyz), -1.0, 1.0));
  return entry > MB.flightEntry.w && 3.14159265 - entry > MB.state.x;
}
// Open fraction of a face from its four corners, as faceFraction does for bodies.
fn membraneFraction(face: vec3f, a: i32) -> f32 {
  let u = 0.5 * axisUnit((a + 1) % 3); let w = 0.5 * axisUnit((a + 2) % 3);
  let phi = vec4f(membraneDistance(face - u - w), membraneDistance(face + u - w), membraneDistance(face + u + w), membraneDistance(face - u + w));
  if (all(phi >= vec4f(0.0))) { return 1.0; }
  if (all(phi <= vec4f(0.0))) { return 0.0; }
  return dot(max(phi, vec4f(0.0)), vec4f(1.0)) / dot(abs(phi), vec4f(1.0));
}
// The arrow's wake: once, at the quantum of impact, the water within MB.kick.y cells of the chord gains up to MB.kick.x
// cells/s along the flight, with the same (1 − d²)² profile as the impulses.
@compute @workgroup_size(64)
fn arrowKick(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || particles[id.x].pos.w < 0.0 || particles[id.x].pos.y < P.lo.y) { return; }
  let d = particles[id.x].pos.xyz - MB.centerRadius.xyz; let along = dot(d, MB.flightEntry.xyz);
  let radial = length(d - along * MB.flightEntry.xyz) / MB.kick.y;
  if (abs(along) > MB.centerRadius.w || radial >= 1.0) { return; }
  let s = 1.0 - radial * radial;
  particles[id.x].vel += MB.flightEntry.xyz * MB.kick.x * s * s;
}
