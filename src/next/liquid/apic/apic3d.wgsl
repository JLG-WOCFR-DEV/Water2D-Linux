// APIC + MAC pressure projection, ghost-fluid free surface (decision V2-04, docs/refonte-2026-10/decisions/solveur-v2.md).
// Grid units: one cell = dx metres; cell c spans [c, c+1); MAC face values live on "face nodes" n in [0, dims] per axis:
// the x-face at (n.x, n.y + 0.5, n.z + 0.5) separates cells n - ex and n (likewise for y, z).
// Fixed-point integer atomics make P2G independent of thread order (determinism on a given device).


struct Params {
  dims: vec4u,     // nx, ny, nz (cells), live particles
  lo: vec4f,       // interior lower walls (cells), SI origin Y (metres)
  hi: vec4f,       // interior upper walls (cells), dx (metres)
  sim: vec4f,      // dt s, fixed-point scale, rest density (particles/cell), Zhu-Bridson particle radius (cells)
  gravity: vec4f,  // xyz cells/s^2
  solver: vec4f,   // SOR omega, max speed cells/s, interior FLIP ratio, surface FLIP ratio
  flags: vec4u,    // red/black colour (2 = extension init), impulse count, body slots, surface force model
  shapes: vec4f,   // baked shape field: cells per axis, shape count, extent (radius units), loaded (1/0)
  wallVel: vec4f,  // resizable box wall speeds (cells/s): hi.x, lo.z, hi.z, active (1/0)
  calm: vec4f,     // O3 (calm.ts): velocity kept per substep, FLIP scale, calm amount, R10 wallSlipFactor [0..1]
}
// Rigid sphere (V2-12). Cells and cells/s; k = water mass of one cell / body mass, so a = k * sum(p n) (+ gravity).
struct Body {
  posRadius: vec4f,
  velocity: vec4f,  // xyz, active (1 = yes)
  props: vec4f,     // k, restitution, held (1 = yes), drawn shape id (renderer only)
  grabTarget: vec4f, // grab target xyz (cells), responsiveness (1/s)
  colour: vec4f,    // linear rgb, density kg/m3 (for the UI)
}
struct Impulse { centerRadius: vec4f, delta: vec4f } // cells, cells; delta velocity cells/s
struct Impulses { items: array<Impulse, 16> }
// S6 ABI (gravityFields.ts): all positions/distances in cells, signed strength in cells/s².
struct GravityField { centerRange: vec4f, force: vec4f } // signed A, softening, target/scope bits, unused
struct GravityFields {
  counts: vec4u,
  worldLo: vec4f, worldHi: vec4f,
  tankLo: vec4f, tankHi: vec4f,
  items: array<GravityField, 4>,
}
@group(0) @binding(32) var<uniform> G: GravityFields;
// A separate uniform-only pipeline lets Metal compile the original arithmetic with no dynamic branch (S6).
override USE_GRAVITY_FIELDS: bool = false;
override USE_TANK_MOTION: bool = false;
override USE_SHAPE_DYNAMICS: bool = false;
override USE_MATTER: bool = false;
override USE_SALINITY: bool = false;
override USE_POPULATION: bool = false;
override USE_OPEN_TOP: bool = false;
override USE_MATERIAL_DENSITY: bool = false;
override USE_WAVE_MAKER: bool = false;
// Prescribed left piston: midpoint wet-face X, exact swept normal speed, endpoint contact X, start X (cell units).
@group(0) @binding(40) var<uniform> W: vec4f;
@group(0) @binding(38) var<storage, read> materialGrid: array<vec4f>;
@group(0) @binding(39) var<storage, read> bandAdvectedPhi: array<f32>;
fn bandEnabled() -> bool { return (P.flags.w & 256u) != 0u; }
fn inactive(i: u32) -> bool {
  // Reserve slots have y=0 below the guarded grid; retired slots have a negative diagnostic w.
  // This avoids a ninth storage binding in G2P on the WebGPU default limit of eight.
  if (USE_POPULATION || bandEnabled()) { return particles[i].pos.w < 0.0 || particles[i].pos.y < P.lo.y; }
  return false;
}
fn inverseFaceDensity(n: vec3i, a: i32) -> f32 {
  let other = n - axisCell(a);
  if (!insideCells(n) || !insideCells(other)) { return 1.0; }
  let hi = materialGrid[cellIndex(n)]; let lo = materialGrid[cellIndex(other)];
  return select(1.0, (hi.z + lo.z) / max(hi.x * hi.z + lo.x * lo.z, 1e-20), hi.z + lo.z > 0.0);
}
@compute @workgroup_size(64)
fn weightPressure(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims(); if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  for (var a = 0; a < 3; a++) { faceWeight[id.x][a] *= inverseFaceDensity(n, a); }
}
@group(0) @binding(35) var matterVolume: texture_3d<f32>;
@group(0) @binding(36) var matterOccupancy: texture_3d<f32>;
// Boussinesq: reference inertial mass, density enters only the gravitational face force.
// P.gravity.w = (rho_salt - rho_reference) / rho_reference.
fn faceDensityRatio(n: vec3i, a: i32) -> f32 {
  let other = n - axisCell(a);
  let m0 = textureLoad(matterOccupancy, n, 0).x;
  let m1 = textureLoad(matterOccupancy, other, 0).x;
  let salt = (textureLoad(matterVolume, n, 0).w * m0 + textureLoad(matterVolume, other, 0).w * m1) / max(m0 + m1, 1e-10);
  return 1.0 + P.gravity.w * salt;
}
struct TankMotion {
  acceleration: vec4f, // inertial translation cells/s²; w = omega²
  center: vec4f,       // rotation centre cells; w = instantaneous delta omega (Euler kick)
  step: vec4f,         // cos(2 omega dt), sin(2 omega dt), wall decay rate 1/s, wall layer width cells
  rotation: vec4f,     // omega rad/s, reserved
}
@group(0) @binding(33) var<uniform> M: TankMotion;
fn tankAcceleration(point: vec3f) -> vec3f {
  return M.acceleration.xyz + M.acceleration.w * vec3f(point.x - M.center.x, 0.0, point.z - M.center.z);
}
fn wallDecay(point: vec3f, component: i32) -> f32 {
  var distance = M.step.w;
  for (var a = 0; a < 3; a++) {
    if (a == component) { continue; } // tangential stress only; the normal boundary is still slip/no penetration
    distance = min(distance, point[a] - P.lo[a]);
    if (a != 1) { distance = min(distance, P.hi[a] - point[a]); } // open free top, no viscous lid
  }
  let weight = clamp(1.0 - distance / M.step.w, 0.0, 1.0);
  return exp(-M.step.z * weight * P.sim.x);
}

// Semantic reference: scene-v2/gravity.ts, softened-quadratic-v1. Fixed authored order, no atomics.
fn gravityAt(point: vec3f, category: u32) -> vec3f {
  var acceleration = P.gravity.xyz;
  if (any(point < G.worldLo.xyz) || any(point > G.worldHi.xyz)) { return acceleration; }
  for (var i = 0u; i < G.counts.x; i++) {
    let field = G.items[i];
    let flags = u32(field.force.z);
    if ((flags & category) == 0u) { continue; }
    let delta = point - field.centerRange.xyz;
    let radius = length(delta);
    if (radius == 0.0 || radius >= field.centerRange.w) { continue; }
    var fade = 1.0;
    if ((flags & 4u) == 0u) {
      let distances = min(point - G.tankLo.xyz, G.tankHi.xyz - point);
      fade = clamp(min(distances.x, min(distances.y, distances.z)) / field.force.y, 0.0, 1.0);
    }
    let falloff = 1.0 - radius / field.centerRange.w;
    let factor = field.force.x * fade * falloff * falloff / max(radius, field.force.y);
    acceleration += delta * factor;
  }
  return acceleration;
}

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(2) var<storage, read_write> faceAcc: array<atomic<i32>>;   // 6 per face node: momentum_a, weight_a
@group(0) @binding(3) var<storage, read_write> cellCount: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> faceVel: array<vec4f>;         // xyz velocity, w = validity bits
@group(0) @binding(5) var<storage, read_write> pressure: array<f32>;
@group(0) @binding(6) var<storage, read_write> rhs: array<f32>;
@group(0) @binding(7) var<storage, read_write> cellType: array<u32>;          // 0 air, 1 fluid, 2 solid
@group(0) @binding(8) var<storage, read> phi: array<f32>;                     // free-surface signed distance (cells), < 0 in liquid
@group(0) @binding(9) var<uniform> impulses: Impulses;
@group(0) @binding(10) var<storage, read_write> bodies: array<Body, 8>;
@group(0) @binding(11) var<storage, read_write> bodyForces: array<atomic<i32>, 32>; // 4 per body, fixed point x 256
@group(0) @binding(12) var<storage, read_write> faceVelOld: array<vec4f>;      // transferred velocity before forces (FLIP reference)
@group(0) @binding(17) var<storage, read_write> bodyForceLast: array<vec4f, 8>; // binding 13 belongs to M4's surface texture
@group(0) @binding(14) var<storage, read> pressureExtRead: array<f32>;
@group(0) @binding(15) var<storage, read_write> pressureExtWrite: array<f32>;
@group(0) @binding(16) var<storage, read_write> bodySurfaceForce: array<vec4f, 16>; // force, torque per body
@group(0) @binding(18) var<storage, read_write> residualBlocks: array<vec4f>;
// S2: rigid shapes with rotation and cut-cell faces. Separate buffers keep the shared 80-byte Body layout unchanged.
struct Pose {
  orientation: vec4f, // unit quaternion xyz w, body frame to world
  angular: vec4f,     // angular velocity (rad/s), shape id (0 sphere, 1.. baked shapes)
  inverseInertia0: vec4f, // rows of the body-frame inverse inertia per unit mass for unit radius, about the centre of
                          // mass; w of the three rows: centre of mass relative to the shape's centroid (radius units)
  inverseInertia1: vec4f,
  inverseInertia2: vec4f,
  // A soft body (SOFT_SHAPE) flattened against what it touches: world direction off the contact, times the share of its
  // depth lost along it; its rate (1/s); how far past the contact the hand pulls (radii).
  squash: vec4f,
  squashRate: vec4f,
  press: vec4f,
}
@group(0) @binding(23) var<storage, read_write> poses: array<Pose, 8>;
@group(0) @binding(24) var shapeField: texture_3d<f32>;
@group(0) @binding(25) var shapeSampler: sampler;
@group(0) @binding(26) var<storage, read> shapeSamples: array<vec4f>; // per shape 256 x (position, area), (normal, 0)
@group(0) @binding(34) var<storage, read> shapeTraction: array<vec4f>; // per baked shape 2048 x (position, area), (normal, 0)
@group(0) @binding(27) var<storage, read_write> faceWeight: array<vec4f>; // open fraction of each face (x, y, z)
@group(0) @binding(28) var<storage, read_write> faceSolid: array<vec4f>;  // solid velocity normal to each face (x, y, z)
@group(0) @binding(29) var<storage, read_write> phiSum: array<atomic<i32>>; // S3: 4 per cell, sum w and sum w (x - centre), fixed point
@group(0) @binding(30) var<storage, read_write> phiOut: array<f32>;         // S3: level set being built (ping-pong with phi)
const SHAPE_SAMPLES = 256u;
const SHAPE_BOUND = 1.8; // radius units from the centre of mass: every baked shape, ballast offset included, fits in it
// Centre of mass relative to the shape's centroid (radius units, body frame): shape-frame point = body-frame point + it.
fn massOffset(i: u32) -> vec3f { return vec3f(poses[i].inverseInertia0.w, poses[i].inverseInertia1.w, poses[i].inverseInertia2.w); }
var<workgroup> divergenceTerms: array<vec2f, 64>;

var<workgroup> surfaceTerms: array<vec3f, 256>;

const WG = 64u;

fn enc(value: f32) -> i32 { return i32(round(value * P.sim.y)); }
fn dec(value: i32) -> f32 { return f32(value) / P.sim.y; }
fn cellIndex(c: vec3i) -> u32 { return u32(c.x) + P.dims.x * (u32(c.y) + P.dims.y * u32(c.z)); }
fn insideCells(c: vec3i) -> bool { return all(c >= vec3i(0)) && all(vec3u(c) < P.dims.xyz); }
fn fdims() -> vec3u { return P.dims.xyz + 1u; }
fn faceIndex(n: vec3i) -> u32 { let d = fdims(); return u32(n.x) + d.x * (u32(n.y) + d.y * u32(n.z)); }
fn insideFace(n: vec3i) -> bool { return all(n >= vec3i(0)) && all(vec3u(n) < fdims()); }
// Under downward gravity in a rectangular tank, cells above P.hi.y stay atmospheric air (p = 0) instead of a closed
// Neumann ceiling: splashes reaching the rim fall back instead of sticking under negative suction pressure. Inverted
// gravity, zero-g, point fields and the spherical bowl keep their solid ceiling. So does gravity leaning past 20 degrees
// (the dial of the Forces menu): the water then rests against the lid, and with no pressure there to hold it off, a
// quarter of it packed into the cells under the lid, up to 2 607 particles in one where eight belong.
const OPEN_CEILING_LEAN = 0.36; // tan 20 degrees
fn openCeiling() -> bool {
  let upright = P.gravity.y < -0.5 && length(P.gravity.xz) < -OPEN_CEILING_LEAN * P.gravity.y;
  return USE_OPEN_TOP || (!USE_GRAVITY_FIELDS && !FIXED_CAVITY && upright);
}
// A drop thrown over the rim of a closed tank flies on and falls back (24 December): stopped at the rim's height, spray
// spread flat under a lid nobody sees. Above P.hi.y it is out of the grid's reach: gravity alone moves it. The walls go on
// above the rim for it, so that no water is lost. A box being resized keeps its lid, which the squeezed water reaches.
const FLIGHT_CEILING = 4096.0; // cells
fn freeFlight() -> bool { return !USE_OPEN_TOP && P.wallVel.w <= 0.5 && openCeiling(); }
fn cellSolid(c: vec3i) -> bool {
  if (!insideCells(c)) { return true; }
  let x = vec3f(c) + 0.5;
  if (openCeiling()) { return any(x < P.lo.xyz) || x.x > P.hi.x || x.z > P.hi.z || c.y >= i32(P.dims.y) - 1; }
  return any(x < P.lo.xyz) || any(x > P.hi.xyz);
}
fn axisUnit(a: i32) -> vec3f { return select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), a == 1), vec3f(1.0, 0.0, 0.0), a == 0); }
fn axisCell(a: i32) -> vec3i { return vec3i(axisUnit(a)); }
// Resizable box. A wall that stops in the outer half of a cell leaves that cell solid (its centre is outside, see
// cellSolid): particles clamped against the wall would sit in it for good, out of reach of the pressure and of the
// density correction. While the box is resized they are kept to the last fluid cell. And a wall that sweeps
// particles onto one plane gives them one coordinate: from then on they get the same velocity and the same density
// shift and never part, piling up to thousands in a cell (O1, 10 December). Against a resized wall they land at a
// deterministic depth of up to 0.3 cell instead, and so against the lid, which a squeezed box's waves reach. The
// tank's own walls are unchanged, and nothing changes while the box is whole.
fn particleLo() -> vec3f {
  var lo = P.lo.xyz;
  if (P.wallVel.w > 0.5) { lo.z = max(lo.z, ceil(lo.z - 0.5)); }
  return lo;
}
fn particleHi() -> vec3f {
  var hi = P.hi.xyz;
  if (P.wallVel.w > 0.5) { hi.x = min(hi.x, floor(hi.x - 0.5) + 1.0); hi.z = min(hi.z, floor(hi.z - 0.5) + 1.0); }
  return hi;
}
fn wallDepth(a: f32, b: f32, salt: u32) -> f32 {
  var h = ((bitcast<u32>(a) * 747796405u) ^ (bitcast<u32>(b) * 2891336453u)) ^ salt;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return 0.3 * f32((h >> 22u) ^ h) / 4294967296.0;
}
fn clampInside(x: vec3f) -> vec3f {
  let hi = particleHi();
  var lo = particleLo();
  if (USE_WAVE_MAKER) { lo.x = W.z; } // where the plate ends the substep: the density shift runs after the particles have moved
  var top = hi - 0.001;
  if (USE_OPEN_TOP) { top.y = f32(P.dims.y) - 1.001; }
  if (freeFlight()) { top.y = FLIGHT_CEILING; }
  var r = clamp(x, lo + 0.001, top);
  if (P.wallVel.w > 0.5) {
    if (x.x > top.x) { r.x = top.x - wallDepth(r.y, r.z, 1u); }
    if (!USE_OPEN_TOP && x.y > top.y) { r.y = top.y - wallDepth(r.x, r.z, 4u); } // water squeezed against the lid
    if (x.z > top.z) { r.z = top.z - wallDepth(r.x, r.y, 2u); }
    if (x.z < lo.z + 0.001) { r.z = lo.z + 0.001 + wallDepth(r.x, r.y, 3u); }
  }
  return r;
}
// Read immutable P2G momentum, never another invocation's faceVel. Fixed four-neighbour MAC interpolation.
fn transferredComponent(n: vec3i, a: i32) -> f32 {
  if (!insideFace(n) || cellSolid(n) || cellSolid(n - axisCell(a))) { return 0.0; }
  let b = faceIndex(n) * 6u + u32(a) * 2u;
  let weight = dec(atomicLoad(&faceAcc[b + 1u]));
  if (weight <= 1e-6) { return 0.0; }
  return dec(atomicLoad(&faceAcc[b])) / weight;
}
fn crossComponent(n: vec3i, a: i32, b: i32) -> f32 {
  let ea = axisCell(a); let eb = axisCell(b);
  return 0.25 * (transferredComponent(n, b) + transferredComponent(n - ea, b)
    + transferredComponent(n + eb, b) + transferredComponent(n - ea + eb, b));
}

// Changing the rotating frame preserves inertial velocities: u_new = u_old - deltaOmega × r.
@compute @workgroup_size(WG)
fn reframeParticles(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  var p = loadParticle(id.x); let r = p.pos.xyz - M.center.xyz; let d = M.center.w;
  p.vel.x -= d * r.z; p.vel.z += d * r.x;
  p.c0.z -= d; p.c2.x += d;
  storeParticle(id.x, p);
}
@compute @workgroup_size(1)
fn reframeBodies() {
  for (var i = 0u; i < P.flags.z; i++) {
    let r = bodies[i].posRadius.xyz - M.center.xyz; let d = M.center.w;
    bodies[i].velocity.x -= d * r.z; bodies[i].velocity.z += d * r.x;
    poses[i].angular.y -= d;
  }
}
// Index of the active body whose sphere contains the centre of cell c, or -1.
fn bodyAt(c: vec3i) -> i32 {
  let hit = nearestBody(vec3f(c) + 0.5);
  return select(-1, i32(hit.x), hit.x >= 0.0 && hit.y < 0.0);
}
fn quatRotate(q: vec4f, v: vec3f) -> vec3f { let t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn quatInverseRotate(q: vec4f, v: vec3f) -> vec3f { return quatRotate(vec4f(-q.xyz, q.w), v); }
fn shapeOf(i: u32) -> u32 {
  let shape = u32(round(poses[i].angular.w));
  return select(0u, shape, P.shapes.w > 0.5 && shape <= u32(P.shapes.y));
}
// Signed distance in radius units at a body-frame point; the unit sphere for shape 0.
fn shapeDistance(shape: u32, q: vec3f) -> f32 {
  if (shape == 0u) { return length(q) - 1.0; }
  let e = P.shapes.z;
  let inside = clamp(q, vec3f(-e), vec3f(e));
  let uvw = (inside + e) / (2.0 * e);
  let halfTexel = 0.5 / P.shapes.x;
  let w = (f32(shape - 1u) + clamp(uvw.z, halfTexel, 1.0 - halfTexel)) / P.shapes.y;
  return textureSampleLevel(shapeField, shapeSampler, vec3f(uvw.xy, w), 0.0).r + length(q - inside);
}
// Signed distance (cells) from x (cells) to body i.
fn bodyDistance(i: u32, x: vec3f) -> f32 {
  let b = bodies[i];
  let r = b.posRadius.w;
  return shapeDistance(shapeOf(i), quatInverseRotate(poses[i].orientation, x - b.posRadius.xyz) / r + massOffset(i)) * r;
}
// World outward normal of body i at x (cells).
fn bodyNormal(i: u32, x: vec3f) -> vec3f {
  let b = bodies[i];
  let r = b.posRadius.w;
  let q = quatInverseRotate(poses[i].orientation, x - b.posRadius.xyz) / r + massOffset(i);
  let shape = shapeOf(i);
  if (shape == 0u) { return normalize(x - b.posRadius.xyz + vec3f(1e-6, 0.0, 0.0)); }
  let h = 0.04;
  let g = vec3f(shapeDistance(shape, q + vec3f(h, 0, 0)) - shapeDistance(shape, q - vec3f(h, 0, 0)),
    shapeDistance(shape, q + vec3f(0, h, 0)) - shapeDistance(shape, q - vec3f(0, h, 0)),
    shapeDistance(shape, q + vec3f(0, 0, h)) - shapeDistance(shape, q - vec3f(0, 0, h)));
  return quatRotate(poses[i].orientation, normalize(g + vec3f(1e-9)));
}
// (index, signed distance in cells) of the nearest active body within reach of x; index -1 when none.
fn nearestBody(x: vec3f) -> vec2f {
  var best = vec2f(-1.0, 1e9);
  for (var i = 0u; i < P.flags.z; i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    if (length(x - b.posRadius.xyz) > SHAPE_BOUND * b.posRadius.w + 2.0) { continue; }
    let d = bodyDistance(i, x);
    if (d < best.y) { best = vec2f(f32(i), d); }
  }
  return best;
}
// Rigid velocity (cells/s) of body i at x: v + omega x r.
fn bodyPointVelocity(i: u32, x: vec3f) -> vec3f { return bodies[i].velocity.xyz + cross(poses[i].angular.xyz, x - bodies[i].posRadius.xyz); }

struct Weights { w: array<vec3f, 3>, base: vec3i }
// Quadratic B-spline weights for nodes at base + i + 0.5 (i = 0..2).
fn weights(p: vec3f) -> Weights {
  let cell = floor(p);
  let f = p - cell - 0.5;
  return Weights(array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f)), vec3i(cell) - 1);
}
fn cellPhi(c: vec3i) -> f32 { return phi[cellIndex(c)]; }

// ---------- S3: free surface by weighted particle average (Zhu and Bridson 2005), then redistanced ----------
// phi(x) = |x - xbar| - r, xbar the kernel-weighted mean of nearby particles, k(s) = (1 - s^2)^3 on s = d / R.
// R = 1.5 cells is the largest support the 27-cell stencil around a particle covers entirely; r is ApicSim3d
// PHI_RADIUS_CELLS. On a flat surface the zero level is about four times less noisy than with the nearest particle.
const PHI_SUPPORT = 1.5;
const PHI_FAR = 5.0;      // cells: beyond the redistanced band, or no particle within the support
// Weight and weighted offset of particle p for cell c, (0, 0) beyond the support.
fn phiTerms(c: vec3i, p: vec3f) -> vec4f {
  let offset = p - (vec3f(c) + 0.5);
  let s = length(offset) / PHI_SUPPORT;
  if (s >= 1.0) { return vec4f(0.0); }
  let w = (1.0 - s * s) * (1.0 - s * s) * (1.0 - s * s);
  return vec4f(w, w * offset);
}
// The tank walls are mirrors for the average: without the images of particles within the support of a wall, the
// truncated kernel pulls xbar inward and the wall columns lose about 0.1 cell of surface. Images within the support of
// a fluid cell always fall in the particle's own 27-cell stencil, so the tiled transfer still sees all of them.
// Among fixed boxes the images are placed once for a particle (phiImages) and each of its 27 cells sums them: looking for
// the nearest box again for every cell was a third of the transfer.
var<private> phiImage: array<vec3f, 13>;
var<private> phiImageCount: u32;
fn addPhiImage(x: vec3f) { phiImage[phiImageCount] = x; phiImageCount++; }
fn phiImages(p: vec3f) {
  if (!USE_FIXED_OBSTACLES) { return; }
  phiImageCount = 0u;
  let near = nearestFixed(p);
  let beside = near.x >= 0.0 && near.y < PHI_SUPPORT;
  var fixedImage = p;
  if (beside) {
    fixedImage = p - 2.0 * near.y * fixedBoxNormal(F.items[u32(near.x)], p);
    addPhiImage(fixedImage);
  }
  // Mirror images at the tank walls as well, including the fixed image at their intersection.
  var lo = P.lo.xyz;
  if (USE_WAVE_MAKER) { lo.x = W.x; }
  for (var a = 0; a < 3; a++) { for (var side = 0; side < 2; side++) {
    if (openCeiling() && a == 1 && side == 1) { continue; }
    let wall = select(lo[a], P.hi[a], side == 1);
    if (abs(p[a] - wall) >= PHI_SUPPORT) { continue; }
    var image = p;
    image[a] = 2.0 * wall - p[a];
    addPhiImage(image);
    if (beside) {
      var other = fixedImage;
      other[a] = 2.0 * wall - other[a];
      addPhiImage(other);
    }
  } }
}
// Of particle p for cell c; among fixed boxes, phiImages(p) comes first.
fn phiTermsMirrored(c: vec3i, p: vec3f) -> vec4f {
  if (USE_FIXED_OBSTACLES) {
    var sum = phiTerms(c, p);
    for (var k = 0u; k < phiImageCount; k++) { sum += phiTerms(c, phiImage[k]); }
    return sum;
  }
  let support = vec3f(PHI_SUPPORT);
  var lo = P.lo.xyz;
  if (USE_WAVE_MAKER) { lo.x = W.x; }
  let nearLo = p - lo < support;
  var nearHi = P.hi.xyz - p < support;
  if (openCeiling()) { nearHi.y = false; }
  let mirrored = select(2.0 * P.hi.xyz - p, 2.0 * lo - p, nearLo);
  let near = nearLo | nearHi;
  if (!any(near)) { return phiTerms(c, p); }
  var sum = vec4f(0.0);
  for (var k = 0u; k < 8u; k++) {
    let pick = vec3<bool>((k & 1u) != 0u, (k & 2u) != 0u, (k & 4u) != 0u);
    if (any(pick & !near)) { continue; }
    sum += phiTerms(c, select(p, mirrored, pick));
  }
  return sum;
}
fn ghostTheta(phiFluid: f32, phiAir: f32) -> f32 { return clamp(phiFluid / (phiFluid - phiAir), 0.1, 1.0); }

// Display-only cell classification after rebuildSurface's levelSet/redistance (never touches pressure or velocities).
@compute @workgroup_size(WG)
fn classifySurface(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = cellOf(id.x);
  if (cellSolid(c)) { cellType[id.x] = 2u; return; }
  if (cellType[id.x] == 3u) { return; }
  if (USE_FIXED_OBSTACLES && textureLoad(fixedCuts, c, 0).w <= 1e-6) { cellType[id.x] = 3u; return; }
  if (USE_WAVE_MAKER && f32(c.x + 1) <= W.x) { cellType[id.x] = 3u; return; }
  cellType[id.x] = select(1u, 0u, cellPhi(c) >= 0.0);
}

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

// O3, display only: the level each column's water would reach at rest density, and the open area of the column at that
// level (metres, cell fraction; level −1 where unknown). The solver's surface sits on its level set, quantised to the
// cell and about a quarter cell above the particles: calm water drawn at it stood 1 to 4 mm off its volume, and a boulder
// raised it by 6.8 or 10.8 mm instead of 8.9 (journal/O3.md). The particles hold the right volume: what a column's
// particles fill beyond the open part of every cell under its top liquid cell (walls, fixed boxes and the length of the
// centre line inside a body closed) stands in the top cell, over its open area. The body's length comes from its
// distance field sampled every half cell from the floor: a planar estimate of each cell's fill counted half a cell in every cell along
// a body's flank, +2 to 5 mm over a boulder. Columns whose top cell a body cuts (a floating object) are left out.
@group(0) @binding(50) var massLevelOut: texture_storage_2d<rg32float, write>;
fn cellOpenFraction(c: vec3i) -> f32 {
  let inside = max(min(vec3f(c) + 1.0, P.hi.xyz) - max(vec3f(c), P.lo.xyz), vec3f(0.0));
  var open = inside.x * inside.y * inside.z;
  if (USE_FIXED_OBSTACLES) { open *= 1.0 - clamp(0.5 - nearestFixed(vec3f(c) + 0.5).y, 0.0, 1.0); }
  return open;
}
@compute @workgroup_size(8, 8)
fn massLevel(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x || id.y >= P.dims.z) { return; }
  var top = -1;
  for (var y = i32(P.dims.y) - 2; y >= 0; y--) {
    let c = vec3i(i32(id.x), y, i32(id.y));
    if (cellType[cellIndex(c)] == 1u && cellType[cellIndex(c + vec3i(0, 1, 0))] == 0u) { top = y; break; }
  }
  var out = vec2f(-1.0, 0.0);
  let surface = vec3i(i32(id.x), top, i32(id.y));
  let area = select(0.0, cellOpenFraction(surface), top >= 0);
  if (area >= 0.25 && !bandEnabled() && bodyFillAt(vec3f(surface) + 0.5) <= 0.0) {
    var water = 0.0;
    var room = 0.0; // open volume under the top cell (cells)
    for (var y = 0; y < i32(P.dims.y); y++) {
      let c = vec3i(i32(id.x), y, i32(id.y));
      water += f32(atomicLoad(&cellCount[cellIndex(c)])) / P.sim.z;
      if (y < top) { room += cellOpenFraction(c); }
    }
    // From the floor up: under it the walls already closed the cells.
    let line = vec2f(f32(id.x) + 0.5, f32(id.y) + 0.5);
    let floor = max(P.lo.y, 0.0);
    let steps = i32(ceil(2.0 * (f32(top) - floor)));
    let step = (f32(top) - floor) / f32(max(steps, 1));
    var below = nearestBody(vec3f(line.x, floor, line.y)).y;
    for (var j = 1; j <= steps; j++) {
      let above = nearestBody(vec3f(line.x, floor + step * f32(j), line.y)).y;
      if (below < 0.0 && above < 0.0) { room -= step; }
      else if (below < 0.0 || above < 0.0) { room -= step * -min(below, above) / (abs(below) + abs(above)); }
      below = above;
    }
    out = vec2f(P.lo.w + (f32(top) + (water - room) / area) * P.hi.w, area);
  }
  textureStore(massLevelOut, vec2i(id.xy), vec4f(out, 0.0, 0.0));
}

// Commands: smooth velocity kicks around a centre (stir, splash), applied once per quantum before transfer.
@compute @workgroup_size(WG)
fn applyImpulses(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  var v = particles[id.x].vel.xyz;
  let x = particles[id.x].pos.xyz;
  for (var i = 0u; i < P.flags.y; i++) {
    let item = impulses.items[i];
    let r = max(item.centerRadius.w, 1e-3);
    let d = length(x - item.centerRadius.xyz) / r;
    if (d < 1.0) { let s = 1.0 - d * d; v += item.delta.xyz * s * s; }
  }
  particles[id.x].vel = v;
}

// K3 (brush.ts): the held gestures, once per quantum. The water is brought towards a wanted speed along one direction, and
// only sped up along it: holding never adds up. Profiles vanish at the edge; the pull vanishes at its centre too (its
// peak, at 1/sqrt(5) of the radius, is brought to 1).
struct Brush { centerRadius: vec4f, axisSpeed: vec4f, form: vec4f } // cells, cells/s; shape, gain, radius / reach, whirl core / radius
@group(0) @binding(51) var<uniform> brush: Brush;
@compute @workgroup_size(WG)
fn applyBrush(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  let v = particles[id.x].vel.xyz;
  let up = brush.axisSpeed.xyz;
  let r = (particles[id.x].pos.xyz - brush.centerRadius.xyz) / max(brush.centerRadius.w, 1e-3);
  let along = dot(r, up);
  let side = r - along * up;
  let q = length(vec2f(length(side), along * brush.form.z));
  if (q >= 1.0) { return; }
  let fade = (1.0 - q * q) * (1.0 - q * q);
  var way = up + 0.6 * r; // spout: outwards, and mostly up
  var share = fade;
  if (brush.form.x == 1.0) {
    // A core turning as a block, then slower and slower outwards at constant circulation (peak 1 at the core's edge): a
    // profile falling to nothing inside the brush breaks into waves.
    let core = brush.form.w;
    let rho = length(side);
    way = cross(up, side);
    share = 2.0 * core * rho / (rho * rho + core * core) * (1.0 - smoothstep(0.7, 1.0, q));
  }
  if (brush.form.x == 2.0) { way = -r; share = 3.49 * length(r) * fade; }
  let size = length(way);
  if (size < 1e-4) { return; }
  way /= size;
  let lack = brush.axisSpeed.w * share - dot(v, way);
  particles[id.x].vel = v + way * max(lack, 0.0) * brush.form.y;
}

@compute @workgroup_size(WG)
fn p2g(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  let p = loadParticle(id.x);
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
  phiImages(p.pos.xyz);
  for (var i = -1; i <= 1; i++) { for (var j = -1; j <= 1; j++) { for (var k = -1; k <= 1; k++) {
    let c = cell + vec3i(i, j, k);
    if (!insideCells(c)) { continue; }
    let terms = phiTermsMirrored(c, p.pos.xyz);
    if (terms.x == 0.0) { continue; }
    for (var j = 0u; j < 4u; j++) { atomicAdd(&phiSum[cellIndex(c) * 4u + j], enc(terms[j])); }
  }}}
}

// ---------- P1: particles binned by 4x4x4-cell block, P2G accumulated per block in workgroup memory ----------
// Every term is still rounded by enc() and summed as an integer, so the tiled transfer equals the scatter `p2g` bit for
// bit whatever the order of particles inside a block (integer addition is associative, including on wrap-around).
const BLOCK = 4u;
// P11a, M4/Metal: fill the 4³ block with more simultaneous lanes; all reductions stay integer.
const P2G_WG = 256u;
const TILE = 7u;     // face nodes of a block span block origin - 1 .. origin + 5 on every axis
const PHI_TILE = 6u; // phi cells span block origin - 1 .. origin + 4
const TILE_NODES = 343u;
const PHI_CELLS = 216u;  // x 4 sums
@group(0) @binding(19) var<storage, read_write> blockCount: array<atomic<u32>>;
@group(0) @binding(20) var<storage, read_write> blockStart: array<u32>;
@group(0) @binding(21) var<storage, read_write> particleBin: array<vec2u>; // block, rank inside the block
@group(0) @binding(22) var<storage, read_write> sortedIndex: array<u32>;
var<workgroup> tileAcc: array<atomic<i32>, 2058>; // TILE_NODES x (momentum, weight) x 3 axes
var<workgroup> tilePhi: array<atomic<i32>, 864>;
var<workgroup> tileCount: array<atomic<u32>, 64>;
var<workgroup> blockParticles: u32;
var<workgroup> scanTerms: array<u32, 256>;

fn blockDims() -> vec3u { return (P.dims.xyz + BLOCK - 1u) / BLOCK; }
fn blockOf(cell: vec3i) -> u32 {
  let c = vec3u(clamp(cell, vec3i(0), vec3i(P.dims.xyz) - 1)) / BLOCK;
  let d = blockDims();
  return c.x + d.x * (c.y + d.y * c.z);
}

@compute @workgroup_size(WG)
fn binParticles(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  let b = blockOf(vec3i(floor(particles[id.x].pos.xyz)));
  particleBin[id.x] = vec2u(b, atomicAdd(&blockCount[b], 1u));
}

// One workgroup: exclusive prefix sum of the block populations (fixed order, no float).
@compute @workgroup_size(256)
fn scanBlocks(@builtin(local_invocation_index) lane: u32) {
  let d = blockDims();
  let n = d.x * d.y * d.z;
  let chunk = (n + 255u) / 256u;
  let first = min(lane * chunk, n);
  let last = min(first + chunk, n);
  var sum = 0u;
  for (var i = first; i < last; i++) { sum += atomicLoad(&blockCount[i]); }
  scanTerms[lane] = sum;
  workgroupBarrier();
  for (var offset = 1u; offset < 256u; offset *= 2u) {
    var value = 0u;
    if (lane >= offset) { value = scanTerms[lane - offset]; }
    workgroupBarrier();
    scanTerms[lane] += value;
    workgroupBarrier();
  }
  var running = 0u;
  if (lane > 0u) { running = scanTerms[lane - 1u]; }
  for (var i = first; i < last; i++) { blockStart[i] = running; running += atomicLoad(&blockCount[i]); }
}

// Marks sortedIndex slots past the binned particles: with a reserve, only active particles are binned.
const UNBINNED = 0xffffffffu;
@compute @workgroup_size(WG)
fn scatterIndices(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  if (USE_POPULATION) {
    let d = blockDims();
    let last = d.x * d.y * d.z - 1u;
    if (id.x >= blockStart[last] + atomicLoad(&blockCount[last])) { sortedIndex[id.x] = UNBINNED; }
  }
  if (inactive(id.x)) { return; }
  let bin = particleBin[id.x];
  sortedIndex[blockStart[bin.x] + bin.y] = id.x;
}

// Dispatched as (blocks x * blocks y, blocks z) workgroups.
@compute @workgroup_size(P2G_WG)
fn p2gTiled(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let d = blockDims();
  let blockCoord = vec3u(group.x % d.x, group.x / d.x, group.y);
  let b = blockCoord.x + d.x * (blockCoord.y + d.y * blockCoord.z);
  if (lane == 0u) { blockParticles = atomicLoad(&blockCount[b]); }
  let count = workgroupUniformLoad(&blockParticles);
  if (count == 0u) { return; }
  let origin = vec3i(blockCoord * BLOCK);
  for (var i = lane; i < TILE_NODES * 6u; i += P2G_WG) { atomicStore(&tileAcc[i], 0); }
  for (var i = lane; i < PHI_CELLS * 4u; i += P2G_WG) { atomicStore(&tilePhi[i], 0); }
  for (var i = lane; i < BLOCK * BLOCK * BLOCK; i += P2G_WG) { atomicStore(&tileCount[i], 0u); }
  workgroupBarrier();
  let start = blockStart[b];
  for (var k = lane; k < count; k += P2G_WG) {
    let p = loadParticle(sortedIndex[start + k]);
    for (var a = 0; a < 3; a++) {
      let shift = 0.5 * axisUnit(a);
      let W = weights(p.pos.xyz + shift);
      let row = select(select(p.c2.xyz, p.c1.xyz, a == 1), p.c0.xyz, a == 0);
      for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k2 = 0; k2 < 3; k2++) {
        let n = W.base + vec3i(i, j, k2);
        if (!insideFace(n)) { continue; }
        let t = n - origin + 1;
        if (any(t < vec3i(0)) || any(t >= vec3i(i32(TILE)))) { continue; }
        let w = W.w[i].x * W.w[j].y * W.w[k2].z;
        let offset = vec3f(n) + 0.5 - shift - p.pos.xyz;
        let slot = (u32(t.x) + TILE * (u32(t.y) + TILE * u32(t.z))) * 6u + u32(a) * 2u;
        atomicAdd(&tileAcc[slot], enc(w * (p.vel[a] + dot(row, offset))));
        atomicAdd(&tileAcc[slot + 1u], enc(w));
      }}}
    }
    let cell = vec3i(floor(p.pos.xyz));
    let local = cell - origin;
    if (insideCells(cell) && all(local >= vec3i(0)) && all(local < vec3i(i32(BLOCK)))) {
      atomicAdd(&tileCount[u32(local.x) + BLOCK * (u32(local.y) + BLOCK * u32(local.z))], 1u);
    }
    phiImages(p.pos.xyz);
    for (var i = -1; i <= 1; i++) { for (var j = -1; j <= 1; j++) { for (var k2 = -1; k2 <= 1; k2++) {
      let c = cell + vec3i(i, j, k2);
      if (!insideCells(c)) { continue; }
      let t = c - origin + 1;
      if (any(t < vec3i(0)) || any(t >= vec3i(i32(PHI_TILE)))) { continue; }
      let terms = phiTermsMirrored(c, p.pos.xyz);
      if (terms.x == 0.0) { continue; }
      let slot = (u32(t.x) + PHI_TILE * (u32(t.y) + PHI_TILE * u32(t.z))) * 4u;
      for (var j = 0u; j < 4u; j++) { atomicAdd(&tilePhi[slot + j], enc(terms[j])); }
    }}}
  }
  workgroupBarrier();
  for (var i = lane; i < TILE_NODES; i += P2G_WG) {
    let n = origin - 1 + vec3i(i32(i % TILE), i32((i / TILE) % TILE), i32(i / (TILE * TILE)));
    if (!insideFace(n)) { continue; }
    for (var j = 0u; j < 6u; j++) {
      let value = atomicLoad(&tileAcc[i * 6u + j]);
      if (value != 0) { atomicAdd(&faceAcc[faceIndex(n) * 6u + j], value); }
    }
  }
  for (var i = lane; i < PHI_CELLS; i += P2G_WG) {
    let c = origin - 1 + vec3i(i32(i % PHI_TILE), i32((i / PHI_TILE) % PHI_TILE), i32(i / (PHI_TILE * PHI_TILE)));
    if (!insideCells(c)) { continue; }
    for (var j = 0u; j < 4u; j++) {
      let value = atomicLoad(&tilePhi[i * 4u + j]);
      if (value != 0) { atomicAdd(&phiSum[cellIndex(c) * 4u + j], value); }
    }
  }
  for (var i = lane; i < BLOCK * BLOCK * BLOCK; i += P2G_WG) {
    let c = origin + vec3i(i32(i % BLOCK), i32((i / BLOCK) % BLOCK), i32(i / (BLOCK * BLOCK)));
    let value = atomicLoad(&tileCount[i]);
    if (value != 0u && insideCells(c)) { atomicAdd(&cellCount[cellIndex(c)], value); }
  }
}

// Open fraction of a MAC face against body i, from the signed distance at its four corners (Ng et al. 2009).
fn cellOf(i: u32) -> vec3i { return vec3i(i32(i % P.dims.x), i32((i / P.dims.x) % P.dims.y), i32(i / (P.dims.x * P.dims.y))); }
// A cell the rock almost fills is too small for a particle: read as air there, at no pressure under 8 cm of water, it drew
// the water in for ever, and the hollow of « La crique » behind the front pane lost a third of its water in 8 s (31 December).
// It follows the most open cell beside or above it: water if that one is. Never the one below, or the surface would climb.
const ROCK_SLIVER = 0.35; // open share of a cell, under which it is one
fn underRock(c: vec3i) -> bool {
  let own = textureLoad(fixedCuts, c, 0).w;
  if (own >= ROCK_SLIVER) { return false; }
  var widest = own;
  var held = 0.0;
  for (var side = 0; side < 5; side++) {
    let n = c + array<vec3i, 5>(vec3i(0, 1, 0), vec3i(1, 0, 0), vec3i(-1, 0, 0), vec3i(0, 0, 1), vec3i(0, 0, -1))[side];
    if (!insideCells(n)) { continue; }
    let open = textureLoad(fixedCuts, n, 0).w;
    if (open <= widest) { continue; }
    widest = open;
    held = f32(atomicLoad(&cellCount[cellIndex(n)]));
  }
  return held >= max(2.0, 0.5 * widest * P.sim.z);
}
@compute @workgroup_size(WG)
fn levelSet(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let centre = vec3f(cellOf(id.x)) + 0.5;
  var body = vec2f(-1.0, 1e9);
  if (P.flags.z > 0u) { body = nearestBody(centre); }
  let insideBody = body.x >= 0.0 && body.y < 0.0;
  // A fixed box is solid here too: read as air, it put a false free surface along every pane down to the floor (phi = -1
  // in the cells against the glass at any depth), and the density correction never took those cells for deep water. The
  // round bowl keeps its own rule, tuned with its wall read as air: marked solid, its resting water never settles.
  let insideFixed = USE_FIXED_OBSTACLES && !FIXED_CAVITY && textureLoad(fixedCuts, cellOf(id.x), 0).w <= 1e-6;
  cellType[id.x] = select(0u, 3u, insideBody || insideFixed);
  let w = dec(atomicLoad(&phiSum[id.x * 4u]));
  var value = PHI_FAR;
  if (w > 1e-4) {
    let mean = vec3f(dec(atomicLoad(&phiSum[id.x * 4u + 1u])), dec(atomicLoad(&phiSum[id.x * 4u + 2u])), dec(atomicLoad(&phiSum[id.x * 4u + 3u]))) / w;
    value = min(length(mean) - P.sim.w, PHI_FAR);
  }
  // A cell holding at least half the rest density of its open part is liquid whatever its mean: particles packed far
  // from the centre (or beside a body, where no particles sit inside the solid) would otherwise make a false air cell.
  let openFrac = select(1.0, clamp(0.5 + body.y, 0.0, 1.0), body.x >= 0.0 && body.y >= 0.0 && body.y < 0.5);
  let liquidThreshold = max(2.0, 0.5 * openFrac * P.sim.z);
  if (!insideBody && f32(atomicLoad(&cellCount[id.x])) >= liquidThreshold) { value = min(value, -0.05); }
  if (HAS_ROCK && !insideFixed && value >= 0.0 && underRock(cellOf(id.x))) { value = -0.05; }
  if (bandEnabled()) {
    value = min(value, bandAdvectedPhi[id.x] + 1.0);
    // Extend the liquid through the solid tank. Walls are pressure boundaries, never a free surface band.
    if (any(centre < P.lo.xyz) || any(centre > P.hi.xyz)) { value = bandAdvectedPhi[id.x]; }
  }
  phiOut[id.x] = value;
}
// A cell is on the interface when a face neighbour has the other sign; signs never change while redistancing.
// Its distance comes from the linear zero crossings, 1 / sqrt(sum 1 / theta_a^2) (first-order initialisation), which
// keeps every crossing where Zhu-Bridson put it; elsewhere the eikonal |grad phi| = 1 is relaxed outward (Godunov).
fn crossingDistance(c: vec3i, value: f32) -> f32 {
  var inverse = 0.0;
  for (var a = 0; a < 3; a++) {
    var theta = 2.0;
    for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (!insideCells(nb) || cellType[cellIndex(nb)] == 3u) { continue; }
      let other = phi[cellIndex(nb)];
      if ((other < 0.0) != (value < 0.0)) { theta = min(theta, value / (value - other)); }
    }
    if (theta <= 1.0) { let t = max(theta, 1e-3); inverse += 1.0 / (t * t); }
  }
  return select(-1.0, 1.0 / sqrt(inverse), inverse > 0.0);
}
@compute @workgroup_size(WG)
fn redistanceInit(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let value = phi[id.x];
  if (cellType[id.x] == 3u) { phiOut[id.x] = value; return; }
  let sign = select(1.0, -1.0, value < 0.0);
  let d = crossingDistance(cellOf(id.x), value);
  phiOut[id.x] = sign * select(PHI_FAR, d, d >= 0.0);
}
@compute @workgroup_size(WG)
fn redistance(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let value = phi[id.x];
  if (cellType[id.x] == 3u) { phiOut[id.x] = value; return; }
  let c = cellOf(id.x);
  var near = vec3f(PHI_FAR);
  for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
    let nb = c + s * axisCell(a);
    if (!insideCells(nb) || cellType[cellIndex(nb)] == 3u) { continue; }
    let other = phi[cellIndex(nb)];
    if ((other < 0.0) != (value < 0.0)) { phiOut[id.x] = value; return; } // interface: fixed
    near[a] = min(near[a], abs(other));
  } }
  // Sorted upwind neighbours, then the 1-, 2- or 3-axis Godunov solution of the unit-spacing eikonal equation.
  let a0 = min(near.x, min(near.y, near.z));
  let a2 = max(near.x, max(near.y, near.z));
  let a1 = near.x + near.y + near.z - a0 - a2;
  var d = a0 + 1.0;
  if (d > a1) {
    d = 0.5 * (a0 + a1 + sqrt(max(2.0 - (a0 - a1) * (a0 - a1), 0.0)));
    if (d > a2) { let t = a0 + a1 + a2; d = (t + sqrt(max(t * t - 3.0 * (a0 * a0 + a1 * a1 + a2 * a2 - 1.0), 0.0))) / 3.0; }
  }
  phiOut[id.x] = select(1.0, -1.0, value < 0.0) * min(min(abs(value), d), PHI_FAR);
}

fn faceFraction(face: vec3f, a: i32, body: u32) -> f32 {
  let u = 0.5 * axisUnit((a + 1) % 3);
  let w = 0.5 * axisUnit((a + 2) % 3);
  let phi = vec4f(bodyDistance(body, face - u - w), bodyDistance(body, face + u - w), bodyDistance(body, face + u + w), bodyDistance(body, face - u + w));
  if (all(phi >= vec4f(0.0))) { return 1.0; }
  if (all(phi <= vec4f(0.0))) { return 0.0; }
  return dot(max(phi, vec4f(0.0)), vec4f(1.0)) / dot(abs(phi), vec4f(1.0));
}

// Face velocities from P2G, cut by the bodies (S2): each face keeps its open fraction and the solid velocity at its
// centre; a face entirely inside a body takes that velocity. Also marks the cells entirely inside a body (type 3).
@compute @workgroup_size(WG)
fn faces(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  if (insideCells(n)) {
    // Marker read by `cells`: a cell whose centre lies inside a body is solid (3).
    cellType[cellIndex(n)] = select(0u, 3u, nearestBody(vec3f(n) + 0.5).y < 0.0);
    if(USE_FIXED_OBSTACLES && textureLoad(fixedCuts,n,0).w<=1e-6) { cellType[cellIndex(n)]=3u; }
    // Exact planar cuts retain the pressure unknown of every partially wet cell.
    if (USE_WAVE_MAKER && f32(n.x + 1) <= W.x) { cellType[cellIndex(n)] = 3u; }
  }
  var v = vec3f(0.0);
  var bits = 0u;
  var weight = vec3f(1.0);
  var solid = vec3f(0.0);
  for (var a = 0; a < 3; a++) {
    let curSolid = cellSolid(n);
    let prevSolid = cellSolid(n - axisCell(a));
    if (curSolid || prevSolid) {
      bits |= 1u << u32(a); weight[a] = 0.0;
      // The stationary left tank wall is hidden behind the prescribed piston. Other walls retain zero speed.
      if (USE_WAVE_MAKER && a == 0 && f32(n.x) <= W.x && !curSolid) { solid[a] = W.y; v[a] = W.y; }
      if (P.wallVel.w > 0.5) {
        if (a == 0 && curSolid && !prevSolid) { solid[0] = P.wallVel.x; v[0] = P.wallVel.x; }
        if (a == 2 && !curSolid && prevSolid) { solid[2] = P.wallVel.y; v[2] = P.wallVel.y; }
        if (a == 2 && curSolid && !prevSolid) { solid[2] = P.wallVel.z; v[2] = P.wallVel.z; }
      }
      continue;
    }
    let centre = vec3f(n) + 0.5 - 0.5 * axisUnit(a);
    let near = nearestBody(centre);
    if (near.x >= 0.0 && near.y < 1.0) {
      let body = u32(near.x);
      // Hybrid cut cells: a face next to a solid cell is closed (no pressure unknown behind it); between two liquid
      // cells the shape's cut sets the open fraction; slivers under 0.1 are closed, as their pressure is ill-conditioned.
      let solidSide = bodyDistance(body, vec3f(n) + 0.5) < 0.0 || bodyDistance(body, vec3f(n - axisCell(a)) + 0.5) < 0.0;
      let fraction = select(faceFraction(centre, a, body), 0.0, solidSide);
      weight[a] = select(fraction, 0.0, fraction < 0.1);
      solid[a] = bodyPointVelocity(body, centre)[a];
    }
    if (USE_WAVE_MAKER) {
      var fraction = clamp(f32(n.x + 1) - W.x, 0.0, 1.0);
      if (a == 0) { fraction = select(0.0, 1.0, f32(n.x) > W.x); }
      if (fraction < weight[a]) { weight[a] = fraction; solid[a] = select(0.0, W.y, a == 0); }
    }
    if(USE_FIXED_OBSTACLES) {
      let fraction=textureLoad(fixedCuts,n,0)[a];
      if(fraction<weight[a]) { weight[a]=fraction; solid[a]=0.0; }
    }
    if (weight[a] <= 0.0) { v[a] = solid[a]; bits |= 1u << u32(a); continue; }
    if (bandEnabled() && (u32(faceVelOld[id.x].w) & (1u << (u32(a) + 3u))) != 0u) {
      v[a] = faceVelOld[id.x][a]; bits |= 1u << u32(a); continue;
    }
    let b = id.x * 6u + u32(a) * 2u;
    let w = dec(atomicLoad(&faceAcc[b + 1u]));
    if (w > 1e-6) {
      v[a] = dec(atomicLoad(&faceAcc[b])) / w;
      bits |= 1u << u32(a);
    }
  }
  faceVelOld[id.x] = vec4f(v, f32(bits));
  let transferred = v;
  for (var a = 0; a < 3; a++) {
    if ((bits & (1u << u32(a))) != 0u && weight[a] > 0.0) {
      if (USE_SALINITY) {
        var g = P.gravity[a];
        if (USE_GRAVITY_FIELDS) { g = gravityAt(vec3f(n) + 0.5 - 0.5 * axisUnit(a), 1u)[a]; }
        v[a] += g * faceDensityRatio(n, a) * P.sim.x;
      }
      else if (!USE_GRAVITY_FIELDS) { v[a] += P.gravity[a] * P.sim.x; }
      else { v[a] += gravityAt(vec3f(n) + 0.5 - 0.5 * axisUnit(a), 1u)[a] * P.sim.x; }
      if (USE_TANK_MOTION) {
        let point = vec3f(n) + 0.5 - 0.5 * axisUnit(a);
        v[a] += tankAcceleration(point)[a] * P.sim.x;
        if (a == 0) { v[a] += (M.step.x - 1.0) * transferred[a] - M.step.y * crossComponent(n, a, 2); }
        if (a == 2) { v[a] += (M.step.x - 1.0) * transferred[a] + M.step.y * crossComponent(n, a, 0); }
        v[a] *= wallDecay(point, a);
      }
    }
  }
  faceVel[id.x] = vec4f(v, f32(bits));
  faceWeight[id.x] = vec4f(weight, 0.0);
  faceSolid[id.x] = vec4f(solid, 0.0);
}

// Divergence of the cut faces: fluid velocity over the open fraction, solid velocity over the rest (Batty et al. 2007).
fn cutDivergence(c: vec3i) -> f32 {
  var divergence = 0.0;
  for (var a = 0; a < 3; a++) {
    let hi = faceIndex(c + axisCell(a));
    let lo = faceIndex(c);
    divergence += mix(faceSolid[hi][a], faceVel[hi][a], faceWeight[hi][a]) - mix(faceSolid[lo][a], faceVel[lo][a], faceWeight[lo][a]);
  }
  return divergence;
}
@compute @workgroup_size(WG)
fn cells(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
  if (cellSolid(c)) { cellType[id.x] = 2u; pressure[id.x] = 0.0; return; }
  if (cellType[id.x] == 3u) { pressure[id.x] = 0.0; return; } // centre inside a body, marked by `faces`
  if (cellPhi(c) >= 0.0) { cellType[id.x] = 0u; pressure[id.x] = 0.0; return; }
  cellType[id.x] = 1u;
  rhs[id.x] = cutDivergence(c) / P.sim.x;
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
      let theta = faceWeight[select(faceIndex(c), faceIndex(c + axisCell(a)), s > 0)][a]; // open fraction of the shared face
      if (theta <= 0.0) { continue; }
      if (cellType[cellIndex(nb)] == 1u) { sum += theta * pressure[cellIndex(nb)]; diagonal += theta; }
      else { diagonal += theta / ghostTheta(phiC, cellPhi(nb)); } // ghost pressure p_c (1 - 1/theta)
    }
  }
  if (diagonal < 1e-6) { return; }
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
    if (faceWeight[id.x][a] <= 0.0) { continue; } // closed face keeps the solid velocity
    let tHi = cellType[cellIndex(n)];
    let tLo = cellType[cellIndex(lo)];
    if (tHi == 3u || tLo == 3u) { continue; } // rigid body face keeps the body velocity
    if (tHi != 1u && tLo != 1u) { continue; }
    var pHi = pressure[cellIndex(n)];
    var pLo = pressure[cellIndex(lo)];
    if (tHi != 1u) { pHi = pLo * (1.0 - 1.0 / ghostTheta(cellPhi(lo), cellPhi(n))); }
    if (tLo != 1u) { pLo = pHi * (1.0 - 1.0 / ghostTheta(cellPhi(n), cellPhi(lo))); }
    if (USE_MATERIAL_DENSITY) { f[a] -= P.sim.x * inverseFaceDensity(n, a) * (pHi - pLo); }
    else { f[a] -= P.sim.x * (pHi - pLo); }
    bits |= 1u << u32(a);
  }
  faceVel[id.x] = vec4f(f.xyz, f32(bits));
}

// ---------- S4: implicit density projection (Kugelstadt, Longva, Thuerey and Bender 2019), positions only ----------
// A second solve with the pressure operator (ghost-fluid free surface, cut faces) on rhs = -(rho/rho0 - 1) moves the
// particles by -grad q (cells); their velocities are untouched, so it removes packing without adding momentum.
// Density comes from the P2G weights of the six faces of a cell (quadratic B-spline, 8 per face at the seeded rest
// density). In the bulk the correction is two-sided, so voids close as packs open and the volume is kept; near air, a
// wall or a body, where the estimate reads low, only an excess is corrected.
@group(0) @binding(31) var<storage, read_write> faceShift: array<vec4f>; // displacement of each face (x, y, z), cells
const DENSITY_MAX_ERROR = 0.5;  // density error corrected in one application (once per quantum), at most
const DENSITY_TOLERANCE = 0.05; // dead band around the rest density
// Under-relaxation rate (1/s, scaled by dtSubstep) when rigid bodies are present: 0.20 at 1/120 s (prevents S4 <-> FLIP
// creep and bursts in fine tanks like Eureka), 0.40 at 1/60 s (keeps High/Ultra volume recovery at the same rate).
const DENSITY_GAIN_RATE = 48.0;
const DENSITY_SHIFT_RATE = 18.0; // max shift per application (cells): 0.075 at 1/120 s, 0.15 at 1/60 s

fn faceWeightSum(n: vec3i, a: i32) -> f32 {
  if (!insideFace(n)) { return 0.0; }
  return dec(atomicLoad(&faceAcc[faceIndex(n) * 6u + u32(a) * 2u + 1u]));
}
// Fraction of cell volume a body fills, from the signed distance at its centre (cells, planar estimate).
fn bodyFillAt(x: vec3f) -> f32 {
  let hit = nearestBody(x);
  return select(0.0, clamp(0.5 - hit.y, 0.0, 1.0), hit.x >= 0.0);
}
// Fraction of cell n under the free surface, from phi at its centre (cells, planar estimate). Zhu-Bridson puts the
// zero level about a quarter cell above the particles, so the fraction errs high and the density low: the surface
// is never squeezed by it. Walls and bodies count as water here (their own estimates close them).
fn liquidFillAt(n: vec3i) -> f32 {
  if (!insideCells(n)) { return 1.0; }
  let index = cellIndex(n);
  if (cellType[index] >= 2u) { return 1.0; }
  return clamp(0.5 - phi[index], 0.0, 1.0);
}
// The six face kernels of cell c (quadratic B-spline integrated over each cell: 1/48, 23/48, 23/48, 1/48 along the
// face normal, 1/6, 2/3, 1/6 across), weighted by the part of each cell outside the bodies (bodies) and under the
// free surface (surface): 6 in the bulk away from any body.
fn openKernelWeight(c: vec3i, bodies: bool, surface: bool) -> f32 {
  var fill: array<f32, 125>;
  for (var k = 0; k < 5; k++) { for (var j = 0; j < 5; j++) { for (var i = 0; i < 5; i++) {
    let n = c + vec3i(i - 2, j - 2, k - 2);
    var closed = 0.0;
    if (bodies) { closed = bodyFillAt(vec3f(n) + 0.5); }
    if (surface) { closed = 1.0 - (1.0 - closed) * liquidFillAt(n); }
    fill[i + 5 * (j + 5 * k)] = closed;
  }}}
  let along = array<f32, 4>(1.0 / 48.0, 23.0 / 48.0, 23.0 / 48.0, 1.0 / 48.0);
  let across = array<f32, 3>(1.0 / 6.0, 2.0 / 3.0, 1.0 / 6.0);
  var open = 0.0;
  for (var a = 0; a < 3; a++) { for (var side = 0; side < 2; side++) {
    for (var t = 0; t < 4; t++) { for (var u = 0; u < 3; u++) { for (var v = 0; v < 3; v++) {
      var o = vec3i(0);
      o[a] = t - 2 + side;
      o[(a + 1) % 3] = u - 1;
      o[(a + 2) % 3] = v - 1;
      let index = (o.x + 2) + 5 * ((o.y + 2) + 5 * (o.z + 2));
      open += along[t] * across[u] * across[v] * (1.0 - fill[index]);
    }}}
  }}
  return open;
}
// Volume of cell n that water can fill: outside the fixed boxes, inside the tank, outside the bodies (cells³).
fn openCellVolume(n: vec3i) -> f32 {
  if (!insideCells(n)) { return 0.0; }
  let inside = max(min(vec3f(n) + 1.0, P.hi.xyz) - max(vec3f(n), P.lo.xyz), vec3f(0.0));
  return textureLoad(fixedCuts, n, 0).w * inside.x * inside.y * inside.z * (1.0 - bodyFillAt(vec3f(n) + 0.5));
}
// Density beside a fixed box, over rest, less 1: the particles of the 27 cells around c, weighted 1-2-1 along each axis,
// against what the same weights hold at rest in the open part of those cells. No ghost and no face kernel: exact at
// the corners and on the slivers, and quiet enough (one particle of cell c is 1.6 %) to be read in both signs.
fn densityBesideFixed(c: vec3i) -> f32 {
  var held = 0.0;
  var rest = 0.0;
  for (var k = -1; k <= 1; k++) { for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let n = c + vec3i(i, j, k);
    let open = openCellVolume(n);
    if (open <= 0.0) { continue; }
    let w = f32((2 - abs(i)) * (2 - abs(j)) * (2 - abs(k)));
    held += w * f32(atomicLoad(&cellCount[cellIndex(n)]));
    rest += w * P.sim.z * open;
  }}}
  return held / max(rest, P.sim.z) - 1.0;
}
// Share of the density error one application corrects (see DENSITY_GAIN_RATE); whole while no body is in the water.
fn densityGain() -> f32 { return select(1.0, clamp(DENSITY_GAIN_RATE * P.sim.x, 0.15, 0.5), P.flags.z > 0u); }
// Among fixed boxes (25 December) a real pack keeps the whole correction whatever is in the water. With the reduced one,
// one object anywhere let the pump of the sluice gate pile water up on the floor of the high basin: 596 particles in one
// cell in 11 s, and a level that rose when the gate was opened.
fn packedGain(error: f32) -> f32 {
  let gain = densityGain();
  if (!USE_FIXED_OBSTACLES) { return gain; }
  return mix(gain, 1.0, smoothstep(PACK_BAND.x, PACK_BAND.y, error));
}
const LIVE_SURFACE_GAIN = 0.05; // S3: the same at the free surface between glass panes, until the water calms
// S3: until the water calms, a count between glass panes is left alone up to this much more: a particle or two crossing
// a cell face is no packing, and correcting it every quantum fed the slosh, which then grew for as long as one looked.
fn liveMargin(error: f32, margin: f32) -> f32 {
  if (LIVELY_SPEED <= 0.0 || P.calm.z > 0.0) { return error; }
  return sign(error) * max(abs(error) - margin, 0.0);
}
override SURFACE_DENSITY_SHARE: f32 = 1.0; // of the excess corrected within two cells of the surface
const PACK_BAND = vec2f(0.25, 0.75); // excess over the rest density from which the share grows, then is whole
struct CellDensity { error: f32, bulk: bool, valid: bool }
// Density error of fluid cell `index` (rho/rho0 - 1 from the six face kernels) and whether it is bulk; not valid where
// the correction leaves the cell alone (air, solid, narrow-band core, beside a fixed box when it is not corrected).
fn cellDensity(index: u32) -> CellDensity {
  if (cellType[index] != 1u) { return CellDensity(0.0, false, false); }
  if (bandEnabled() && phi[index] < -1.5) {
    let point = vec3f(cellOf(index)) + 0.5; var core = true;
    for (var i = 0u; i < P.flags.z; i++) {
      let body = bodies[i]; if (body.velocity.w < 0.5) { continue; }
      let bound = select(1.0, 1.8, body.props.w >= 1.0);
      if (length(point - body.posRadius.xyz) - bound * body.posRadius.w <= 4.0) { core = false; }
    }
    if (core) { return CellDensity(0.0, false, false); }
  }
  let c = cellOf(index);
  var sum = 0.0;
  var open = 6.0; // rest weight of the six face kernels outside any body, in units of the rest density
  for (var a = 0; a < 3; a++) { sum += faceWeightSum(c, a) + faceWeightSum(c + axisCell(a), a); }
  // Bulk: the B-spline supports of the six faces (1.5 cells) see only full cells, at least two cells from the free
  // surface (the redistanced phi of S3), from the walls and from a body.
  let centre = vec3f(c) + 0.5;
  var bulk = cellPhi(c) < -2.0 && all(centre - P.lo.xyz > vec3f(2.0)) && all(P.hi.xyz - centre > vec3f(2.0));
  var whole = true; // no piston, glass, fixed box or body cuts the cell: its particle count is its density
  if (USE_WAVE_MAKER && centre.x - W.x <= 2.0) { bulk = false; whole = false; }
  if (FIXED_CAVITY) {
    whole = false;
    // Bocal rond: the glass is the only wall and the water is always against it. Left uncorrected there, it piled up
    // in the cells along the glass (43 939 particles in one cell after four leans); with the excess alone removed,
    // it swelled. The ghost transfer mirrors the weights across the glass, so the sum is whole there: both signs.
    bulk = cellPhi(c) < -2.0;
  } else {
    if (USE_FIXED_OBSTACLES && nearestFixed(centre).y<=2.0) {
      if (!CORRECT_DENSITY_AT_FIXED) { return CellDensity(0.0, false, false); }
      // Use exact particle count over exact open cell volume (`fixedCuts.w`) instead of `fixedGhostP2g` face weights:
      // at sharp rotated corners (Île) ghost reflections from adjacent faces overlap and create false excess at rest,
      // while cut-cell slivers under-read in face sums. Excess only (bulk = false), with a 1-particle jitter margin.
      let boxInside = max(min(vec3f(c) + 1.0, P.hi.xyz) - max(vec3f(c), P.lo.xyz), vec3f(0.0));
      let openVol = textureLoad(fixedCuts, c, 0).w * boxInside.x * boxInside.y * boxInside.z;
      if (openVol < 0.05) { return CellDensity(0.0, false, false); }
      // Under two cells of water, both signs. With the excess alone, each stir pushed water away from the panes and
      // nothing brought it back: after a pebble's drop in the table aquarium the two cells along the glass held 0.75 of
      // their water, the level stood 6 mm above its volume and kept seeping over the rim.
      if (cellPhi(c) < -2.0) { return CellDensity(liveMargin(densityBesideFixed(c), 0.05), true, true); }
      let count = f32(atomicLoad(&cellCount[index]));
      let restFixed = max(P.sim.z * openVol, 2.0);
      return CellDensity(max((count - 2.0) / restFixed - 1.0, 0.0), false, true);
    }
    // O3: beside a body the six kernels reach into it, where no particle can be, so the sum reads low there. The sum
    // is compared with the rest weight of the kernels' open part, both ways while enough of it is open.
    let body = nearestBody(centre);
    if (body.x >= 0.0 && body.y < 2.5) {
      whole = false;
      open = openKernelWeight(c, true, false);
      if (open < 3.0) { bulk = false; }
    }
  }
  let kernel = sum / (max(open, 0.5) * P.sim.z) - 1.0;
  // O3: calming water (calm.ts) freezes into layers one cell thick that the kernels cannot see. In a far column after a
  // boulder, 1.26, 0.24 and 1.53 x rest from the third cell under the surface up all read within the dead band (along
  // the normal a face kernel weighs its two cells 23/48 each, so a one-cell alternation cancels), and the top cell
  // stayed packed under the face above it: the level rose 3 mm where the boulder's volume asks 9. Live, FLIP's noise
  // stirs such layers away. Calming, a cell that no piston, glass, fixed box or body cuts reads its particle count (the
  // seeded rest count is the face rest weight, P.sim.z, times the part of the cell inside the tank: the walls need not
  // fall on cell faces, High has 54.7 cells across 0.6 m, and the cut cells drew the water against the walls).
  let inside = max(min(vec3f(c) + 1.0, P.hi.xyz) - max(vec3f(c), P.lo.xyz), vec3f(0.0));
  let rest = P.sim.z * inside.x * inside.y * inside.z;
  // S2 (23 December): between glass panes slow water keeps too little FLIP noise to stir the layers away (S1), so it is
  // counted live too: until it calmed, its surface was drawn as a field of 3 mm bumps, 3 mm under its volume.
  if (whole && (P.calm.z > 0.0 || LIVELY_SPEED > 0.0) && rest >= 0.5 * P.sim.z) {
    let particles = f32(atomicLoad(&cellCount[index]));
    // At least a cell under the surface, both ways.
    if (cellPhi(c) < -1.0) { return CellDensity(liveMargin(particles / rest - 1.0, 0.3), true, true); }
    // At the surface, excess only. Read by count alone there, the noise of one particle pumped water up into a sparse
    // layer (+30 mm); read against all six kernels, a top cell packed to 1.4 x rest under an empty one read about 1,
    // as half of them reach into the air. So the kernels are weighed by the part of each cell under the surface, and
    // more particles than the cell holds at rest, beyond one of noise, is an excess whatever phi says (it puts the
    // surface up to 0.4 cell above the particles, which still hid that pack).
    let wet = openKernelWeight(c, false, true);
    let packed = (particles - 1.0) / rest - 1.0;
    let excess = max(sum / (max(wet, 0.5) * P.sim.z) - 1.0, packed);
    // S3: live, a small part of it. The whole excess, read a quantum late, pushed the surface up where it was already
    // rising: between the panes the slosh grew by itself to 25 mm/s (High and Ultra, any body in the water).
    let share = select(min(LIVE_SURFACE_GAIN / densityGain(), 1.0), 1.0, P.calm.z > 0.0);
    return CellDensity(share * excess, false, true);
  }
  // Near the surface the whole excess, read a quantum late, fed the waves: about twenty seconds after a stir, still water
  // could start boiling again and stand 11 mm too high. A real pack keeps the whole correction: with a share of it, water
  // tipped by 45 degrees and stood up again held 1 268 particles in one cell.
  if (whole && !bulk && cellPhi(c) >= -2.0) {
    let share = mix(SURFACE_DENSITY_SHARE, 1.0, smoothstep(PACK_BAND.x, PACK_BAND.y, kernel));
    return CellDensity(share * kernel, false, true);
  }
  return CellDensity(kernel, bulk, true);
}

// O3: the dead band hides a drift common to the whole bulk. Water left at rest from the seeded lattice, then stirred
// (a boulder dropped in it), packed by 1.5 % everywhere, inside the band: nothing undid it and the level rose 3 mm where
// the boulder's volume asks 9. densityMean sums the bulk error of this quantum (a workgroup reduction, then fixed-point
// atomics, so the order of the additions never changes the result); densityRhs corrects that mean on top of the dead
// band, which then only filters the cell-to-cell noise around it. Nothing is carried from one quantum to the next.
// Calming water only (densityMean is dispatched then, and densityRhs reads no drift while P.calm.z is 0): live water
// and the benches keep their bits.
@group(0) @binding(49) var<storage, read_write> densityMeanAcc: array<atomic<i32>, 2>; // sum of error x 256, bulk cells
const DENSITY_DRIFT_TOLERANCE = 0.003; // mean bulk error left alone
const DENSITY_MEAN_SCALE = 256.0;
var<workgroup> meanError: array<f32, WG>;
var<workgroup> meanCells: array<u32, WG>;
@compute @workgroup_size(WG)
fn densityMean(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32) {
  var error = 0.0;
  var cells = 0u;
  if (id.x < P.dims.x * P.dims.y * P.dims.z) {
    let cell = cellDensity(id.x);
    if (cell.valid && cell.bulk) { error = clamp(cell.error, -0.2, 0.2); cells = 1u; }
  }
  meanError[lane] = error;
  meanCells[lane] = cells;
  workgroupBarrier();
  if (lane == 0u) {
    var sum = 0.0;
    var count = 0u;
    for (var i = 0u; i < WG; i++) { sum += meanError[i]; count += meanCells[i]; }
    if (count > 0u) {
      atomicAdd(&densityMeanAcc[0], i32(round(sum * DENSITY_MEAN_SCALE)));
      atomicAdd(&densityMeanAcc[1], i32(count));
    }
  }
}
fn bulkDrift() -> f32 {
  let cells = atomicLoad(&densityMeanAcc[1]);
  if (cells < 64) { return 0.0; }
  let mean = f32(atomicLoad(&densityMeanAcc[0])) / DENSITY_MEAN_SCALE / f32(cells);
  return select(0.0, mean, abs(mean) > DENSITY_DRIFT_TOLERANCE);
}
@compute @workgroup_size(WG)
fn densityRhs(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let cell = cellDensity(id.x);
  if (!cell.valid) { rhs[id.x] = 0.0; return; }
  let gain = packedGain(cell.error);
  let drift = select(0.0, bulkDrift(), cell.bulk && P.calm.z > 0.0);
  let error = cell.error - drift;
  let excess = max(abs(error) - DENSITY_TOLERANCE, 0.0) * sign(error) + drift;
  rhs[id.x] = -gain * clamp(excess, select(0.0, -DENSITY_MAX_ERROR, cell.bulk), DENSITY_MAX_ERROR);
}
// N2 (guide-neon-v27.md): density error carried by the pressure solve (same sign convention as lobovsky-experiments).
// densityTarget holds -e (negative in over-compressed cells, positive in allowed bulk voids); adding
// rate * densityTarget / dt to rhs makes compressed cells expand through the projected velocity field.
@group(0) @binding(37) var<storage, read> densityTarget: array<f32>;
override PRESSURE_DENSITY_RATE: f32 = 0.0;
override DENSITY_RESIDUAL_THRESHOLD: f32 = 0.0;
@compute @workgroup_size(WG)
fn addDensityDivergence(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z || cellType[id.x] != 1u) { return; }
  rhs[id.x] += PRESSURE_DENSITY_RATE * densityTarget[id.x] / P.sim.x;
}
// N2c: residual S4 displacement RHS on the last substep after continuous pressure treatment at PRESSURE_DENSITY_RATE.
@compute @workgroup_size(WG)
fn densityResidualRhs(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.x * P.dims.y * P.dims.z) { return; }
  let cell = cellDensity(id.x);
  if (!cell.valid) { rhs[id.x] = 0.0; return; }
  let gain = packedGain(cell.error);
  let drift = select(0.0, bulkDrift(), cell.bulk && P.calm.z > 0.0);
  let error = cell.error - drift;
  let excess = max(abs(error) - DENSITY_TOLERANCE, 0.0) * sign(error) + drift;
  let e = clamp(excess, select(0.0, -DENSITY_MAX_ERROR, cell.bulk), DENSITY_MAX_ERROR);
  let ePred = e * max(0.0, 1.0 - PRESSURE_DENSITY_RATE * P.sim.x);
  let residual = sign(ePred) * max(0.0, abs(ePred) - DENSITY_RESIDUAL_THRESHOLD);
  rhs[id.x] = -gain * residual;
}
@compute @workgroup_size(WG)
fn densityShift(@builtin(global_invocation_id) id: vec3u) {
  let d = fdims();
  if (id.x >= d.x * d.y * d.z) { return; }
  let n = vec3i(i32(id.x % d.x), i32((id.x / d.x) % d.y), i32(id.x / (d.x * d.y)));
  var shift = vec3f(0.0);
  for (var a = 0; a < 3; a++) {
    let lo = n - axisCell(a);
    if (cellSolid(n) || cellSolid(lo) || faceWeight[id.x][a] <= 0.0) { continue; }
    let tHi = cellType[cellIndex(n)];
    let tLo = cellType[cellIndex(lo)];
    if (tHi == 3u || tLo == 3u || (tHi != 1u && tLo != 1u)) { continue; }
    var qHi = pressure[cellIndex(n)];
    var qLo = pressure[cellIndex(lo)];
    if (tHi != 1u) { qHi = qLo * (1.0 - 1.0 / ghostTheta(cellPhi(lo), cellPhi(n))); }
    if (tLo != 1u) { qLo = qHi * (1.0 - 1.0 / ghostTheta(cellPhi(n), cellPhi(lo))); }
    var maxShift = 0.25;
    if (P.flags.z > 0u) {
      let relaxed = clamp(DENSITY_SHIFT_RATE * P.sim.x, 0.05, 0.16);
      // The right-hand side is the correction asked for: past the reduced one's most, a neighbour is packed.
      maxShift = relaxed;
      if (USE_FIXED_OBSTACLES) {
        let asked = max(-min(rhs[cellIndex(n)], 0.0), -min(rhs[cellIndex(lo)], 0.0));
        maxShift = mix(relaxed, 0.25, smoothstep(0.5 * densityGain(), 0.5, asked));
      }
    }
    shift[a] = clamp(-(qHi - qLo), -maxShift, maxShift);
  }
  faceShift[id.x] = vec4f(shift, 0.0);
}
const CROWD_STEP = 0.5; // cells per quantum, at 12 times the rest density and above
// A direction of its own for each particle (R3 low-discrepancy sequence), in the unit cube.
fn crowdDirection(index: u32) -> vec3f {
  let h = vec3u(index) * vec3u(3518319155u, 2882110345u, 2360945575u);
  return vec3f(h >> vec3u(8u)) / 8388608.0 - 1.0;
}
// S2 (25 December): in a corner, where walls face three independent directions (boxes, tank), the same direction turned
// away from all of them. Seven steps out of eight went into a wall there, which gave them back, and the shift is nil at
// the very corner: the lower basin of the tiered fountain gathered 268 particles in one cell in 45 s, still growing.
// Elsewhere the steps stay as they are, free to slide along the wall: turned away at the foot of a pane too, the water
// spilt from the table aquarium stayed packed there far longer. Two boxes side by side are one direction,
// and a box counts only where the particle stands before one of its faces, not off its edge.
// Five times the rest density and more is another matter: on an edge of two walls a particle in four steps into both, always
// the same one, and stays (29 December, High quality: 232 in one cell beside the panes of « Jets de Torricelli »). There the
// step leaves every wall.
const PACKED_CROWD = 3.0; // rest densities beyond twice the rest density
fn awayFromCorner(x: vec3f, direction: vec3f, crowd: f32) -> vec3f {
  if (F.items[0].extent.w > 0.5) { return direction; } // round glass has no such corner
  var way = direction;
  var basis = array<vec3f, 3>();
  var walls = 0u;
  for (var i = 0u; i < F.counts.x + 3u && walls < 3u; i++) {
    var normal = vec3f(0.0);
    if (i < F.counts.x) {
      let facing = abs(fixedLocal(F.items[i], x)) - F.items[i].extent.xyz;
      if (dot(vec3u(facing > vec3f(0.0)), vec3u(1u)) != 1u || max(facing.x, max(facing.y, facing.z)) >= 1.0) { continue; }
      normal = fixedBoxNormal(F.items[i], x);
    } else {
      let a = i32(i - F.counts.x);
      if (x[a] < P.lo[a] + 1.0) { normal[a] = 1.0; } else if (x[a] > P.hi[a] - 1.0) { normal[a] = -1.0; } else { continue; }
    }
    let own = normal - dot(normal, basis[0]) * basis[0] - dot(normal, basis[1]) * basis[1];
    if (length(own) < 0.5) { continue; }
    basis[walls] = normalize(own);
    walls++;
    way -= 2.0 * min(dot(way, normal), 0.0) * normal;
  }
  return select(direction, way, walls == 3u || crowd > PACKED_CROWD);
}
@compute @workgroup_size(WG)
fn applyShift(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  var p = loadParticle(id.x);
  var delta = vec3f(0.0);
  for (var a = 0; a < 3; a++) { // trilinear on the staggered a-faces: the shift is smooth, 8 nodes are enough
    let q = p.pos.xyz + 0.5 * axisUnit(a) - 0.5;
    let base = vec3i(floor(q));
    let f = q - floor(q);
    for (var k = 0u; k < 8u; k++) {
      let o = vec3i(i32(k & 1u), i32((k >> 1u) & 1u), i32(k >> 2u));
      let n = base + o;
      if (!insideFace(n)) { continue; }
      let w = select(1.0 - f, f, vec3<bool>(o == vec3i(1)));
      delta[a] += w.x * w.y * w.z * faceShift[faceIndex(n)][a];
    }
  }
  // Particles pressed together on an edge of a fixed box end up at the same point with the same velocity, and the grid
  // then moves them as one for ever (190 of them, 9 mL of water, in one point of the tiered fountain). Past twice the
  // rest density each takes its own small step, always the same way, until the correction above can tell them apart.
  // The round bowl gathers them against its glass too (24 December).
  if (USE_FIXED_OBSTACLES) {
    let c = vec3i(floor(p.pos.xyz));
    if (insideCells(c)) {
      let count = f32(atomicLoad(&cellCount[cellIndex(c)])) / P.sim.z;
      if (roundVessel(F.items[0]) && p.pos.y < F.items[0].center.y + F.items[0].extent.y) {
        // K4: the edge between the round glass and the floor is where they gather, in cells the glass leaves only a part
        // of: counted against that part, and stepped away from the glass and the floor (half of the steps went into them).
        let crowd = count / clamp(0.5 + nearestFixed(vec3f(c) + 0.5).y, 0.25, 1.0) - 2.0;
        if (crowd > 0.0) {
          var way = crowdDirection(id.x);
          if (p.pos.y < P.lo.y + 1.0) { way.y = abs(way.y); }
          let near = nearestFixed(p.pos.xyz);
          if (near.y < 1.0) {
            let normal = fixedBoxNormal(F.items[u32(near.x)], p.pos.xyz);
            way -= 2.0 * min(dot(way, normal), 0.0) * normal;
          }
          delta += min(0.05 * crowd, CROWD_STEP) * way;
        }
      } else if (rocky(F.items[0])) {
        // La crique: the water gathers where a cliff meets the bed, in cells the rock leaves a twentieth of, which the
        // correction above skips (56 particles in one after 8 s). Counted against their open part, stepped off the rock and
        // the panes.
        let inside = clamp(min(vec3f(c) + 1.0, P.hi.xyz) - max(vec3f(c), P.lo.xyz), vec3f(0.25), vec3f(1.0));
        let share = inside.x * inside.y * inside.z * clamp(0.5 + rockAt(vec3f(c) + 0.5).w, 0.25, 1.0);
        let crowd = count / max(share, 0.25) - 2.0;
        if (crowd > 0.0) {
          var way = crowdDirection(id.x);
          let here = rockAt(p.pos.xyz);
          if (here.w < 1.0) { way = normalize(way + 1.2 * normalize(here.xyz + vec3f(0.0, 1e-4, 0.0))); }
          way = select(way, abs(way), p.pos.xyz < P.lo.xyz + 1.0);
          way = select(way, -abs(way), p.pos.xyz > P.hi.xyz - 1.0);
          delta += min(0.05 * crowd, CROWD_STEP) * way;
        }
      } else {
        let crowd = count - 2.0;
        if (crowd > 0.0) { delta += min(0.05 * crowd, CROWD_STEP) * awayFromCorner(p.pos.xyz, crowdDirection(id.x), crowd); }
      }
    }
  } else {
    // A plain tank too (25 December), later: against a wall that cuts its last cell, a wave leaves drops at one point.
    // Tipped by 30 degrees and stood up again, the resting tank kept 181 of them in one cell, 671 at 1/60 s a step.
    let c = vec3i(floor(p.pos.xyz));
    if (insideCells(c)) {
      let inside = clamp(min(vec3f(c) + 1.0, P.hi.xyz) - max(vec3f(c), P.lo.xyz), vec3f(0.25), vec3f(1.0));
      let crowd = f32(atomicLoad(&cellCount[cellIndex(c)])) / (P.sim.z * inside.x * inside.y * inside.z) - 3.0;
      if (crowd > 0.0) {
        var way = crowdDirection(id.x);
        way = select(way, abs(way), p.pos.xyz < P.lo.xyz + 1.0);
        way = select(way, -abs(way), p.pos.xyz > P.hi.xyz - 1.0);
        delta += min(0.05 * crowd, CROWD_STEP) * way;
      }
    }
  }
  var shifted = p.pos.xyz + delta;
  if (P.flags.z > 0u) {
    // A cell whose centre lies inside a body is solid (cellType == 3) for pressure and densityShift, so particles in
    // its open outer sliver (bodyDistance > 0) would otherwise sit out of reach of S4 and pile up to hundreds per cell.
    let c = vec3i(floor(shifted));
    if (insideCells(c)) {
      let cellBody = nearestBody(vec3f(c) + 0.5);
      if (cellBody.x >= 0.0 && cellBody.y < 0.0) {
        let count = f32(atomicLoad(&cellCount[cellIndex(c)]));
        if (count > P.sim.z) {
          let push = min(0.02, 0.005 * (count / P.sim.z - 1.0));
          shifted += bodyNormal(u32(cellBody.x), shifted) * push;
        }
      }
    }
    for (var i = 0u; i < P.flags.z; i++) {
      let b = bodies[i];
      if (b.velocity.w < 0.5 || length(shifted - b.posRadius.xyz) > SHAPE_BOUND * b.posRadius.w) { continue; }
      let distance = bodyDistance(i, shifted);
      if (distance < 0.0) { shifted += bodyNormal(i, shifted) * (0.001 - distance); }
    }
  }
  p.pos = vec4f(clampInside(shifted), p.pos.w);
  if(USE_FIXED_OBSTACLES) { p.pos=vec4f(fixedContact(p.pos.xyz-delta,p.pos.xyz,0.0).position,p.pos.w); }
  storeParticle(id.x, p);
}

// Read-only diagnostic after projection: velocities are cells/s, so their cell differences are divergence in s^-1.
@compute @workgroup_size(64)
fn diagnoseDivergence(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = vec2f(0.0);
  if (id.x < P.dims.x * P.dims.y * P.dims.z && cellType[id.x] == 1u) {
    let c = vec3i(i32(id.x % P.dims.x), i32((id.x / P.dims.x) % P.dims.y), i32(id.x / (P.dims.x * P.dims.y)));
    term = vec2f(abs(cutDivergence(c)), abs(rhs[id.x]) * P.sim.x);
  }
  divergenceTerms[lane] = term; workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride /= 2u) {
    if (lane < stride) { divergenceTerms[lane] = max(divergenceTerms[lane], divergenceTerms[lane + stride]); }
    workgroupBarrier();
  }
  if (lane == 0u) { residualBlocks[group.x] = vec4f(divergenceTerms[0], 0.0, 0.0); }
}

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

@compute @workgroup_size(WG)
fn g2p(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w || inactive(id.x)) { return; }
  g2pParticle(id.x);
}
// O2: the same update in block order (sortedIndex of this substep's binning), so that a workgroup gathers the faces of
// neighbouring particles instead of particles scattered by the flow. Each particle reads the grid and writes only its own
// slot: the result does not depend on the order. With a reserve only the active particles are binned and the slots past
// them hold UNBINNED. Not with the narrow band, and only when the device allows a ninth storage buffer.
@compute @workgroup_size(WG)
fn g2pSorted(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  let index = sortedIndex[id.x];
  if (USE_POPULATION && (index == UNBINNED || inactive(index))) { return; }
  g2pParticle(index);
}
// S1: in cells/s, the speed from which water between glass panes gets the whole FLIP share (LIVELY_METRES_PER_SECOND,
// fixedObstacles.ts); 0 elsewhere, where every particle has it.
override LIVELY_SPEED: f32 = 0.0;
const SLOW_FLIP = 0.1;
// Standard quality, 24 December: how many times the core's FLIP share fast water keeps, at the surface too. The 0.6 m slosh
// kept 86 % of its height over 3 s where theory keeps 97 %. A larger share for all the water cures that, but slow water
// then never settles. 1: off (scenes with fixed boxes, High and Ultra).
override LIVELY_FLIP_GAIN: f32 = 1.0;
override CELL_METRES: f32 = 1.0;
const LIVELY_BAND = vec2f(0.075, 0.3); // m/s: none below, whole above
const LIVELY_WALL = vec2f(1.0, 3.0); // cells from the nearest wall: none below, whole above
// S3: in cells²/s, the viscosity that keeps nearly still water between glass panes from trembling
// (SLOW_VISCOSITY_M2_PER_SECOND, fixedObstacles.ts); set with LIVELY_SPEED.
override SLOW_VISCOSITY: f32 = 0.0;
const SLOSH_DAMPING = 0.8; // per second
const SLOSH_BAND = vec2f(0.25, 0.8); // of LIVELY_SPEED: whole below 75 mm/s, none above 240
// Against a curved wall, per second: ROUND_DAMPING_PER_SECOND, fixedObstacles.ts; 0 elsewhere.
override ROUND_DAMPING: f32 = 0.0;
override VESSEL_BRIM: bool = false; // K5: a round vessel, whose water leaves over its rim
const STILL_BAND = vec2f(0.05, 0.15); // of LIVELY_SPEED: whole below 15 mm/s, none above 45
const BRIM_AFFINE = 2.0; // largest affine term beside a brim, in particle speeds per cell (besideBrim)
fn g2pParticle(index: u32) {
  var p = loadParticle(index);
  var flip = mix(P.solver.z, P.solver.w, surfaceFlipWeight(vec3i(floor(p.pos.xyz))));
  if (LIVELY_SPEED > 0.0) {
    // Never 0 in the call below: a smoothstep between equal bounds is an error even where this branch is not taken.
    let lively = max(LIVELY_SPEED, 1.0);
    flip = mix(min(flip, SLOW_FLIP), flip, smoothstep(0.25 * lively, lively, length(p.vel.xyz)));
  }
  var flips = vec3f(flip); // per component
  if (LIVELY_FLIP_GAIN > 1.0 && LIVELY_SPEED <= 0.0 && openCeiling()) {
    // Not towards a wall close by: particles that keep that speed go on pushing against it together, and tipping the tank
    // then left 1 169 of them in one cell. Along the wall, where a slosh climbs, they keep it. Nor while gravity leans
    // past 20 degrees (openCeiling), when all the water rushes to one side.
    let gap = min(p.pos.xyz - P.lo.xyz, P.hi.xyz - p.pos.xyz);
    let away = smoothstep(vec3f(LIVELY_WALL.x), vec3f(LIVELY_WALL.y), gap);
    let fast = min(LIVELY_FLIP_GAIN * P.solver.z, 0.98);
    let lively = smoothstep(LIVELY_BAND.x, LIVELY_BAND.y, length(p.vel.xyz) * CELL_METRES);
    flips = mix(flips, vec3f(max(flip, fast)), lively * away);
  }
  flips *= P.calm.y;
  var v = vec3f(0.0);
  var rows = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  var slipLo = vec3i(0); var slipHi = vec3i(0);
  let wallSlip = P.calm.w;
  if (USE_WAVE_MAKER || wallSlip > 0.0) {
    // Free-slip / partial tangential ghost values. Reading the valid zero nodes behind a tank wall creates artificial
    // no-slip drag over the quadratic kernel's support, especially across a narrow wave flume.
    // NETL / US DOE, MFiX Third Edition verification manual, MMS05, undated (consulted 2026-10-20):
    // https://mfix.netl.doe.gov/doc/vvuq-manual/main/html/mms/mms-05.html
    slipLo = vec3i(ceil(P.lo.xyz - 0.5));
    if (USE_WAVE_MAKER) { slipLo.x = i32(ceil(W.x - 0.5)); }
    slipHi = vec3i(floor(P.hi.xyz - 0.5));
    if (openCeiling()) { slipHi.y = i32(P.dims.y) - 2; }
  }
  for (var a = 0; a < 3; a++) {
    let shift = 0.5 * axisUnit(a);
    let W = weights(p.pos.xyz + shift);
    var sum = 0.0;
    var sumOld = 0.0;
    var total = 0.0;
    var row = vec3f(0.0);
    var lever = vec3f(0.0); var gaps = false;
    var ghostLo = slipLo; var ghostHi = slipHi;
    if (USE_WAVE_MAKER || wallSlip > 0.0) { ghostLo[a] = 0; ghostHi[a] = i32(P.dims[a]); }
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = W.base + vec3i(i, j, k);
      if (!insideFace(n)) { continue; }
      var sampleNode = n;
      if (USE_WAVE_MAKER) { sampleNode = clamp(n, ghostLo, ghostHi); }
      var f = faceVel[faceIndex(sampleNode)];
      var oldValue=faceVelOld[faceIndex(sampleNode)][a];
      if (!USE_WAVE_MAKER && wallSlip > 0.0) {
        let clamped = clamp(n, ghostLo, ghostHi);
        if (any(clamped != n)) {
          let fc = faceVel[faceIndex(clamped)];
          if ((u32(fc.w) & (1u << u32(a))) != 0u) {
            f[a] = mix(f[a], fc[a], wallSlip);
            oldValue = mix(oldValue, faceVelOld[faceIndex(clamped)][a], wallSlip);
          }
        }
      }
      if(USE_FIXED_OBSTACLES) {
        if(FIXED_GHOST_GRID) { // computed once per substep by fixedGhostFaces
          let ghost=textureLoad(fixedGhost,sampleNode,0); let ghostBits=u32(ghost.w);
          if((ghostBits&(8u<<u32(a)))!=0u) {
            f[a]=ghost[a]; f.w=select(0.0,f32(1u<<u32(a)),(ghostBits&(1u<<u32(a)))!=0u);
            oldValue=textureLoad(fixedGhostOld,sampleNode,0)[a];
          }
        } else {
          let near=fixedNodeNear(sampleNode,a);
          if(near.x>=0.0 && near.y<0.0) {
            let ghost=fixedGhostAt(sampleNode,a,near);
            f[a]=ghost.velocity; f.w=select(0.0,f32(1u<<u32(a)),ghost.valid); oldValue=ghost.oldVelocity;
          }
        }
      }
      if ((u32(f.w) & (1u << u32(a))) == 0u) { gaps = true; continue; }
      let w = W.w[i].x * W.w[j].y * W.w[k].z;
      sum += w * f[a];
      sumOld += w * oldValue;
      row += w * f[a] * (vec3f(n) + 0.5 - shift - p.pos.xyz);
      if (USE_FIXED_OBSTACLES && !FIXED_CAVITY) { lever += w * (vec3f(n) + 0.5 - shift - p.pos.xyz); }
      total += w;
    }}}
    // Beside an edge of a fixed box some ghost nodes have no value. The moment of the remaining weights is then not zero,
    // and a plain fall read as a gradient: the drop's affine term fed its speed and the speed the term, and a lone drop
    // on the pane shot back up at 2 m/s. The mean is taken out; with every node present this would change nothing.
    if (USE_FIXED_OBSTACLES && !FIXED_CAVITY && gaps && total > 1e-6) { row -= sum / total * lever; }
    // APIC velocity plus a FLIP share of the particle's own history: less numerical damping of waves
    if (total > 1e-6) { v[a] = sum / total + flips[a] * (p.vel[a] - sumOld / total); rows[a] = 4.0 * row / total; }
  }
  if ((LIVELY_SPEED > 0.0 || VESSEL_BRIM) && besideBrim(p.pos.xyz)) {
    // S2: under the brim the water reads nodes mirrored in the glass beside others left free above it. In a corner full
    // of nearly still water the affine term grew by 15 to 100 % a step, alone, until a jet left at 4 m/s. A gradient in
    // earnest changes the velocity by no more than itself over half a cell; that one was many times the particle's speed.
    let limit = BRIM_AFFINE * length(v) / max(sqrt(dot(rows[0], rows[0]) + dot(rows[1], rows[1]) + dot(rows[2], rows[2])), 1e-6);
    for (var a = 0; a < 3; a++) { rows[a] *= min(limit, 1.0); }
  }
  if (LIVELY_SPEED > 0.0) {
    // S3: the density projection moves particles without a velocity, and waves a few cells long grew on that until the
    // surface trembled. Taking a part of the affine term away damps those waves. Nearly still water only: up to
    // LIVELY_SPEED, a dropped pebble threw out 15 % less.
    let still = STILL_BAND * max(LIVELY_SPEED, 1.0);
    let kept = 1.0 - (1.0 - smoothstep(still.x, still.y, length(v))) * min(8.0 * SLOW_VISCOSITY * P.sim.x, 1.0);
    for (var a = 0; a < 3; a++) { rows[a] *= kept; }
  }
  if (LIVELY_SPEED > 0.0) {
    // V3: the density correction moves water without slowing it, and what it lifts falls again: at the High quality it
    // gave a slosh of 45 mm/s all the energy it lost, and the surface never settled after a pebble. This takes that
    // energy back, and stands for the friction on the panes that a grid cell cannot hold. The splash is spared.
    let slosh = SLOSH_BAND * max(LIVELY_SPEED, 1.0);
    v *= 1.0 - SLOSH_DAMPING * P.sim.x * (1.0 - smoothstep(slosh.x, slosh.y, length(v)));
  }
  if (ROUND_DAMPING > 0.0) { v *= 1.0 - ROUND_DAMPING * P.sim.x; }
  // O3: water left alone loses its slosh (calm.ts); exactly the identity while live.
  v *= P.calm.x;
  rows[0] *= P.calm.x; rows[1] *= P.calm.x; rows[2] *= P.calm.x;
  if (p.pos.y > P.hi.y && freeFlight()) {
    v = p.vel.xyz + P.gravity.xyz * P.sim.x;
    rows = array<vec3f, 3>(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  }
  // Safety bound on transport (not a display-rate lever): never move more than the configured speed.
  let speed = length(v);
  if (speed > P.solver.y) { v *= P.solver.y / speed; }
  if (USE_MATTER) {
    p.vel = vec4f(v, p.vel.w);
    p.c0 = vec4f(rows[0], p.c0.w); p.c1 = vec4f(rows[1], p.c1.w); p.c2 = vec4f(rows[2], p.c2.w);
  } else {
    p.vel = vec4f(v, 0.0);
    p.c0 = vec4f(rows[0], 0.0); p.c1 = vec4f(rows[1], 0.0); p.c2 = vec4f(rows[2], 0.0);
  }
  let cell = vec3i(floor(p.pos.xyz));
  if (insideCells(cell)) { p.pos.w = f32(atomicLoad(&cellCount[cellIndex(cell)])) / P.sim.z; }
  var x = p.pos.xyz + v * P.sim.x;
  for (var i = 0u; i < P.flags.z; i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || length(x - b.posRadius.xyz) > SHAPE_BOUND * b.posRadius.w) { continue; }
    let distance = bodyDistance(i, x);
    if (distance < 0.0) {
      // Out of the shape along its normal; the normal relative velocity into the body is removed.
      let n = bodyNormal(i, x);
      x += n * (0.001 - distance);
      let inward = dot(v - bodyPointVelocity(i, x), n);
      if (inward < 0.0) { v -= inward * n; }
    }
  }
  if (USE_WAVE_MAKER && x.x < W.z + 0.001) { v.x = max(v.x, W.y); }
  if (P.wallVel.w > 0.5) {
    let lo = particleLo(); let hi = particleHi();
    if (x.x > hi.x - 0.001) { v.x = min(v.x, P.wallVel.x); }
    if (x.z < lo.z + 0.001) { v.z = max(v.z, P.wallVel.y); }
    if (x.z > hi.z - 0.001) { v.z = min(v.z, P.wallVel.z); }
  }
  if (!USE_OPEN_TOP && openCeiling() && !freeFlight() && x.y > particleHi().y - 0.001) { v.y = min(v.y, 0.0); }
  if (USE_MATTER) { p.vel = vec4f(v, p.vel.w); }
  else { p.vel = vec4f(v, 0.0); }
  // [spill trace] spillObserver.ts replays everything above on a copy: the path before any contact with a fixed solid.
  var bounded = clampInside(x);
  if (USE_WAVE_MAKER) { bounded.x = select(max(x.x, W.z + 0.001), bounded.x, x.x > particleHi().x - 0.001); }
  if(USE_FIXED_OBSTACLES) {
    let contact=fixedContact(p.pos.xyz,bounded,0.0); bounded=contact.position;
    let inward=dot(v,contact.normal); if(inward<0.0) { v-=inward*contact.normal; }
    p.vel=vec4f(v,p.vel.w);
    if(dot(contact.normal,contact.normal)>0.5) {
      // Orthogonal projection of the affine gradient onto free-slip symmetry: C <- (C + R C R)/2,
      // R=I-2nn^T. Removes cross-wall shear/normal modes while retaining tangential velocity and gradients.
      let n=contact.normal; let cn=vec3f(dot(rows[0],n),dot(rows[1],n),dot(rows[2],n));
      let nc=n.x*rows[0]+n.y*rows[1]+n.z*rows[2]; let nn=dot(n,cn);
      for(var a=0;a<3;a++) { rows[a]-=cn[a]*n+n[a]*nc-2.0*n[a]*nn*n; }
      p.c0=vec4f(rows[0],p.c0.w); p.c1=vec4f(rows[1],p.c1.w); p.c2=vec4f(rows[2],p.c2.w);
    }
  }
  p.pos = vec4f(bounded, p.pos.w);
  storeParticle(index, p);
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
    if (USE_SHAPE_DYNAMICS && nearestBody(vec3f(c) + 0.5).y < 1.0) { pressureExtWrite[id.x] = value; return; }
    if (kind == 1u) { value = pressure[id.x]; }
    if (kind == 0u) {
      var sum = 0.0;
      var count = 0.0;
      for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
        let nb = c + s * axisCell(a);
        if (!cellSolid(nb) && cellType[cellIndex(nb)] == 1u) {
          if (USE_SHAPE_DYNAMICS && nearestBody(vec3f(nb) + 0.5).y < 1.0) { continue; }
          if (USE_SHAPE_DYNAMICS) {
            // P5: atmospheric pressure at the geometric phi zero, not at theta clamped to 0.1 for the solver.
            // Hydrostatic gradient dp/dx = rho*g, in grid pressure units. No tensile traction is applied to a body.
            let theta = clamp(cellPhi(nb) / (cellPhi(nb) - cellPhi(c)), 0.0, 1.0);
            let point = 0.5 * (vec3f(c) + vec3f(nb)) + 0.5;
            var g = P.gravity.xyz;
            if (USE_GRAVITY_FIELDS) { g = gravityAt(point, 1u); }
            if (USE_TANK_MOTION) { g += tankAcceleration(point); }
            sum += dot(g, (1.0 - theta) * vec3f(c - nb));
          } else { sum += pressure[cellIndex(nb)] * (1.0 - 1.0 / ghostTheta(cellPhi(nb), cellPhi(c))); }
          count += 1.0;
        }
      } }
      if (count > 0.0) { value = sum / count; }
    }
    pressureExtWrite[id.x] = value;
    return;
  }
  var value = pressureExtRead[id.x];
  if ((kind == 3u || (USE_SHAPE_DYNAMICS && !cellSolid(c))) && value > 1e29) {
    var sum = 0.0;
    var count = 0.0;
    for (var a = 0; a < 3; a++) { for (var s = -1; s <= 1; s += 2) {
      let nb = c + s * axisCell(a);
      if (cellSolid(nb)) { continue; }
      let p = pressureExtRead[cellIndex(nb)];
      if (p < 1e29) {
        // Hydrostatic extension uses fluid acceleration at the segment midpoint, even for body-only fields.
        if (USE_TANK_MOTION) {
          let point = 0.5 * (vec3f(c) + vec3f(nb)) + 0.5;
          var g = P.gravity.xyz;
          if (USE_GRAVITY_FIELDS) { g = gravityAt(point, 1u); }
          sum += p + dot(g + tankAcceleration(point), vec3f(c - nb));
        }
        else if (!USE_GRAVITY_FIELDS) { sum += p + dot(P.gravity.xyz, vec3f(c - nb)); }
        else { sum += p + dot(gravityAt(0.5 * (vec3f(c) + vec3f(nb)) + 0.5, 1u), vec3f(c - nb)); }
        count += 1.0;
      }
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

// Pressure force and torque: 256 samples for spheres, 2048 SDF samples on the specialized baked-shape path.
var<workgroup> torqueTerms: array<vec3f, 256>;
var<workgroup> wetTerms: array<vec2f, 256>;
// MAC trilinear fluid velocity at cell-space point (xyz velocity, w max valid axis weight).
fn faceVelocityAt(point: vec3f) -> vec4f {
  var sum = vec3f(0.0);
  var total = vec3f(0.0);
  for (var a = 0; a < 3; a++) {
    let p = point - 0.5 + 0.5 * axisUnit(a);
    let base = vec3i(floor(p));
    let f = fract(p);
    for (var z = 0; z < 2; z++) {
      for (var y = 0; y < 2; y++) {
        for (var x = 0; x < 2; x++) {
          let n = base + vec3i(x, y, z);
          if (!insideFace(n)) { continue; }
          let face = faceVel[faceIndex(n)];
          if ((u32(face.w) & (1u << u32(a))) == 0u) { continue; }
          let w = select(1.0 - f.x, f.x, x == 1) * select(1.0 - f.y, f.y, y == 1) * select(1.0 - f.z, f.z, z == 1);
          sum[a] += w * face[a];
          total[a] += w;
        }
      }
    }
  }
  return vec4f(sum / max(total, vec3f(1e-6)), max(total.x, max(total.y, total.z)));
}

@compute @workgroup_size(256)
fn bodySurfaceForces(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let body = bodies[group.x];
  let pose = poses[group.x];
  let r = body.posRadius.w;
  let base = shapeOf(group.x) * SHAPE_SAMPLES * 2u + lane * 2u;
  let sample = shapeSamples[base];
  let arm = quatRotate(pose.orientation, sample.xyz - massOffset(group.x)) * r;
  let normal = quatRotate(pose.orientation, shapeSamples[base + 1u].xyz);
  var force = -extendedPressureAt(body.posRadius.xyz + arm) * normal * sample.w * r * r;
  var torque = cross(arm, force);
  var wetArea = 0.0; var totalArea = 0.0;
  if (USE_SHAPE_DYNAMICS && shapeOf(group.x) > 0u) {
    force = vec3f(0.0); torque = vec3f(0.0);
    let isWheel = shapeOf(group.x) == WHEEL_SHAPE;
    for (var k = lane; k < 2048u; k += 256u) {
      let index = (shapeOf(group.x) - 1u) * 2048u * 2u + k * 2u;
      let s = shapeTraction[index];
      let lever = quatRotate(pose.orientation, s.xyz - massOffset(group.x)) * r;
      let n = quatRotate(pose.orientation, shapeTraction[index + 1u].xyz);
      let samplePos = body.posRadius.xyz + lever;
      var p = extendedPressureAt(samplePos);
      if (isWheel) {
        let fv = faceVelocityAt(samplePos + n * 0.75);
        if (fv.w > 0.05) {
          let vn = dot(fv.xyz - bodyPointVelocity(group.x, samplePos), n);
          p += fv.w * select(-0.25 * vn * vn, 0.5 * vn * vn, vn < 0.0);
        }
      }
      let f = -p * n * s.w * r * r;
      force += f; torque += cross(lever, f);
      totalArea += s.w; if (p > 0.0) { wetArea += s.w; }
    }
  }
  let live = body.velocity.w > 0.5;
  surfaceTerms[lane] = select(vec3f(0.0), force, live);
  torqueTerms[lane] = select(vec3f(0.0), torque, live);
  wetTerms[lane] = vec2f(wetArea, totalArea);
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride /= 2u) {
    if (lane < stride) { surfaceTerms[lane] += surfaceTerms[lane + stride]; torqueTerms[lane] += torqueTerms[lane + stride]; wetTerms[lane] += wetTerms[lane + stride]; }
    workgroupBarrier();
  }
  if (lane == 0u) { bodySurfaceForce[group.x * 2u] = vec4f(surfaceTerms[0], wetTerms[0].x / max(wetTerms[0].y, 1e-6)); bodySurfaceForce[group.x * 2u + 1u] = vec4f(torqueTerms[0], 0.0); }
}

// One invocation integrates every body in a fixed order: deterministic contacts.
fn quatMatrix(q: vec4f) -> mat3x3f { return mat3x3f(quatRotate(q, vec3f(1, 0, 0)), quatRotate(q, vec3f(0, 1, 0)), quatRotate(q, vec3f(0, 0, 1))); }
// World inverse inertia per unit mass, divided by r^2 so that alpha = k * this * torque (grid units).
fn inverseInertiaWorld(pose: Pose, r: f32) -> mat3x3f {
  let local = transpose(mat3x3f(pose.inverseInertia0.xyz, pose.inverseInertia1.xyz, pose.inverseInertia2.xyz));
  let rotation = quatMatrix(pose.orientation);
  return rotation * local * transpose(rotation) * (1.0 / (r * r));
}
const ANGULAR_DAMPING = 2.0; // 1/s: viscous and wave drag on rotation, which the pressure-only coupling lacks (tuned, S2)
const CONTACT_FRICTION = 0.4;
// Rotational added inertia: a turning non-spherical shape sets water moving, worth about rho_water / rho_body of its
// own inertia. With an explicit update, a light shape whose added inertia exceeds its own spins up unstably; using
// I (1 + C rho_water / rho_body) slows the rotational response but keeps it stable (C = 5, tuned on the S2 shapes).
const ROTATIONAL_ADDED_INERTIA = 5.0;
const PIVOT_DAMPING = 20.0; // 1/s: spin about a contact normal, which one-point friction cannot stop
// P10 (vulkan-fluid-sim idea): one workgroup of BODY_LANES lanes. Every lane runs the same body integration on the same
// data (so all agree bit for bit); only the searches over the 256 surface samples are shared out, and each returns the
// first sample in the serial order with the extreme value, so the result is that of a single lane walking them. Lane 0
// alone writes, and a storage barrier publishes the write before anyone reads it again. A single lane walking 256
// samples per wall and per pair, eight sweeps per substep, was latency-bound (0.44 ms per substep with one ball at rest).
const BODY_LANES = 64u;
var<workgroup> contactKey: atomic<u32>;
var<workgroup> contactIndex: atomic<u32>;
var<workgroup> contactGate: u32;

// Orders f32 as u32 (negative below positive), with -0 folded onto +0 so that equal values tie on the sample index.
fn orderKey(f: f32) -> u32 {
  let b = bitcast<u32>(select(f, 0.0, f == 0.0));
  return select(b | 0x80000000u, ~b, (b & 0x80000000u) != 0u);
}
// Every lane computes `value` alike; broadcasting lane 0's copy makes it provably uniform, so a search may follow it.
fn uniformGate(value: bool, lane: u32) -> bool {
  if (lane == 0u) { contactGate = select(0u, 1u, value); }
  return workgroupUniformLoad(&contactGate) != 0u;
}
fn sampleOffset(i: u32, q: vec4f, k: u32, r: f32) -> vec3f {
  return quatRotate(q, shapeSamples[shapeOf(i) * SHAPE_SAMPLES * 2u + 2u * k].xyz - massOffset(i)) * r;
}
// The rubber duck gives a little: pushed by hand against a pane it flattens by up to SOFT_LIMIT of its depth and swells
// around, and it springs back when it hits something or is let go. Seen by its contacts and by the picture (bodyLocal,
// render/core/water/00-bindings.wgsl), not by the water. Visual choices, not rubber's constants.
const SOFT_SHAPE = 1u;
const WHEEL_SHAPE = 7u;
fn isPinnedWheel(i: u32) -> bool {
  return USE_SHAPE_DYNAMICS && shapeOf(i) == WHEEL_SHAPE && bodies[i].props.z <= 0.5;
}
const SOFT_LIMIT = 0.2;
const SOFT_RATE = 40.0;    // rad/s: about six swings a second
const SOFT_DAMPING = 0.35; // of the critical one
const SOFT_KICK = 0.6;     // share of an impact's speed that flattens it
fn softened(off: vec3f, squash: vec3f) -> vec3f {
  let amount = length(squash);
  if (amount < 1e-5) { return off; }
  let n = squash / amount; let along = n * dot(off, n);
  return along * (1.0 - amount) + (off - along) * (1.0 + 0.5 * amount);
}
fn contactOffset(i: u32, q: vec4f, k: u32, r: f32) -> vec3f { return softened(sampleOffset(i, q, k, r), poses[i].squash.xyz); }
fn springBack(pose: Pose, dt: f32) -> Pose {
  var out = pose;
  let pull = length(pose.press.xyz);
  let goal = pose.press.xyz * (SOFT_LIMIT / (1.0 + pull));
  let rate = (pose.squashRate.xyz + dt * SOFT_RATE * SOFT_RATE * (goal - pose.squash.xyz)) / (1.0 + 2.0 * SOFT_DAMPING * SOFT_RATE * dt);
  let squash = pose.squash.xyz + dt * rate;
  let size = length(squash);
  out.squash = vec4f(squash * min(1.0, SOFT_LIMIT / max(size, 1e-6)), 0.0);
  out.squashRate = vec4f(select(rate, vec3f(0.0), size > SOFT_LIMIT), 0.0);
  out.press = vec4f(0.0);
  return out;
}
// A contact of normal n on a soft body: `speed` into it (m/s), `beyond` the hand's pull past it (radii, 0 when free).
fn squeeze(pose: Pose, n: vec3f, speed: f32, beyond: f32, r: f32) -> Pose {
  var out = pose;
  if (speed > 0.2) { out.squashRate += vec4f(n * (SOFT_KICK * speed / (r * P.hi.w)), 0.0); }
  let more = beyond - dot(pose.press.xyz, n);
  if (beyond > 0.0 && more > 0.0) { out.press += vec4f(n * more, 0.0); }
  return out;
}
// Deepest sample of body i past a wall along axis a: (depth, sample), depth 0 when none. Every lane must call it.
fn deepestPastWall(lane: u32, i: u32, q: vec4f, xa: f32, a: i32, sign: f32, wall: f32, r: f32) -> vec2f {
  if (lane == 0u) { atomicStore(&contactKey, 0u); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = 0.0;
  var mineK = 0u;
  for (var k = lane; k < SHAPE_SAMPLES; k += BODY_LANES) {
    let penetration = sign * (wall - (xa + contactOffset(i, q, k, r)[a]));
    if (penetration > mine) { mine = penetration; mineK = k; }
  }
  if (mine > 0.0) { atomicMax(&contactKey, bitcast<u32>(mine)); }
  workgroupBarrier();
  if (mine > 0.0 && bitcast<u32>(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineK); }
  workgroupBarrier();
  let hit = vec2f(bitcast<f32>(atomicLoad(&contactKey)), f32(atomicLoad(&contactIndex)));
  workgroupBarrier();
  return hit;
}

@compute @workgroup_size(BODY_LANES)
fn integrateBodies(@builtin(local_invocation_index) lane: u32) {
  let dt = P.sim.x;
  for (var i = 0u; i < P.flags.z; i++) {
    var b = bodies[i];
    var pose = poses[i];
    var force = vec3f(f32(atomicLoad(&bodyForces[i * 4u])), f32(atomicLoad(&bodyForces[i * 4u + 1u])), f32(atomicLoad(&bodyForces[i * 4u + 2u]))) / 256.0;
    var torque = vec3f(0.0);
    if ((P.flags.w & 1u) != 0u) { force = bodySurfaceForce[i * 2u].xyz; torque = bodySurfaceForce[i * 2u + 1u].xyz; }
    // Every lane has read the forces before lane 0 clears them.
    workgroupBarrier();
    if (lane == 0u) {
      bodyForceLast[i] = vec4f(force, 0.0);
      for (var a = 0u; a < 3u; a++) { atomicStore(&bodyForces[i * 4u + a], 0); }
    }
    let alive = !(b.velocity.w < 0.5);
    let r = b.posRadius.w;
    var v = b.velocity.xyz;
    var w = pose.angular.xyz;
    var inverseInertia = inverseInertiaWorld(pose, r);
    var x = b.posRadius.xyz;
    var q = pose.orientation;
    if (alive) {
      let wheel = USE_SHAPE_DYNAMICS && shapeOf(i) == WHEEL_SHAPE;
      let held = b.props.z > 0.5;
      if (wheel && !held) {
        let densityRatio = b.props.x * 4.18879020478639 * r * r * r;
        let izz = inverseInertia[2][2];
        v = vec3f(0.0);
        w = vec3f(0.0, 0.0, w.z + izz * torque.z * b.props.x * dt / (1.0 + 3.0 * densityRatio));
        w.z *= max(0.0, 1.0 - 0.65 * dt);
        let spin = abs(w.z);
        if (spin * r > P.solver.y) { w.z *= P.solver.y / (spin * r); }
        q = normalize(pose.orientation + 0.5 * dt * vec4f(0.0, 0.0, w.z * pose.orientation.w, -w.z * pose.orientation.z));
        q = normalize(vec4f(0.0, 0.0, q.z, select(q.w, 1.0, abs(q.z) + abs(q.w) < 1e-4)));
        pose.orientation = q;
        inverseInertia = inverseInertiaWorld(pose, r);
      } else {
        if (held) {
          v = (b.grabTarget.xyz - b.posRadius.xyz) * b.grabTarget.w;
          w = select(w * max(0.0, 1.0 - 8.0 * dt), vec3f(0.0, 0.0, w.z * max(0.0, 1.0 - 8.0 * dt)), wheel);
        } else {
          let previous = v;
          if (!USE_GRAVITY_FIELDS) { v += (force * b.props.x + P.gravity.xyz) * dt; }
          else { v += (force * b.props.x + gravityAt(b.posRadius.xyz, 2u)) * dt; }
          if (USE_TANK_MOTION) {
            v += tankAcceleration(b.posRadius.xyz) * dt;
            v.x += (M.step.x - 1.0) * previous.x - M.step.y * previous.z;
            v.z += (M.step.x - 1.0) * previous.z + M.step.y * previous.x;
          }
          let densityRatio = b.props.x * 4.18879020478639 * r * r * r; // rho_water / rho_body = k V / dx^3
          if (USE_SHAPE_DYNAMICS && shapeOf(i) != 0u) {
            let ambient = shapeAmbientVelocity(b.posRadius.xyz, SHAPE_BOUND * r + 1.0);
            let relative = v - ambient;
            let wet = bodySurfaceForce[i * 2u].w;
            // Unresolved form drag: projected area pi*r² and mass 4/3*pi*r³*rho_body. Cd=2 is a tuned closure.
            // Relative to the surrounding liquid, with an implicit dissipative update; never a frame-rate parameter.
            v = ambient + relative / (1.0 + 0.75 * densityRatio * wet * length(relative) * dt / r);
          }
          w += inverseInertia * torque * b.props.x * dt / (1.0 + ROTATIONAL_ADDED_INERTIA * densityRatio);
          w *= max(0.0, 1.0 - ANGULAR_DAMPING * dt);
          if (USE_SHAPE_DYNAMICS && shapeOf(i) == 2u) {
            // Quadratic rotational drag (numerical closure, coefficient 16). The 2/s linear damping is unchanged.
            // D = 1/2 rho Cd A v²: NASA Glenn, Drag Equation, undated,
            // https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/ (consulted 2026-10-18).
            w /= 1.0 + 16.0 * densityRatio * length(w) * dt;
          }
        }
        let speed = length(v);
        if (speed > P.solver.y) { v *= P.solver.y / speed; }
        let spin = length(w);
        if (spin * r > P.solver.y) { w *= P.solver.y / (spin * r); }
        x = b.posRadius.xyz + v * dt;
        q = normalize(pose.orientation + 0.5 * dt * vec4f(w.x * pose.orientation.w + w.y * pose.orientation.z - w.z * pose.orientation.y,
          -w.x * pose.orientation.z + w.y * pose.orientation.w + w.z * pose.orientation.x,
          w.x * pose.orientation.y - w.y * pose.orientation.x + w.z * pose.orientation.w,
          -w.x * pose.orientation.x - w.y * pose.orientation.y - w.z * pose.orientation.z));
        if (wheel) { q = normalize(vec4f(0.0, 0.0, q.z, select(q.w, 1.0, abs(q.z) + abs(q.w) < 1e-4))); }
        pose.orientation = q;
        inverseInertia = inverseInertiaWorld(pose, r);
      }
    }
    // Walls: the deepest surface sample on each side is pushed out; restitution and friction act at that point.
    for (var a = 0; a < 3; a++) {
      if (USE_SHAPE_DYNAMICS) { continue; }
      for (var side = 0; side < 2; side++) {
        if (USE_OPEN_TOP && a == 1 && side == 1) { continue; }
        var wall = select(P.lo[a], P.hi[a], side == 1);
        var wallSpeed = 0.0;
        if (USE_WAVE_MAKER && a == 0 && side == 0) { wall = W.z; wallSpeed = W.y; }
        if (P.wallVel.w > 0.5) {
          if (a == 0 && side == 1) { wallSpeed = P.wallVel.x; }
          if (a == 2 && side == 0) { wallSpeed = P.wallVel.y; }
          if (a == 2 && side == 1) { wallSpeed = P.wallVel.z; }
        }
        let sign = select(1.0, -1.0, side == 1); // inward normal component
        if (!uniformGate(alive && !(sign * (x[a] - wall) > SHAPE_BOUND * r), lane)) { continue; }
        let hit = deepestPastWall(lane, i, q, x[a], a, sign, wall, r);
        if (hit.x > 0.0) {
          let depth = hit.x;
          let arm = sampleOffset(i, q, u32(hit.y), r);
          x[a] += sign * depth;
          let n = sign * axisUnit(a);
          w -= n * dot(w, n) * min(1.0, PIVOT_DAMPING * dt);
          let normalSpeed = dot(v + cross(w, arm), n) - sign * wallSpeed;
          if (normalSpeed < 0.0) {
            let impulse = -(1.0 + b.props.y) * normalSpeed / (1.0 + dot(n, cross(inverseInertia * cross(arm, n), arm)));
            v += impulse * n; w += inverseInertia * cross(arm, impulse * n);
            let slip = v + cross(w, arm) - n * dot(v + cross(w, arm), n);
            let slipSpeed = length(slip);
            if (slipSpeed > 1e-6) {
              let t = slip / slipSpeed;
              let friction = min(slipSpeed / (1.0 + dot(t, cross(inverseInertia * cross(arm, t), arm))), CONTACT_FRICTION * impulse);
              v -= friction * t; w -= inverseInertia * cross(arm, friction * t);
            }
          }
        }
      }
    }
    if (alive && USE_SHAPE_DYNAMICS && shapeOf(i) == SOFT_SHAPE) { pose = springBack(pose, dt); }
    if (alive) {
      b.posRadius = vec4f(x, r);
      if(USE_FIXED_OBSTACLES && !isPinnedWheel(i)) {
        // With shape dynamics the surface meets the boxes in solveShapeFixed; this sweep only keeps the centre from
        // tunnelling through a thin box (0.35 radius: inside every shape, the baked ones reach no nearer than 0.6
        // radius from their origin, before any ballast offset).
        let reach=select(select(r,SHAPE_BOUND*r,shapeOf(i)!=0u),0.35*r,USE_SHAPE_DYNAMICS);
        let contact=fixedContact(bodies[i].posRadius.xyz,x,reach);
        b.posRadius=vec4f(contact.position,r);
        let inward=dot(v,contact.normal); if(inward<0.0) { v-=inward*contact.normal; }
      }
      b.velocity = vec4f(v, 1.0);
      pose.angular = vec4f(w, pose.angular.w);
    }
    // Every lane has read bodies[i] before lane 0 replaces it.
    workgroupBarrier();
    if (alive && lane == 0u) { bodies[i] = b; poses[i] = pose; }
    storageBarrier();
  }
  if (USE_SHAPE_DYNAMICS) {
    solveShapeContacts(lane);
    return;
  }
  if (lane != 0u) { return; }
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
  if(USE_FIXED_OBSTACLES) { solveFixedBodies(); }
}
