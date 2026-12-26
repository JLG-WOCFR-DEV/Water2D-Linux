// A5 (Lot 5, docs/refonte-2026-10/roadmap-atelier-2026-12.md): water on the four outer vertical glass faces of a desk
// aquarium. Literal 32-bit integer port of src/next/liquid/spill/glass.ts, plus conservative particle capture
// (`glassCapture`) and wet-glass trail memory (`rememberGlass`). Prepended with src/next/liquid/spill/units.wgsl.
// Every entry point binds at most 7 storage buffers (within the default WebGPU limit of 8).

struct Particle64 {
  pos: vec4f,
  vel: vec3f,
  pad0: f32,
  c0: vec4f,
  c1: vec4f,
}

struct GlassParams {
  dims: vec4u,    // x: nuZ, y: nuX, z: nuTotal, w: nv
  counts: vec4u,  // x: particleCount, y: cells, z: drying per quantum (of DAMP), w: glowEnabled
  outerLo: vec4f, // x: outerLo.x, y: outerLo.y, z: outerLo.z, w: cellMetres
  outerHi: vec4f, // x: outerHi.x, y: outerHi.y, z: outerHi.z, w: captureBand (m)
  grid: vec4f,    // x,y,z: solver grid origin (m), w: solver dx (m)
  law0: vec4u,    // x: carry, y: bitcast<u32>(gAccel), z: speedMax, w: drag
  law1: vec4u,    // x: settle, y: pin, z: film, w: edge
  law2: vec4u,    // x: ebb, y: deep, z: patch_, w: grain
  glowLaw: vec4f, // x: keptPerQuantum, y: speedLo, z: speedHi, w: risePerQuantum
}

@group(0) @binding(0) var<uniform> G: GlassParams;
@group(0) @binding(1) var<storage, read_write> volume: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> momentum: array<atomic<i32>>; // interleaved [u, v]
@group(0) @binding(3) var<storage, read_write> fluxes: array<vec4u>;
@group(0) @binding(4) var<storage, read_write> movedVolume: array<u32>;
@group(0) @binding(5) var<storage, read_write> movedMomentum: array<vec2i>;
@group(0) @binding(6) var<storage, read> footCells: array<i32>;
@group(0) @binding(7) var<storage, read_write> wetGlass: u32;
@group(0) @binding(8) var<storage, read_write> counters: array<atomic<u32>>; // spillTransfer.wgsl: 1, 4, 13, 14, 15
@group(0) @binding(9) var<storage, read_write> deskVolume: array<atomic<u32>>;
@group(0) @binding(10) var<storage, read_write> deskMom: array<atomic<i32>>;
@group(0) @binding(11) var<storage, read_write> shown: array<u32>; // bits 0..14: damp; 16..31: glow light
@group(0) @binding(12) var<storage, read_write> particles: array<Particle64>;
@group(0) @binding(13) var<storage, read> records: array<u32>;
@group(0) @binding(14) var<storage, read_write> codes: array<u32>;
@group(0) @binding(15) var<storage, read_write> overflow: array<atomic<u32>>;

const CLOSED: i32 = -1;
const FOOT: i32 = -2;
const LEVEL_ENOUGH: u32 = 5u;
const GLASS_FOOT_PUSH: i32 = 32;
const SPEED_LIMIT: f32 = 4.0;
const MOM_PER_MPS: f32 = 256.0;
const HIT_NONE: u32 = 0u;
const HIT_PANE: u32 = 2u;
const FACE_SIDE: u32 = 0u;
const GRAZE_OUT_MAX: f32 = 0.25; // m/s outward normal speed below which a grazing drop adheres to glass
const DAMP: u32 = 32767u;
const FULL: f32 = 65535.0;
const DARK: f32 = 0.002;

fn faceOfCol(col: u32) -> u32 {
  let nz = G.dims.x;
  let nx = G.dims.y;
  if (col < nz) { return 0u; }
  if (col < 2u * nz) { return 1u; }
  if (col < 2u * nz + nx) { return 2u; }
  return 3u;
}
fn faceStart(face: u32) -> u32 {
  let nz = G.dims.x;
  let nx = G.dims.y;
  if (face == 0u) { return 0u; }
  if (face == 1u) { return nz; }
  if (face == 2u) { return 2u * nz; }
  return 2u * nz + nx;
}
fn faceLen(face: u32) -> u32 {
  return select(G.dims.y, G.dims.x, face < 2u);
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
fn grainOf(col: u32, v: u32) -> i32 {
  let patch_ = G.law2.z;
  let grain = G.law2.w;
  let fine = spotsOf(col, v, patch_);
  let wide = spotsOf(col + 64u, v + 64u, 2u * patch_);
  return (fine * 4 * i32(grain) + wide * i32(grain >> 1u)) / i32(512u * patch_ * patch_);
}
fn pinAt(col: u32, v: u32) -> u32 {
  let share = u32(max(256, 1024 + grainOf(col, v)));
  return max(1u, (G.law1.y * share) / 1024u);
}

// Neighbour inside the four glass faces only (no footCells lookup): -1 at face boundaries, bottom and top.
fn besideInternal(col: u32, v: u32, d: u32) -> i32 {
  let face = faceOfCol(col);
  let start = faceStart(face);
  let end = start + faceLen(face);
  if (d == 0u) { return select(CLOSED, i32(v * G.dims.z + col - 1u), col > start); }
  if (d == 1u) { return select(CLOSED, i32(v * G.dims.z + col + 1u), col + 1u < end); }
  if (d == 2u) { return select(CLOSED, i32((v - 1u) * G.dims.z + col), v > 0u); }
  return select(CLOSED, i32((v + 1u) * G.dims.z + col), v + 1u < G.dims.w);
}

// Neighbour including the foot junction at v == 0 (FOOT when footCells[col] >= 0).
fn besideGlass(col: u32, v: u32, d: u32) -> i32 {
  if (d == 2u && v == 0u) { return select(CLOSED, FOOT, footCells[col] >= 0); }
  return besideInternal(col, v, d);
}

fn gravityGain(excess: u32, absG: u32) -> u32 {
  let whole = absG >> 8u;
  let rem = absG & 255u;
  return excess * whole + mulDiv(excess, rem, 256u).x;
}

fn clampAxisMomentum(p: i32, held: u32, speedMax: u32) -> i32 {
  let limit = i32(held * speedMax);
  return clamp(p, -limit, limit);
}

fn loadMom(i: u32) -> vec2i {
  return vec2i(atomicLoad(&momentum[i * 2u]), atomicLoad(&momentum[i * 2u + 1u]));
}

fn retireParticle(i: u32) {
  particles[i].pos = vec4f(0.0, 10000.0, 0.0, -1.0);
  particles[i].vel = vec3f(0.0);
  particles[i].c0 = vec4f(0.0);
  particles[i].c1 = vec4f(0.0);
  if (codes[i] != 0u) {
    codes[i] = 0u;
    atomicSub(&overflow[4], 1u);
  }
}

fn reserveGlassCell(cell: u32, units: u32) -> bool {
  var cur = atomicLoad(&volume[cell]);
  loop {
    if (cur + units > SPILL_CELL_MAX_UNITS) {
      atomicAdd(&counters[4], 1u);
      break;
    }
    let res = atomicCompareExchangeWeak(&volume[cell], cur, cur + units);
    if (res.exchanged) { return true; }
    cur = res.old_value;
  }
  return false;
}

// Atomically reserves up to `want` units in `deskVolume[cell]`, returning how many units fit.
fn reserveDeskUpTo(cell: u32, want: u32) -> u32 {
  var cur = atomicLoad(&deskVolume[cell]);
  loop {
    if (cur >= SPILL_CELL_MAX_UNITS) { break; }
    let take = min(want, SPILL_CELL_MAX_UNITS - cur);
    let res = atomicCompareExchangeWeak(&deskVolume[cell], cur, cur + take);
    if (res.exchanged) { return take; }
    cur = res.old_value;
  }
  return 0u;
}

// Captures particles hitting or closely grazing the outer vertical glass faces, transferring them conservatively.
@compute @workgroup_size(64)
fn glassCapture(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= G.counts.x) { return; }
  if (particles[i].pos.w < 0.0) { return; }

  let base = i * 16u;
  let rec = records[base];
  let kind = rec & 15u;
  let hitFace = (rec >> 12u) & 3u;
  let directHit = (kind == HIT_PANE && hitFace == FACE_SIDE);
  if (!directHit && kind != HIT_NONE) { return; }

  var m = vec3f(0.0);
  var vel = vec3f(0.0);
  if (directHit) {
    m = vec3f(bitcast<f32>(records[base + 2u]), bitcast<f32>(records[base + 3u]), bitcast<f32>(records[base + 4u]));
    vel = vec3f(bitcast<f32>(records[base + 5u]), bitcast<f32>(records[base + 6u]), bitcast<f32>(records[base + 7u]));
  } else {
    m = G.grid.xyz + particles[i].pos.xyz * G.grid.w;
    vel = particles[i].vel * G.grid.w;
  }

  let cellM = G.outerLo.w;
  if (m.y < G.outerLo.y + 0.5 * cellM || m.y > G.outerHi.y) { return; }

  var face: u32 = 4u;
  if (directHit) {
    let d0 = abs(m.x - G.outerLo.x);
    let d1 = abs(m.x - G.outerHi.x);
    let d2 = abs(m.z - G.outerLo.z);
    let d3 = abs(m.z - G.outerHi.z);
    var best = d0;
    face = 0u;
    if (d1 < best) { best = d1; face = 1u; }
    if (d2 < best) { best = d2; face = 2u; }
    if (d3 < best) { best = d3; face = 3u; }
    if (best > 0.015) { return; }
  } else {
    if (m.y < G.outerLo.y + cellM || m.y > G.outerHi.y - 0.001) { return; }
    let band = G.outerHi.w;
    let inZ = m.z >= G.outerLo.z && m.z <= G.outerHi.z;
    let inX = m.x >= G.outerLo.x && m.x <= G.outerHi.x;
    var best = band + 1.0;
    if (inZ && m.x < G.outerLo.x && (G.outerLo.x - m.x) <= band && -vel.x < GRAZE_OUT_MAX) {
      let d = G.outerLo.x - m.x;
      if (d < best) { best = d; face = 0u; }
    }
    if (inZ && m.x > G.outerHi.x && (m.x - G.outerHi.x) <= band && vel.x < GRAZE_OUT_MAX) {
      let d = m.x - G.outerHi.x;
      if (d < best) { best = d; face = 1u; }
    }
    if (inX && m.z < G.outerLo.z && (G.outerLo.z - m.z) <= band && -vel.z < GRAZE_OUT_MAX) {
      let d = G.outerLo.z - m.z;
      if (d < best) { best = d; face = 2u; }
    }
    if (inX && m.z > G.outerHi.z && (m.z - G.outerHi.z) <= band && vel.z < GRAZE_OUT_MAX) {
      let d = m.z - G.outerHi.z;
      if (d < best) { best = d; face = 3u; }
    }
    if (face >= 4u) { return; }
  }

  let uCoord = select(m.x - G.outerLo.x, m.z - G.outerLo.z, face < 2u);
  let width = faceLen(face);
  let uLocal = u32(clamp(i32(floor(uCoord / cellM)), 0, i32(width) - 1));
  let vLocal = u32(clamp(i32(floor((m.y - G.outerLo.y) / cellM)), 0, i32(G.dims.w) - 1));
  let cell = vLocal * G.dims.z + faceStart(face) + uLocal;

  if (!reserveGlassCell(cell, SPILL_UNITS_PER_PARTICLE)) { return; }
  let vu = clamp(select(vel.x, vel.z, face < 2u), -SPEED_LIMIT, SPEED_LIMIT);
  let vv = clamp(vel.y, -SPEED_LIMIT, SPEED_LIMIT);
  atomicAdd(&momentum[cell * 2u], i32(round(vu * MOM_PER_MPS)) * i32(SPILL_UNITS_PER_PARTICLE));
  atomicAdd(&momentum[cell * 2u + 1u], i32(round(vv * MOM_PER_MPS)) * i32(SPILL_UNITS_PER_PARTICLE));
  retireParticle(i);
  atomicAdd(&counters[13], SPILL_UNITS_PER_PARTICLE);
  atomicAdd(&counters[15], 1u);
}

@compute @workgroup_size(1)
fn measureGlass() {
  wetGlass = min(1u, atomicLoad(&counters[13]));
}

@compute @workgroup_size(8, 8)
fn pushGlass(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z || id.y >= G.dims.w) { return; }
  let col = id.x;
  let v = id.y;
  let i = v * G.dims.z + col;
  let held = atomicLoad(&volume[i]);
  if (held == 0u) {
    atomicStore(&momentum[i * 2u], 0);
    atomicStore(&momentum[i * 2u + 1u], 0);
    return;
  }
  let gAccel = bitcast<i32>(G.law0.y);
  let gSign = select(select(0, 1, gAccel > 0), -1, gAccel < 0);
  let absG = u32(abs(gAccel));
  let downDir = select(select(4u, 3u, gSign > 0), 2u, gSign < 0);

  let depth = min(held, 32768u);
  let square = depth * depth;
  let denom = square + square / G.law1.x + G.law0.w;
  let pinEff = pinAt(col, v);
  var downBeside = CLOSED;
  if (downDir < 4u) { downBeside = besideGlass(col, v, downDir); }
  let downWet = downBeside == FOOT || (downBeside >= 0 && atomicLoad(&volume[u32(downBeside)]) > 0u);

  let p0 = loadMom(i);
  var pu = p0.x;
  let left = besideGlass(col, v, 0u);
  let right = besideGlass(col, v, 1u);
  if ((pu < 0 && left == CLOSED) || (pu > 0 && right == CLOSED)) { pu = 0; }
  let keptU = i32(mulDiv(u32(abs(pu)), square, denom).x);
  pu = clampAxisMomentum(select(keptU, -keptU, pu < 0), held, G.law0.z);

  var pv = p0.y;
  if (gSign != 0) {
    let excess = select(select(0u, held - pinEff, held > pinEff), held, downWet);
    if (excess > 0u) {
      let dv = i32(gravityGain(excess, absG));
      pv += select(dv, -dv, gSign < 0);
    }
  }
  let backV = besideGlass(col, v, 2u);
  let onV = besideGlass(col, v, 3u);
  if ((pv < 0 && backV == CLOSED) || (pv > 0 && onV == CLOSED)) { pv = 0; }
  let keptV = i32(mulDiv(u32(abs(pv)), square, denom).x);
  pv = clampAxisMomentum(select(keptV, -keptV, pv < 0), held, G.law0.z);

  atomicStore(&momentum[i * 2u], pu);
  atomicStore(&momentum[i * 2u + 1u], pv);
}

@compute @workgroup_size(8, 8)
fn askGlassFluxes(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z || id.y >= G.dims.w) { return; }
  let col = id.x;
  let v = id.y;
  let i = v * G.dims.z + col;
  let held = atomicLoad(&volume[i]);
  var asked = vec4u(0u);
  if (held != 0u) {
    let gAccel = bitcast<i32>(G.law0.y);
    let gSign = select(select(0, 1, gAccel > 0), -1, gAccel < 0);
    let downDir = select(select(4u, 3u, gSign > 0), 2u, gSign < 0);
    let pinEff = pinAt(col, v);
    let p = loadMom(i);

    for (var d = 0u; d < 4u; d++) {
      let beside = besideGlass(col, v, d);
      if (beside == CLOSED) { continue; }
      let isFoot = beside == FOOT;
      var there = 0u;
      if (!isFoot) { there = atomicLoad(&volume[u32(beside)]); }
      let isDown = d == downDir;

      if (d < 2u) {
        if (there == 0u && held < G.law1.w) { continue; }
        let sum = p.x + atomicLoad(&momentum[u32(beside) * 2u]);
        let carried = i32(mulDiv(u32(abs(sum)), G.law0.x, 1u << 25u).x);
        let apart = max(held, there) - min(held, there);
        let smoothing = mulDiv(apart, min(held + there, 2u * G.law2.y), 32u * G.law2.y);
        let levelled = i32(smoothing.x + select(0u, 1u, smoothing.y != 0u && apart >= LEVEL_ENOUGH));
        let leaving = select(-carried, carried, (sum > 0) == ((d & 1u) == 1u)) + select(-levelled, levelled, held > there);
        asked[d] = min(u32(max(leaving, 0)), held);
      } else if (isDown) {
        if (!isFoot && there == 0u && held <= pinEff) { continue; }
        let otherV = select(atomicLoad(&momentum[u32(beside) * 2u + 1u]), p.y, isFoot);
        let sum = p.y + otherV;
        let carried = mulDiv(u32(abs(sum)), G.law0.x, 1u << 25u).x;
        let along = select(0u, carried, (sum > 0) == (d == 3u));
        var tailDrain = 0u;
        if (isFoot || there > 0u) {
          tailDrain = select(held / G.law2.x + 1u, held, held <= G.law1.z);
        }
        asked[d] = min(held, max(along, tailDrain));
      } else {
        if (there == 0u && held < G.law1.w) { continue; }
        var otherV = 0;
        if (!isFoot) { otherV = atomicLoad(&momentum[u32(beside) * 2u + 1u]); }
        let sum = p.y + otherV;
        if ((sum > 0) == (d == 3u)) {
          let carried = mulDiv(u32(abs(sum)), G.law0.x, 1u << 25u).x;
          asked[d] = min(held, carried);
        }
      }
    }
    if (asked.x + asked.y + asked.z + asked.w > held) { asked = distribute4(held, asked); }
  }
  fluxes[i] = asked;
}

@compute @workgroup_size(8, 8)
fn roomGlassFluxes(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z || id.y >= G.dims.w) { return; }
  let col = id.x;
  let v = id.y;
  let j = v * G.dims.z + col;
  var incoming = vec4u(0u);
  for (var d = 0u; d < 4u; d++) {
    let i = besideInternal(col, v, d);
    if (i >= 0) { incoming[d] = fluxes[u32(i)][d ^ 1u]; }
  }
  let room = SPILL_CELL_MAX_UNITS - atomicLoad(&volume[j]);
  if (incoming.x + incoming.y + incoming.z + incoming.w <= room) { return; }
  let shares = distribute4(room, incoming);
  for (var d = 0u; d < 4u; d++) {
    let i = besideInternal(col, v, d);
    if (i >= 0) { fluxes[u32(i)][d ^ 1u] = shares[d]; }
  }
}

fn momentumBetween(cell: u32, begin: u32, units: u32) -> vec2i {
  if (units == 0u) { return vec2i(0); }
  let held = atomicLoad(&volume[cell]);
  let p = loadMom(cell);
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
fn moveGlass(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z || id.y >= G.dims.w) { return; }
  let col = id.x;
  let v = id.y;
  let i = v * G.dims.z + col;
  let out = fluxes[i];
  let leaving = out.x + out.y + out.z + out.w;
  let stays = atomicLoad(&volume[i]) - leaving;
  var units = stays;
  var p = momentumBetween(i, leaving, stays);
  for (var d = 0u; d < 4u; d++) {
    let beside = besideInternal(col, v, d);
    if (beside < 0) { continue; }
    let theirs = fluxes[u32(beside)];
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
}

@compute @workgroup_size(8, 8)
fn keepGlass(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z || id.y >= G.dims.w) { return; }
  let i = id.y * G.dims.z + id.x;
  atomicStore(&volume[i], movedVolume[i]);
  atomicStore(&momentum[i * 2u], movedMomentum[i].x);
  atomicStore(&momentum[i * 2u + 1u], movedMomentum[i].y);
}

// Foot junction: transfers bottom-row (v == 0) downward outflow into the desk puddle atomically.
// Debit glass == credit desk; any unit that does not fit in the desk cell is returned to glass cell (col, 0).
@compute @workgroup_size(64)
fn footToDesk(@builtin(global_invocation_id) id: vec3u) {
  if (wetGlass == 0u || id.x >= G.dims.z) { return; }
  let col = id.x;
  let want = fluxes[col].z;
  if (want == 0u) { return; }
  let foot = footCells[col];
  if (foot < 0) {
    atomicAdd(&volume[col], want);
    return;
  }
  let taken = reserveDeskUpTo(u32(foot), want);
  if (taken > 0u) {
    let face = faceOfCol(col);
    let nx = select(select(0, 1, face == 1u), -1, face == 0u);
    let nz = select(select(0, 1, face == 3u), -1, face == 2u);
    if (nx != 0) { atomicAdd(&deskMom[u32(foot) * 2u], nx * i32(taken) * GLASS_FOOT_PUSH); }
    if (nz != 0) { atomicAdd(&deskMom[u32(foot) * 2u + 1u], nz * i32(taken) * GLASS_FOOT_PUSH); }
    atomicSub(&counters[13], taken);
    atomicAdd(&counters[1], taken);
    atomicAdd(&counters[14], taken);
  }
  if (taken < want) {
    atomicAdd(&volume[col], want - taken);
  }
}

// Once per quantum: remembers wet glass trail (dries after water slides past) and optional glow light.
@compute @workgroup_size(64)
fn rememberGlass(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= G.counts.y) { return; }
  let units = atomicLoad(&volume[id.x]);
  let was = shown[id.x];
  if (units == 0u) {
    let damp = was & DAMP;
    if (was != 0u) { shown[id.x] = damp - min(damp, G.counts.z); }
    return;
  }
  var light = 0.0;
  if (G.counts.w != 0u) {
    let kept = f32(was >> 16u) / FULL * G.glowLaw.x;
    let p = loadMom(id.x);
    let push = smoothstep(G.glowLaw.y, G.glowLaw.z, length(vec2f(p)) / (256.0 * f32(units)));
    light = kept + max(push - kept, 0.0) * G.glowLaw.w;
    if (light < DARK) { light = 0.0; }
  }
  shown[id.x] = DAMP | (u32(light * FULL) << 16u);
}
