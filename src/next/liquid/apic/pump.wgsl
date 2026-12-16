// Fontaine (B6, decision D2): recirculation. A scene with drains feeds its emitters from them: each tick, the first
// particles found in the drain boxes (in particle order, up to each emitter's tick-quantised count) leave again from the
// nozzles. No particle is created or parked, so the population is constant and no reservoir runs dry; a drain with too
// little water simply gives less (the pump starves, nothing is made up later). R19: a starving pump shares what it has
// among its emitters in proportion to what each asks, so that the last nozzle does not run dry while the first are full.
// Determinism: the choice is a rank in particle order, built by a fixed-order scan (per 64-particle chunk, then one
// invocation over the chunks). No atomics, no float reduction; each particle is written by its own chunk only.
struct PumpItem { range: vec4u, position: vec4f, velocity: vec4f } // first rank, count, directed, - | cells, w = radius | cells/s
struct Pump { header: vec4u, items: array<PumpItem, 4> }           // particles, items, tick, chunks
struct Drains { count: vec4u, boxes: array<vec4f, 8> }             // [2i] min, [2i + 1] max, in cells
@group(0) @binding(0) var<uniform> U: Pump;
@group(0) @binding(2) var<storage, read> codes: array<u32>;
@group(0) @binding(3) var<storage, read_write> chunks: array<u32>; // [c] drained particles of chunk c, [chunks + c] those before it
@group(0) @binding(4) var<uniform> D: Drains;
@group(0) @binding(5) var<storage, read_write> stats: array<u32, 4>; // pumped in all, available at the last tick, asked in all
fn pumpHash(n: u32) -> f32 { var x = n * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return f32((x >> 22u) ^ x) / 4294967296.0; }
fn drained(i: u32) -> bool {
  if (codes[i] == 0u) { return false; }
  let p = particles[i].pos.xyz;
  for (var d = 0u; d < D.count.x; d++) { if (all(p >= D.boxes[2u * d].xyz) && all(p < D.boxes[2u * d + 1u].xyz)) { return true; } }
  return false;
}
@compute @workgroup_size(64)
fn drainCount(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= U.header.w) { return; }
  var n = 0u;
  for (var k = 0u; k < 64u; k++) { let i = id.x * 64u + k; if (i < U.header.x && drained(i)) { n++; } }
  chunks[id.x] = n;
}
@compute @workgroup_size(1)
fn drainScan() {
  var running = 0u;
  for (var c = 0u; c < U.header.w; c++) { let n = chunks[c]; chunks[U.header.w + c] = running; running += n; }
  var asked = 0u;
  for (var j = 0u; j < U.header.y; j++) { asked += U.items[j].range.y; }
  stats[0] += min(running, asked); stats[1] = running; stats[2] += asked;
}
// R19: the ranks of the drained particles emitter j takes this tick: [x, y). All it asks while the drains hold enough;
// otherwise the ranks are cut in proportion to the asks (integer, the same in every invocation), all of them used.
fn pumpShare(j: u32, available: u32, asked: u32) -> vec2u {
  var before = 0u;
  for (var k = 0u; k < j; k++) { before += U.items[k].range.y; }
  let after = before + U.items[j].range.y;
  if (available >= asked) { return vec2u(before, after); }
  return vec2u(before * available / asked, after * available / asked);
}
@compute @workgroup_size(64)
fn pump(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= U.header.w) { return; }
  let last = U.header.w - 1u;
  let available = chunks[U.header.w + last] + chunks[last];
  var asked = 0u;
  for (var j = 0u; j < U.header.y; j++) { asked += U.items[j].range.y; }
  var rank = chunks[U.header.w + id.x];
  for (var k = 0u; k < 64u; k++) {
    let i = id.x * 64u + k;
    if (i >= U.header.x || !drained(i)) { continue; }
    for (var j = 0u; j < U.header.y; j++) {
      let item = U.items[j];
      let share = pumpShare(j, available, asked);
      if (rank < share.x || rank >= share.y) { continue; }
      // On the nozzle's disk, as the reservoir emitter places them (materials.wgsl `emit`): the jet in flight is the same.
      let seed = i * 2654435761u + U.header.z * 40503u;
      let angle = 6.28318530718 * pumpHash(seed); let radius = item.position.w * sqrt(pumpHash(seed + 1u));
      var offset = vec3f(radius * cos(angle), 0.0, radius * sin(angle));
      if (item.range.z == 1u) {
        let direction = normalize(item.velocity.xyz);
        let reference = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(direction.y) > 0.9);
        let u = normalize(cross(direction, reference)); let v = cross(direction, u);
        offset = radius * (cos(angle) * u + sin(angle) * v);
      }
      // Spread along this quantum's travel segment so fast nozzles at 1/60 s form a continuous stream instead of pulses.
      let axial = item.velocity.xyz * (item.velocity.w * pumpHash(seed + 2u));
      let old = particles[i].pos;
      storeParticle(i, Particle(vec4f(item.position.xyz + offset + axial, old.w), vec4f(item.velocity.xyz, 0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0)));
      break;
    }
    rank++;
  }
}
