// RF-21 bounded multilevel probe: CSR matrix-vector product.
struct Params { size: u32, coarseSize: u32, _pad0: u32, _pad1: u32 }
@group(0) @binding(0) var<storage, read> offsets: array<u32>;
@group(0) @binding(1) var<storage, read> columns: array<u32>;
@group(0) @binding(2) var<storage, read> values: array<f32>;
@group(0) @binding(3) var<storage, read> x: array<f32>;
@group(0) @binding(4) var<storage, read_write> ax: array<f32>;
@group(0) @binding(5) var<uniform> params: Params;

@compute @workgroup_size(64)
fn multiply(@builtin(global_invocation_id) id: vec3u) {
  let row = id.x;
  if (row >= params.size) { return; }
  var sum = 0.0;
  for (var slot = offsets[row]; slot < offsets[row + 1u]; slot++) {
    sum += values[slot] * x[columns[slot]];
  }
  ax[row] = sum;
}
