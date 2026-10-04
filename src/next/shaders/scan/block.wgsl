#include "../generated/GridScanParams.wgsl"
@group(0) @binding(0) var<uniform> S: GridScanParams;
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;
@group(0) @binding(3) var<storage, read_write> blockSums: array<u32>;
var<workgroup> part: array<u32, WORKGROUP * 2u>;
@compute @workgroup_size(WORKGROUP)
fn main(@builtin(local_invocation_id) lid: vec3u, @builtin(workgroup_id) wid: vec3u) {
  let tid = lid.x;
  let count = min(S.count, min(arrayLength(&src), arrayLength(&dst)));
  let base = wid.x * (WORKGROUP * 2u);
  let lo = base + tid;
  let hi = lo + WORKGROUP;
  part[tid] = 0u;
  part[tid + WORKGROUP] = 0u;
  if (lo < count) { part[tid] = src[lo]; }
  if (hi < count) { part[tid + WORKGROUP] = src[hi]; }
  workgroupBarrier();
  for (var d = 1u; d < WORKGROUP * 2u; d <<= 1u) {
    var addLo = 0u;
    var addHi = 0u;
    if (tid >= d) { addLo = part[tid - d]; }
    if (tid + WORKGROUP >= d) { addHi = part[tid + WORKGROUP - d]; }
    workgroupBarrier();
    part[tid] += addLo;
    part[tid + WORKGROUP] += addHi;
    workgroupBarrier();
  }
  var exclusiveLo = 0u;
  if (tid > 0u) { exclusiveLo = part[tid - 1u]; }
  let exclusiveHi = part[tid + WORKGROUP - 1u];
  if (lo < count) { dst[lo] = exclusiveLo; }
  if (hi < count) { dst[hi] = exclusiveHi; }
  if (tid == WORKGROUP - 1u && wid.x < arrayLength(&blockSums)) {
    blockSums[wid.x] = part[WORKGROUP * 2u - 1u];
  }
}
