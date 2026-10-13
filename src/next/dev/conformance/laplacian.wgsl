@group(0) @binding(0) var<storage, read> input: array<i32>;
@group(0) @binding(1) var<storage, read_write> output: array<atomic<i32>>;
@compute @workgroup_size(32)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= 17u) { return; }
  if (index == 0u || index == 16u) {
    atomicStore(&output[index], 0);
  } else {
    atomicStore(&output[index], input[index - 1u] - 2 * input[index] + input[index + 1u]);
  }
}
