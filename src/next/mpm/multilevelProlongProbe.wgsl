// RF-21 bounded multilevel probe: piecewise constant prolongation.
struct Params { size: u32, coarseSize: u32, _pad0: u32, _pad1: u32 }
@group(0) @binding(0) var<storage, read_write> x: array<f32>;
@group(0) @binding(1) var<storage, read> mapping: array<u32>;
@group(0) @binding(2) var<storage, read> coarseX: array<f32>;
@group(0) @binding(3) var<uniform> params: Params;

@compute @workgroup_size(64)
fn prolong(@builtin(global_invocation_id) id: vec3u) {
  let row = id.x;
  if (row >= params.size) { return; }
  x[row] += coarseX[mapping[row]];
}
