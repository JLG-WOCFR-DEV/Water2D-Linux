// APIC + MAC pressure projection, ghost-fluid free surface (decision V2-04, docs/refonte-2026-10/decisions/solveur-v2.md).
// Grid units: one cell = dx metres; cell c spans [c, c+1); MAC face values live on "face nodes" n in [0, dims] per axis:
// the x-face at (n.x, n.y + 0.5, n.z + 0.5) separates cells n - ex and n (likewise for y, z).
// Fixed-point integer atomics make P2G independent of thread order (determinism on a given device).

struct Particle {
  pos: vec4f,  // xyz cells, w = particles in its cell / rest density (diagnostic only)
  vel: vec4f,  // xyz cells/s
  c0: vec4f,   // rows of the APIC affine matrix C (1/s)
  c1: vec4f,
  c2: vec4f,
}
struct Params {
  dims: vec4u,     // nx, ny, nz (cells), live particles
  lo: vec4f,       // interior lower walls (cells), SI origin Y (metres)
  hi: vec4f,       // interior upper walls (cells), dx (metres)
  sim: vec4f,      // dt s, fixed-point scale, rest density (particles/cell), particle radius for phi (cells)
  gravity: vec4f,  // xyz cells/s^2
  solver: vec4f,   // SOR omega, max speed cells/s, interior FLIP ratio, surface FLIP ratio
  flags: vec4u,    // colour (2 = extension init), impulse count, body slots, force bit 0 / transport bits 1..3
}
// Rigid sphere (V2-12). Cells and cells/s; k = water mass of one cell / body mass, so a = k * sum(p n) (+ gravity).
struct Body {
  posRadius: vec4f,
  velocity: vec4f,  // xyz, active (1 = yes)
  props: vec4f,     // k, restitution, held (1 = yes), unused
  grabTarget: vec4f, // grab target xyz (cells), responsiveness (1/s)
  colour: vec4f,    // linear rgb, density kg/m3 (for the UI)
}
struct Impulse { centerRadius: vec4f, delta: vec4f } // cells, cells; delta velocity cells/s
struct Impulses { items: array<Impulse, 16> }

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> faceAcc: array<atomic<i32>>;   // 6 per face node: momentum_a, weight_a
@group(0) @binding(3) var<storage, read_write> cellCount: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> faceVel: array<vec4f>;         // xyz velocity, w = validity bits
@group(0) @binding(5) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(6) var<storage, read_write> rhs: array<f32>;
@group(0) @binding(7) var<storage, read_write> cellType: array<u32>;          // 0 air, 1 fluid, 2 solid
@group(0) @binding(8) var<storage, read_write> phiAcc: array<atomic<u32>>;     // 1e6 - 1000 * distance to nearest particle
@group(0) @binding(9) var<uniform> impulses: Impulses;
@group(0) @binding(10) var<storage, read_write> bodies: array<Body, 8>;
@group(0) @binding(11) var<storage, read_write> bodyForces: array<atomic<i32>, 32>; // 4 per body, fixed point x 256
@group(0) @binding(12) var<storage, read_write> faceVelOld: array<vec4f>;      // transferred velocity before forces (FLIP reference)
@group(0) @binding(17) var<storage, read_write> bodyForceLast: array<vec4f, 8>; // binding 13 belongs to M4's surface texture
@group(0) @binding(14) var<storage, read> pressureExtRead: array<f32>;
@group(0) @binding(15) var<storage, read_write> pressureExtWrite: array<f32>;
@group(0) @binding(16) var<storage, read_write> bodySurfaceForce: array<vec4f, 8>;
@group(0) @binding(18) var<storage, read_write> residualBlocks: array<vec4f>;
var<workgroup> divergenceTerms: array<vec2f, 64>;

override BODY_SURFACE_SAMPLES: u32 = 256u;
var<workgroup> surfaceTerms: array<vec3f, 256>;

const WG = 64u;

fn enc(value: f32) -> i32 { return i32(round(value * P.sim.y)); }
fn dec(value: i32) -> f32 { return f32(value) / P.sim.y; }
fn cellIndex(c: vec3i) -> u32 { return u32(c.x) + P.dims.x * (u32(c.y) + P.dims.y * u32(c.z)); }
fn insideCells(c: vec3i) -> bool { return all(c >= vec3i(0)) && all(vec3u(c) < P.dims.xyz); }
fn fdims() -> vec3u { return P.dims.xyz + 1u; }
fn faceIndex(n: vec3i) -> u32 { let d = fdims(); return u32(n.x) + d.x * (u32(n.y) + d.y * u32(n.z)); }
fn insideFace(n: vec3i) -> bool { return all(n >= vec3i(0)) && all(vec3u(n) < fdims()); }
fn cellSolid(c: vec3i) -> bool {
  if (!insideCells(c)) { return true; }
  let x = vec3f(c) + 0.5;
  return any(x < P.lo.xyz) || any(x > P.hi.xyz);
}
fn axisUnit(a: i32) -> vec3f { return select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), a == 1), vec3f(1.0, 0.0, 0.0), a == 0); }
fn axisCell(a: i32) -> vec3i { return vec3i(axisUnit(a)); }
fn clampInside(x: vec3f) -> vec3f { return clamp(x, P.lo.xyz + 0.001, P.hi.xyz - 0.001); }
// Index of the active body whose sphere contains the centre of cell c, or -1.
fn bodyAt(c: vec3i) -> i32 {
  let x = vec3f(c) + 0.5;
  for (var i = 0u; i < P.flags.z; i++) {
    let b = bodies[i];
    if (b.velocity.w > 0.5 && length(x - b.posRadius.xyz) < b.posRadius.w) { return i32(i); }
  }
  return -1;
}

struct Weights { w: array<vec3f, 3>, base: vec3i }
// Quadratic B-spline weights for nodes at base + i + 0.5 (i = 0..2).
fn weights(p: vec3f) -> Weights {
  let cell = floor(p);
  let f = p - cell - 0.5;
  return Weights(array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f)), vec3i(cell) - 1);
}
fn cellPhi(c: vec3i) -> f32 {
  let encoded = atomicLoad(&phiAcc[cellIndex(c)]);
  let distance = select(1000.0, (1e6 - f32(encoded)) / 1000.0, encoded > 0u);
  return distance - P.sim.w;
}
fn ghostTheta(phiFluid: f32, phiAir: f32) -> f32 { return clamp(phiFluid / (phiFluid - phiAir), 0.1, 1.0); }

@group(0) @binding(13) var surfaceOut: texture_storage_2d<r32float, write>;
// Read-only extraction from the final solved cell interface. It cannot alter pressure, transport or body forces.
@compute @workgroup_size(8, 8)
fn surfaceHeight(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x || id.y >= P.dims.z) { return; }
  var height = -1.0;
  for (var y = i32(P.dims.y) - 2; y >= 0; y--) {
    let c = vec3i(i32(id.x), y, i32(id.y));
    let above = c + vec3i(0, 1, 0);
    if (cellType[cellIndex(c)] == 1u && cellType[cellIndex(above)] == 0u) {
      height = P.lo.w + (f32(y) + 0.5 + ghostTheta(cellPhi(c), cellPhi(above))) * P.hi.w;
      break;
    }
  }
  textureStore(surfaceOut, vec2i(id.xy), vec4f(height));
}

// Commands: smooth velocity kicks around a centre (stir, splash), applied once per quantum before transfer.
@compute @workgroup_size(WG)
fn applyImpulses(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var v = particles[id.x].vel.xyz;
  let x = particles[id.x].pos.xyz;
  for (var i = 0u; i < P.flags.y; i++) {
    let item = impulses.items[i];
    let r = max(item.centerRadius.w, 1e-3);
    let d = length(x - item.centerRadius.xyz) / r;
    if (d < 1.0) { let s = 1.0 - d * d; v += item.delta.xyz * s * s; }
  }
  particles[id.x].vel = vec4f(v, 0.0);
}

@compute @workgroup_size(WG)
fn p2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  let p = particles[id.x];
  for (var a = 0; a < 3; a++) {
    let shift = 0.5 * axisUnit(a);
    let W = weights(p.pos.xyz + shift);
    let row = select(select(p.c2.xyz, p.c1.xyz, a == 1), p.c0.xyz, a == 0);
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!insideFace(n)) { continue; }
      let w = W.w[i].x * W.w[j].y * W.w[k].z;
      let offset = vec3f(n) + 0.5 - shift - p.pos.xyz;
      let b = faceIndex(n) * 6u + u32(a) * 2u;
      atomicAdd(&faceAcc[b], enc(w * (p.vel[a] + dot(row, offset))));
      atomicAdd(&faceAcc[b + 1u], enc(w));
    }}}
  }
  let cell = vec3i(floor(p.pos.xyz));
  if (insideCells(cell)) { atomicAdd(&cellCount[cellIndex(cell)], 1u); }
  for (var i = -1; i <= 1; i++) { for (var j = -1; j <= 1; j++) { for (var k = -1; k <= 1; k++) {
    let c = cell + vec3i(i, j, k);
    if (!insideCells(c)) { continue; }
    atomicMax(&phiAcc[cellIndex(c)], u32(max(1e6 - 1000.0 * length(vec3f(c) + 0.5 - p.pos.xyz), 1.0)));
  }}}
}

@compute @workgroup_size(WG)
fn faces(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var v = vec3f(0.0);
  var bits = 0u;
  for (var a = 0; a < 3; a++) {
    if (cellSolid(n) || cellSolid(n - axisCell(a))) { bits |= 1u << u32(a); continue; } // wall: valid, zero
    let bodyHi = bodyAt(n);
    let bodyLo = bodyAt(n - axisCell(a));
    if (bodyHi >= 0 || bodyLo >= 0) {
      let vHi = select(0.0, bodies[max(bodyHi, 0)].velocity[a], bodyHi >= 0);
      let vLo = select(0.0, bodies[max(bodyLo, 0)].velocity[a], bodyLo >= 0);
      v[a] = select(select(vLo, vHi, bodyHi >= 0), 0.5 * (vHi + vLo), bodyHi >= 0 && bodyLo >= 0);
      bits |= 1u << u32(a);
      continue;
    }
    let b = id.x * 6u + u32(a) * 2u;
    let w = dec(atomicLoad(&faceAcc[b + 1u]));
    if (w > 1e-6) {
      v[a] = dec(atomicLoad(&faceAcc[b])) / w;
      bits |= 1u << u32(a);
    }
  }
  faceVelOld[id.x] = vec4f(v, f32(bits));
  for (var a = 0; a < 3; a++) {
    if ((bits & (1u << u32(a))) != 0u && !(cellSolid(n) || cellSolid(n - axisCell(a))) && bodyAt(n) < 0 && bodyAt(n - axisCell(a)) < 0) {
      v[a] += P.gravity[a] * P.sim.x;
    }
  }
  faceVel[id.x] = vec4f(v, f32(bits));
}

@compute @workgroup_size(WG)
fn cells(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  if (cellSolid(c)) { cellType[id.x] = 2u; pressure[id.x] = 0.0; return; }
  if (bodyAt(c) >= 0) { cellType[id.x] = 3u; pressure[id.x] = 0.0; return; }
  if (cellPhi(c) >= 0.0) { cellType[id.x] = 0u; pressure[id.x] = 0.0; return; }
  cellType[id.x] = 1u;
  var divergence = 0.0;
  for (var a = 0; a < 3; a++) {
    divergence += faceVel[faceIndex(c + axisCell(a))][a] - faceVel[faceIndex(c)][a];
  }
  rhs[id.x] = divergence / P.sim.x;
}

// Red-black SOR on the Poisson equation, warm-started from the previous substep's pressure.
@compute @workgroup_size(WG)
fn pressureSweep(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z || cellType[id.x] != 1u) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  if (u32(c.x + c.y + c.z) % 2u != P.flags.x) { return; }
  var sum = 0.0;
  var diagonal = 0.0;
  let phiC = cellPhi(c);
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (cellSolid(nb) || cellType[cellIndex(nb)] == 3u) { continue; }
      if (cellType[cellIndex(nb)] == 1u) { sum += pressure[cellIndex(nb)]; diagonal += 1.0; }
      else { diagonal += 1.0 / ghostTheta(phiC, cellPhi(nb)); } // ghost pressure p_c (1 - 1/theta)
    }
  }
  if (diagonal < 0.5) { return; }
  pressure[id.x] = mix(pressure[id.x], (sum - rhs[id.x]) / diagonal, P.solver.x);
}

@compute @workgroup_size(WG)
fn project(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var f = faceVel[id.x];
  var bits = u32(f.w);
  for (var a = 0; a < 3; a++) {
    let lo = n - axisCell(a);
    if (cellSolid(n) || cellSolid(lo)) { f[a] = 0.0; continue; }
    let tHi = cellType[cellIndex(n)];
    let tLo = cellType[cellIndex(lo)];
    if (tHi == 3u || tLo == 3u) { continue; } // rigid body face keeps the body velocity
    if (tHi != 1u && tLo != 1u) { continue; }
    var pHi = pressure[cellIndex(n)];
    var pLo = pressure[cellIndex(lo)];
    if (tHi != 1u) { pHi = pLo * (1.0 - 1.0 / ghostTheta(cellPhi(lo), cellPhi(n))); }
    if (tLo != 1u) { pLo = pHi * (1.0 - 1.0 / ghostTheta(cellPhi(n), cellPhi(lo))); }
    f[a] -= P.sim.x * (pHi - pLo);
    bits |= 1u << u32(a);
  }
  faceVel[id.x] = vec4f(f.xyz, f32(bits));
}

// Read-only diagnostic after projection: velocities are cells/s, so their cell differences are divergence in s^-1.
@compute @workgroup_size(64)
fn diagnoseDivergence(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = vec2f(0.0);
  if (id.x < P.dims.x * P.dims.y * P.dims.z && cellType[id.x] == 1u) {
    let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
    var divergence = 0.0;
    for (var a = 0; a < 3; a++) { divergence += faceVel[faceIndex(c + axisCell(a))][a] - faceVel[faceIndex(c)][a]; }
    term = vec2f(abs(divergence), abs(rhs[id.x]) * P.sim.x);
  }
  divergenceTerms[lane] = term; workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride /= 2u) {
    if (lane < stride) { divergenceTerms[lane] = max(divergenceTerms[lane], divergenceTerms[lane + stride]); }
    workgroupBarrier();
  }
  if (lane == 0u) { residualBlocks[group.x] = vec4f(divergenceTerms[0], 0.0, 0.0); }
}

// cellPhi is nearest-particle distance minus radius, not a distance into the bulk (it never falls below -radius).
// Extend the actual fluid-air face crossings inward by one cell for FLIP blending; walls and bodies are not free surfaces.
fn surfaceFlipWeight(c: vec3i) -> f32 {
  if (P.solver.w == P.solver.z) { return 0.0; }
  if (!insideCells(c)) { return 1.0; }
  let kind = cellType[cellIndex(c)];
  if (kind == 0u) { return 1.0; }
  if (kind != 1u) { return 0.0; }
  let phiC = cellPhi(c);
  var weight = 0.0;
  for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
    let nb = c + s * axisCell(a);
    if (insideCells(nb) && cellType[cellIndex(nb)] == 0u) {
      let distance = phiC / (phiC - cellPhi(nb));
      weight = max(weight, clamp(1.0 - distance, 0.0, 1.0));
    }
  } }
  return weight;
}

// Marker transport is separate from APIC/FLIP momentum. Degree (2,1,1) per MAC component
// commutes with the discrete divergence on a complete field (CPU oracle: transport.ts).
fn markerVelocity(x: vec3f, model: u32) -> vec3f {
  var velocity = vec3f(0.0);
  for (var a = 0; a < 3; a++) {
    if (model == 3u) {
      let cell = vec3i(floor(x));
      let right = cell + axisCell(a);
      if (insideFace(cell) && insideFace(right)) {
        velocity[a] = mix(faceVel[faceIndex(cell)][a], faceVel[faceIndex(right)][a], fract(x[a]));
      }
      continue;
    }
    var W = weights(x + 0.5 * axisUnit(a));
    var extent = vec3i(3);
    if (model == 2u) {
      let base = floor(x - 0.5);
      let f = x - 0.5 - base;
      for (var b = 0; b < 3; b++) { if (b != a) {
        W.base[b] = i32(base[b]);
        W.w[0][b] = 1.0 - f[b]; W.w[1][b] = f[b]; W.w[2][b] = 0.0;
        extent[b] = 2;
      } }
    }
    for (var i = 0; i < extent.x; i++) { for (var j = 0; j < extent.y; j++) { for (var k = 0; k < extent.z; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!insideFace(n)) { continue; }
      // Missing faces are explicitly zero; renormalising would destroy the compatible basis.
      velocity[a] += W.w[i].x * W.w[j].y * W.w[k].z * faceVel[faceIndex(n)][a];
    } } }
  }
  let speed = length(velocity);
  if (speed > P.solver.y) { velocity *= P.solver.y / speed; }
  return velocity;
}

// Exact flow of the separable affine velocity inside each MAC cell. The normal component
// is continuous at a shared face; tangential jumps are handled at the calculated exit time.
fn advanceMacCell(start: vec3f) -> vec3f {
  var x = start;
  var cell = vec3i(floor(start));
  var remaining = P.sim.x;
  for (var segment = 0; segment < 32; segment++) {
    if (remaining <= 0.0) { return x; }
    if (!insideFace(cell)) { return x; }
    let low = faceVel[faceIndex(cell)].xyz;
    var slope = vec3f(0.0);
    for (var a = 0; a < 3; a++) {
      let right = cell + axisCell(a);
      if (insideFace(right)) { slope[a] = faceVel[faceIndex(right)][a] - low[a]; }
    }
    let velocity = low + slope * (x - vec3f(cell));
    var time = remaining;
    var crossed = -1;
    for (var a = 0; a < 3; a++) {
      if (abs(velocity[a]) < 1e-8) { continue; }
      let faceCoordinate = f32(cell[a]) + select(0.0, 1.0, velocity[a] > 0.0);
      let distance = faceCoordinate - x[a];
      let ratio = slope[a] * distance / velocity[a];
      if (ratio <= -1.0) { continue; }
      var exit = distance / velocity[a] * (1.0 + ratio * (-0.5 + ratio * (1.0 / 3.0 - 0.25 * ratio)));
      if (abs(ratio) >= 0.01) { exit = log(1.0 + ratio) / slope[a]; }
      if (exit >= -1e-7 && exit < time) { time = max(0.0, exit); crossed = a; }
    }
    for (var a = 0; a < 3; a++) {
      let z = slope[a] * time;
      var integral = time * (1.0 + z * (0.5 + z * (1.0 / 6.0 + z / 24.0)));
      if (abs(z) >= 0.01) { integral = (exp(z) - 1.0) / slope[a]; }
      x[a] += velocity[a] * integral;
    }
    remaining -= time;
    if (crossed < 0) { return x; }
    let direction = select(-1, 1, velocity[crossed] > 0.0);
    x[crossed] = f32(cell[crossed]) + select(0.0, 1.0, direction > 0);
    cell[crossed] += direction;
  }
  // The CPU reference throws on this same invalid substep; never silently drop remaining time.
  return vec3f(bitcast<f32>(0x7fc00000u | P.flags.w));
}

@compute @workgroup_size(WG)
fn g2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var p = particles[id.x];
  let flip = mix(P.solver.z, P.solver.w, surfaceFlipWeight(vec3i(floor(p.pos.xyz))));
  var v = vec3f(0.0);
  var rows = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var a = 0; a < 3; a++) {
    let shift = 0.5 * axisUnit(a);
    let W = weights(p.pos.xyz + shift);
    var sum = 0.0;
    var sumOld = 0.0;
    var total = 0.0;
    var row = vec3f(0.0);
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!insideFace(n)) { continue; }
      let f = faceVel[faceIndex(n)];
      if ((u32(f.w) & (1u << u32(a))) == 0u) { continue; }
      let w = W.w[i].x * W.w[j].y * W.w[k].z;
      sum += w * f[a];
      sumOld += w * faceVelOld[faceIndex(n)][a];
      row += w * f[a] * (vec3f(n) + 0.5 - shift - p.pos.xyz);
      total += w;
    }}}
    // APIC velocity plus a FLIP share of the particle's own history: less numerical damping of waves
    if (total > 1e-6) { v[a] = sum / total + flip * (p.vel[a] - sumOld / total); rows[a] = 4.0 * row / total; }
  }
  // Safety bound on transport (not a display-rate lever): never move more than the configured speed.
  let speed = length(v);
  if (speed > P.solver.y) { v *= P.solver.y / speed; }
  p.vel = vec4f(v, 0.0);
  p.c0 = vec4f(rows[0], 0.0); p.c1 = vec4f(rows[1], 0.0); p.c2 = vec4f(rows[2], 0.0);
  let cell = vec3i(floor(p.pos.xyz));
  if (insideCells(cell)) { p.pos.w = f32(atomicLoad(&cellCount[cellIndex(cell)])) / P.sim.z; }
  var x = p.pos.xyz + v * P.sim.x;
  let transport = P.flags.w >> 1u;
  if (transport == 4u) {
    x = advanceMacCell(p.pos.xyz);
    let displacement = x - p.pos.xyz;
    let distance = length(displacement);
    let limit = P.solver.y * P.sim.x;
    if (distance > limit) { x = p.pos.xyz + displacement * (limit / distance); }
  } else if (transport != 0u) {
    let first = markerVelocity(p.pos.xyz, transport);
    let midpoint = clampInside(p.pos.xyz + 0.5 * P.sim.x * first);
    x = p.pos.xyz + P.sim.x * markerVelocity(midpoint, transport);
  }
  for (var i = 0u; i < P.flags.z; i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let d = x - b.posRadius.xyz;
    let r = length(d);
    if (r < b.posRadius.w && r > 1e-5) {
      let n = d / r;
      x = b.posRadius.xyz + n * b.posRadius.w * 1.001;
      let inward = dot(v - b.velocity.xyz, n);
      if (inward < 0.0) { v -= inward * n; }
    }
  }
  p.vel = vec4f(v, 0.0);
  p.pos = vec4f(clampInside(x), p.pos.w);
  particles[id.x] = p;
}

// Pressure force on each body: sum over fluid-body faces of p n, n pointing from the fluid into the body.
@compute @workgroup_size(WG)
fn accumulateBodyForces(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z || cellType[id.x] != 1u) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (cellSolid(nb) || cellType[cellIndex(nb)] != 3u) { continue; }
      let body = bodyAt(nb);
      if (body < 0) { continue; }
      // the cell-centred pressure is half a cell away from the face: extrapolate it with the local gradient
      // (otherwise hydrostatic buoyancy is overestimated by about one cell of height)
      let opposite = c - s * axisCell(a);
      var faceP = pressure[id.x];
      if (!cellSolid(opposite) && cellType[cellIndex(opposite)] == 1u) { faceP += 0.5 * (pressure[id.x] - pressure[cellIndex(opposite)]); }
      atomicAdd(&bodyForces[u32(body) * 4u + u32(a)], i32(round(faceP * f32(s) * 256.0)));
    }
  }
}

// Pressure is a derived field: never overwrite the warm-start solver pressure in body cells.
@compute @workgroup_size(WG)
fn extendPressure(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  let kind = cellType[id.x];
  if (P.flags.x == 2u) {
    var value = 1e30; // unfilled; distant air must not seed a hydrostatic gradient inside a dry body
    if (kind == 1u) { value = pressure[id.x]; }
    if (kind == 0u) {
      var sum = 0.0;
      var count = 0.0;
      for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
        let nb = c + s * axisCell(a);
        if (!cellSolid(nb) && cellType[cellIndex(nb)] == 1u) {
          sum += pressure[cellIndex(nb)] * (1.0 - 1.0 / ghostTheta(cellPhi(nb), cellPhi(c))); count += 1.0;
        }
      } }
      if (count > 0.0) { value = sum / count; }
    }
    pressureExtWrite[id.x] = value;
    return;
  }
  var value = pressureExtRead[id.x];
  if (kind == 3u && value > 1e29) {
    var sum = 0.0;
    var count = 0.0;
    for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (cellSolid(nb)) { continue; }
      let p = pressureExtRead[cellIndex(nb)];
      if (p < 1e29) { sum += p + dot(P.gravity.xyz, vec3f(c - nb)); count += 1.0; }
    } }
    if (count > 0.0) { value = sum / count; }
  }
  pressureExtWrite[id.x] = value;
}

fn extendedPressureAt(point: vec3f) -> f32 {
  let sample = point - 0.5;
  let base = vec3i(floor(sample));
  let f = fract(sample);
  let lo = vec3i(ceil(P.lo.xyz - 0.5));
  let hi = vec3i(floor(P.hi.xyz - 0.5));
  var pressureSum = 0.0;
  for (var z = 0; z < 2; z++) { for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) {
    // Nearest non-wall cell for samples outside the tank or in its guard cells.
    let c = clamp(base + vec3i(x, y, z), lo, hi);
    let p = pressureExtRead[cellIndex(c)];
    let w = select(1.0 - f.x, f.x, x == 1) * select(1.0 - f.y, f.y, y == 1) * select(1.0 - f.z, f.z, z == 1);
    if (p < 1e29) { pressureSum += w * p; }
  } } }
  // Ghost air values locate p=0 but are not tensile traction on the dry part of the sphere.
  return max(0.0, pressureSum);
}

@compute @workgroup_size(256)
fn bodySurfaceForces(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let body = bodies[group.x];
  var term = vec3f(0.0);
  let area = 12.566370614359172 * body.posRadius.w * body.posRadius.w / f32(BODY_SURFACE_SAMPLES);
  for (var q = lane; q < BODY_SURFACE_SAMPLES; q += 256u) {
    let y = 1.0 - 2.0 * (f32(q) + 0.5) / f32(BODY_SURFACE_SAMPLES);
    let radial = sqrt(max(0.0, 1.0 - y * y));
    let angle = f32(q) * 2.399963229728653;
    let normal = vec3f(cos(angle) * radial, y, sin(angle) * radial);
    term -= extendedPressureAt(body.posRadius.xyz + body.posRadius.w * normal) * normal * area;
  }
  surfaceTerms[lane] = select(vec3f(0.0), term, body.velocity.w > 0.5);
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) { surfaceTerms[lane] += surfaceTerms[lane + stride]; }
    workgroupBarrier();
  }
  if (lane == 0u) { bodySurfaceForce[group.x] = vec4f(surfaceTerms[0], 0.0); }
}

// One invocation integrates every body in a fixed order: deterministic contacts.
@compute @workgroup_size(1)
fn integrateBodies() {
  let dt = P.sim.x;
  for (var i = 0u; i < P.flags.z; i++) {
    var b = bodies[i];
    var force = vec3f(f32(atomicLoad(&bodyForces[i * 4u])), f32(atomicLoad(&bodyForces[i * 4u + 1u])), f32(atomicLoad(&bodyForces[i * 4u + 2u]))) / 256.0;
    if ((P.flags.w & 1u) == 1u) { force = bodySurfaceForce[i].xyz; }
    bodyForceLast[i] = vec4f(force, 0.0);
    for (var a = 0u; a < 3u; a++) { atomicStore(&bodyForces[i * 4u + a], 0); }
    if (b.velocity.w < 0.5) { continue; }
    var v = b.velocity.xyz;
    if (b.props.z > 0.5) {
      v = (b.grabTarget.xyz - b.posRadius.xyz) * b.grabTarget.w;
    } else {
      v += (force * b.props.x + P.gravity.xyz) * dt;
    }
    let speed = length(v);
    if (speed > P.solver.y) { v *= P.solver.y / speed; }
    var x = b.posRadius.xyz + v * dt;
    let r = b.posRadius.w;
    for (var a = 0; a < 3; a++) {
      if (x[a] - r < P.lo[a]) { x[a] = P.lo[a] + r; if (v[a] < 0.0) { v[a] = -v[a] * b.props.y; } }
      if (x[a] + r > P.hi[a]) { x[a] = P.hi[a] - r; if (v[a] > 0.0) { v[a] = -v[a] * b.props.y; } }
    }
    b.posRadius = vec4f(x, r);
    b.velocity = vec4f(v, 1.0);
    bodies[i] = b;
  }
  // sphere-sphere contacts, momentum-conserving with masses taken from k (m ~ 1/k)
  for (var i = 0u; i < P.flags.z; i++) {
    for (var j = i + 1u; j < P.flags.z; j++) {
      var bi = bodies[i];
      var bj = bodies[j];
      if (bi.velocity.w < 0.5 || bj.velocity.w < 0.5) { continue; }
      let d = bj.posRadius.xyz - bi.posRadius.xyz;
      let dist = length(d);
      let overlap = bi.posRadius.w + bj.posRadius.w - dist;
      if (overlap <= 0.0 || dist < 1e-5) { continue; }
      let n = d / dist;
      let wi = select(bi.props.x, 0.0, bi.props.z > 0.5);
      let wj = select(bj.props.x, 0.0, bj.props.z > 0.5);
      let wsum = wi + wj;
      if (wsum <= 0.0) { continue; }
      bi.posRadius = vec4f(bi.posRadius.xyz - n * overlap * wi / wsum, bi.posRadius.w);
      bj.posRadius = vec4f(bj.posRadius.xyz + n * overlap * wj / wsum, bj.posRadius.w);
      let approach = dot(bj.velocity.xyz - bi.velocity.xyz, n);
      if (approach < 0.0) {
        let restitution = min(bi.props.y, bj.props.y);
        let j_ = -(1.0 + restitution) * approach / wsum;
        bi.velocity = vec4f(bi.velocity.xyz - n * j_ * wi, 1.0);
        bj.velocity = vec4f(bj.velocity.xyz + n * j_ * wj, 1.0);
      }
      bodies[i] = bi;
      bodies[j] = bj;
    }
  }
}
