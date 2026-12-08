// Vorticity confinement (Fedkiw, Stam & Jensen 2001, "Visual simulation of smoke", SIGGRAPH, doi:10.1145/383259.383260).
// The grid's trilinear transfers smear small eddies; f = eps h (N x w), N = grad|w| / |grad|w||, puts back the spin they
// lose, around each vortex core. Grid units: one cell = h, velocities in cells/s, w in 1/s, eps dimensionless.
// Only well inside the liquid (phi is the redistanced level set, negative in liquid): near the free surface the curl is
// mostly transfer noise, and confining it would roughen a calm surface. No atomics, deterministic.
struct Params { dims: vec4u, step: vec4f } // step: dt (s), eps, minimum |w| (1/s), unused
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> phi: array<f32>;
@group(0) @binding(2) var<storage, read_write> vorticity: array<vec4f>; // w (1/s), |w|
@group(0) @binding(3) var<storage, read_write> confinement: array<vec4f>; // eps (N x w) (cells/s^2), fade
@group(0) @binding(4) var<storage, read_write> velocity: array<vec4f>; // MAC faces: xyz, w = validity bits
@group(0) @binding(5) var<storage, read> weights: array<vec4f>; // open fraction of each face
@group(0) @binding(6) var<storage, read> velocityOld: array<vec4f>; // FLIP reference, w carries the narrow-band bits

fn axis(a: u32) -> vec3i { var v = vec3i(0); v[a] = 1; return v; }
fn coord(i: u32) -> vec3i { return vec3i(i32(i % P.dims.x), i32((i / P.dims.x) % P.dims.y), i32(i / (P.dims.x * P.dims.y))); }
fn inside(c: vec3i) -> bool { return all(c >= vec3i(0)) && all(vec3u(c) < P.dims.xyz); }
fn index(c: vec3i) -> u32 { let n = vec3u(clamp(c, vec3i(0), vec3i(P.dims.xyz) - 1)); return (n.z * P.dims.y + n.y) * P.dims.x + n.x; }
fn face(n: vec3i) -> u32 { let d = P.dims.xyz + 1u; return u32(n.x) + d.x * (u32(n.y) + d.y * u32(n.z)); }
// Depth fade: nothing within half a cell of the surface, full strength from 1.5 cells down.
fn depth(c: vec3i) -> f32 { return clamp(-phi[index(c)] - 0.5, 0.0, 1.0); }
// Cell-centred velocity, the mean of the two faces on each axis.
fn centred(c: vec3i) -> vec3f {
  var u = vec3f(0.0);
  for (var a = 0u; a < 3u; a++) { u[a] = 0.5 * (velocity[face(c)][a] + velocity[face(c + axis(a))][a]); }
  return u;
}
fn liquid(c: vec3i) -> bool { return inside(c) && phi[index(c)] < 0.0; }
// Neighbour of c across its face on axis a, side +1 or -1, usable in a difference: liquid, and the face between them open
// (a wall, an obstacle or a body closes it; their zero velocity would read as a spurious shear).
fn open(c: vec3i, a: u32, side: i32) -> bool {
  let n = c + side * axis(a);
  let f = select(c, n, side > 0);
  return liquid(n) && weights[face(f)][a] > 0.0;
}

@compute @workgroup_size(64)
fn curl(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = coord(id.x);
  if (depth(c) <= 0.0) { vorticity[id.x] = vec4f(0.0); return; }
  // One-sided where a neighbour is not liquid, so that the air's zero velocity never enters a difference.
  var g: array<vec3f, 3>; // g[a] = d u / d x_a
  for (var a = 0u; a < 3u; a++) {
    let hi = c + axis(a);
    let lo = c - axis(a);
    let up = open(c, a, 1);
    let down = open(c, a, -1);
    if (up && down) { g[a] = 0.5 * (centred(hi) - centred(lo)); }
    else if (up) { g[a] = centred(hi) - centred(c); }
    else if (down) { g[a] = centred(c) - centred(lo); }
    else { g[a] = vec3f(0.0); }
  }
  let w = vec3f(g[1].z - g[2].y, g[2].x - g[0].z, g[0].y - g[1].x);
  vorticity[id.x] = vec4f(w, length(w));
}

@compute @workgroup_size(64)
fn force(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = coord(id.x);
  let here = vorticity[id.x];
  let fade = depth(c);
  if (fade <= 0.0 || here.w < P.step.z) { confinement[id.x] = vec4f(0.0); return; }
  var gradient = vec3f(0.0);
  for (var a = 0u; a < 3u; a++) {
    let up = open(c, a, 1);
    let down = open(c, a, -1);
    let hi = vorticity[index(c + axis(a))].w;
    let lo = vorticity[index(c - axis(a))].w;
    if (up && down) { gradient[a] = 0.5 * (hi - lo); }
    else if (up) { gradient[a] = hi - here.w; }
    else if (down) { gradient[a] = here.w - lo; }
  }
  let size = length(gradient);
  if (size < 1e-6) { confinement[id.x] = vec4f(0.0); return; }
  confinement[id.x] = vec4f(P.step.y * cross(gradient / size, here.xyz), fade);
}

@compute @workgroup_size(64)
fn confine(@builtin(global_invocation_id) id: vec3u) {
  let d = P.dims.xyz + 1u;
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = coord3(id.x, d);
  var v = velocity[id.x];
  let band = u32(velocityOld[id.x].w);
  for (var a = 0u; a < 3u; a++) {
    let lo = n - axis(a);
    // Fully open faces between two cells only: cut faces keep the solid's velocity share untouched.
    if (!inside(n) || !inside(lo) || weights[id.x][a] < 1.0 || (u32(v.w) & (1u << a)) == 0u) { continue; }
    if ((band & (1u << (a + 3u))) != 0u) { continue; } // narrow-band interior: its velocity is held, not integrated
    let f = 0.5 * (confinement[index(n)] + confinement[index(lo)]);
    v[a] += P.step.x * f[a] * min(confinement[index(n)].w, confinement[index(lo)].w);
  }
  velocity[id.x] = v;
}
fn coord3(i: u32, d: vec3u) -> vec3i { return vec3i(i32(i % d.x), i32((i / d.x) % d.y), i32(i / (d.x * d.y))); }
