// P6: reference-mass P2G, conservative six-neighbour diffusion and bounded G2P, once per quantum.
// The four scalar lanes ride with the particles; no scalar PIC remap (which would blur interfaces every tick).

@group(0) @binding(11) var<storage, read_write> particleMatter: array<vec4f>;
struct Params { dims: vec4u, diffusion: vec4f, density: vec4f }
struct Paint { centerRadius: vec4f, amounts: vec4f }
struct Paints { count: vec4u, items: array<Paint, 16> }
override USE_POPULATION: bool = false;
@group(0) @binding(8) var<storage, read> materialCodes: array<u32>;
fn inactive(i: u32) -> bool { if (USE_POPULATION) { return materialCodes[i] == 0u; } return false; }
@group(0) @binding(0) var<uniform> P: Params;
// Four 64-bit fixed-point sums represented by low/high u32 + a count. Carry uses integer atomics only.
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> grid: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> mass: array<f32>;
@group(0) @binding(5) var output: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var<uniform> paints: Paints;
@group(0) @binding(7) var occupancy: texture_storage_3d<rgba16float, write>;
@group(0) @binding(9) var<storage, read_write> aqueousCount: array<atomic<u32>>;
@group(0) @binding(10) var<storage, read_write> aqueous: array<vec2f>; // count and salt mean in the aqueous phase only
const SCALE = 16777216.0;
fn index(c: vec3u) -> u32 { return (c.z * P.dims.y + c.y) * P.dims.x + c.x; }
fn coord(i: u32) -> vec3u { return vec3u(i % P.dims.x, (i / P.dims.x) % P.dims.y, i / (P.dims.x * P.dims.y)); }
// A drop in flight above the tank (apic3d.wgsl freeFlight) has no cell: it keeps its colour and salt until it falls back.
fn aboveGrid(y: f32) -> bool { return y >= f32(P.dims.y); }
fn value(i: u32) -> vec4f { return particleMatter[i]; }
fn writeValue(i: u32, c: vec4f) {
  particleMatter[i] = c;
}
@compute @workgroup_size(64)
fn paint(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  let p = particles[id.x]; var c = value(id.x);
  for (var i = 0u; i < paints.count.x; i++) {
    let brush = paints.items[i];
    if (distance(p.pos.xyz, brush.centerRadius.xyz) <= brush.centerRadius.w) { c = min(vec4f(1.0), c + brush.amounts); }
  }
  writeValue(id.x, c);
}
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  if (aboveGrid(particles[id.x].pos.y)) { return; }
  let p = particles[id.x]; let cell = index(vec3u(p.pos.xyz)); var c = value(id.x);
  if (USE_POPULATION) {
    if (materialCodes[id.x] <= 2u) { atomicAdd(&aqueousCount[cell], 1u); }
    else { c.w = 0.0; }
  }
  for (var a = 0u; a < 4u; a++) {
    let q = u32(round(c[a] * SCALE)); let offset = cell * 9u + a * 2u;
    let old = atomicAdd(&sums[offset], q);
    if (old + q < old) { atomicAdd(&sums[offset + 1u], 1u); }
  }
  atomicAdd(&sums[cell * 9u + 8u], 1u);
}
@compute @workgroup_size(64)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let count = f32(atomicLoad(&sums[id.x * 9u + 8u])); var c = vec4f(0.0);
  if (count > 0.0) { for (var a = 0u; a < 4u; a++) {
    let o = id.x * 9u + a * 2u;
    c[a] = (f32(atomicLoad(&sums[o])) / SCALE + f32(atomicLoad(&sums[o + 1u])) * 256.0) / count;
  }}
  grid[id.x] = c; mass[id.x] = count;
  if (USE_POPULATION) {
    let aq = f32(atomicLoad(&aqueousCount[id.x]));
    aqueous[id.x] = vec2f(aq, c.w * count / max(aq, 1.0));
  }
  textureStore(output, coord(id.x), c);
  textureStore(occupancy, coord(id.x), vec4f(count / 4096.0, 0.0, 0.0, 0.0));
}
@compute @workgroup_size(64)
fn diffuse(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  if (aboveGrid(particles[id.x].pos.y)) { return; }
  let p = particles[id.x]; let c = vec3i(p.pos.xyz); let ownMass = mass[index(vec3u(c))];
  let before = value(id.x); var delta = vec4f(0.0);
  // The grid mean advances by symmetric pair fluxes. Each particle takes the same bounded exchange fraction,
  // so its cell's mean equals that finite-volume result without destroying subcell scalar detail.
  for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
    var n = c; n[a] += s;
    if (any(n < vec3i(0)) || any(n >= vec3i(P.dims.xyz))) { continue; }
    let j = index(vec3u(n)); var coefficient = P.diffusion * min(ownMass, mass[j]) / max(ownMass, 1.0);
    var neighbour = grid[j];
    if (USE_POPULATION) {
      coefficient.w = 0.0;
      if (materialCodes[id.x] <= 2u) {
        let ownAqueous = aqueous[index(vec3u(c))].x;
        coefficient.w = P.diffusion.w * min(ownAqueous, aqueous[j].x) / max(ownAqueous, 1.0);
        neighbour.w = aqueous[j].y;
      }
    }
    delta += coefficient * (neighbour - before);
  }}
  writeValue(id.x, clamp(before + delta, vec4f(0.0), vec4f(1.0)));
}
