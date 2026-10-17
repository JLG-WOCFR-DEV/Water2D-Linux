// P2: geometric multigrid V-cycle for the pressure Poisson equation of apic3d.wgsl (correction scheme, warm start).
// Level 0 is the simulation grid with the ghost-fluid free surface; coarse levels halve each axis (ceil) and rediscretize
// the 7-point Laplacian with spacing 2^l. Coarse cell type: air (Dirichlet) if any child is air, else fluid if any child
// is fluid, else solid (Neumann). Trilinear prolongation and its transpose as restriction. No atomics: deterministic.
// Level 0 solves diag p - sum(p_fluid neighbours) = -rhs, exactly the system of apic3d.wgsl `pressureSweep`.
// Two uses: standalone V-cycles on the pressure, or one symmetric V-cycle as the preconditioner of a conjugate gradient
// (MGPCG, McAdams et al. 2010) that stops on the measured max residual. The wall-renormalized transfers make the V-cycle
// slightly nonsymmetric, so beta uses the flexible Polak-Ribière form r.(z - z_prev) / (r_prev . z_prev). CG scalars stay on the GPU; reductions use a
// fixed tree order, so the solve is deterministic.

struct Level {
  fine: vec4u,   // this level's dims, red/black colour
  coarse: vec4u, // next coarser level's dims, flags (1: stop when the CG has converged, 2: right-hand side is -rhs)
  scale: vec4f,  // operator scale of this level (4^-l), of the coarser level, free-surface phi offset (cells), 1 on level 0
  solve: vec4f,  // CG: relative max-residual tolerance, unused x3
}

@group(0) @binding(0) var<uniform> G: Level;
@group(0) @binding(1) var<storage, read_write> fineType: array<u32>;   // 0 air, 1 fluid, 2 solid, 3 body
@group(0) @binding(2) var<storage, read_write> fineValue: array<f32>;  // pressure on level 0, correction elsewhere
@group(0) @binding(3) var<storage, read_write> fineRhs: array<f32>;    // level 0: divergence / dt; coarse: restricted residual
@group(0) @binding(4) var<storage, read_write> fineResidual: array<f32>;
@group(0) @binding(5) var<storage, read_write> coarseType: array<u32>;
@group(0) @binding(6) var<storage, read_write> coarseValue: array<f32>;
@group(0) @binding(7) var<storage, read_write> coarseRhs: array<f32>;
@group(0) @binding(8) var<storage, read_write> phi: array<u32>;        // apic3d.wgsl phiAcc, level 0 only
@group(0) @binding(9) var<storage, read_write> cgR: array<f32>;
@group(0) @binding(10) var<storage, read_write> cgZ: array<f32>;
@group(0) @binding(11) var<storage, read_write> cgP: array<f32>;
@group(0) @binding(12) var<storage, read_write> cgQ: array<f32>;
@group(0) @binding(13) var<storage, read_write> partials: array<vec2f>;
@group(0) @binding(14) var<storage, read_write> scalars: array<f32, 8>;
@group(0) @binding(15) var<storage, read_write> cgZPrev: array<f32>;
const DONE = 0u;  // 1 once converged
const RZ = 1u;    // r . z of the current iteration
const ALPHA = 2u;
const BETA = 3u;
const BMAX = 4u;  // max |b| over fluid cells, the reference of the relative residual
const RMAX = 5u;  // max |r| after the last update
const ITER = 6u;
const PQ = 7u;
var<workgroup> reduction: array<vec2f, 256>;

const WG = 64u;

fn coord(i: u32, d: vec3u) -> vec3i { return vec3i(i32(i % d.x), i32((i / d.x) % d.y), i32(i / (d.x * d.y))); }
fn index(c: vec3i, d: vec3u) -> u32 { return u32(c.x) + d.x * (u32(c.y) + d.y * u32(c.z)); }
fn inside(c: vec3i, d: vec3u) -> bool { return all(c >= vec3i(0)) && all(vec3u(c) < d); }
fn axisCell(a: i32) -> vec3i { return vec3i(select(0, 1, a == 0), select(0, 1, a == 1), select(0, 1, a == 2)); }
fn cellPhi(i: u32) -> f32 {
  let encoded = phi[i];
  return select(1000.0, (1e6 - f32(encoded)) / 1000.0, encoded > 0u) - G.scale.z;
}
fn ghostTheta(phiFluid: f32, phiAir: f32) -> f32 { return clamp(phiFluid / (phiFluid - phiAir), 0.1, 1.0); }
fn rhsOf(i: u32) -> f32 { return select(fineRhs[i], -fineRhs[i], (G.coarse.w & 2u) != 0u); }
fn stopped() -> bool { return (G.coarse.w & 1u) != 0u && scalars[DONE] > 0.5; }

// Off-diagonal sum and diagonal of the operator at fluid cell c of the fine level (unscaled).
fn stencil(c: vec3i, i: u32) -> vec2f {
  let d = G.fine.xyz;
  var sum = 0.0;
  var diagonal = 0.0;
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!inside(nb, d)) { continue; }
      let j = index(nb, d);
      let kind = fineType[j];
      if (kind == 1u) { sum += fineValue[j]; diagonal += 1.0; }
      else if (kind == 0u) { diagonal += select(1.0, 1.0 / ghostTheta(cellPhi(i), cellPhi(j)), G.scale.w > 0.5); }
    }
  }
  return vec2f(sum, diagonal);
}

// Red-black Gauss-Seidel on the fine level of G.
@compute @workgroup_size(WG)
fn smoothLevel(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  if (id.x >= d.x * d.y * d.z || fineType[id.x] != 1u || stopped()) { return; }
  let c = coord(id.x, d);
  if (u32(c.x + c.y + c.z) % 2u != G.fine.w) { return; }
  let st = stencil(c, id.x);
  if (st.y < 0.5) { return; }
  fineValue[id.x] = (st.x + rhsOf(id.x) / G.scale.x) / st.y;
}

@compute @workgroup_size(WG)
fn residual(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  if (id.x >= d.x * d.y * d.z || stopped()) { return; }
  if (fineType[id.x] != 1u) { fineResidual[id.x] = 0.0; return; }
  let st = stencil(coord(id.x, d), id.x);
  fineResidual[id.x] = rhsOf(id.x) - G.scale.x * (st.y * fineValue[id.x] - st.x);
}

@compute @workgroup_size(WG)
fn coarsenType(@builtin(global_invocation_id) id: vec3u) {
  let d = G.coarse.xyz;
  if (id.x >= d.x * d.y * d.z) { return; }
  let c = coord(id.x, d);
  var air = false;
  var fluid = false;
  for (var k = 0; k < 8; k++) {
    let f = 2 * c + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    if (!inside(f, G.fine.xyz)) { continue; }
    let kind = fineType[index(f, G.fine.xyz)];
    air = air || kind == 0u;
    fluid = fluid || kind == 1u;
  }
  coarseType[id.x] = select(select(2u, 1u, fluid), 0u, air);
}

fn transferWeight(offset: i32) -> f32 { return select(0.25, 0.75, offset == 0 || offset == 1); }

// Transpose of trilinear prolongation, averaged over the non-solid fine cells only (walls and bodies are Neumann
// boundaries: counting them as zero residual would shrink the coarse right-hand side along every wall).
// Also zeroes the coarse correction.
@compute @workgroup_size(WG)
fn restrictResidual(@builtin(global_invocation_id) id: vec3u) {
  let d = G.coarse.xyz;
  if (id.x >= d.x * d.y * d.z || stopped()) { return; }
  coarseValue[id.x] = 0.0;
  if (coarseType[id.x] != 1u) { coarseRhs[id.x] = 0.0; return; }
  let c = coord(id.x, d);
  var sum = 0.0;
  var weight = 0.0;
  for (var z = -1; z <= 2; z++) { for (var y = -1; y <= 2; y++) { for (var x = -1; x <= 2; x++) {
    let f = 2 * c + vec3i(x, y, z);
    if (!inside(f, G.fine.xyz)) { continue; }
    let j = index(f, G.fine.xyz);
    if (fineType[j] >= 2u) { continue; }
    let w = transferWeight(x) * transferWeight(y) * transferWeight(z);
    sum += w * fineResidual[j];
    weight += w;
  } } }
  coarseRhs[id.x] = select(0.0, sum / weight, weight > 0.0);
}

// Trilinear interpolation of the coarse correction, added to fluid cells of the fine level. Air cells hold a zero
// correction (Dirichlet); solid coarse cells are left out and the weights renormalized (Neumann).
@compute @workgroup_size(WG)
fn prolongCorrect(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  if (id.x >= d.x * d.y * d.z || fineType[id.x] != 1u || stopped()) { return; }
  let f = coord(id.x, d);
  let base = (f - 1) / 2; // floor((f + 0.5) / 2 - 0.5) for f >= 0
  let lower = select(base, vec3i(-1), f == vec3i(0));
  let near = f / 2;
  var sum = 0.0;
  var weight = 0.0;
  for (var k = 0; k < 8; k++) {
    let c = lower + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    if (!inside(c, G.coarse.xyz)) { continue; }
    let j = index(c, G.coarse.xyz);
    let kind = coarseType[j];
    if (kind >= 2u) { continue; }
    // fine cell f sits at coarse coordinate f/2 - 0.25: weight 0.75 for the nearer coarse cell, 0.25 for the other
    let w = select(vec3f(0.25), vec3f(0.75), c == near);
    let product = w.x * w.y * w.z;
    weight += product;
    if (kind == 1u) { sum += product * coarseValue[j]; }
  }
  if (weight > 0.0) { fineValue[id.x] += sum / weight; }
}

// ---------- MGPCG on level 0: x = pressure, b = -rhs, A the ghost-fluid operator; z = V-cycle(r) ----------
fn cells0() -> u32 { return G.fine.x * G.fine.y * G.fine.z; }
fn applyTo(c: vec3i, i: u32, centre: f32, which: u32) -> f32 {
  let d = G.fine.xyz;
  var sum = 0.0;
  var diagonal = 0.0;
  for (var a = 0; a < 3; a++) {
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!inside(nb, d)) { continue; }
      let j = index(nb, d);
      let kind = fineType[j];
      if (kind == 1u) { sum += select(fineValue[j], cgP[j], which == 1u); diagonal += 1.0; }
      else if (kind == 0u) { diagonal += 1.0 / ghostTheta(cellPhi(i), cellPhi(j)); }
    }
  }
  return diagonal * centre - sum;
}

@compute @workgroup_size(WG)
fn cgInit(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cells0()) { return; }
  // p, q and z_prev need no reset: beta is 0 on the first iteration and q is recomputed before use.
  cgZ[id.x] = 0.0;
  if (fineType[id.x] != 1u) { cgR[id.x] = 0.0; return; }
  cgR[id.x] = -fineRhs[id.x] - applyTo(coord(id.x, G.fine.xyz), id.x, fineValue[id.x], 0u);
}

// Per-workgroup terms, combined in a fixed tree order. Mode is fixed per entry point.
fn partialTerm(i: u32, mode: u32) -> vec2f {
  if (i >= cells0() || fineType[i] != 1u) { return vec2f(0.0); }
  if (mode == 0u) { return vec2f(abs(cgR[i]), abs(fineRhs[i])); } // max |r|, max |b|
  if (mode == 1u) { return vec2f(cgR[i] * cgZ[i], cgR[i] * cgZPrev[i]); }
  return vec2f(cgP[i] * cgQ[i], 0.0);
}
fn reducePartial(lane: u32, group: u32, term: vec2f, isMax: bool) {
  reduction[lane] = term;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) {
      let other = reduction[lane + stride];
      reduction[lane] = select(reduction[lane] + other, max(reduction[lane], other), isMax);
    }
    workgroupBarrier();
  }
  if (lane == 0u) { partials[group] = reduction[0]; }
}
@compute @workgroup_size(256)
fn partialMax(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  reducePartial(lane, group.x, partialTerm(id.x, 0u), true);
}
@compute @workgroup_size(256)
fn partialRZ(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  reducePartial(lane, group.x, partialTerm(id.x, 1u), false);
}
@compute @workgroup_size(256)
fn partialPQ(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  reducePartial(lane, group.x, partialTerm(id.x, 2u), false);
}
// One workgroup folds the partials: each lane walks a contiguous slice in order, then a fixed tree.
fn foldPartials(lane: u32, isMax: bool) -> vec2f {
  let n = (cells0() + 255u) / 256u;
  let chunk = (n + 255u) / 256u;
  var term = vec2f(0.0);
  for (var i = lane * chunk; i < min(n, lane * chunk + chunk); i++) { term = select(term + partials[i], max(term, partials[i]), isMax); }
  reduction[lane] = term;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) {
      let other = reduction[lane + stride];
      reduction[lane] = select(reduction[lane] + other, max(reduction[lane], other), isMax);
    }
    workgroupBarrier();
  }
  return reduction[0];
}
@compute @workgroup_size(256)
fn reduceInit(@builtin(local_invocation_index) lane: u32) {
  let total = foldPartials(lane, true);
  if (lane == 0u) {
    scalars[BMAX] = total.y; scalars[RMAX] = total.x; scalars[ITER] = 0.0; scalars[RZ] = 0.0; scalars[BETA] = 0.0;
    scalars[DONE] = select(0.0, 1.0, total.x <= G.solve.x * total.y);
  }
}
@compute @workgroup_size(256)
fn reduceRZ(@builtin(local_invocation_index) lane: u32) {
  let total = foldPartials(lane, false);
  if (lane == 0u && scalars[DONE] < 0.5) {
    scalars[BETA] = select(0.0, max(0.0, (total.x - total.y) / scalars[RZ]), scalars[ITER] > 0.5 && scalars[RZ] != 0.0);
    scalars[RZ] = total.x;
  }
}
@compute @workgroup_size(256)
fn reducePQ(@builtin(local_invocation_index) lane: u32) {
  let total = foldPartials(lane, false);
  if (lane == 0u && scalars[DONE] < 0.5) {
    scalars[PQ] = total.x;
    // A breakdown (non-positive curvature) keeps the current iterate.
    if (total.x > 0.0) { scalars[ALPHA] = scalars[RZ] / total.x; } else { scalars[ALPHA] = 0.0; scalars[DONE] = 1.0; }
  }
}
@compute @workgroup_size(256)
fn reduceResidual(@builtin(local_invocation_index) lane: u32) {
  let total = foldPartials(lane, true);
  if (lane == 0u && scalars[DONE] < 0.5) {
    scalars[RMAX] = total.x; scalars[ITER] += 1.0;
    scalars[DONE] = select(0.0, 1.0, total.x <= G.solve.x * scalars[BMAX]);
  }
}
@compute @workgroup_size(WG)
fn cgUpdateP(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cells0() || scalars[DONE] > 0.5) { return; }
  cgP[id.x] = cgZ[id.x] + scalars[BETA] * cgP[id.x];
}
@compute @workgroup_size(WG)
fn cgApply(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cells0() || scalars[DONE] > 0.5) { return; }
  if (fineType[id.x] != 1u) { cgQ[id.x] = 0.0; return; }
  cgQ[id.x] = applyTo(coord(id.x, G.fine.xyz), id.x, cgP[id.x], 1u);
}
// x += alpha p, r -= alpha q; z moves to z_prev and is cleared for the next preconditioner application.
@compute @workgroup_size(WG)
fn cgUpdateXR(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= cells0() || scalars[DONE] > 0.5) { return; }
  let alpha = scalars[ALPHA];
  fineValue[id.x] += alpha * cgP[id.x];
  cgR[id.x] -= alpha * cgQ[id.x];
  cgZPrev[id.x] = cgZ[id.x];
  cgZ[id.x] = 0.0;
}
