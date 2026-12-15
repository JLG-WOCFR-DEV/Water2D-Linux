// CSF: Brackbill, Kothe & Zemach, JCP 100 (1992), 335–354, doi:10.1016/0021-9991(92)90240-Y.
// phi is the S3 redistanced level set, in cells, negative in liquid. No floating-point atomic operations.
struct Params { dims: vec4u, step: vec4f }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> phi: array<f32>;
@group(0) @binding(2) var<storage, read_write> normals: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> curvature: array<f32>;
@group(0) @binding(4) var<storage, read_write> velocity: array<vec4f>;
@group(0) @binding(5) var<storage, read> weights: array<vec4f>;
fn axis(a: u32) -> vec3i { var v = vec3i(0); v[a] = 1; return v; }
fn coord(i: u32) -> vec3i { return vec3i(i32(i % P.dims.x), i32((i / P.dims.x) % P.dims.y), i32(i / (P.dims.x * P.dims.y))); }
fn index(c: vec3i) -> u32 { let n = vec3u(clamp(c, vec3i(0), vec3i(P.dims.xyz) - 1)); return (n.z * P.dims.y + n.y) * P.dims.x + n.x; }
fn distance(c: vec3i) -> f32 { return phi[index(c)]; }
@compute @workgroup_size(64)
fn normal(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = coord(id.x);
  let g = 0.5 * vec3f(distance(c + axis(0u)) - distance(c - axis(0u)), distance(c + axis(1u)) - distance(c - axis(1u)), distance(c + axis(2u)) - distance(c - axis(2u)));
  normals[id.x] = vec4f(g / max(length(g), 1e-10), 0.0);
}
@group(0) @binding(6) var<storage, read_write> smoothedNormals: array<vec4f>;
// N3.2 bench option: smooth normals only in interface neighbour cells (|phi| <= 2.5 cells), then renormalize.
@compute @workgroup_size(64)
fn smoothNormal(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let n0 = normals[id.x].xyz;
  if (abs(phi[id.x]) > 2.5) {
    smoothedNormals[id.x] = vec4f(n0, 0.0);
    return;
  }
  let c = coord(id.x);
  var acc = 6.0 * n0;
  for (var a = 0u; a < 3u; a++) {
    acc += normals[index(c + axis(a))].xyz + normals[index(c - axis(a))].xyz;
  }
  smoothedNormals[id.x] = vec4f(acc / max(length(acc), 1e-10), 0.0);
}
@compute @workgroup_size(64)
fn curve(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = coord(id.x); var k = 0.0;
  for (var a = 0u; a < 3u; a++) { k += 0.5 * (normals[index(c + axis(a))][a] - normals[index(c - axis(a))][a]); }
  curvature[id.x] = k; // cells^-1, positive on a sphere
}
fn colour(c: vec3i) -> f32 { return clamp(0.5 - distance(c) / 3.0, 0.0, 1.0); }
@compute @workgroup_size(64)
fn force(@builtin(global_invocation_id) id: vec3u) {
  let d = P.dims.xyz + 1u; if (id.x >= d.x * d.y * d.z) { return; }
  let c = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var v = velocity[id.x];
  for (var a = 0u; a < 3u; a++) {
    let lo = c - axis(a);
    if (weights[id.x][a] <= 0.0 || (u32(v.w) & (1u << a)) == 0u) { continue; }
    let gradient = colour(c) - colour(lo);
    if (gradient == 0.0) { continue; }
    let k = 0.5 * (curvature[index(c)] + curvature[index(lo)]);
    v[a] += P.step.x * k * gradient; // dt*sigma/(rho*dx^3), velocities in cells/s
  }
  velocity[id.x] = v;
}
// Exact same ghost-fluid sub-cell fraction as apic3d.wgsl (`ghostTheta`).
fn ghostTheta(phiFluid: f32, phiAir: f32) -> f32 { return clamp(phiFluid / (phiFluid - phiAir), 0.1, 1.0); }
// R7: ghost-fluid balanced-force CSF (Kang-Fedkiw-Liu 2000 / Popinet 2009).
// Applies the full Laplace jump sigma*kappa directly on liquid-air faces with the exact 1/ghostTheta factor
// used by pressureSweep/project so a constant-curvature drop holds exact static equilibrium (p_in = sigma*kappa, v = 0).
@compute @workgroup_size(64)
fn forceBalanced(@builtin(global_invocation_id) id: vec3u) {
  let d = P.dims.xyz + 1u; if (id.x >= d.x * d.y * d.z) { return; }
  let c = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var v = velocity[id.x];
  var bits = u32(v.w);
  for (var a = 0u; a < 3u; a++) {
    let lo = c - axis(a);
    if (weights[id.x][a] <= 0.0) { continue; }
    let phiHi = distance(c);
    let phiLo = distance(lo);
    let fluidHi = phiHi < 0.0;
    let fluidLo = phiLo < 0.0;
    if (fluidHi == fluidLo) { continue; }
    let kHi = curvature[index(c)];
    let kLo = curvature[index(lo)];
    let denom = abs(phiLo) + abs(phiHi);
    let kIface = select(0.5 * (kLo + kHi), (abs(phiHi) * kLo + abs(phiLo) * kHi) / denom, denom > 1e-6);
    if (fluidLo) {
      let theta = ghostTheta(phiLo, phiHi);
      v[a] -= P.step.x * kIface / theta;
    } else {
      let theta = ghostTheta(phiHi, phiLo);
      v[a] += P.step.x * kIface / theta;
    }
    bits |= 1u << a;
  }
  velocity[id.x] = vec4f(v.xyz, f32(bits));
}
