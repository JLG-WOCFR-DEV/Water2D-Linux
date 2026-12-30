// Expert mode: the particles found one by one where water can be, whatever the solver's own counters say.
// Appended to particleLayout.wgsl.
@group(0) @binding(0) var<uniform> R: vec4u; // cells of the grid, particles ever made
@group(0) @binding(2) var<storage, read_write> found: atomic<u32>;

// Compilers may take a comparison with NaN as they like: the exponent tells.
fn known(v: f32) -> bool { return (bitcast<u32>(v) & 0x7f800000u) != 0x7f800000u; }

@compute @workgroup_size(64)
fn countWater(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= R.w) { return; }
  let p = particles[id.x].pos;
  if (!(known(p.x) && known(p.y) && known(p.z) && known(p.w)) || p.w < 0.0) { return; }
  // A drop thrown over the rim falls back: only the sides and the floor bound the water.
  if (p.x < 0.0 || p.z < 0.0 || p.y < 0.0 || p.x > f32(R.x) || p.z > f32(R.z)) { return; }
  atomicAdd(&found, 1u);
}
