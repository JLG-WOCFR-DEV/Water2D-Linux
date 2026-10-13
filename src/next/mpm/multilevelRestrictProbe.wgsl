// RF-21 bounded multilevel probe: deterministic P^T residual aggregation.
struct Params { size: u32, coarseSize: u32, _pad0: u32, _pad1: u32 }
@group(0) @binding(0) var<storage, read> rhs: array<f32>;
@group(0) @binding(1) var<storage, read> ax: array<f32>;
@group(0) @binding(2) var<storage, read> offsets: array<u32>;
@group(0) @binding(3) var<storage, read> fineRows: array<u32>;
@group(0) @binding(4) var<storage, read_write> coarseRhs: array<f32>;
@group(0) @binding(5) var<uniform> params: Params;

@compute @workgroup_size(64)
fn restrictResidual(@builtin(global_invocation_id) id: vec3u) {
  let coarse = id.x;
  if (coarse >= params.coarseSize) { return; }
  var sum = 0.0;
  for (var slot = offsets[coarse]; slot < offsets[coarse + 1u]; slot++) {
    let row = fineRows[slot];
    sum += rhs[row] - ax[row];
  }
  coarseRhs[coarse] = sum;
}
