struct Params {
  domain: vec4f,
  gridLevelDtGravity: vec4f,
  counts: vec4u,
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> wave: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(3) var<storage, read> controls: array<vec4f>;

fn heightAt(point: vec2f) -> f32 {
  let n = u32(P.gridLevelDtGravity.x);
  let uv = clamp((point - P.domain.xz) / (P.domain.yw - P.domain.xz), vec2f(0.0), vec2f(1.0));
  let grid = uv * f32(n - 1u);
  let lo = vec2u(floor(grid)); let hi = min(lo + vec2u(1u), vec2u(n - 1u));
  let t = fract(grid);
  return mix(mix(wave[lo.y*n + lo.x].x, wave[lo.y*n + hi.x].x, t.x),
    mix(wave[hi.y*n + lo.x].x, wave[hi.y*n + hi.x].x, t.x), t.y);
}
fn submerged(surface: f32, y: f32, radius: f32) -> f32 {
  let depth = clamp(surface - y + radius, 0.0, 2.0 * radius);
  return depth * depth * (3.0 * radius - depth) / (4.0 * radius * radius * radius);
}
@compute @workgroup_size(8)
fn couple(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= min(P.counts.x, 8u) || controls[i].w > 0.5) { return; }
  let pose = bodies[i*4u]; let motion = bodies[i*4u + 1u];
  let radius = max(abs(pose.w), 8.0);
  let level = P.gridLevelDtGravity.y;
  let height = heightAt(pose.xz);
  // Resolve pressure over the object's footprint, not a single noisy grid cell.
  let spacing = max(radius * 0.5, 1.0);
  let gradient = vec2f(
    heightAt(pose.xz + vec2f(spacing, 0.0)) - heightAt(pose.xz - vec2f(spacing, 0.0)),
    heightAt(pose.xz + vec2f(0.0, spacing)) - heightAt(pose.xz - vec2f(0.0, spacing))) / (2.0 * spacing);
  let wet = submerged(level + height, pose.y, radius);
  let flatWet = submerged(level, pose.y, radius);
  let gain = P.gridLevelDtGravity.w * P.gridLevelDtGravity.z / max(motion.w, 0.08);
  // The old integrator already applies flat-water buoyancy and fluid drag.
  // Add the pressure slope and only the change in displaced volume.
  let impulse = gain * vec3f(-wet * gradient.x, wet - flatWet, -wet * gradient.y);
  bodies[i*4u + 1u] = vec4f(motion.xyz + impulse, motion.w);
}
