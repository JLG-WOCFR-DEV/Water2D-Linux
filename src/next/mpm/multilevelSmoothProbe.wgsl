// RF-21 bounded multilevel probe: one simultaneous damped Jacobi sweep.
struct Params { size: u32, coarseSize: u32, _pad0: u32, _pad1: u32 }
@group(0) @binding(0) var<storage, read> rhs: array<f32>;
@group(0) @binding(1) var<storage, read_write> x: array<f32>;
@group(0) @binding(2) var<storage, read> ax: array<f32>;
@group(0) @binding(3) var<storage, read> diagonal: array<f32>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(64)
fn relax(@builtin(global_invocation_id) id: vec3u) {
  let row = id.x;
  if (row >= params.size) { return; }
  x[row] += 0.65 * (rhs[row] - ax[row]) / diagonal[row];
}
