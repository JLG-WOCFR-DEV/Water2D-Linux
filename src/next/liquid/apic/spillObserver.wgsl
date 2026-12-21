// Lot 2 (docs/refonte-2026-10/roadmap-opus-eau-surfaces-2026-12.md): what each particle met during the last substep.
// Reads the traced copy (spillTrace: path before contact) and the solver's particles after their contacts, writes its own
// records and counters only. Port of spill/impacts.ts, whose comments hold; the two are compared on the live solver by
// scripts/spill-check.mjs. Grid cells throughout, metres and m/s in the records.
struct Traced { end: vec4f, vel: vec3f, start0: f32, start: array<f32, 8> }
struct Box { lo: vec4f, hi: vec4f }
struct Geometry {
  grid: vec4f,     // origin (m), dx (m)
  domainLo: vec4f, // w: top of the tray's rims
  domainHi: vec4f, // w: number of boxes
  outerLo: vec4f, outerHi: vec4f,
  tray: vec4f,     // free floor: lo x, lo z, hi x, hi z
  exits: vec4f,    // the same for the exit planes
  spare: vec4f,
  boxes: array<Box, 8>, // hi.w: 1 glass, 2 rim
}
struct Hit { kind: u32, surface: u32, face: u32, resting: bool, t: f32 }
@group(0) @binding(0) var<uniform> G: Geometry;
@group(0) @binding(1) var<storage, read> traced: array<Traced>;
@group(0) @binding(2) var<storage, read> particles: array<Traced>; // same 64-byte record, the solver's own layout
@group(0) @binding(3) var<storage, read_write> records: array<u32>;
@group(0) @binding(4) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(5) var<uniform> stamp: vec4u; // substep number + 1, particles

const SKIN = 0.001;
const SIMULTANEOUS = 1e-4;
const NONE = 0u; const TABLE = 1u; const PANE = 2u; const RIM = 3u; const EXIT = 4u; const LIMIT = 5u; const REJECTED = 6u;
const SIDE = 0u; const TOP = 1u; const INNER = 2u;
const C_TABLE_HIT = 0u; const C_TABLE_REST = 1u; const C_GLASS = 2u; const C_GLASS_INNER = 3u; const C_RIM = 4u;
const C_EXIT = 5u; const C_SIDE_CLAMP = 6u; const C_TOP_CLAMP = 7u; const C_NEAR_SIDE = 8u; const C_UNDER_RIM = 9u;
const C_THROUGH_WALL = 10u; const C_REJECTED = 11u; const C_LANDED = 12u; const C_LEFT = 13u;

fn overContainer(p: vec2f) -> bool { return all(p >= G.outerLo.xz) && all(p <= G.outerHi.xz); }
fn onFreeFloor(p: vec2f) -> bool { return all(p >= G.tray.xy) && all(p <= G.tray.zw) && !overContainer(p); }
fn offer(best: ptr<function, Hit>, hit: Hit) {
  if (select(hit.t < (*best).t - SIMULTANEOUS, hit.t <= 1.0, (*best).kind == NONE)) { *best = hit; }
}
// (t, axis, sign), t < 0 when the path does not enter the box.
fn enterBox(b: Box, start: vec3f, end: vec3f) -> vec3f {
  let lo = b.lo.xyz - SKIN; let hi = b.hi.xyz + SKIN; let d = end - start;
  var enter = 0.0; var leave = 1.0; var axis = -1; var sgn = 0.0;
  for (var k = 0; k < 3; k++) {
    if (abs(d[k]) < 1e-10) { if (start[k] < lo[k] || start[k] > hi[k]) { return vec3f(-1.0); } continue; }
    let t0 = (lo[k] - start[k]) / d[k]; let t1 = (hi[k] - start[k]) / d[k];
    if (min(t0, t1) >= enter) { enter = min(t0, t1); axis = k; sgn = select(1.0, -1.0, d[k] > 0.0); }
    leave = min(leave, max(t0, t1));
  }
  if (enter > leave || leave < 0.0) { return vec3f(-1.0); }
  if (axis >= 0) { return vec3f(enter, f32(axis), sgn); }
  var gap = -1e9;
  for (var k = 0; k < 3; k++) {
    let centre = 0.5 * (b.lo[k] + b.hi[k]);
    let out = abs(start[k] - centre) - 0.5 * (b.hi[k] - b.lo[k]) - SKIN;
    if (out > gap) { gap = out; axis = k; sgn = select(-1.0, 1.0, start[k] >= centre); }
  }
  if (d[axis] * sgn < 0.0) { return vec3f(0.0, f32(axis), sgn); }
  return vec3f(-1.0);
}
fn finite(p: vec3f) -> bool { return all(abs(p) < vec3f(1e6)); }
fn firstHit(a: vec3f, b: vec3f) -> Hit {
  var best = Hit(NONE, 0u, SIDE, false, 1.0);
  if (!finite(a) || !finite(b)) { best.kind = REJECTED; best.t = 0.0; return best; }
  let d = b - a;
  let ground = G.domainLo.y + SKIN;
  if (b.y <= ground && b.y <= a.y) {
    let resting = a.y <= ground + SKIN;
    var t = 0.0; if (!resting) { t = (a.y - ground) / (a.y - b.y); }
    if (onFreeFloor(a.xz + d.xz * t)) { offer(&best, Hit(TABLE, 0u, TOP, resting, t)); }
  }
  for (var i = 0u; i < u32(G.domainHi.w); i++) {
    let box = G.boxes[i]; let met = enterBox(box, a, b);
    if (met.x < 0.0) { continue; }
    let axis = i32(met.y); let glass = box.hi.w < 1.5;
    var face = SIDE;
    if (axis == 1) { face = TOP; }
    else if (glass) {
      let outer = select(box.lo[axis] <= G.outerLo[axis] + 0.01, box.hi[axis] >= G.outerHi[axis] - 0.01, met.z > 0.0);
      if (!outer) { face = INNER; }
    }
    offer(&best, Hit(select(RIM, PANE, glass), i, face, met.x * abs(d[axis]) <= SKIN, met.x));
  }
  for (var side = 0u; side < 4u; side++) {
    let k = side / 2u; let axis = k * 2u; let high = side % 2u == 1u; let out = select(-1.0, 1.0, high);
    let plane = select(G.exits[k], G.exits[k + 2u], high);
    if ((a[axis] - plane) * out > 0.0 || (b[axis] - plane) * out <= 0.0) { continue; }
    let t = (plane - a[axis]) / d[axis];
    if (a.y + d.y * t > G.domainLo.w + SKIN) { offer(&best, Hit(EXIT, side, SIDE, false, t)); }
  }
  for (var side = 0u; side < 5u; side++) {
    let axis = select((side / 2u) * 2u, 1u, side == 4u); let high = side == 4u || side % 2u == 1u;
    let out = select(-1.0, 1.0, high);
    let plane = select(G.domainLo[axis] + SKIN, G.domainHi[axis] - SKIN, high);
    if ((b[axis] - plane) * out <= 0.0 || d[axis] * out <= 0.0) { continue; }
    let t = clamp((plane - a[axis]) / d[axis], 0.0, 1.0);
    offer(&best, Hit(LIMIT, side, select(SIDE, TOP, side == 4u), t == 0.0, t));
  }
  if (best.kind == NONE && b.y <= ground && b.y <= a.y && !overContainer(b.xz)) { best.kind = REJECTED; }
  return best;
}
fn count(which: u32) { atomicAdd(&counters[which], 1u); }

@compute @workgroup_size(64)
fn spillObserve(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= stamp.y) { return; }
  let base = i * 16u;
  let p = traced[i];
  records[base] = 0u;
  if (p.end.w < 0.0) { return; } // an empty slot, left as it was by spillTrace
  let start = vec3f(p.start0, p.start[0], p.start[1]);
  let hit = firstHit(start, p.end.xyz);
  let point = start + (p.end.xyz - start) * hit.t;
  let metres = G.grid.xyz + point * G.grid.w; let speed = p.vel * G.grid.w;
  if (hit.kind != NONE) {
    records[base] = hit.kind | (hit.surface << 4u) | (hit.face << 12u) | (u32(hit.resting) << 16u);
    records[base + 1u] = bitcast<u32>(hit.t);
    for (var k = 0u; k < 3u; k++) {
      records[base + 2u + k] = bitcast<u32>(metres[k]); records[base + 5u + k] = bitcast<u32>(speed[k]);
    }
  }
  switch (hit.kind) {
    case TABLE: { count(select(C_TABLE_HIT, C_TABLE_REST, hit.resting)); }
    case PANE: { count(select(C_GLASS, C_GLASS_INNER, hit.face == INNER)); }
    case RIM: { count(C_RIM); }
    case EXIT: { count(C_EXIT); }
    case LIMIT: { count(select(C_SIDE_CLAMP, C_TOP_CLAMP, hit.surface == 4u)); }
    case REJECTED: { count(C_REJECTED); }
    default: {}
  }
  // The first end of this particle's journey: the table or the way out. It keeps it, whatever it does next.
  if ((hit.kind == TABLE || hit.kind == EXIT) && records[base + 8u] == 0u) {
    records[base + 8u] = stamp.x; records[base + 9u] = records[base];
    for (var k = 0u; k < 3u; k++) {
      records[base + 10u + k] = bitcast<u32>(metres[k]); records[base + 13u + k] = bitcast<u32>(speed[k]);
    }
    count(select(C_LEFT, C_LANDED, hit.kind == TABLE));
  }
  // The container's sides, between the start and where the contacts left the particle.
  let after = particles[i].end.xyz; let rim = G.outerHi.y;
  if (overContainer(start.xz) != overContainer(after.xz)) {
    var t = 1.0;
    for (var k = 0u; k < 2u; k++) {
      let axis = k * 2u; let d = after[axis] - start[axis];
      for (var high = 0u; high < 2u; high++) {
        let plane = select(G.outerLo[axis], G.outerHi[axis], high == 1u);
        if ((start[axis] - plane) * (after[axis] - plane) < 0.0) { t = min(t, (plane - start[axis]) / d); }
      }
    }
    if (start.y + (after.y - start.y) * t < rim) { count(C_UNDER_RIM); }
    if (start.y < rim && after.y < rim) { count(C_THROUGH_WALL); }
  }
  if (after.y > G.domainLo.w && (any(after.xz < G.domainLo.xz + 1.5) || any(after.xz > G.domainHi.xz - 1.5))) {
    count(C_NEAR_SIDE);
  }
}
