
@group(0) @binding(13) var<storage, read_write> particleMatter: array<vec4f>;
struct Params { dims: vec4u, rim: vec4f, step: vec4f, properties: array<vec4f, 4> }
struct Emission { range: vec4u, position: vec4f, velocity: vec4f }
override DIRECTED_JET: bool = false;
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(2) var<storage, read_write> codes: array<u32>;
@group(0) @binding(3) var<storage, read_write> sums: array<atomic<u32>>;
// density / reference density, kinematic viscosity (m²/s), mass in kg per reference particle volume, unused
@group(0) @binding(4) var<storage, read_write> grid: array<vec4f>;
@group(0) @binding(5) var material: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var<storage, read_write> overflow: array<atomic<u32>, 8>; // 0..3 exits, 4 active population
@group(0) @binding(7) var<uniform> E: Emission;
@group(0) @binding(8) var<storage, read> velocityIn: array<vec4f>;
@group(0) @binding(9) var<storage, read> velocityRhs: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> velocityOut: array<vec4f>;
@group(0) @binding(11) var<storage, read> faceWeight: array<vec4f>;
@group(0) @binding(12) var<storage, read> cellType: array<u32>;
fn index(c: vec3u) -> u32 { return (c.z * P.dims.y + c.y) * P.dims.x + c.x; }
fn coord(i: u32) -> vec3u { return vec3u(i % P.dims.x, (i / P.dims.x) % P.dims.y, i / (P.dims.x * P.dims.y)); }
fn inside(c: vec3i) -> bool { return all(c >= vec3i(0)) && all(c < vec3i(P.dims.xyz)); }
fn axis(a: u32) -> vec3i { var v = vec3i(0); v[a] = 1; return v; }
fn fi(c: vec3i) -> u32 { let d = P.dims.xyz + 1u; return (u32(c.z) * d.y + u32(c.y)) * d.x + u32(c.x); }
fn hash(n: u32) -> f32 { var x = n * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return f32((x >> 22u) ^ x) / 4294967296.0; }
@compute @workgroup_size(64)
fn emit(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= E.range.y) { return; }
  let i = E.range.x + id.x;
  // Disk in the horizontal plane, deterministic stratified phases. No random state or wall time.
  let angle = 6.28318530718 * hash(i * 2u); let radius = E.position.w * sqrt(hash(i * 2u + 1u));
  var offset = vec3f(radius * cos(angle), 0.0, radius * sin(angle));
  if (DIRECTED_JET) {
    let direction = normalize(E.velocity.xyz);
    let reference = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(direction.y) > 0.9);
    let u = normalize(cross(direction, reference)); let v = cross(direction, u);
    offset = radius * (cos(angle) * u + sin(angle) * v);
  }
  let axial = E.velocity.xyz * (E.velocity.w * hash(i * 2u + 2u));
  var velocity = E.velocity.xyz;
  let fall = bitcast<f32>(E.range.w); // what left the tap first is already falling (streamFall)
  if (fall != 0.0) {
    let age = E.velocity.w * hash(i * 2u + 2u);
    velocity.y += fall * age; offset.y += 0.5 * fall * age * age;
  }
  storeParticle(i, Particle(vec4f(E.position.xyz + offset + axial, 1.0),
    vec4f(velocity, 0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0, 0.0, 0.0, select(0.0, 1.0, E.range.z == 2u))));
  particleMatter[i] = vec4f(0.0, 0.0, 0.0, select(0.0, 1.0, E.range.z == 2u));
  codes[i] = E.range.z;
  if (id.x == 0u) { atomicAdd(&overflow[4], E.range.y); }
}
@compute @workgroup_size(64)
fn removeOverflow(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || codes[id.x] == 0u) { return; }
  if (particles[id.x].pos.y > P.rim.y + P.rim.w) {
    atomicAdd(&overflow[codes[id.x] - 1u], 1u); atomicSub(&overflow[4], 1u); codes[id.x] = 0u;
    // Park beyond every rendering volume as well; position and velocity retain their offsets in the 64-byte ABI.
    particles[id.x].pos = vec4f(0.0, 10000.0, 0.0, -1.0);
    particles[id.x].vel = vec3f(0.0);
  }
}
@compute @workgroup_size(64)
fn scatterMaterials(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  let code = codes[id.x]; if (code == 0u) { return; }
  let p = particles[id.x]; let c = vec3i(p.pos.xyz); if (!inside(c)) { return; }
  let o = index(vec3u(c)) * 6u;
  atomicAdd(&sums[o + code - 1u], 1u);
  if (code <= 2u) {
    let q = u32(round(particleMatter[id.x].w * 16777216.0)); let old = atomicAdd(&sums[o + 4u], q);
    if (old + q < old) { atomicAdd(&sums[o + 5u], 1u); }
  }
}
@compute @workgroup_size(64)
fn resolveMaterials(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let o = id.x * 6u; var n = vec4f(0.0);
  for (var a = 0u; a < 4u; a++) { n[a] = f32(atomicLoad(&sums[o + a])); }
  let salt = f32(atomicLoad(&sums[o + 4u])) / 16777216.0 + f32(atomicLoad(&sums[o + 5u])) * 256.0;
  n.x = max(0.0, n.x + n.y - salt); n.y = salt;
  var mass = 0.0; var densityMass = 0.0; var muMass = 0.0;
  for (var a = 0u; a < 4u; a++) {
    let m = n[a] * P.properties[a].x; mass += m; densityMass += m * P.properties[a].x; muMass += m * P.properties[a].y;
  }
  var fractions = vec4f(0.0); var rho = P.properties[0].x; var nu = 0.0;
  if (mass > 0.0) {
    // R6: alpha carries occupancy (1.0 when occupied, 0.0 when empty) so buildOilColumns skips internal voids.
    fractions = vec4f(n.w * P.properties[3].x, n.z * P.properties[2].x, n.y * P.properties[1].x, mass) / mass;
    rho = densityMass / mass; nu = muMass / densityMass;
  }
  grid[id.x] = vec4f(rho / P.properties[0].x, nu, mass, 0.0);
  textureStore(material, coord(id.x), fractions);
}
fn faceRho(n: vec3i, a: u32) -> f32 {
  let lo = n - axis(a); if (!inside(n) || !inside(lo)) { return 0.0; }
  let hiCell = grid[index(vec3u(n))]; let loCell = grid[index(vec3u(lo))];
  return P.properties[0].x * (hiCell.x * hiCell.z + loCell.x * loCell.z) / max(hiCell.z + loCell.z, 1e-20);
}
fn mu(c: vec3i) -> f32 {
  if (!inside(c)) { return 0.0; }
  let i = index(vec3u(c)); if (cellType[i] != 1u || grid[i].z <= 0.0) { return 0.0; }
  return grid[i].x * P.properties[0].x * grid[i].y;
}
fn edgeMu(n: vec3i, a: u32, b: u32) -> f32 {
  let values = vec4f(mu(n), mu(n - axis(a)), mu(n - axis(b)), mu(n - axis(a) - axis(b)));
  // Zero stress at an edge touching air or a slip wall. No viscosity assigned to the air phase.
  if (any(values <= vec4f(0.0))) { return 0.0; }
  return dot(values, vec4f(0.25));
}
// Backward Euler on divergence of the symmetric strain stress, div(mu (grad u + grad u^T)).
// Normal stresses live at cell centres, shear stresses on MAC edges; free boundaries have zero stress.
@compute @workgroup_size(64)
fn viscosity(@builtin(global_invocation_id) id: vec3u) {
  let d = P.dims.xyz + 1u; if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var v = velocityRhs[id.x];
  for (var a = 0u; a < 3u; a++) {
    if (faceWeight[id.x][a] <= 0.0 || (u32(v.w) & (1u << a)) == 0u) { continue; }
    let rho = faceRho(n, a); if (rho <= 0.0 || !inside(n) || !inside(n - axis(a))) { continue; }
    let scale = P.step.x / rho; var sum = v[a]; var diagonal = 1.0;
    let high = 2.0 * mu(n) * scale; let low = 2.0 * mu(n - axis(a)) * scale;
    sum += high * velocityIn[fi(n + axis(a))][a] + low * velocityIn[fi(n - axis(a))][a]; diagonal += high + low;
    for (var b = 0u; b < 3u; b++) {
      if (a == b) { continue; }
      let high = edgeMu(n + axis(b), a, b) * scale; let low = edgeMu(n, a, b) * scale;
      sum += high * (velocityIn[fi(n + axis(b))][a] + velocityIn[fi(n + axis(b))][b] - velocityIn[fi(n + axis(b) - axis(a))][b]);
      sum += low * (velocityIn[fi(n - axis(b))][a] - velocityIn[fi(n)][b] + velocityIn[fi(n - axis(a))][b]);
      diagonal += high + low;
    }
    if (P.step.y < 1.0) { v[a] = mix(velocityIn[id.x][a], sum / diagonal, P.step.y); }
    else { v[a] = sum / diagonal; }
  }
  velocityOut[id.x] = v;
}
