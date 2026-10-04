#include "../generated/LayoutProbe.wgsl"
@group(0) @binding(0) var<uniform> P: LayoutProbe;
@group(0) @binding(1) var<storage, read_write> result: array<u32>;
@compute @workgroup_size(1)
fn main() {
  result[0] = bitcast<u32>(P.scalar);
  for (var i = 0u; i < 2u; i++) { result[1u + i] = bitcast<u32>(P.pair[i]); }
  for (var i = 0u; i < 3u; i++) { result[3u + i] = bitcast<u32>(P.triple[i]); }
  result[6] = bitcast<u32>(P.integer);
  for (var i = 0u; i < 4u; i++) { result[7u + i] = bitcast<u32>(P.color[i]); }
  for (var col = 0u; col < 4u; col++) {
    for (var row = 0u; row < 4u; row++) { result[11u + col * 4u + row] = bitcast<u32>(P.matrix[col][row]); }
  }
  result[27] = P.count;
}
