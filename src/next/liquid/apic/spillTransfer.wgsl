// A1 (Lot 3, docs/refonte-2026-10/roadmap-atelier-2026-12.md): conservative GPU transfer from APIC particles to
// integer table surface cells (1 024 units/particle) or permanent exit past the tray rim.
// Strict atomic capacity reservation BEFORE particle retirement: if a cell would exceed SPILL_CELL_MAX_UNITS,
// the particle stays active in the solver and `refusedCapacity` increments. Never mutates anything on refusal.
// Prepended with src/next/liquid/spill/units.wgsl at compile time.

struct Particle64 {
  pos: vec4f,
  vel: vec3f,
  pad0: f32,
  c0: vec4f,
  c1: vec4f,
}
struct SurfaceParams {
  origin: vec4f, // x: originX (m), y: originZ (m), z: cellMetres (m), w: unused
  dims: vec4u,   // x: dimsU, y: dimsV, z: count, w: unused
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

const HIT_TABLE: u32 = 1u;
const HIT_EXIT: u32 = 4u;
const SPEED_LIMIT: f32 = 4.0;
const MOM_PER_MPS: f32 = 256.0;

// transferCounters indices:
// 0: transferredParticles (to table)   1: tableUnits
// 2: exitedParticles (past tray rim)   3: exitedUnits
// 4: refusedCapacity                   5: refusedBlocked
// 6: refusedAlreadyConsumed            7: reserved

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

@compute @workgroup_size(64)
fn spillTransfer(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= S.dims.z) { return; }
  // Already retired or inactive: never double-debit.
  if (particles[i].pos.w < 0.0) { return; }

  let base = i * 16u;
  let rec = records[base];
  let kind = rec & 15u;
  if (kind != HIT_TABLE && kind != HIT_EXIT) { return; }

  if (kind == HIT_EXIT) {
    retireParticle(i);
    atomicAdd(&transferCounters[2], 1u);
    atomicAdd(&transferCounters[3], SPILL_UNITS_PER_PARTICLE);
    return;
  }

  // kind == HIT_TABLE: map hit metres (x, z) to surface cell (u, v).
  let mx = bitcast<f32>(records[base + 2u]);
  let mz = bitcast<f32>(records[base + 4u]);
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

  // Atomic capacity reservation BEFORE debit: never exceed SPILL_CELL_MAX_UNITS.
  var cur = atomicLoad(&surfaceVolume[cell]);
  loop {
    if (cur + SPILL_UNITS_PER_PARTICLE > SPILL_CELL_MAX_UNITS) {
      atomicAdd(&transferCounters[4], 1u);
      return;
    }
    let res = atomicCompareExchangeWeak(&surfaceVolume[cell], cur, cur + SPILL_UNITS_PER_PARTICLE);
    if (res.exchanged) { break; }
    cur = res.old_value;
  }

  // Capacity reserved: deposit clamped tangential momentum and retire the particle once.
  let vx = clamp(bitcast<f32>(records[base + 5u]), -SPEED_LIMIT, SPEED_LIMIT);
  let vz = clamp(bitcast<f32>(records[base + 7u]), -SPEED_LIMIT, SPEED_LIMIT);
  let mu = i32(round(vx * MOM_PER_MPS)) * i32(SPILL_UNITS_PER_PARTICLE);
  let mv = i32(round(vz * MOM_PER_MPS)) * i32(SPILL_UNITS_PER_PARTICLE);
  atomicAdd(&surfaceMom[cell * 2u], mu);
  atomicAdd(&surfaceMom[cell * 2u + 1u], mv);

  retireParticle(i);
  atomicAdd(&transferCounters[0], 1u);
  atomicAdd(&transferCounters[1], SPILL_UNITS_PER_PARTICLE);
}
