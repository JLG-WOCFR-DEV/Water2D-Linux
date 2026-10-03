
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read>       src       : array<u32>;
@group(0) @binding(2) var<storage, read_write> dst       : array<u32>;
@group(0) @binding(3) var<storage, read_write> blockSums : array<u32>;
var<workgroup> part : array<u32, 512>;
@compute @workgroup_size(256)
fn main(
  @builtin(local_invocation_id) lid : vec3u,
  @builtin(workgroup_id) wid : vec3u
) {
  let tid = lid.x;
  let count = min(S.count, min(arrayLength(&src), arrayLength(&dst)));
  let base = wid.x * 512u;
  let lo = base + tid;
  let hi = lo + 256u;
  part[tid] = 0u;
  part[tid + 256u] = 0u;
  if (lo < count) { part[tid] = src[lo]; }
  if (hi < count) { part[tid + 256u] = src[hi]; }
  workgroupBarrier();

  // Inclusive Hillis-Steele scan. Reads happen before the first barrier and
  // writes after it, so every iteration observes one immutable prior stage.
  for (var d = 1u; d < 512u; d <<= 1u) {
    var addLo = 0u;
    var addHi = 0u;
    if (tid >= d) { addLo = part[tid - d]; }
    if (tid + 256u >= d) { addHi = part[tid + 256u - d]; }
    workgroupBarrier();
    part[tid] += addLo;
    part[tid + 256u] += addHi;
    workgroupBarrier();
  }

  var exclusiveLo = 0u;
  if (tid > 0u) { exclusiveLo = part[tid - 1u]; }
  let exclusiveHi = part[tid + 255u];
  if (lo < count) { dst[lo] = exclusiveLo; }
  if (hi < count) { dst[hi] = exclusiveHi; }
  if (tid == 255u && wid.x < arrayLength(&blockSums)) {
    blockSums[wid.x] = part[511];
  }
  // The former 2D-style guard was:
  // min(GRID_MAX, arrayLength(&gcount))
}