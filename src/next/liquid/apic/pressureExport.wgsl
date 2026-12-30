// Lot 1 (10 December): the solver's pressure, in pascals, for the View → Pressure field. The projection subtracts
// dt * (p_hi - p_lo) from face velocities in cells/s, so p (solver) = p (Pa) / (rho0 * dx^2): gauge pressure, zero at the
// free surface. Only liquid cells carry a value; r = pascals, g = 1 in liquid (0 elsewhere).
// For the views of the solver itself (17-inspect.wgsl): b = what the projection left of the divergence, per second
// (faces in cells/s, as cutDivergence of apic3d.wgsl); a = how packed the water is, particles in the 27 cells around to
// what they hold at rest, 0 within two cells of the air, where they are not full; -1 in solids.
struct Params { dims: vec4u, scale: vec4f } // nx, ny, nz, unused; Pa per solver unit (rho0 * dx^2), particles per cell at rest, unused x2
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pressure: array<f32>;
@group(0) @binding(2) var<storage, read> cellType: array<u32>;
@group(0) @binding(3) var output: texture_storage_3d<rgba16float, write>;

@group(0) @binding(4) var<storage, read> faceVel: array<vec4f>;
@group(0) @binding(5) var<storage, read> faceWeight: array<vec4f>;
@group(0) @binding(6) var<storage, read> faceSolid: array<vec4f>;
@group(0) @binding(7) var<storage, read> cellCount: array<u32>;
fn faceAt(n: vec3u) -> u32 { return n.x + (P.dims.x + 1u) * (n.y + (P.dims.y + 1u) * n.z); }
fn cellAt(c: vec3u) -> u32 { return c.x + P.dims.x * (c.y + P.dims.y * c.z); }
fn leftOver(c: vec3u) -> f32 {
  var sum = 0.0;
  for (var a = 0u; a < 3u; a++) {
    var next = c;
    next[a] += 1u;
    let hi = faceAt(next);
    let lo = faceAt(c);
    sum += mix(faceSolid[hi][a], faceVel[hi][a], faceWeight[hi][a]) - mix(faceSolid[lo][a], faceVel[lo][a], faceWeight[lo][a]);
  }
  return sum;
}
// The part of a cell the solids leave to the water.
fn open(c: vec3u) -> f32 {
  var sum = 0.0;
  for (var a = 0u; a < 3u; a++) {
    var next = c;
    next[a] += 1u;
    sum += faceWeight[faceAt(c)][a] + faceWeight[faceAt(next)][a];
  }
  return sum / 6.0;
}
fn packing(c: vec3u) -> f32 {
  // The cells next to air are not full, nor counted.
  for (var k = 0; k < 6; k++) {
    var n = vec3i(c);
    n[k % 3] += select(-2, 2, k > 2);
    if (all(n >= vec3i(0)) && all(n < vec3i(P.dims.xyz)) && cellType[cellAt(vec3u(n))] == 0u) { return 0.0; }
  }
  var held = 0.0;
  var cells = 0.0;
  for (var k = 0; k < 27; k++) {
    let n = vec3i(c) + vec3i(k % 3, (k / 3) % 3, k / 9) - 1;
    if (any(n < vec3i(0)) || any(n >= vec3i(P.dims.xyz))) { continue; }
    let i = cellAt(vec3u(n));
    if (cellType[i] == 0u) { return 0.0; }
    if (cellType[i] == 1u) { held += f32(cellCount[i]); cells += open(vec3u(n)); }
  }
  return held / max(cells * P.scale.y, 1.0);
}

@compute @workgroup_size(4, 4, 4)
fn exportPressure(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= P.dims.xyz)) { return; }
  let i = id.x + P.dims.x * (id.y + P.dims.y * id.z);
  let liquid = cellType[i] == 1u;
  let pa = select(0.0, pressure[i] * P.scale.x, liquid);
  var more = vec2f(0.0, select(0.0, -1.0, cellType[i] == 2u));
  if (liquid) { more = vec2f(clamp(leftOver(id), -60000.0, 60000.0), packing(id)); }
  textureStore(output, id, vec4f(clamp(pa, -60000.0, 60000.0), select(0.0, 1.0, liquid), more));
}
