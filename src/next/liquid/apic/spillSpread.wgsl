// A3a (docs/refonte-2026-10/roadmap-atelier-2026-12.md §0): the spilled water runs, spreads and stops. Literal port of
// src/next/liquid/spill/spread.ts and of `transport` (spill/surface.ts), 32-bit integers only: the cells are the same to
// the unit (scripts/spill-spread-check.mjs). Prepended with spill/units.wgsl. Six passes over the desk, in this order:
//   openEdges → pushWater → askFluxes → roomFluxes → moveWater → keepWater, back into the canonical buffers.
// `measureDesk` goes before them: while the desk is dry, as it is most of the time, they stop at their first line.
// (An indirect dispatch of no group at all costs more than that: about 0.2 ms each in Chrome, to check its arguments.)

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
  patch_: u32, // `patch` is a reserved word
  grain: u32,
  wave: u32,
  recede: u32,
  ebb: u32,
}
@group(0) @binding(0) var<uniform> L: SpreadParams;
@group(0) @binding(1) var<storage, read> blocked: array<u32>;
@group(0) @binding(2) var<storage, read_write> volume: array<u32>;
@group(0) @binding(3) var<storage, read_write> momentum: array<vec2i>;
@group(0) @binding(4) var<storage, read_write> fluxes: array<vec4u>; // units leaving a cell: −u, +u, −v, +v
@group(0) @binding(5) var<storage, read_write> movedVolume: array<u32>;
@group(0) @binding(6) var<storage, read_write> movedMomentum: array<vec2i>;
@group(0) @binding(7) var<storage, read_write> counters: array<atomic<u32>>; // spillTransfer.wgsl: 1, 3, 12
@group(0) @binding(8) var<storage, read_write> edges: array<u32>; // 1: a dry cell the water may enter; 2: a wet one it draws back from
@group(0) @binding(9) var<storage, read_write> wetDesk: u32; // 1: there is water on the desk

const CLOSED: i32 = -1;
const EXIT: i32 = -2;
const LEVEL_ENOUGH: u32 = 5u;
const RECEDES: u32 = 2u;

fn besideOf(cell: u32, d: u32) -> i32 {
  let at = vec2i(i32(cell % L.dims.x), i32(cell / L.dims.x));
  let step = select(-1, 1, (d & 1u) == 1u);
  let to = at + select(vec2i(0, step), vec2i(step, 0), d < 2u);
  if (any(to < vec2i(0)) || any(to >= vec2i(L.dims))) { return select(CLOSED, EXIT, L.openEdge == 1u); }
  let j = to.y * i32(L.dims.x) + to.x;
  return select(j, CLOSED, blocked[j] != 0u);
}

fn rootOf(n: u32) -> u32 {
  var root = 0u;
  for (var bit = 2048u; bit > 0u; bit >>= 1u) {
    if ((root + bit) * (root + bit) <= n) { root += bit; }
  }
  return root;
}

const SHORE: i32 = 3;
const BARE: i32 = 1782;
const NEAR: i32 = 73;
const SLANT: i32 = 164;
const LEAST: i32 = 307;
const STRAIGHT: i32 = 17;
const BEND: i32 = 60;

struct Shore {
  around: i32,
  wet: i32,
  out: vec2i,
  units: u32,
  speed: vec2i,
}
// `moving`: also the units and the speeds of the wet cells, added up.
fn shoreOf(cell: u32, moving: bool) -> Shore {
  let at = vec2i(i32(cell % L.dims.x), i32(cell / L.dims.x));
  var shore = Shore(0, 0, vec2i(0), 0u, vec2i(0));
  for (var dv = -SHORE; dv <= SHORE; dv++) {
    for (var du = -SHORE; du <= SHORE; du++) {
      if ((du == 0 && dv == 0) || du * du + dv * dv > SHORE * SHORE) { continue; }
      let to = at + vec2i(du, dv);
      if (any(to < vec2i(0)) || any(to >= vec2i(L.dims))) { continue; }
      let j = to.y * i32(L.dims.x) + to.x;
      if (blocked[j] != 0u) { shore.around++; }
      let held = volume[j];
      if (held == 0u) { continue; }
      shore.around++;
      shore.wet++;
      shore.out -= vec2i(du, dv);
      if (moving) {
        shore.units += held;
        shore.speed += momentum[j] / i32(held);
      }
    }
  }
  return shore;
}

fn spotOf(u: u32, v: u32) -> i32 {
  var h = u * 374761393u + v * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return i32((h >> 16u) & 255u) - 128;
}
fn spotsOf(u: u32, v: u32, size: u32) -> i32 {
  let a = u / size;
  let b = v / size;
  let fu = i32(u % size);
  let fv = i32(v % size);
  let s = i32(size);
  return (spotOf(a, b) * (s - fu) + spotOf(a + 1u, b) * fu) * (s - fv) +
    (spotOf(a, b + 1u) * (s - fu) + spotOf(a + 1u, b + 1u) * fu) * fv;
}
fn grainOf(u: u32, v: u32) -> i32 {
  let fine = spotsOf(u, v, L.patch_);
  let wide = spotsOf(u + 64u, v + 64u, 2u * L.patch_);
  return (fine * 4 * i32(L.grain) + wide * i32(L.grain >> 1u)) / i32(512u * L.patch_ * L.patch_);
}

@compute @workgroup_size(8, 8)
fn openEdges(@builtin(global_invocation_id) id: vec3u) {
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  edges[i] = 0u;
  if (blocked[i] != 0u) { return; }
  let held = volume[i];
  if (held != 0u) { // A3b: a thin cell of the edge
    if (held >= L.recede) { return; }
    var bare = false;
    for (var d = 0u; d < 4u; d++) {
      let j = besideOf(i, d);
      if (j >= 0 && volume[j] == 0u) { bare = true; }
    }
    if (!bare) { return; }
  }
  // Most of the desk is dry: four reads put a cell aside. A blocked one beside it holds nothing.
  var beside = 0u;
  if (id.x > 0u) { beside = volume[i - 1u]; }
  if (id.x + 1u < L.dims.x) { beside = max(beside, volume[i + 1u]); }
  if (id.y > 0u) { beside = max(beside, volume[i - L.dims.x]); }
  if (id.y + 1u < L.dims.y) { beside = max(beside, volume[i + L.dims.x]); }
  if (held == 0u && beside < L.film) { return; }
  let shore = shoreOf(i, true);
  if (shore.wet == 0) { return; }
  let size = abs(shore.out);
  let most = max(size.x, size.y);
  let along = shore.speed.x * shore.out.x + shore.speed.y * shore.out.y;
  let length = i32(rootOf(256u * u32(shore.out.x * shore.out.x + shore.out.y * shore.out.y))); // x 16
  var speed = 0u;
  if (along > 0) { speed = min(L.speedMax, u32(along * 16 / (length * shore.wet))); }
  let level = shore.units / u32(shore.wet) + ((speed * speed * L.head) >> 8u);
  if (held != 0u) {
    var slant = BEND;
    if (most > 0) { slant = min(BEND, 150 * min(size.x, size.y) / most); }
    if (level < (L.recede * u32(1024 + BEND * (STRAIGHT - shore.around) - slant + grainOf(id.x, id.y))) / 1024u) { edges[i] = RECEDES; }
    return;
  }
  var slant = SLANT;
  if (most > 0) { slant = min(SLANT, 410 * min(size.x, size.y) / most); }
  let share = max(LEAST, BARE - NEAR * shore.around + slant + grainOf(id.x, id.y));
  if (level >= (L.edge * u32(share)) / 1024u) { edges[i] = 1u; }
}

fn opens(cell: u32, d: u32, p: i32, beside: i32) -> bool {
  if (beside == CLOSED) { return false; }
  if (beside >= 0 && volume[beside] != 0u) { return edges[beside] != RECEDES; }
  let held = volume[cell];
  if (held < L.film) { return false; }
  if (beside >= 0) { return edges[beside] == 1u; }
  let along = select(-p, p, (d & 1u) == 1u);
  let speed = select(0u, min(L.speedMax, u32(along) / held), along > 0);
  return held + ((speed * speed * L.head) >> 8u) >= L.edge;
}

fn partOf(value: i32, times: i32, square: u32) -> i32 {
  let size = i32(mulDiv(u32(abs(value)), u32(abs(times)), square).x);
  return select(size, -size, (value < 0) != (times < 0));
}
// What is left of a momentum that runs into an edge which holds: its part along the edge, whatever the grid.
fn alongEdge(p: vec2i, out: vec2i) -> vec2i {
  let square = u32(out.x * out.x + out.y * out.y);
  if (square == 0u || (p.x >> 8u) * out.x + (p.y >> 8u) * out.y <= 0) { return p; }
  return vec2i(
    partOf(p.x, out.y * out.y, square) - partOf(p.y, out.x * out.y, square),
    partOf(p.y, out.x * out.x, square) - partOf(p.x, out.x * out.y, square),
  );
}

fn levelBeyond(beside: i32, open: bool, held: u32) -> i32 {
  if (!open) { return i32(held); }
  if (beside < 0) { return 0; }
  return i32(volume[beside]);
}

// Speed along one axis after the levels on both sides and the losses; y = 1 when an edge holds the water on this axis.
fn pushed(cell: u32, axis: u32, held: u32, square: u32) -> vec2i {
  let p0 = momentum[cell][axis];
  let back = besideOf(cell, axis * 2u);
  let on = besideOf(cell, axis * 2u + 1u);
  let openBack = opens(cell, axis * 2u, p0, back);
  let openOn = opens(cell, axis * 2u + 1u, p0, on);
  let drop = levelBeyond(back, openBack, held) - levelBeyond(on, openOn, held);
  let gained = i32(mulDiv(min(held, L.wave) * 128u, min(u32(abs(drop)), L.pushMax) * L.push, 1u << 23u).x);
  let p = p0 + select(gained, -gained, drop < 0);
  if ((p < 0 && back == CLOSED) || (p > 0 && on == CLOSED)) { return vec2i(0); }
  let kept = i32(mulDiv(u32(abs(p)), square, square + square / L.settle + L.drag).x);
  return vec2i(select(kept, -kept, p < 0), select(1, 0, openBack && openOn));
}

@compute @workgroup_size(8, 8)
fn pushWater(@builtin(global_invocation_id) id: vec3u) {
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  let held = volume[i];
  if (held == 0u) { return; }
  let depth = min(held, 32768u);
  let u = pushed(i, 0u, held, depth * depth);
  let v = pushed(i, 1u, held, depth * depth);
  var p = vec2i(u.x, v.x);
  if (u.y + v.y > 0) { p = alongEdge(p, shoreOf(i, false).out); }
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

// A3b: the water of a cell that draws back, all of it once it is a film, shared between the cells that take it.
fn drawnBack(cell: u32, held: u32) -> vec4u {
  var ways = vec4u(0u);
  for (var d = 0u; d < 4u; d++) {
    let j = besideOf(cell, d);
    if (j < 0) { continue; }
    let there = volume[j];
    if (there != 0u && (edges[j] != RECEDES || there > held || (there == held && u32(j) > cell))) { ways[d] = 1u; }
  }
  let count = ways.x + ways.y + ways.z + ways.w;
  if (count == 0u) { return ways; }
  let leaving = select(held / L.ebb + 1u, held, held <= L.film);
  var asked = vec4u(0u);
  var k = 0u;
  for (var d = 0u; d < 4u; d++) {
    if (ways[d] == 0u) { continue; }
    asked[d] = leaving / count + select(0u, 1u, k < leaving % count);
    k++;
  }
  return asked;
}

@compute @workgroup_size(8, 8)
fn askFluxes(@builtin(global_invocation_id) id: vec3u) {
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  let held = volume[i];
  var asked = vec4u(0u);
  if (held != 0u && edges[i] == RECEDES) {
    asked = drawnBack(i, held);
  } else if (held != 0u) {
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
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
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
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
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

@compute @workgroup_size(8, 8)
fn keepWater(@builtin(global_invocation_id) id: vec3u) {
  if (wetDesk == 0u || any(id.xy >= L.dims)) { return; }
  let i = id.y * L.dims.x + id.x;
  volume[i] = movedVolume[i];
  momentum[i] = movedMomentum[i];
}

@compute @workgroup_size(1)
fn measureDesk() { wetDesk = min(1u, atomicLoad(&counters[1])); }
