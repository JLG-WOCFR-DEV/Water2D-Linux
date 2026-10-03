
struct GridScanParams {
  count : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
};
@group(0) @binding(0) var<uniform> S : GridScanParams;
@group(0) @binding(1) var<storage, read_write> data    : array<u32>;
@group(0) @binding(2) var<storage, read>       offsets : array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3u) {
  let i = gid.x;
  let count = min(S.count, arrayLength(&data));
  if (i >= count) { return; }
  let block = i / 512u;
  if (block < arrayLength(&offsets)) {
    data[i] += offsets[block];
  }
}