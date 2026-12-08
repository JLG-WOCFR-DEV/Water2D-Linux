// P2: geometric multigrid V-cycle for the pressure Poisson equation of apic3d.wgsl (correction scheme, warm start).
// Level 0 is the simulation grid with the ghost-fluid free surface; coarse levels halve each axis (ceil) and rediscretize
// the 7-point Laplacian with spacing 2^l. Coarse cell type: air (Dirichlet) if any child is air, else fluid if any child
// is fluid, else solid (Neumann). Trilinear prolongation and its transpose as restriction. No atomics: deterministic.
// Level 0 solves diag p - sum(p_fluid neighbours) = -rhs, exactly the system of apic3d.wgsl `pressureSweep`.
// Two uses: standalone V-cycles on the pressure, or one symmetric V-cycle as the preconditioner of a conjugate gradient
// (MGPCG, McAdams et al. 2010) that stops on the measured max residual. The wall-renormalized transfers make the V-cycle
// slightly nonsymmetric, so beta uses the flexible Polak-Ribière form r.(z - z_prev) / (r_prev . z_prev). CG scalars stay on the GPU; reductions use a
// fixed tree order, so the solve is deterministic.
// Fraction coarsening (flag 4, S1): a coarse cell is fluid if any child is fluid, and carries the mean fluid fill of its
// children; a coarse fluid-air pair places its Dirichlet value at theta = fill_fluid - 0.5 + fill_air cells, the coarse
// analogue of the level-0 ghost fluid. Level-0 fill: 1 in fluid, the ghost-fluid overshoot theta - 0.5 in air cells.

struct Level {
  fine: vec4u,   // this level's dims, red/black colour
  coarse: vec4u, // next coarser level's dims, flags (1: stop when the CG has converged, 2: right-hand side is -rhs, 4: fraction coarsening)
  scale: vec4f,  // operator scale of this level (4^-l), of the coarser level, unused (phi offset before S3), 1 on level 0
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
@group(0) @binding(8) var<storage, read> phi: array<f32>;              // apic3d.wgsl free-surface signed distance, level 0 only
@group(0) @binding(9) var<storage, read_write> cgR: array<f32>;
@group(0) @binding(10) var<storage, read_write> cgZ: array<f32>;
@group(0) @binding(11) var<storage, read_write> cgP: array<f32>;
@group(0) @binding(12) var<storage, read_write> cgQ: array<f32>;
@group(0) @binding(13) var<storage, read_write> partials: array<vec2f>;
@group(0) @binding(14) var<storage, read_write> scalars: array<f32, 8>;
@group(0) @binding(15) var<storage, read_write> cgZPrev: array<f32>;
@group(0) @binding(16) var<storage, read_write> fineFill: array<f32>;
@group(0) @binding(17) var<storage, read_write> coarseFill: array<f32>;
fn fractionMode() -> bool { return (G.coarse.w & 4u) != 0u; }
// S2: open fraction of each level-0 face cut by a body (apic3d.wgsl faceWeight); coarse levels ignore it.
@group(0) @binding(24) var<storage, read_write> faceWeight: array<vec4f>;
// P9: with no bodies or material density weights, every non-solid stencil face has exactly unit open fraction.
// Solid neighbours contribute neither diagonal nor off-diagonal, so their zero face weight need not be loaded.
override UNIT_FINE_WEIGHTS: bool = false;
fn level0Weight(c: vec3i, a: i32, s: i32) -> f32 {
  if (UNIT_FINE_WEIGHTS || G.scale.w < 0.5) { return 1.0; }
  let f = G.fine.xyz + 1u;
  let n = select(c, c + axisCell(a), s > 0);
  return faceWeight[u32(n.x) + f.x * (u32(n.y) + f.y * u32(n.z))][a];
}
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
fn cellPhi(i: u32) -> f32 { return phi[i]; }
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
      let theta = level0Weight(c, a, s);
      if (theta <= 0.0) { continue; }
      if (kind == 1u) { sum += theta * fineValue[j]; diagonal += theta; }
      else if (kind == 0u) {
        if (G.scale.w > 0.5) { diagonal += theta / ghostTheta(cellPhi(i), cellPhi(j)); }
        else if (fractionMode()) { diagonal += 1.0 / clamp(fineFill[i] - 0.5 + fineFill[j], 0.1, 1.0); }
        else { diagonal += 1.0; }
      }
    }
  }
  return vec2f(sum, diagonal);
}

// Level-0 fluid fill for fraction coarsening, from the same ghost-fluid crossing as the level-0 operator.
@compute @workgroup_size(WG)
fn fineFillFromPhi(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  if (id.x >= d.x * d.y * d.z) { return; }
  let kind = fineType[id.x];
  if (kind == 1u) { fineFill[id.x] = 1.0; return; }
  var fill = 0.0;
  if (kind == 0u) {
    let c = coord(id.x, d);
    for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!inside(nb, d)) { continue; }
      let j = index(nb, d);
      if (fineType[j] == 1u) { fill = max(fill, clamp(ghostTheta(cellPhi(j), cellPhi(id.x)) - 0.5, 0.0, 1.0)); }
    } }
  }
  fineFill[id.x] = fill;
}

// Red-black Gauss-Seidel on the fine level of G.
@compute @workgroup_size(WG)
fn smoothLevel(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  if (id.x >= d.x * d.y * d.z || fineType[id.x] != 1u || stopped()) { return; }
  let c = coord(id.x, d);
  if (u32(c.x + c.y + c.z) % 2u != G.fine.w) { return; }
  let st = stencil(c, id.x);
  if (st.y < 1e-6) { return; }
  fineValue[id.x] = (st.x + rhsOf(id.x) / G.scale.x) / st.y;
}

// High tier: one lane per cell of this colour. Pad odd-width rows separately, including odd coarse grids.
// The original entry point above stays unchanged for the 65 k tier.
@compute @workgroup_size(WG)
fn smoothLevelCompact(@builtin(global_invocation_id) id: vec3u) {
  let d = G.fine.xyz;
  let pairs = (d.x + 1u) / 2u;
  let y = (id.x / pairs) % d.y;
  let z = id.x / (pairs * d.y);
  let x = 2u * (id.x % pairs) + ((G.fine.w + y + z) & 1u);
  if (x >= d.x || z >= d.z || stopped()) { return; }
  let c = vec3i(i32(x), i32(y), i32(z));
  let i = index(c, d);
  if (fineType[i] != 1u) { return; }
  let st = stencil(c, i);
  if (st.y < 1e-6) { return; }
  fineValue[i] = (st.x + rhsOf(i) / G.scale.x) / st.y;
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
  var fill = 0.0;
  var open = 0.0;
  for (var k = 0; k < 8; k++) {
    let f = 2 * c + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    if (!inside(f, G.fine.xyz)) { continue; }
    let j = index(f, G.fine.xyz);
    let kind = fineType[j];
    air = air || kind == 0u;
    fluid = fluid || kind == 1u;
    if (kind <= 1u) { fill += fineFill[j]; open += 1.0; }
  }
  coarseFill[id.x] = select(0.0, fill / open, open > 0.0);
  if (fractionMode()) { coarseType[id.x] = select(select(2u, 0u, air), 1u, fluid); }
  else { coarseType[id.x] = select(select(2u, 1u, fluid), 0u, air); }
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
      let theta = level0Weight(c, a, s);
      if (theta <= 0.0) { continue; }
      if (kind == 1u) { sum += theta * select(fineValue[j], cgP[j], which == 1u); diagonal += theta; }
      else if (kind == 0u) { diagonal += theta / ghostTheta(cellPhi(i), cellPhi(j)); }
    }
  }
  return diagonal * centre - sum;
}

// Separate pressure-only operator avoids a ninth storage binding when initialization and max reduction are fused.
fn applyPressure(c: vec3i, centre: f32) -> f32 {
  var sum = 0.0;
  var diagonal = 0.0;
  for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
    let nb = c + s * axisCell(a);
    if (!inside(nb, G.fine.xyz)) { continue; }
    let j = index(nb, G.fine.xyz); let kind = fineType[j]; let theta = level0Weight(c, a, s);
    if (theta <= 0.0) { continue; }
    if (kind == 1u) { sum += theta * fineValue[j]; diagonal += theta; }
    else if (kind == 0u) { diagonal += theta / ghostTheta(cellPhi(index(c, G.fine.xyz)), cellPhi(j)); }
  } }
  return diagonal * centre - sum;
}
fn initCell(i: u32) {
  if (i >= cells0()) { return; }
  // p, q and z_prev need no reset: beta is 0 on the first iteration and q is recomputed before use.
  cgZ[i] = 0.0;
  if (fineType[i] != 1u) { cgR[i] = 0.0; return; }
  cgR[i] = -fineRhs[i] - applyPressure(coord(i, G.fine.xyz), fineValue[i]);
}
@compute @workgroup_size(WG)
fn cgInit(@builtin(global_invocation_id) id: vec3u) {
  initCell(id.x);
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
@compute @workgroup_size(256)
fn cgInitMax(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  initCell(id.x);
  var term = vec2f(0.0);
  if (id.x < cells0() && fineType[id.x] == 1u) { term = vec2f(abs(cgR[id.x]), abs(fineRhs[id.x])); }
  reducePartial(lane, group.x, term, true);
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
  // RZ has already consumed the previous z. Neither A*p nor p.q reads z/z_prev.
  cgZPrev[id.x] = cgZ[id.x];
  cgZ[id.x] = 0.0;
}
fn applyCell(i: u32) {
  if (i >= cells0() || scalars[DONE] > 0.5) { return; }
  if (fineType[i] != 1u) { cgQ[i] = 0.0; return; }
  cgQ[i] = applyTo(coord(i, G.fine.xyz), i, cgP[i], 1u);
}
@compute @workgroup_size(WG)
fn cgApply(@builtin(global_invocation_id) id: vec3u) { applyCell(id.x); }
@compute @workgroup_size(256)
fn cgApplyPQ(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  applyCell(id.x);
  var term = vec2f(0.0);
  if (id.x < cells0() && fineType[id.x] == 1u) { term.x = cgP[id.x] * cgQ[id.x]; }
  reducePartial(lane, group.x, term, false);
}
// x += alpha p, r -= alpha q. z/z_prev have moved in updateP, after their last read.
fn updateCell(i: u32) {
  if (i >= cells0() || scalars[DONE] > 0.5) { return; }
  let alpha = scalars[ALPHA];
  fineValue[i] += alpha * cgP[i];
  cgR[i] -= alpha * cgQ[i];
}
@compute @workgroup_size(WG)
fn cgUpdateXR(@builtin(global_invocation_id) id: vec3u) { updateCell(id.x); }
@compute @workgroup_size(256)
fn cgUpdateXRMax(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  updateCell(id.x);
  var term = vec2f(0.0);
  if (id.x < cells0() && fineType[id.x] == 1u) { term = vec2f(abs(cgR[id.x]), abs(fineRhs[id.x])); }
  reducePartial(lane, group.x, term, true);
}

// ---------- Fused V-cycle tail (S1): every level from `first` down, in one workgroup ----------
// Small levels cost far more in dispatch overhead than in arithmetic. Their buffers are packed (aligned offsets) so a
// single 256-lane workgroup runs pre-smoothing, restriction, the coarsest sweeps, prolongation and post-smoothing,
// separated by storage barriers. Same operations and order as the per-level kernels above.
struct Tail {
  levels: array<vec4u, 8>, // dims xyz, element offset in the packed buffers
  info: vec4u,             // first level, last level, flags (as G.coarse.w), smoothing sweeps
  coarsest: vec4u,         // sweeps each way on the coarsest level
}
@group(0) @binding(18) var<uniform> T: Tail;
@group(0) @binding(19) var<storage, read_write> packedType: array<u32>;
@group(0) @binding(20) var<storage, read_write> packedValue: array<f32>;
@group(0) @binding(21) var<storage, read_write> packedRhs: array<f32>;
@group(0) @binding(22) var<storage, read_write> packedResidual: array<f32>;
@group(0) @binding(23) var<storage, read_write> packedFill: array<f32>;
var<workgroup> tailStopped: u32;

// P11 (vulkan-fluid-sim idea): the tail levels live in workgroup memory for the whole cycle. In storage buffers each of
// its ~50 barriers waited on device memory (74 µs per cycle for a few hundred cells). The packed buffers are read once
// and written back once; every operation and its order are unchanged, so the results are bit-identical. Levels are
// stored back to back from `tailBase`; four 8-bit cell types per word: 17 bytes a cell, within the WebGPU minimum of
// 16 KB of workgroup storage. Taking one more level into the tail (32 KB) measured no faster: one workgroup then does
// what the dispatches it saves did.
const TAIL_SHARED_CELLS = 956u;
var<workgroup> tailValue: array<f32, TAIL_SHARED_CELLS>;
var<workgroup> tailRhs: array<f32, TAIL_SHARED_CELLS>;
var<workgroup> tailResidual: array<f32, TAIL_SHARED_CELLS>;
var<workgroup> tailFill: array<f32, TAIL_SHARED_CELLS>;
var<workgroup> tailTypes: array<u32, TAIL_SHARED_CELLS / 4u>;
var<workgroup> tailBase: array<u32, 9>;

fn tailDims(l: u32) -> vec3u { return T.levels[l].xyz; }
fn tailAt(l: u32, c: vec3i) -> u32 { return tailBase[l] + index(c, tailDims(l)); }
fn tailCells(l: u32) -> u32 { let d = tailDims(l); return d.x * d.y * d.z; }
fn tailScale(l: u32) -> f32 { return pow(0.25, f32(l)); }
fn tailType(j: u32) -> u32 { return (tailTypes[j / 4u] >> (8u * (j % 4u))) & 255u; }

fn tailStencil(l: u32, c: vec3i, i: u32) -> vec2f {
  let d = tailDims(l);
  var sum = 0.0;
  var diagonal = 0.0;
  for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
    let nb = c + s * axisCell(a);
    if (!inside(nb, d)) { continue; }
    let j = tailAt(l, nb);
    let kind = tailType(j);
    if (kind == 1u) { sum += tailValue[j]; diagonal += 1.0; }
    else if (kind == 0u) {
      if ((T.info.z & 4u) != 0u) { diagonal += 1.0 / clamp(tailFill[i] - 0.5 + tailFill[j], 0.1, 1.0); }
      else { diagonal += 1.0; }
    }
  } }
  return vec2f(sum, diagonal);
}
fn tailSmooth(l: u32, lane: u32, sweeps: u32, reverse: bool) {
  let d = tailDims(l);
  for (var sweep = 0u; sweep < sweeps; sweep++) { for (var k = 0u; k < 2u; k++) {
    let colour = select(k, 1u - k, reverse);
    for (var i = lane; i < tailCells(l); i += 256u) {
      let c = coord(i, d);
      let j = tailBase[l] + i;
      if (tailType(j) != 1u || u32(c.x + c.y + c.z) % 2u != colour) { continue; }
      let st = tailStencil(l, c, j);
      if (st.y < 0.5) { continue; }
      tailValue[j] = (st.x + tailRhs[j] / tailScale(l)) / st.y;
    }
    workgroupBarrier();
  } }
}
fn tailResidualRestrict(l: u32, lane: u32) {
  let d = tailDims(l);
  for (var i = lane; i < tailCells(l); i += 256u) {
    let j = tailBase[l] + i;
    if (tailType(j) != 1u) { tailResidual[j] = 0.0; continue; }
    let st = tailStencil(l, coord(i, d), j);
    tailResidual[j] = tailRhs[j] - tailScale(l) * (st.y * tailValue[j] - st.x);
  }
  workgroupBarrier();
  let cd = tailDims(l + 1u);
  for (var i = lane; i < tailCells(l + 1u); i += 256u) {
    let jc = tailBase[l + 1u] + i;
    tailValue[jc] = 0.0;
    if (tailType(jc) != 1u) { tailRhs[jc] = 0.0; continue; }
    let c = coord(i, cd);
    var sum = 0.0;
    var weight = 0.0;
    for (var z = -1; z <= 2; z++) { for (var y = -1; y <= 2; y++) { for (var x = -1; x <= 2; x++) {
      let f = 2 * c + vec3i(x, y, z);
      if (!inside(f, d)) { continue; }
      let jf = tailAt(l, f);
      if (tailType(jf) >= 2u) { continue; }
      let w = transferWeight(x) * transferWeight(y) * transferWeight(z);
      sum += w * tailResidual[jf];
      weight += w;
    } } }
    tailRhs[jc] = select(0.0, sum / weight, weight > 0.0);
  }
  workgroupBarrier();
}
fn tailProlong(l: u32, lane: u32) {
  let d = tailDims(l);
  let cd = tailDims(l + 1u);
  for (var i = lane; i < tailCells(l); i += 256u) {
    let j = tailBase[l] + i;
    if (tailType(j) != 1u) { continue; }
    let f = coord(i, d);
    let lower = select((f - 1) / 2, vec3i(-1), f == vec3i(0));
    let near = f / 2;
    var sum = 0.0;
    var weight = 0.0;
    for (var k = 0; k < 8; k++) {
      let c = lower + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
      if (!inside(c, cd)) { continue; }
      let jc = tailAt(l + 1u, c);
      let kind = tailType(jc);
      if (kind >= 2u) { continue; }
      let w = select(vec3f(0.25), vec3f(0.75), c == near);
      let product = w.x * w.y * w.z;
      weight += product;
      if (kind == 1u) { sum += product * tailValue[jc]; }
    }
    if (weight > 0.0) { tailValue[j] += sum / weight; }
  }
  workgroupBarrier();
}
// Copies the tail levels between the packed buffers and workgroup memory (`load` true: in, else out).
fn tailCopy(lane: u32, load: bool) {
  let first = T.info.x;
  for (var l = first; l <= T.info.y; l++) {
    for (var i = lane; i < tailCells(l); i += 256u) {
      let j = tailBase[l] + i;
      let packed = T.levels[l].w + i;
      if (load) { tailValue[j] = packedValue[packed]; tailRhs[j] = packedRhs[packed]; tailResidual[j] = packedResidual[packed]; tailFill[j] = packedFill[packed]; }
      else { packedValue[packed] = tailValue[j]; packedRhs[packed] = tailRhs[j]; packedResidual[packed] = tailResidual[j]; }
    }
  }
  if (load) {
    // One lane per word of four types: no two lanes write the same word.
    let total = tailBase[T.info.y] + tailCells(T.info.y);
    for (var word = lane; word * 4u < total; word += 256u) {
      var packedTypes = 0u;
      for (var k = 0u; k < 4u; k++) {
        let j = word * 4u + k;
        if (j >= total) { break; }
        var l = first;
        while (l < T.info.y && j >= tailBase[l + 1u]) { l++; }
        packedTypes |= (packedType[T.levels[l].w + j - tailBase[l]] & 255u) << (8u * k);
      }
      tailTypes[word] = packedTypes;
    }
  }
}
@compute @workgroup_size(256)
fn tailCycle(@builtin(local_invocation_index) lane: u32) {
  if (lane == 0u) {
    tailStopped = select(0u, 1u, (T.info.z & 1u) != 0u && scalars[DONE] > 0.5);
    var base = 0u;
    for (var l = T.info.x; l <= T.info.y; l++) { tailBase[l] = base; base += tailCells(l); }
  }
  if (workgroupUniformLoad(&tailStopped) != 0u) { return; }
  let first = T.info.x;
  let last = T.info.y;
  tailCopy(lane, true);
  workgroupBarrier();
  for (var l = first; l < last; l++) {
    tailSmooth(l, lane, T.info.w, false);
    tailResidualRestrict(l, lane);
  }
  tailSmooth(last, lane, T.coarsest.x, false);
  tailSmooth(last, lane, T.coarsest.x, true);
  for (var l = last; l > first; l--) {
    tailProlong(l - 1u, lane);
    tailSmooth(l - 1u, lane, T.info.w, true);
  }
  tailCopy(lane, false);
}
