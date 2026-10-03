
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read>       gcount   : array<u32>;
@group(0) @binding(2) var<storage, read_write> gstart   : array<u32>;
@group(0) @binding(3) var<storage, read_write> gcur     : array<u32>;
@group(0) @binding(4) var<storage, read_write> counters : array<atomic<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let startCapacity = max(arrayLength(&gstart), 1u) - 1u;
  let count = min(S.count, min(arrayLength(&gcount), min(arrayLength(&gcur), startCapacity)));
  let i = gid.x;
  if (i < count) { gcur[i] = gstart[i]; }
  if (i == 0u) {
    var total = 0u;
    if (count > 0u) { total = gstart[count - 1u] + gcount[count - 1u]; }
    gstart[count] = total;
    atomicStore(&counters[1], total);
  }
}