// V2-04 spike: two 3D MPM liquid variants on one harness (global fixed-point atomics, no tiling).
// Grid units: one cell = dx metres; node i sits at position i + 0.5 (cell-centred, as in EA PB-MPM).
// Variant MLS: explicit MLS-MPM/APIC, weakly compressible Tait liquid, velocity in cells/s.
// Variant PB: position-based MPM (Lewin 2024) ported to 3D; `vel` stores the displacement per substep.

struct Particle {
  pos: vec4f,  // xyz cells, w = J (volume ratio)
  vel: vec4f,  // MLS: velocity cells/s; PB: displacement cells/substep
  c0: vec4f,   // affine rows: MLS C, PB deformation displacement D
  c1: vec4f,
  c2: vec4f,
}
struct Params {
  dims: vec4u,   // nx, ny, nz, particle count
  lo: vec4f,     // inclusive lower wall (cells)
  hi: vec4f,     // upper wall (cells)
  sim: vec4f,    // dt s, gravity cells/s^2 (positive down), fixed-point scale, rest density (particles/cell)
  fluid: vec4f,  // MLS: Tait B, rest density, tension floor; PB: relaxation, viscosity, grid-volume mix
  flags: vec4u,  // PB: iteration, iteration count, do G2P, do P2G
}

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> grid: array<atomic<i32>>;  // 4 per node: momentum xyz, mass
@group(0) @binding(3) var<storage, read_write> gridVel: array<vec4f>;      // MLS node velocity
@group(0) @binding(4) var<storage, read> gridSrc: array<i32>;              // PB previous iteration grid

const WG = 64u;

fn nodeIndex(n: vec3i) -> u32 {
  return u32(n.x) + P.dims.x * (u32(n.y) + P.dims.y * u32(n.z));
}
fn enc(value: f32) -> i32 { return i32(round(value * P.sim.z)); }
fn dec(value: i32) -> f32 { return f32(value) / P.sim.z; }

struct Weights { w: array<vec3f, 3>, base: vec3i }
fn weights(p: vec3f) -> Weights {
  let cell = floor(p);
  let f = p - cell - 0.5;
  return Weights(array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f)), vec3i(cell) - 1);
}
fn inside(n: vec3i) -> bool {
  return all(n >= vec3i(0)) && all(vec3u(n) < P.dims.xyz);
}
fn affine(p: Particle) -> mat3x3f {
  // rows c0..c2 -> column-major matrix whose (row i, column j) = ci[j]
  return transpose(mat3x3f(p.c0.xyz, p.c1.xyz, p.c2.xyz));
}
fn setAffine(p: ptr<function, Particle>, m: mat3x3f) {
  let t = transpose(m);
  (*p).c0 = vec4f(t[0], 0.0); (*p).c1 = vec4f(t[1], 0.0); (*p).c2 = vec4f(t[2], 0.0);
}
fn clampInside(x: vec3f) -> vec3f {
  return clamp(x, P.lo.xyz + 0.001, P.hi.xyz - 0.001);
}
// Free-slip walls on a node value (velocity or displacement): no motion through lo/hi.
fn wallProject(n: vec3i, v: vec3f) -> vec3f {
  var r = v;
  let x = vec3f(n) + 0.5;
  for (var a = 0; a < 3; a++) {
    if (x[a] < P.lo[a] + 1.0 && r[a] < 0.0) { r[a] = 0.0; }
    if (x[a] > P.hi[a] - 1.0 && r[a] > 0.0) { r[a] = 0.0; }
  }
  return r;
}

// ---------- MLS-MPM ----------
@compute @workgroup_size(WG)
fn mlsP2gMass(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  let p = particles[id.x];
  let W = weights(p.pos.xyz);
  let C = affine(p);
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let n = W.base + vec3i(i, j, k);
    if (!inside(n)) { continue; }
    let w = W.w[i].x * W.w[j].y * W.w[k].z;
    let offset = vec3f(n) + 0.5 - p.pos.xyz;
    let momentum = w * (p.vel.xyz + C * offset);
    let b = nodeIndex(n) * 4u;
    atomicAdd(&grid[b], enc(momentum.x)); atomicAdd(&grid[b + 1u], enc(momentum.y));
    atomicAdd(&grid[b + 2u], enc(momentum.z)); atomicAdd(&grid[b + 3u], enc(w));
  }}}
}

@compute @workgroup_size(WG)
fn mlsP2gStress(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var p = particles[id.x];
  let W = weights(p.pos.xyz);
  var density = 0.0;
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let n = W.base + vec3i(i, j, k);
    if (!inside(n)) { continue; }
    density += W.w[i].x * W.w[j].y * W.w[k].z * dec(atomicLoad(&grid[nodeIndex(n) * 4u + 3u]));
  }}}
  let rho0 = P.fluid.y;
  let ratio = max(density / rho0, 1e-3);
  let pressure = max(P.fluid.x * (pow(ratio, 7.0) - 1.0), P.fluid.z * P.fluid.x);
  particles[id.x].pos.w = 1.0 / ratio;
  // stress = -p I ; momentum term = -volume * 4 * stress * dt (dx = 1)
  let volume = 1.0 / max(density, 1e-3);
  let term = volume * 4.0 * pressure * P.sim.x;
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let n = W.base + vec3i(i, j, k);
    if (!inside(n)) { continue; }
    let w = W.w[i].x * W.w[j].y * W.w[k].z;
    let offset = vec3f(n) + 0.5 - p.pos.xyz;
    let momentum = w * term * offset;
    let b = nodeIndex(n) * 4u;
    atomicAdd(&grid[b], enc(momentum.x)); atomicAdd(&grid[b + 1u], enc(momentum.y)); atomicAdd(&grid[b + 2u], enc(momentum.z));
  }}}
}

@compute @workgroup_size(WG)
fn mlsGrid(@builtin(global_invocation_id) id: vec3u) {
  let count = P.dims.x * P.dims.y * P.dims.z;
  if (id.x >= count) { return; }
  let b = id.x * 4u;
  let mass = dec(atomicLoad(&grid[b + 3u]));
  if (mass <= 1e-6) { gridVel[id.x] = vec4f(0.0); return; }
  var v = vec3f(dec(atomicLoad(&grid[b])), dec(atomicLoad(&grid[b + 1u])), dec(atomicLoad(&grid[b + 2u]))) / mass;
  v.y -= P.sim.y * P.sim.x;
  let n = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  gridVel[id.x] = vec4f(wallProject(n, v), mass);
}

@compute @workgroup_size(WG)
fn mlsG2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var p = particles[id.x];
  let W = weights(p.pos.xyz);
  var v = vec3f(0.0);
  var B = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let n = W.base + vec3i(i, j, k);
    if (!inside(n)) { continue; }
    let w = W.w[i].x * W.w[j].y * W.w[k].z;
    let nv = gridVel[nodeIndex(n)].xyz;
    let offset = vec3f(n) + 0.5 - p.pos.xyz;
    v += w * nv;
    B += w * mat3x3f(nv * offset.x, nv * offset.y, nv * offset.z); // outer(nv, offset)
  }}}
  p.vel = vec4f(v, 0.0);
  setAffine(&p, B * 4.0);
  p.pos = vec4f(clampInside(p.pos.xyz + v * P.sim.x), p.pos.w);
  particles[id.x] = p;
}

// ---------- PB-MPM ----------
fn pbNodeDisplacement(n: vec3i) -> vec3f {
  let b = nodeIndex(n) * 4u;
  let mass = dec(gridSrc[b + 3u]);
  if (mass <= 1e-6) { return vec3f(0.0); }
  return wallProject(n, vec3f(dec(gridSrc[b]), dec(gridSrc[b + 1u]), dec(gridSrc[b + 2u])) / mass);
}

@compute @workgroup_size(WG)
fn pbG2p2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var p = particles[id.x];
  var W = weights(p.pos.xyz);
  let last = P.flags.x + 1u == P.flags.y;
  if (P.flags.z == 1u) {
    var d = vec3f(0.0);
    var B = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
    var density = 0.0;
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!inside(n)) { continue; }
      let w = W.w[i].x * W.w[j].y * W.w[k].z;
      density += w * dec(gridSrc[nodeIndex(n) * 4u + 3u]);
      let nd = pbNodeDisplacement(n);
      let offset = vec3f(n) + 0.5 - p.pos.xyz;
      d += w * nd;
      B += w * mat3x3f(nd * offset.x, nd * offset.y, nd * offset.z);
    }}}
    let D = B * 4.0;
    // EA grid-volume recovery: when the grid says the liquid is compressed, pull J towards it
    if (P.fluid.z > 0.0) {
      let jGrid = P.sim.w / max(density, 1e-3);
      if (jGrid < 1.0) { p.pos.w = mix(p.pos.w, jGrid, P.fluid.z); }
    }
    p.vel = vec4f(d, 0.0);
    setAffine(&p, D);
    if (last) {
      p.pos.w = max(p.pos.w * (1.0 + D[0][0] + D[1][1] + D[2][2]), 0.05);
      p.pos = vec4f(clampInside(p.pos.xyz + d), p.pos.w);
      // gravity enters the next substep's displacement guess
      p.vel.y -= P.sim.y * P.sim.x * P.sim.x;
    }
  }
  if (P.flags.w == 1u) {
    // liquid constraint: remove symmetric shear (viscosity term of EA) and drive (1 + tr D) J -> 1
    var D = affine(p);
    D += P.fluid.y * 0.5 * (-1.0 * (D + transpose(D)));
    let alpha = (1.0 / 3.0) * (1.0 / p.pos.w - (D[0][0] + D[1][1] + D[2][2]) - 1.0);
    D += P.fluid.x * alpha * mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
    setAffine(&p, D);
    W = weights(p.pos.xyz);
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!inside(n)) { continue; }
      let w = W.w[i].x * W.w[j].y * W.w[k].z;
      let offset = vec3f(n) + 0.5 - p.pos.xyz;
      let momentum = w * (p.vel.xyz + D * offset);
      let b = nodeIndex(n) * 4u;
      atomicAdd(&grid[b], enc(momentum.x)); atomicAdd(&grid[b + 1u], enc(momentum.y));
      atomicAdd(&grid[b + 2u], enc(momentum.z)); atomicAdd(&grid[b + 3u], enc(w));
    }}}
  }
  particles[id.x] = p;
}

// ---------- APIC + MAC pressure projection (variant AP) ----------
// Faces: x-face (i, j+.5, k+.5) etc., stored per "face node" n in [0, dims] on each axis.
// P.fluid = (volume correction kappa, SOR omega, particle radius in cells, FLIP ratio); P.flags.x = red/black colour.
@group(0) @binding(5) var<storage, read_write> faceAcc: array<atomic<i32>>; // 6 per face node: m_a, w_a for a = x, y, z
@group(0) @binding(6) var<storage, read_write> cellCount: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> faceVel: array<vec4f>;       // xyz velocity, w = validity bits (1, 2, 4)
@group(0) @binding(8) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(9) var<storage, read_write> rhs: array<f32>;             // < -1e29: not a fluid cell (solid/air marker below)
@group(0) @binding(10) var<storage, read_write> cellType: array<u32>;       // 0 air, 1 fluid, 2 solid
@group(0) @binding(11) var<storage, read_write> phiAcc: array<atomic<u32>>;  // encoded 1e6 - 1000 * distance to nearest particle (cells)
@group(0) @binding(12) var<storage, read_write> faceVelOld: array<vec4f>;    // pre-projection face velocity, for the FLIP blend

// Signed distance (cells) at a cell centre from particle proximity (Zhu & Bridson style), radius P.fluid.z.
fn cellPhi(c: vec3i) -> f32 {
  let encoded = atomicLoad(&phiAcc[nodeIndex(c)]);
  let distance = select(1000.0, (1e6 - f32(encoded)) / 1000.0, encoded > 0u);
  return distance - P.fluid.z;
}
// Ghost-fluid interface fraction from a fluid cell (phi < 0) towards an air neighbour (phi >= 0).
fn ghostTheta(phiFluid: f32, phiAir: f32) -> f32 {
  return clamp(phiFluid / (phiFluid - phiAir), 0.1, 1.0);
}

fn fdims() -> vec3u { return P.dims.xyz + 1u; }
fn faceIndex(n: vec3i) -> u32 { let d = fdims(); return u32(n.x) + d.x * (u32(n.y) + d.y * u32(n.z)); }
fn insideFace(n: vec3i) -> bool { return all(n >= vec3i(0)) && all(vec3u(n) < fdims()); }
fn cellSolid(c: vec3i) -> bool {
  if (!inside(c)) { return true; }
  let x = vec3f(c) + 0.5;
  return any(x < P.lo.xyz) || any(x > P.hi.xyz);
}
fn axisUnit(a: i32) -> vec3f { return select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), a == 1), vec3f(1.0, 0.0, 0.0), a == 0); }
fn axisCell(a: i32) -> vec3i { return vec3i(axisUnit(a)); }

@compute @workgroup_size(WG)
fn apP2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  let p = particles[id.x];
  let C = affine(p);
  for (var a = 0; a < 3; a++) {
    let shift = 0.5 * axisUnit(a);
    let W = weights(p.pos.xyz + shift);
    let row = C[0][a] * vec3f(1.0, 0.0, 0.0) + C[1][a] * vec3f(0.0, 1.0, 0.0) + C[2][a] * vec3f(0.0, 0.0, 1.0); // row a of C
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
  if (inside(cell)) { atomicAdd(&cellCount[nodeIndex(cell)], 1u); }
  for (var i = -1; i <= 1; i++) { for (var j = -1; j <= 1; j++) { for (var k = -1; k <= 1; k++) {
    let c = cell + vec3i(i, j, k);
    if (!inside(c)) { continue; }
    let distance = length(vec3f(c) + 0.5 - p.pos.xyz);
    atomicMax(&phiAcc[nodeIndex(c)], u32(max(1e6 - 1000.0 * distance, 1.0)));
  }}}
}

@compute @workgroup_size(WG)
fn apFaces(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var v = vec3f(0.0);
  var bits = 0u;
  for (var a = 0; a < 3; a++) {
    let b = id.x * 6u + u32(a) * 2u;
    let w = dec(atomicLoad(&faceAcc[b + 1u]));
    // face between cells n - e_a and n; a wall face if either side is solid
    if (cellSolid(n) || cellSolid(n - axisCell(a))) { bits |= 1u << u32(a); continue; } // valid zero (wall)
    if (w > 1e-6) {
      v[a] = dec(atomicLoad(&faceAcc[b])) / w;
      bits |= 1u << u32(a);
    }
  }
  // FLIP reference is the transferred velocity before body forces and projection
  faceVelOld[id.x] = vec4f(v, f32(bits));
  if ((bits & 2u) != 0u && !(cellSolid(n) || cellSolid(n - axisCell(1)))) { v.y -= P.sim.y * P.sim.x; }
  faceVel[id.x] = vec4f(v, f32(bits));
}

@compute @workgroup_size(WG)
fn apCells(@builtin(global_invocation_id) id: vec3u) {
  let count = P.dims.x * P.dims.y * P.dims.z;
  if (id.x >= count) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  if (cellSolid(c)) { cellType[id.x] = 2u; pressure[id.x] = 0.0; return; }
  let particlesHere = f32(atomicLoad(&cellCount[id.x]));
  if (cellPhi(c) >= 0.0) { cellType[id.x] = 0u; pressure[id.x] = 0.0; return; }
  cellType[id.x] = 1u;
  var divergence = 0.0;
  for (var a = 0; a < 3; a++) {
    let e = axisCell(a);
    divergence += faceVel[faceIndex(c + e)][a] - faceVel[faceIndex(c)][a];
  }
  // symmetric volume correction on interior cells only: density from the six face weights (smoothed by the
  // quadratic kernel), target divergence proportional to the density error (positive when compressed)
  var interior = true;
  var density = 0.0;
  for (var a = 0; a < 3; a++) {
    let e = axisCell(a);
    density += dec(atomicLoad(&faceAcc[faceIndex(c) * 6u + u32(a) * 2u + 1u])) + dec(atomicLoad(&faceAcc[faceIndex(c + e) * 6u + u32(a) * 2u + 1u]));
    if (cellSolid(c + e) || cellSolid(c - e)) { continue; }
    if (cellPhi(c + e) >= 0.0 || cellPhi(c - e) >= 0.0) { interior = false; }
  }
  density /= 6.0;
  let densityError = clamp(density / P.sim.w - 1.0, -0.5, 0.5);
  let targetDivergence = select(0.0, P.fluid.x * densityError / P.sim.x, interior);
  rhs[id.x] = (divergence - targetDivergence) / P.sim.x;
}

@compute @workgroup_size(WG)
fn apPressure(@builtin(global_invocation_id) id: vec3u) {
  let count = P.dims.x * P.dims.y * P.dims.z;
  if (id.x >= count || cellType[id.x] != 1u) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  if (u32(c.x + c.y + c.z) % 2u != P.flags.x) { return; }
  var sum = 0.0;
  var open = 0.0;
  let phiC = cellPhi(c);
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (cellSolid(nb)) { continue; }
      let t = cellType[nodeIndex(nb)];
      if (t == 1u) { sum += pressure[nodeIndex(nb)]; open += 1.0; }
      else { open += 1.0 / ghostTheta(phiC, cellPhi(nb)); } // ghost pressure p_c (1 - 1/theta)
    }
  }
  if (open < 0.5) { return; }
  let gs = (sum - rhs[id.x]) / open;
  pressure[id.x] = mix(pressure[id.x], gs, P.fluid.y);
}

@compute @workgroup_size(WG)
fn apProject(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var f = faceVel[id.x];
  var bits = u32(f.w);
  for (var a = 0; a < 3; a++) {
    let lo = n - axisCell(a);
    if (cellSolid(n) || cellSolid(lo)) { f[a] = 0.0; continue; }
    let tHi = cellType[nodeIndex(n)];
    let tLo = cellType[nodeIndex(lo)];
    if (tHi != 1u && tLo != 1u) { continue; }
    var pHi = pressure[nodeIndex(n)];
    var pLo = pressure[nodeIndex(lo)];
    if (tHi != 1u) { pHi = pLo * (1.0 - 1.0 / ghostTheta(cellPhi(lo), cellPhi(n))); }
    if (tLo != 1u) { pLo = pHi * (1.0 - 1.0 / ghostTheta(cellPhi(n), cellPhi(lo))); }
    f[a] -= P.sim.x * (pHi - pLo);
    bits |= 1u << u32(a);
  }
  faceVel[id.x] = vec4f(f.xyz, f32(bits));
}

@compute @workgroup_size(WG)
fn apG2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  var p = particles[id.x];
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
      let offset = vec3f(n) + 0.5 - shift - p.pos.xyz;
      sum += w * f[a];
      sumOld += w * faceVelOld[faceIndex(n)][a];
      row += w * f[a] * offset;
      total += w;
    }}}
    if (total > 1e-6) { v[a] = sum / total + P.fluid.w * (p.vel[a] - sumOld / total); rows[a] = 4.0 * row / total; }
  }
  p.vel = vec4f(v, 0.0);
  p.c0 = vec4f(rows[0], 0.0); p.c1 = vec4f(rows[1], 0.0); p.c2 = vec4f(rows[2], 0.0);
  let cell = vec3i(floor(p.pos.xyz));
  if (inside(cell)) { p.pos.w = P.sim.w / max(f32(atomicLoad(&cellCount[nodeIndex(cell)])), 1.0); }
  p.pos = vec4f(clampInside(p.pos.xyz + v * P.sim.x), p.pos.w);
  particles[id.x] = p;
}
