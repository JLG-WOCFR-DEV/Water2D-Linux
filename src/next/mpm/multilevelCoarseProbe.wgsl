// RF-21 bounded multilevel probe: precomputed inverse of <=64 coarse rows.
struct Params { size: u32, coarseSize: u32, _pad0: u32, _pad1: u32 }
@group(0) @binding(0) var<storage, read> rhs: array<f32>;
@group(0) @binding(1) var<storage, read> inverse: array<f32>;
@group(0) @binding(2) var<storage, read_write> x: array<f32>;
@group(0) @binding(3) var<uniform> params: Params;

@compute @workgroup_size(64)
fn coarseSolve(@builtin(global_invocation_id) id: vec3u) {
  let row = id.x;
  if (row >= params.size) { return; }
  var sum = 0.0;
  for (var column = 0u; column < params.size; column++) {
    sum += inverse[row * params.size + column] * rhs[column];
  }
  x[row] = sum;
}
