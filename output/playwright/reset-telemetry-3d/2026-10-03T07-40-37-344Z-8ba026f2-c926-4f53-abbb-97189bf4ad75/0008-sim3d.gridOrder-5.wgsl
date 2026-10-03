
@group(0) @binding(0) var<storage, read> starts: array<u32>;
@group(0) @binding(1) var<storage, read_write> ids: array<u32>;
fn sift(first: u32, count: u32, initialRoot: u32) {
  var root = initialRoot;
  loop {
    var child = root * 2u + 1u;
    if (child >= count) { break; }
    if (child + 1u < count) {
      if (ids[first + child] < ids[first + child + 1u]) { child++; }
    }
    if (ids[first + root] >= ids[first + child]) { break; }
    let value = ids[first + root];
    ids[first + root] = ids[first + child];
    ids[first + child] = value;
    root = child;
  }
}
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group: vec3u,
        @builtin(num_workgroups) groups: vec3u,
        @builtin(local_invocation_id) local: vec3u) {
  let cell = (group.y * groups.x + group.x) * 64u + local.x;
  if (cell + 1u >= arrayLength(&starts)) { return; }
  let first = starts[cell]; let end = starts[cell + 1u];
  if (end <= first || end > arrayLength(&ids)) { return; }
  let count = end - first;
  // One invocation owns each disjoint cell. Heapsort has O(m log m) worst-case work.
  for (var root = count / 2u; root > 0u; root--) { sift(first, count, root - 1u); }
  for (var remaining = count - 1u; remaining > 0u; remaining--) {
    let value = ids[first];
    ids[first] = ids[first + remaining]; ids[first + remaining] = value;
    sift(first, remaining, 0u);
  }
}