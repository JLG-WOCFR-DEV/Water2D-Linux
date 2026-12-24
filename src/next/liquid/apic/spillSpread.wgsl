// A3a (docs/refonte-2026-10/roadmap-atelier-2026-12.md §0): the spilled water runs, spreads and stops. Literal port of
// src/next/liquid/spill/spread.ts and of `transport` (spill/surface.ts), 32-bit integers only: the cells are the same to
// the unit (scripts/spill-spread-check.mjs). Prepended with spill/units.wgsl. Four passes over the desk, in this order:
//   pushWater → askFluxes → roomFluxes → moveWater, then moved* is copied back over the canonical buffers.

struct SpreadParams {
  dims: vec2u,
  openEdge: u32, // 1: water runs off the desk; 0: a wall
  // The fields of SpreadLaw, in the order of SPREAD_LAW_FIELDS.
  carry: u32,
  push: u32,
  pushMax: u32,
  speedMax: u32,
  drag: u32,
  settle: u32,
  deep: u32,
  film: u32,
  edge: u32,
  head: u32,
}
@group(0) @binding(0) var<uniform> L: SpreadParams;
@group(0) @binding(1) var<storage, read> blocked: array<u32>;
@group(0) @binding(2) var<storage, read_write> volume: array<u32>;
@group(0) @binding(3) var<storage, read_write> momentum: array<vec2i>;
@group(0) @binding(4) var<storage, read_write> fluxes: array<vec4u>; // units leaving a cell: −u, +u, −v, +v
@group(0) @binding(5) var<storage, read_write> movedVolume: array<u32>;
@group(0) @binding(6) var<storage, read_write> movedMomentum: array<vec2i>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>; // spillTransfer.wgsl: 1, 3, 12

const CLOSED: i32 = -1;
const EXIT: i32 = -2;
const LEVEL_ENOUGH: u32 = 5u;

fn besideOf(cell: u32, d: u32) -> i32 {
  let at = vec2i(i32(cell % L.dims.x), i32(cell / L.dims.x));
  let step = select(-1, 1, (d & 1u) == 1u);
  let to = at + select(vec2i(0, step), vec2i(step, 0), d < 2u);
  if (any(to < vec2i(0)) || any(to >= vec2i(L.dims))) { return select(CLOSED, EXIT, L.openEdge == 1u); }
  let j = to.y * i32(L.dims.x) + to.x;
  return select(j, CLOSED, blocked[j] != 0u);
}

fn edgeInto(cell: u32) -> u32 {
  let at = vec2i(i32(cell % L.dims.x), i32(cell / L.dims.x));
  var around = 0u;
  for (var dv = -1; dv <= 1; dv++) {
    for (var du = -1; du <= 1; du++) {
      let to = at + vec2i(du, dv);
      if ((du == 0 && dv == 0) || any(to < vec2i(0)) || any(to >= vec2i(L.dims))) { continue; }
      let j = to.y * i32(L.dims.x) + to.x;
      if (volume[j] != 0u || blocked[j] != 0u) { around++; }
    }
  }
  return L.edge * (22u - 2u * around) / 16u;
}

fn opens(cell: u32, d: u32, p: i32, beside: i32) -> bool {
  if (beside == CLOSED) { return false; }
  if (beside >= 0 && volume[beside] != 0u) { return true; }
  let held = volume[cell];
  if (held < L.film) { return false; }
  let along = select(-p, p, (d & 1u) == 1u);
  let speed = select(0u, min(L.speedMax, u32(along) / held), along > 0);
  let level = held + ((speed * speed * L.head) >> 8u);
  if (beside == EXIT) { return level >= L.edge; }
  return level >= edgeInto(u32(beside));
}

fn rootOf(n: u32) -> u32 {
  var root = 0u;
  for (var bit = 2048u; bit > 0u; bit >>= 1u) {
    if ((root + bit) * (root + bit) <= n) { root += bit; }
  }
  return root;
}

fn levelBeyond(beside: i32, open: bool, held: u32) -> i32 {
  if (!open) { return i32(held); }
  if (beside < 0) { return 0; }
  return i32(volume[beside]);
}

// Speed along one axis after the levels on both sides and the losses.
fn pushed(cell: u32, axis: u32, held: u32, square: u32) -> i32 {
  let p0 = momentum[cell][axis];
  let back = besideOf(cell, axis * 2u);
  let on = besideOf(cell, axis * 2u + 1u);
  let openBack = opens(cell, axis * 2u, p0, back);
  let openOn = opens(cell, axis * 2u + 1u, p0, on);
  let drop = levelBeyond(back, openBack, held) - levelBeyond(on, openOn, held);
  let gained = i32(mulDiv(held * 128u, min(u32(abs(drop)), L.pushMax) * L.push, 1u << 23u).x);
  let p = p0 + select(gained, -gained, drop < 0);
  if ((p < 0 && !openBack) || (p > 0 && !openOn)) { return 0; }
  let kept = i32(mulDiv(u32(abs(p)), square, square + square / L.settle + L.drag).x);
  return select(kept, -kept, p < 0);
}

@compute @workgroup_size(8, 8)
fn pushWater(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  let held = volume[i];
  if (held == 0u) { return; }
  let depth = min(held, 32768u);
  var p = vec2i(pushed(i, 0u, held, depth * depth), pushed(i, 1u, held, depth * depth));
  let s = min(vec2u(2047u), vec2u(abs(p)) / held);
  let speed = rootOf(s.x * s.x + s.y * s.y);
  if (speed >= L.speedMax) {
    let size = vec2i(
      i32(mulDiv(u32(abs(p.x)), L.speedMax, speed + 1u).x),
      i32(mulDiv(u32(abs(p.y)), L.speedMax, speed + 1u).x),
    );
    p = select(size, -size, p < vec2i(0));
  }
  momentum[i] = p;
}

@compute @workgroup_size(8, 8)
fn askFluxes(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  let held = volume[i];
  var asked = vec4u(0u);
  if (held != 0u) {
    for (var d = 0u; d < 4u; d++) {
      let axis = d >> 1u;
      let beside = besideOf(i, d);
      if (!opens(i, d, momentum[i][axis], beside)) { continue; }
      var there = 0u;
      var sum = momentum[i][axis];
      if (beside >= 0) {
        there = volume[beside];
        sum += momentum[beside][axis];
      }
      let carried = i32(mulDiv(u32(abs(sum)), L.carry, 1u << 25u).x);
      let apart = max(held, there) - min(held, there);
      let smoothing = mulDiv(apart, min(held + there, 2u * L.deep), 16u * L.deep);
      let levelled = i32(smoothing.x + select(0u, 1u, smoothing.y != 0u && apart >= LEVEL_ENOUGH));
      let leaving = select(-carried, carried, (sum > 0) == ((d & 1u) == 1u)) + select(-levelled, levelled, held > there);
      asked[d] = min(u32(max(leaving, 0)), held);
    }
    if (asked.x + asked.y + asked.z + asked.w > held) { asked = distribute4(held, asked); }
  }
  fluxes[i] = asked;
}

// What does not fit stays with its giver. In place: every flux has one receiver, which alone reads and writes it here.
@compute @workgroup_size(8, 8)
fn roomFluxes(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= L.dims)) { return; }
  let j = id.y * L.dims.x + id.x;
  if (blocked[j] != 0u) { return; }
  var incoming = vec4u(0u);
  for (var d = 0u; d < 4u; d++) {
    let i = besideOf(j, d);
    if (i >= 0) { incoming[d] = fluxes[i][d ^ 1u]; }
  }
  let room = SPILL_CELL_MAX_UNITS - volume[j];
  if (incoming.x + incoming.y + incoming.z + incoming.w <= room) { return; }
  let shares = distribute4(room, incoming);
  for (var d = 0u; d < 4u; d++) {
    let i = besideOf(j, d);
    if (i >= 0) { fluxes[i][d ^ 1u] = shares[d]; }
  }
}

// Momentum that leaves `cell` with the units between `begin` and `begin + units`: one part of splitMomentum.
fn momentumBetween(cell: u32, begin: u32, units: u32) -> vec2i {
  if (units == 0u) { return vec2i(0); }
  let held = volume[cell];
  let p = momentum[cell];
  var part = vec2i(0);
  for (var axis = 0u; axis < 2u; axis++) {
    if (p[axis] == 0) { continue; }
    let size = u32(abs(p[axis]));
    let share = i32(mulDiv(size, begin + units, held).x - mulDiv(size, begin, held).x);
    part[axis] = select(share, -share, p[axis] < 0);
  }
  return part;
}

@compute @workgroup_size(8, 8)
fn moveWater(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  let out = fluxes[i];
  let leaving = out.x + out.y + out.z + out.w;
  let stays = volume[i] - leaving;
  var units = stays;
  var p = momentumBetween(i, leaving, stays);
  var exited = 0u;
  for (var d = 0u; d < 4u; d++) {
    let beside = besideOf(i, d);
    if (beside == EXIT) { exited += out[d]; }
    if (beside < 0 || blocked[i] != 0u) { continue; }
    let theirs = fluxes[beside];
    let gate = d ^ 1u;
    let come = theirs[gate];
    if (come == 0u) { continue; }
    var begin = 0u;
    for (var k = 0u; k < gate; k++) { begin += theirs[k]; }
    units += come;
    p += momentumBetween(u32(beside), begin, come);
  }
  movedVolume[i] = units;
  movedMomentum[i] = p;
  if (exited > 0u) {
    atomicSub(&counters[1], exited);
    atomicAdd(&counters[3], exited);
    atomicAdd(&counters[12], exited);
  }
}
