// A1 + A2 (Lots 3 & 4, docs/refonte-2026-10/roadmap-atelier-2026-12.md):
// Conservative GPU transfer from APIC particles to:
//  1) integer table surface cells inside the tray (HIT_TABLE, 1 024 units/particle), or
//  2) ballistic flight pool past the tray rim (HIT_EXIT -> flight), which steps under constant gravity
//     and lands analytically on the wooden desk outside the tray (table) or exits only past the open outer desk edge.
// Strict atomic capacity reservation BEFORE debit. Prepended with src/next/liquid/spill/units.wgsl at compile time.

struct Particle64 {
  pos: vec4f,
  vel: vec3f,
  pad0: f32,
  c0: vec4f,
  c1: vec4f,
}
struct Flight {
  pos: vec3f,
  units: u32, // 0 = inactive/landed/exited, >0 = active airborne units; K5, bits 16 to 23: how crowded it left the vessel, for the image
  vel: vec3f,
  age: f32,   // seconds since the crossing; < 0 for a drop just launched: minus what is left of its substep
}
struct SurfaceParams {
  origin: vec4f,    // x: originX (m), y: originZ (m), z: cellMetres (m), w: dtSubstep (s)
  dims: vec4u,      // x: dimsU, y: dimsV, z: particleCount, w: maxFlights
  gravity: vec4f,   // xyz: gravity (m/s^2), w: unused
  trayBounds: vec4f, // x: outerTrayMinX (m), y: outerTrayMinZ (m), z: outerTrayMaxX (m), w: outerTrayMaxZ (m)
}

@group(0) @binding(0) var<uniform> S: SurfaceParams;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle64>;
@group(0) @binding(2) var<storage, read> records: array<u32>;
@group(0) @binding(3) var<storage, read_write> codes: array<u32>;
@group(0) @binding(4) var<storage, read_write> overflow: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read> surfaceBlocked: array<u32>;
@group(0) @binding(6) var<storage, read_write> surfaceVolume: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> surfaceMom: array<atomic<i32>>; // interleaved [u, v] per cell
@group(0) @binding(8) var<storage, read_write> transferCounters: array<atomic<u32>>;

// Height of the wood (m), under the tank's floor where the glass has a thick base (K5).
override DESK_Y: f32 = 0.0;
// K5: the outer face of a round vessel, x and z of its axis, radius and rim (m): a drop never flies into the glass, even
// when gravity leans it that way. Radius 0: no vessel.
override GLASS_X: f32 = 0.0;
override GLASS_Z: f32 = 0.0;
override GLASS_R: f32 = 0.0;
override GLASS_RIM: f32 = 0.0;
// K5: the round vessel, whose drops leave without a record: what is past its outer face has gone over the rim.
struct Vessel {
  grid: vec4f, // SI origin of the solver's cells (m), cell (m)
  glass: vec4f, // x, z of the axis, outer radius (m), unused
}
@group(0) @binding(9) var<uniform> V: Vessel;

// Ninth storage buffer of `spillTransfer` (the limit counts every group): SpillTransfer refuses a device with 8.
@group(1) @binding(0) var<storage, read_write> flights: array<Flight>;

const HIT_TABLE: u32 = 1u;
const HIT_EXIT: u32 = 4u;
const SPEED_LIMIT: f32 = 4.0;
const FLIGHT_REACH: f32 = 10.0; // m
const MOM_PER_MPS: f32 = 256.0;

// transferCounters indices (16 u32, then one word per flight: the stack of places given back):
// 0: transferredParticles (to table, tray + desk)  1: tableUnits
// 2: exitedParticles (past open outer desk edge)   3: exitedUnits
// 4: refusedCapacity                               5: refusedBlocked
// 6: activeFlightParticles                         7: activeFlightUnits
// 8: flightCursor (places used at least once)      9: deskLandedParticles (landed outside tray rim on wood)
// 10: deskLandedUnits                              11: places given back, waiting in the stack
// 12: units run off the desk by spillSpread.wgsl, counted in 3 as well

const FREE_STACK: u32 = 16u;
const NO_SLOT: u32 = 0xffffffffu;
// `spillTransfer` only takes places and `stepFlights` only gives them back, in two dispatches: the stack is never pushed
// and popped at once, so the word read after the exchange is settled.
fn takeFlight() -> u32 {
  var free = atomicLoad(&transferCounters[11]);
  while (free > 0u) {
    let res = atomicCompareExchangeWeak(&transferCounters[11], free, free - 1u);
    if (res.exchanged) { return atomicLoad(&transferCounters[FREE_STACK + free - 1u]); }
    free = res.old_value;
  }
  let fresh = atomicAdd(&transferCounters[8], 1u);
  if (fresh < S.dims.w) { return fresh; }
  atomicSub(&transferCounters[8], 1u);
  return NO_SLOT;
}
fn endFlight(slot: u32, units: u32) {
  flights[slot].units = 0u;
  atomicSub(&transferCounters[6], 1u);
  atomicSub(&transferCounters[7], units);
  atomicStore(&transferCounters[FREE_STACK + atomicAdd(&transferCounters[11], 1u)], slot);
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

// Reserves `units` in `surfaceVolume[cell]` atomically; returns true on success, false if capacity would overflow.
// The refusal leaves by `break`: Naga (Firefox) rejects a function whose last statement is a loop left only by `return`.
fn reserveCell(cell: u32, units: u32) -> bool {
  var cur = atomicLoad(&surfaceVolume[cell]);
  loop {
    if (cur + units > SPILL_CELL_MAX_UNITS) {
      atomicAdd(&transferCounters[4], 1u);
      break;
    }
    let res = atomicCompareExchangeWeak(&surfaceVolume[cell], cur, cur + units);
    if (res.exchanged) { return true; }
    cur = res.old_value;
  }
  return false;
}

fn depositMomentum(cell: u32, vx: f32, vz: f32, units: u32) {
  let cvx = clamp(vx, -SPEED_LIMIT, SPEED_LIMIT);
  let cvz = clamp(vz, -SPEED_LIMIT, SPEED_LIMIT);
  let mu = i32(round(cvx * MOM_PER_MPS)) * i32(units);
  let mv = i32(round(cvz * MOM_PER_MPS)) * i32(units);
  atomicAdd(&surfaceMom[cell * 2u], mu);
  atomicAdd(&surfaceMom[cell * 2u + 1u], mv);
}

@compute @workgroup_size(64)
fn spillTransfer(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= S.dims.z) { return; }
  if (particles[i].pos.w < 0.0) { return; }

  let base = i * 16u;
  let rec = records[base];
  let kind = rec & 15u;
  if (kind != HIT_TABLE && kind != HIT_EXIT) { return; }

  let mx = bitcast<f32>(records[base + 2u]);
  let my = bitcast<f32>(records[base + 3u]);
  let mz = bitcast<f32>(records[base + 4u]);
  let vx = bitcast<f32>(records[base + 5u]);
  let vy = bitcast<f32>(records[base + 6u]);
  let vz = bitcast<f32>(records[base + 7u]);

  if (kind == HIT_EXIT) {
    // A2: off the tray at the point and date of the crossing. The rest of the substep is flown by stepFlights, which runs
    // next in the same commit: flown here too, it would count twice and miss a landing in between.
    let slot = takeFlight();
    if (slot == NO_SLOT) {
      atomicAdd(&transferCounters[4], 1u);
      return;
    }
    let left = S.origin.w * (1.0 - clamp(bitcast<f32>(records[base + 1u]), 0.0, 1.0));
    // The record's speed is the one at the end of the substep, gravity included.
    let v0 = vec3f(vx, vy, vz) - S.gravity.xyz * left;
    flights[slot] = Flight(vec3f(mx, my, mz), SPILL_UNITS_PER_PARTICLE, v0, -max(left, 1e-9));
    retireParticle(i);
    atomicAdd(&transferCounters[6], 1u);
    atomicAdd(&transferCounters[7], SPILL_UNITS_PER_PARTICLE);
    return;
  }

  // kind == HIT_TABLE: deposit directly into tray cell.
  let fx = (mx - S.origin.x) / S.origin.z;
  let fz = (mz - S.origin.y) / S.origin.z;
  if (fx < 0.0 || fz < 0.0) {
    atomicAdd(&transferCounters[5], 1u);
    return;
  }
  let u = u32(floor(fx));
  let v = u32(floor(fz));
  if (u >= S.dims.x || v >= S.dims.y) {
    atomicAdd(&transferCounters[5], 1u);
    return;
  }
  let cell = v * S.dims.x + u;
  if (surfaceBlocked[cell] != 0u) {
    atomicAdd(&transferCounters[5], 1u);
    return;
  }
  if (!reserveCell(cell, SPILL_UNITS_PER_PARTICLE)) { return; }
  depositMomentum(cell, vx, vz, SPILL_UNITS_PER_PARTICLE);
  retireParticle(i);
  atomicAdd(&transferCounters[0], 1u);
  atomicAdd(&transferCounters[1], SPILL_UNITS_PER_PARTICLE);
}

// K5: the solver's wall ends at the rim (fixedObstacles.wgsl), so a particle past the outer face came over it. It leaves
// where it is at the end of its substep; stepFlights, next in the same commit, flies it from the following one on.
@compute @workgroup_size(64)
fn vesselTransfer(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= S.dims.z || particles[i].pos.w < 0.0) { return; }
  let at = V.grid.xyz + particles[i].pos.xyz * V.grid.w;
  let off = at.xz - V.glass.xy; let r = length(off);
  if (r <= V.glass.z) { return; }
  let slot = takeFlight();
  if (slot == NO_SLOT) { atomicAdd(&transferCounters[4], 1u); return; } // it waits on the lip
  var v = particles[i].vel * V.grid.w;
  let away = vec3f(off.x, 0.0, off.y) / r;
  v -= min(dot(v, away), 0.0) * away; // the glass stands behind it
  let crowd = u32(clamp(particles[i].pos.w, 0.0, 1.0) * 255.0); // its last cell's particles over those of still water
  flights[slot] = Flight(at, SPILL_UNITS_PER_PARTICLE | (crowd << 16u), v, -1e-9);
  retireParticle(i);
  atomicAdd(&transferCounters[6], 1u);
  atomicAdd(&transferCounters[7], SPILL_UNITS_PER_PARTICLE);
}

// A point under the glass, or in it, brought out to its outer face.
fn outsideGlass(p: vec2f) -> vec2f {
  let axis = vec2f(GLASS_X, GLASS_Z); let off = p - axis; let r = length(off); let least = GLASS_R + 1e-5;
  if (r >= least) { return p; }
  return axis + select(vec2f(1.0, 0.0), off / r, r > 1e-6) * least;
}
// A2: advances all active ballistic flights by one substep `dt = S.origin.w` under constant gravity,
// landing analytically on the wooden desk plane `y = DESK_Y` or exiting past the open outer desk edge.
@compute @workgroup_size(64)
fn stepFlights(@builtin(global_invocation_id) id: vec3u) {
  let slot = id.x;
  if (slot >= S.dims.w) { return; }
  let f = flights[slot];
  if (f.units == 0u) { return; }
  let units = f.units & 0xffffu;

  let fresh = f.age < 0.0;
  let dt = select(S.origin.w, -f.age, fresh);
  let age = select(f.age, 0.0, fresh) + dt;
  let g = S.gravity.xyz;
  let p0 = f.pos;
  let v0 = f.vel;
  var p1 = p0 + v0 * dt + 0.5 * g * dt * dt;
  var v1 = v0 + g * dt;

  if (GLASS_R > 0.0 && p1.y < GLASS_RIM) {
    let beside = outsideGlass(p1.xz);
    if (any(beside != p1.xz)) {
      let away = normalize(beside - vec2f(GLASS_X, GLASS_Z)); let inward = min(dot(v1.xz, away), 0.0) * away;
      p1 = vec3f(beside.x, p1.y, beside.y); v1 -= vec3f(inward.x, 0.0, inward.y);
    }
  }
  if (max(abs(p1.x), max(p1.y, abs(p1.z))) > FLIGHT_REACH) { // under a gravity turned upwards nothing would land
    endFlight(slot, units);
    atomicAdd(&transferCounters[2], 1u);
    atomicAdd(&transferCounters[3], units);
    return;
  }
  if (p1.y > DESK_Y) {
    flights[slot] = Flight(p1, f.units, v1, age);
    return;
  }

  // Exact analytical intercept with the desk plane.
  var tHit = 0.0;
  if (p0.y > DESK_Y && g.y < 0.0) {
    let disc = max(0.0, v0.y * v0.y - 2.0 * g.y * (p0.y - DESK_Y));
    tHit = clamp((-v0.y - sqrt(disc)) / g.y, 0.0, dt);
  }
  var hitX = p0.x + v0.x * tHit;
  var hitZ = p0.z + v0.z * tHit;
  if (GLASS_R > 0.0) {
    let landed = outsideGlass(vec2f(hitX, hitZ)); hitX = landed.x; hitZ = landed.y;
  }
  let fx = (hitX - S.origin.x) / S.origin.z;
  let fz = (hitZ - S.origin.y) / S.origin.z;

  // Outside the extended desk grid -> true open-edge exit.
  if (fx < 0.0 || fz < 0.0 || u32(floor(fx)) >= S.dims.x || u32(floor(fz)) >= S.dims.y) {
    endFlight(slot, units);
    atomicAdd(&transferCounters[2], 1u);
    atomicAdd(&transferCounters[3], units);
    return;
  }

  var u = u32(floor(fx));
  var v = u32(floor(fz));
  var cell = v * S.dims.x + u;
  // A drop skimming straight down the outer face of a rim can land on its blocked footprint cell;
  // deflect it by one cell (3.6 mm) to the nearest open wood/tray cell rather than hovering forever.
  if (surfaceBlocked[cell] != 0u) {
    var found = false;
    let offsets = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
    for (var k = 0; k < 4; k++) {
      let nu = i32(u) + offsets[k].x;
      let nv = i32(v) + offsets[k].y;
      if (nu >= 0 && nv >= 0 && u32(nu) < S.dims.x && u32(nv) < S.dims.y) {
        let nc = u32(nv) * S.dims.x + u32(nu);
        if (surfaceBlocked[nc] == 0u) {
          u = u32(nu);
          v = u32(nv);
          cell = nc;
          found = true;
          break;
        }
      }
    }
    if (!found) {
      atomicAdd(&transferCounters[5], 1u);
      return;
    }
  }
  if (!reserveCell(cell, units)) { return; }
  depositMomentum(cell, v0.x, v0.z, units);

  endFlight(slot, units);
  atomicAdd(&transferCounters[0], 1u);
  atomicAdd(&transferCounters[1], units);

  // Track landings strictly outside the tray outer rim (on the wooden desk).
  let onWood = hitX < S.trayBounds.x || hitX > S.trayBounds.z || hitZ < S.trayBounds.y || hitZ > S.trayBounds.w;
  if (onWood) {
    atomicAdd(&transferCounters[9], 1u);
    atomicAdd(&transferCounters[10], units);
  }
}
