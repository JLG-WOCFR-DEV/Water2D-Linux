// K2: light carried by the water. Each particle holds an excitation from 0 to 1, raised by the motion of the water and
// fading on its own; it travels with the particle. The solver reads none of this: light never acts on the water.
struct Params {
  dims: vec4u,     // cells of the light per axis (rise.y to a solver cell), particle slots
  trigger: vec4f,  // share kept per quantum, where the light starts and where it is full (m/s, or 1/s), 1 = strain rate
  light: vec4f,    // SI origin (m), solver cell size (m)
  colour: vec4f,   // linear colour, radiance per metre of fully lit water
  rise: vec4f,     // x: share of the way to the motion's light covered per quantum, y: light cells to a solver cell, z: share of the particles that sparkle, w: light cells a side to a spark's box
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(2) var<storage, read> codes: array<u32>; // 0: empty slot
@group(0) @binding(3) var<storage, read_write> excitation: array<f32>;
@group(0) @binding(4) var<storage, read_write> sums: array<atomic<u32>>; // per cell: weighted light, weight (fixed point)
@group(0) @binding(5) var output: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var<storage, read_write> total: array<atomic<u32>, 4>; // light, light x position (fixed point)
@group(0) @binding(7) var<storage, read_write> lamp: array<vec4f, 3>; // one entry of F.waterLights (kind 3)
// The brightest sparkling particle of each box of rise.w cells a side, the boxes numbered as the cells are: brightness (11
// bits), then its place in the box (7 bits an axis).
@group(0) @binding(8) var<storage, read_write> sparks: array<atomic<u32>>;
const SCALE = 65536.0;
const DARK = 0.002; // under it a particle is dark for good, instead of fading for ever

fn cellIndex(c: vec3u) -> u32 { return (c.z * P.dims.y + c.y) * P.dims.x + c.x; }
fn hash(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}
fn empty(i: u32) -> bool { return codes[i] == 0u || particles[i].pos.w < 0.0; }

@compute @workgroup_size(64)
fn excite(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  if (empty(id.x)) { excitation[id.x] = 0.0; return; }
  let p = loadParticle(id.x);
  var push = length(p.vel.xyz) * P.light.w;
  if (P.trigger.w > 0.5) {
    // Rate of strain of the affine velocity (1/s): zero for water that moves or turns as a block.
    let off = vec3f(p.c0.y + p.c1.x, p.c0.z + p.c2.x, p.c1.z + p.c2.y);
    let diagonal = vec3f(p.c0.x, p.c1.y, p.c2.z);
    push = sqrt(2.0 * dot(diagonal, diagonal) + dot(off, off));
  }
  // The light rises over a few quanta: the solver kicks a few slow particles near the floor of an eddy for one quantum
  // (8 to 130 mm/s and back), and those would keep nearly still water lit.
  let kept = excitation[id.x] * P.trigger.x;
  let light = kept + max(smoothstep(P.trigger.y, P.trigger.z, push) - kept, 0.0) * P.rise.x;
  excitation[id.x] = select(light, 0.0, light < DARK);
}

// Whole units per unit of light, so that neither the sum over every particle nor its moment can overflow 32 bits.
fn totalScale() -> f32 { return floor(4.0e9 * P.rise.y / (f32(P.dims.w) * f32(max(P.dims.x, max(P.dims.y, P.dims.z))))); }

@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || empty(id.x)) { return; }
  let position = particles[id.x].pos.xyz; let light = excitation[id.x];
  let q = position * P.rise.y - 0.5; let base = floor(q); let f = q - base;
  for (var k = 0u; k < 8u; k++) {
    let corner = vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u);
    let c = clamp(vec3i(base) + vec3i(corner), vec3i(0), vec3i(P.dims.xyz) - 1);
    let w = mix(1.0 - f, f, vec3f(corner)); let weight = w.x * w.y * w.z * SCALE;
    let at = 2u * cellIndex(vec3u(c));
    if (light > 0.0) { atomicAdd(&sums[at], u32(weight * light + 0.5)); }
    atomicAdd(&sums[at + 1u], u32(weight + 0.5));
  }
  if (light > 0.0) {
    let unit = light * totalScale();
    atomicAdd(&total[0], u32(unit + 0.5));
    for (var a = 0u; a < 3u; a++) { atomicAdd(&total[1u + a], u32(unit * max(position[a], 0.0) + 0.5)); }
    // A few particles sparkle, some far more than others, always the same ones: they are followed as they drift.
    if (hash(id.x) < P.rise.z) {
      let place = clamp(position * P.rise.y, vec3f(0.0), vec3f(P.dims.xyz) - 0.01) / P.rise.w; let cell = vec3u(place);
      let within = vec3u(fract(place) * 128.0);
      let strength = light * light * mix(0.15, 1.0, pow(hash(id.x ^ 0x5bd1e995u), 3.0));
      atomicMax(&sparks[cellIndex(cell)], (u32(strength * 2047.0) << 21u) | (within.x << 14u) | (within.y << 7u) | within.z);
    }
  }
}

// The mean over the cell; an empty cell takes its neighbours', so that the light does not dim just under the surface,
// where the renderer interpolates between the last wet cell and the air.
@compute @workgroup_size(4, 4, 4)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= P.dims.xyz)) { return; }
  let at = 2u * cellIndex(id);
  var light = f32(atomicLoad(&sums[at])); var weight = f32(atomicLoad(&sums[at + 1u]));
  if (weight < SCALE) {
    for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
      let c = vec3i(id) + vec3i(x, y, z);
      if (any(c < vec3i(0)) || any(c >= vec3i(P.dims.xyz))) { continue; }
      let n = 2u * cellIndex(vec3u(c));
      light += 0.1 * f32(atomicLoad(&sums[n])); weight += 0.1 * f32(atomicLoad(&sums[n + 1u]));
    }}}
  }
  textureStore(output, id, vec4f(light / max(weight, 1.0), 0.0, 0.0, 0.0));
  // The sparks, in the slices behind, the boxes from the first corner on: place in the box (0 to 1), brightness.
  let spark = atomicLoad(&sparks[cellIndex(id)]);
  let within = (vec3f(vec3u(spark >> 14u, spark >> 7u, spark) & vec3u(127u)) + 0.5) / 128.0;
  textureStore(output, id + vec3u(0u, 0u, P.dims.z), vec4f(within, f32(spark >> 21u) / 2047.0));
}

// The glowing water as one lamp, for the table and the objects: at the middle of its light, as wide as the ball of its
// volume, with the radiance per metre x volume it sends in every direction (m2 x radiance; 8 particles per cell).
@compute @workgroup_size(1)
fn gatherLamp() {
  let sum = f32(atomicLoad(&total[0]));
  let volume = sum / totalScale() * P.light.w * P.light.w * P.light.w / 8.0;
  let middle = vec3f(f32(atomicLoad(&total[1])), f32(atomicLoad(&total[2])), f32(atomicLoad(&total[3]))) / max(sum, 1.0);
  lamp[0] = vec4f(P.light.xyz + middle * P.light.w, 3.0);
  lamp[1] = vec4f(1.0, 0.0, 0.0, pow(volume * 0.2387, 1.0 / 3.0));
  lamp[2] = vec4f(P.colour.rgb * P.colour.w * volume, select(0.0, 1.0, sum > 0.0));
}
