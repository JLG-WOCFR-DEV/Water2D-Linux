// Portable integer workload, deliberately independent of solver/scene/FPS.
@group(0) @binding(0) var<storage, read_write> words: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  var value = words[id.x] ^ (id.x + 1u);
  for (var i = 0u; i < 64u; i++) {
    value = (value ^ (value >> 13u)) * 1664525u + 1013904223u;
  }
  words[id.x] = value;
}
