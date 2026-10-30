// Phase 2 water renderer: world-space surface. Each frame the particles are splatted into a density volume (the same
// quadratic B-spline as the solver's P2G), blurred, and the full-screen composite traces camera rays through the glass
// tank: the free surface is the 0.5 iso-level of the normalized density, refracted and reflected with Fresnel, absorbed
// per metre of water, lit by an equirectangular HDR environment (irradiance as nine SH coefficients).
// Splashes (phase 2): solver particles outside the iso-surface are drawn as one screen-space surface (R4; as droplets
// with `?jets=0`), and visual-only diffuse particles (spray, foam, bubbles, after Ihmsen et al. 2012, simplified) are
// emitted, advected in simulated time and drawn as sprites over the composite, occluded by a per-pixel scene depth.
// World units: metres, Y up. Particle stride comes from F.tapFlags.w (vec4 units); position is first, velocity second.

struct Frame {
  view: mat4x4f,
  proj: mat4x4f,
  invView: mat4x4f,
  invProj: mat4x4f,
  eye: vec4f,         // xyz, environment loaded (1/0)
  viewport: vec4f,    // width, height, 1/width, 1/height
  particle: vec4f,    // solver grid origin xyz (m), dx (m)
  volumeMin: vec4f,   // SI corner of voxel 0, voxel size (m)
  volumeDims: vec4f,  // nx, ny, nz, iso level
  tankMin: vec4f,     // interior min (m), glass thickness (m)
  tankMax: vec4f,     // interior max (m), body slots
  absorb: vec4f,      // absorption per metre (rgb), particles
  scatter: vec4f,     // in-scattered colour (rgb), strength
  glass: vec4f,       // IOR, bevel (m), frame width (m), environment exposure
  frameColour: vec4f, // linear rgb, specular (unused since M3: the edges are glass)
  table: vec4f,       // half size x, z (m) of the textured top, table texture loaded (1/0), contact shadow strength
  floorTiles: vec4f,  // tile size (m), grout fraction, grout contrast, caustic strength
  floorColour: vec4f, // R3: tile linear rgb, grout brightness (< 0: the tile darkened by the grout contrast)
  sun: vec4f,         // direction towards the dominant light, caustic sharpness
  selection: vec4f,   // selected body slot (-1 none), display-referred sRGB accent (rim on the selected object)
  bodyField: vec4f,   // baked shapes: cells per axis, shape count, extent (radius units), loaded (1/0)
  diffuse: vec4f,     // simulated seconds since the last frame, random seed, capacity, enabled (1/0)
  gravity: vec4f,     // m/s^2, active fluid field count
  tankMotion: vec4f,  // P4: tank offset in the room (m), yaw about its vertical centre line (rad); identity when still
  sunLight: vec4f,    // P6: movable sun, linear colour x intensity; w = 1 when a scene light drives it (0: panorama only)
  dyeOrigin: vec4f,   // P6: solver dye volume (CMY + salt fractions): SI origin xyz, cell size (m)
  dyeDims: vec4f,     // cells per axis, w = 1 when the volume carries pigment or salt (0: water alone)
  materialDims: vec4f, // P7: solver material volume (R oil, G honey, B salt fractions), cells per axis; w = 1 when present
  jetCounts: vec4f,   // P10: lit jets, drawn nozzles (MAX_JETS each at most); z = 1: sprites ignore the water in front (comparison); w: R4 debug view
  // P8 Colladon, P10 nozzles: per lit jet i, [2i] nozzle position (tank frame, m) and jet radius (m), [2i + 1] initial
  // velocity (m/s) and the light intensity carried by the jet.
  jets: array<vec4f, 8>,
  // P10 nozzles: per nozzle i, [3i] where it meets the wall (tank frame, m) and tube radius (m), [3i + 1] unit direction
  // of the tube (and of the jet) and tube length (m), [3i + 2] inward normal of its wall.
  nozzles: array<vec4f, 12>,
  nozzleFlange: vec4f, // flange radius, flange thickness (m); z = 1: foam drawn as one layer (R5), 0: patch by patch;
                       // w = 1: fine bubbles drawn as one cloud (R5), 0: each as a speck
  waveMaker: vec4f,   // P10 piston: wet face offset from tank.min.x (m), plate thickness towards the wall (m), z = 1 when present
  fieldWorldLo: vec4f,
  fieldWorldHi: vec4f,
  fields: array<vec4f, 8>, // centre/range (m), signed acceleration/softening/outside-tank (SI)
  obstacleCount: vec4f, // P18: fixed boxes drawn (MAX_OBSTACLES at most)
  // P18 fixed obstacles (scene colliders, tank frame): per box i, [3i] centre (m), [3i + 1] half extents (m), [3i + 2]
  // orientation quaternion xyzw, local → tank.
  obstacles: array<vec4f, 12>,
  // M1: per object slot i, the look of its material (liquid/solidLooks.ts): [2i] roughness, metallic, transmission,
  // pattern (SOLID_PATTERNS index); [2i + 1] IOR, porosity. Zeros read as a plain plastic.
  bodyLooks: array<vec4f, 16>,
  tapModel: mat4x4f,  // P7: model → tank frame of the tap mesh (identity when no tap is placed)
  tapFlags: vec4f,    // x = 1 when the tap is drawn; w = particle stride in vec4 units
  sh: array<vec4f, 9>,
}
struct JetPaths { bounds: array<vec4f, 8>, points: array<vec4f, 100> }
@group(0) @binding(25) var<storage, read> J: JetPaths;

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> densityAcc: array<atomic<i32>>; // per voxel: weight, momentum x, y, z
@group(0) @binding(3) var volumeOut: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var volume: texture_3d<f32>;
@group(0) @binding(5) var linearSampler: sampler;
@group(0) @binding(6) var environment: texture_2d<f32>;
@group(0) @binding(7) var tableAlbedo: texture_2d<f32>;
@group(0) @binding(35) var tableSurface: texture_2d<f32>; // normal x, y (OpenGL tangent space), perceptual roughness
@group(0) @binding(36) var tableSampler: sampler;         // repeat, trilinear, anisotropic
struct Body { posRadius: vec4f, velocity: vec4f, props: vec4f, grabTarget: vec4f, colour: vec4f }
@group(0) @binding(8) var<storage, read> bodies: array<Body, 8>;
@group(0) @binding(9) var bodyDistance: texture_3d<f32>; // shapes stacked along z, signed distance in radius units
@group(0) @binding(10) var bodyMaterial: texture_3d<u32>;
@group(0) @binding(11) var clampSampler: sampler;
struct Diffuse { pos: vec4f, vel: vec4f } // xyz m, remaining life s; xyz m/s, kind (0 spray, 1 foam, 2 bubble)
@group(0) @binding(12) var<storage, read_write> diffuse: array<Diffuse>;
@group(0) @binding(13) var<storage, read_write> diffuseCursor: atomic<u32>;
@group(0) @binding(14) var sceneDepth: texture_2d<f32>;
@group(0) @binding(15) var<storage, read> diffuseRead: array<Diffuse>;
// P7 audio events: bubbles that reach the surface this frame (position xyz m, radius m), at most POP_CAPACITY per frame.
@group(0) @binding(18) var<storage, read_write> pops: array<vec4f>;
@group(0) @binding(19) var<storage, read_write> popCount: atomic<u32>;
const POP_CAPACITY = 64u;
// S2 orientations from the solver (apic3d.wgsl Pose): quaternion body frame to world, angular velocity and shape id.
struct Pose { orientation: vec4f, angular: vec4f, inverseInertia0: vec4f, inverseInertia1: vec4f, inverseInertia2: vec4f }
@group(0) @binding(16) var<storage, read> poses: array<Pose, 8>;
@group(0) @binding(17) var dye: texture_3d<f32>; // P6: R, G, B, A = cyan, magenta, yellow, salt fractions at cell centres
// P7: the tap, rasterised before the composite (linear colour, distance from the eye); the composite shows it wherever
// it is nearer than the first thing a ray would meet.
@group(0) @binding(22) var materials: texture_3d<f32>; // P7: same grid as the dye volume
@group(0) @binding(23) var oilColumnsOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(24) var oilColumns: texture_2d<f32>;
// Two indirect draws, plain then oil. Column writers agree on the same integer counts (no reduction order).
@group(0) @binding(26) var<storage, read_write> oilDraws: array<atomic<u32>>;
@group(0) @binding(20) var tapColour: texture_2d<f32>;
@group(0) @binding(21) var tapDepth: texture_2d<f32>;
fn quatRotate(q: vec4f, v: vec3f) -> vec3f { let t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
// Body-frame point (radius units) of world point p for body i.
fn bodyLocal(i: u32, p: vec3f) -> vec3f {
  let b = bodies[i];
  let q = poses[i].orientation;
  let pose = poses[i];
  let offset = vec3f(pose.inverseInertia0.w, pose.inverseInertia1.w, pose.inverseInertia2.w); // ballast: centre of mass minus centroid
  return quatRotate(vec4f(-q.xyz, select(q.w, 1.0, dot(q, q) < 0.5)), p - bodyCentre(b)) / bodyRadius(b) + offset;
}

const WATER_IOR = 1.333;
// Water: Harvey et al., "Revised Formulation for the Refractive Index of Water and Steam as a Function of
// Wavelength, Temperature, and Density", NIST / J. Phys. Chem. Ref. Data, 1998,
// https://www.nist.gov/publications/revised-formulation-refractive-index-water-and-steam-function-wavelength-temperature
// Oil: Ali et al., "Enhancing the quality and oxidative stability of sunflower oil during thermal treatment with an
// ultrasound-extracted pomegranate flower (Punica granatum L.) extract", Frontiers in Nutrition, 2026,
// https://doi.org/10.3389/fnut.2026.1797519 . Fresh sunflower oil 1.4720 at 25 C, rounded here.
// Both consulted 2026-10-22; visible-light, non-dispersive presentation approximation.
const OIL_IOR = 1.47;
const SPLAT_SCALE = 1024.0;
const MOMENTUM_SCALE = 4096.0; // fixed point of weight x velocity (m/s)
const PI = 3.141592653589793;
const MARGIN = 2; // voxels around the tank interior, as MARGIN_VOXELS in WaterRenderer.ts

// Walls and floor are mirrors for the field, so water keeps full density up to the glass and meets it flat. The volume
// starts MARGIN voxels before the tank, so the floor and the two low walls fall on voxel faces: mass and blur taps
// beyond them fold back onto the first interior voxel. The two high walls fall wherever the tank's length ends in a
// voxel (seldom a whole number of them): there each particle within GHOST_VOXELS also splats its image beyond the
// glass (folding instead left the voxel across the glass half empty, the surface dipping 6 mm along that pane, or
// doubled the one before it). The open top stays free.
const GHOST_VOXELS = 3.5; // splat reach (1.5) and blur reach (2) of a voxel next to the glass
fn foldedVoxel(c: vec3i) -> vec3i { return clamp(c, vec3i(MARGIN), vec3i(dims()) - 1); }

fn dims() -> vec3u { return vec3u(F.volumeDims.xyz); }
fn voxelIndex(c: vec3i) -> u32 { let d = dims(); return u32(c.x) + d.x * (u32(c.y) + d.y * u32(c.z)); }

// ---------- density volume ----------
@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let world = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let velocity = particles[id.x * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  // Images across the high x and z walls (both in that corner), velocity mirrored.
  let near = F.tankMax.xz - world.xz < vec2f(GHOST_VOXELS * F.volumeMin.w);
  let image = 2.0 * F.tankMax.xz - world.xz;
  for (var m = 0u; m < 4u; m++) {
    let flip = vec2<bool>((m & 1u) != 0u, (m & 2u) != 0u);
    if (any(flip & !near)) { continue; }
    let xz = select(world.xz, image, flip); let vxz = select(velocity.xz, -velocity.xz, flip);
    splatAt(vec3f(xz.x, world.y, xz.y), vec3f(vxz.x, velocity.y, vxz.y));
  }
}
fn splatAt(world: vec3f, velocity: vec3f) {
  let q = (world - F.volumeMin.xyz) / F.volumeMin.w;
  let cell = floor(q);
  let f = q - cell - 0.5;
  let w = array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let base = vec3i(cell) - 1;
  let d = vec3i(dims());
  for (var k = 0; k < 3; k++) { for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    let c = max(base + vec3i(i, j, k), vec3i(MARGIN));
    if (any(c < vec3i(0)) || any(c >= d)) { continue; }
    let weight = w[i].x * w[j].y * w[k].z;
    let slot = voxelIndex(c) * 4u;
    atomicAdd(&densityAcc[slot], i32(round(weight * SPLAT_SCALE)));
    atomicAdd(&densityAcc[slot + 1u], i32(round(weight * velocity.x * MOMENTUM_SCALE)));
    atomicAdd(&densityAcc[slot + 2u], i32(round(weight * velocity.y * MOMENTUM_SCALE)));
    atomicAdd(&densityAcc[slot + 3u], i32(round(weight * velocity.z * MOMENTUM_SCALE)));
  }}}
}

// Binomial 5x5x5 blur (about one voxel of standard deviation) of the splatted counts, normalized so that resting water
// reads 1 (8 particles per solver cell). Particle-scale noise is below the voxel and would read as a crumpled surface.
@compute @workgroup_size(4, 4, 4)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let d = dims();
  if (any(id >= d)) { return; }
  let rest = 8.0 * pow(F.volumeMin.w / F.particle.w, 3.0) * SPLAT_SCALE;
  let taps = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
  var sum = 0.0;
  var momentum = vec3f(0.0);
  for (var k = -2; k <= 2; k++) { for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
    let c = foldedVoxel(vec3i(id) + vec3i(i, j, k));
    let tap = taps[i + 2] * taps[j + 2] * taps[k + 2];
    let slot = voxelIndex(c) * 4u;
    sum += tap * f32(atomicLoad(&densityAcc[slot]));
    momentum += tap * vec3f(f32(atomicLoad(&densityAcc[slot + 1u])), f32(atomicLoad(&densityAcc[slot + 2u])), f32(atomicLoad(&densityAcc[slot + 3u])));
  }}}
  // Fluid velocity (m/s) for foam and bubbles: blurred momentum over blurred weight.
  let velocity = select(vec3f(0.0), momentum / MOMENTUM_SCALE / (sum / SPLAT_SCALE), sum > 0.01 * SPLAT_SCALE);
  textureStore(volumeOut, vec3i(id), vec4f(sum / (4096.0 * rest), velocity));
}

// ---------- environment ----------
fn shIrradiance(n: vec3f) -> vec3f {
  let b = array<f32, 9>(0.282095, 0.488603 * n.y, 0.488603 * n.z, 0.488603 * n.x, 1.092548 * n.x * n.y, 1.092548 * n.y * n.z,
    0.315392 * (3.0 * n.z * n.z - 1.0), 1.092548 * n.x * n.z, 0.546274 * (n.x * n.x - n.y * n.y));
  var e = vec3f(0.0);
  for (var k = 0; k < 9; k++) { e += F.sh[k].xyz * b[k]; }
  return max(e, vec3f(0.0));
}
fn proceduralSky(d: vec3f) -> vec3f {
  let t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  return mix(vec3f(0.55, 0.5, 0.45), vec3f(0.75, 0.82, 0.92), t) + vec3f(4.0) * smoothstep(0.92, 0.97, dot(d, normalize(F.sun.xyz)));
}
// P4: the scene is drawn in the tank's frame (the camera carries the inverse motion), so water, bodies and refraction need
// no change; the room — panorama, irradiance, sun and table — stays put and is looked up in the world frame.
fn rotateYaw(v: vec3f, angle: f32) -> vec3f {
  let c = cos(angle); let s = sin(angle);
  return vec3f(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}
fn tankCentre() -> vec3f { return vec3f(0.5 * (F.tankMin.x + F.tankMax.x), 0.0, 0.5 * (F.tankMin.z + F.tankMax.z)); }
fn toWorldDir(d: vec3f) -> vec3f { return rotateYaw(d, F.tankMotion.w); }
fn toTankDir(d: vec3f) -> vec3f { return rotateYaw(d, -F.tankMotion.w); }
fn toWorldPoint(p: vec3f) -> vec3f { return rotateYaw(p - tankCentre(), F.tankMotion.w) + tankCentre() + F.tankMotion.xyz; }
fn toTankPoint(p: vec3f) -> vec3f { return rotateYaw(p - F.tankMotion.xyz - tankCentre(), -F.tankMotion.w) + tankCentre(); }
// P6: a movable sun over the panorama: a small bright disc (seen in reflections, picked up by the bloom) and a direct
// lambert term, both in the room's frame. Off (w = 0) the image is the panorama's alone, as before.
fn sunDisc(worldDirection: vec3f) -> vec3f {
  if (F.sunLight.w < 0.5) { return vec3f(0.0); }
  return F.sunLight.rgb * 40.0 * smoothstep(0.994, 0.9985, dot(worldDirection, normalize(F.sun.xyz)));
}
fn environmentRadiance(tankDirection: vec3f) -> vec3f {
  let d = toWorldDir(tankDirection);
  if (F.eye.w < 0.5) { return proceduralSky(d); }
  let uv = vec2f(0.5 + atan2(d.x, -d.z) / (2.0 * PI), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  return textureSampleLevel(environment, linearSampler, uv, 0.0).rgb * F.glass.w + sunDisc(d);
}
// Glossy reflection: the panorama's box-filtered mip whose texel spans the GGX lobe (about alpha radians wide).
// The sun is left to the caller's analytic highlight.
fn glossyRadiance(tankDirection: vec3f, alpha: f32) -> vec3f {
  let d = toWorldDir(tankDirection);
  if (F.eye.w < 0.5) { return proceduralSky(d); }
  let uv = vec2f(0.5 + atan2(d.x, -d.z) / (2.0 * PI), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  let lod = clamp(log2(alpha * f32(textureDimensions(environment).x) / (2.0 * PI)), 0.0, f32(textureNumLevels(environment) - 1u));
  return textureSampleLevel(environment, linearSampler, uv, lod).rgb * F.glass.w;
}
fn diffuseLight(tankNormal: vec3f) -> vec3f {
  let n = toWorldDir(tankNormal);
  if (F.eye.w < 0.5) { return vec3f(0.6) + vec3f(0.5) * max(dot(n, normalize(F.sun.xyz)), 0.0); }
  return shIrradiance(n) * F.glass.w + F.sunLight.rgb * F.sunLight.w * 0.9 * max(dot(n, normalize(F.sun.xyz)), 0.0);
}

// ---------- geometry ----------
fn boxHit(origin: vec3f, direction: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let inv = 1.0 / direction;
  let t0 = (lo - origin) * inv;
  let t1 = (hi - origin) * inv;
  let tMin = min(t0, t1);
  let tMax = max(t0, t1);
  return vec2f(max(max(tMin.x, tMin.y), tMin.z), min(min(tMax.x, tMax.y), tMax.z));
}
fn outerLo() -> vec3f { return F.tankMin.xyz - F.tankMin.w; }
fn outerHi() -> vec3f { return F.tankMax.xyz + vec3f(F.tankMin.w, 0.0, F.tankMin.w); }
fn faceNormal(point: vec3f, lo: vec3f, hi: vec3f) -> vec3f {
  let distance = min(abs(point - lo), abs(hi - point));
  if (distance.x <= min(distance.y, distance.z)) { return vec3f(select(1.0, -1.0, abs(point.x - lo.x) < abs(hi.x - point.x)), 0.0, 0.0); }
  if (distance.y <= distance.z) { return vec3f(0.0, select(1.0, -1.0, abs(point.y - lo.y) < abs(hi.y - point.y)), 0.0); }
  return vec3f(0.0, 0.0, select(1.0, -1.0, abs(point.z - lo.z) < abs(hi.z - point.z)));
}
fn frameAtPoint(point: vec3f) -> bool {
  let edges = step(min(abs(point - outerLo()), abs(outerHi() - point)), vec3f(F.glass.z));
  return edges.x + edges.y + edges.z >= 2.0;
}
fn dielectricFresnel(cosine: f32, n1: f32, n2: f32) -> f32 {
  let r0 = pow((n1 - n2) / (n1 + n2), 2.0);
  return r0 + (1.0 - r0) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
}
// ---------- bodies: sphere proxies drawn as baked shapes (duck, oak cube, pebble) ----------
const SHAPE_BOUND = 1.8; // radius units from the centre of mass: every baked shape, ballast offset included, fits in it
fn bodyCentre(b: Body) -> vec3f { return F.particle.xyz + b.posRadius.xyz * F.particle.w; }
fn bodyRadius(b: Body) -> f32 { return b.posRadius.w * F.particle.w; }
fn bodyVisual(b: Body) -> u32 {
  let visual = u32(round(b.props.w));
  return select(0u, visual, F.bodyField.w > 0.5 && visual <= u32(F.bodyField.y));
}
// Signed distance in radius units at local point q; the unit sphere for visual 0.
fn shapeDistance(visual: u32, q: vec3f) -> f32 {
  if (visual == 0u) { return length(q) - 1.0; }
  let e = F.bodyField.z;
  let inside = clamp(q, vec3f(-e), vec3f(e));
  let uvw = (inside + e) / (2.0 * e);
  let halfTexel = 0.5 / F.bodyField.x;
  let w = (f32(visual - 1u) + clamp(uvw.z, halfTexel, 1.0 - halfTexel)) / F.bodyField.y;
  return textureSampleLevel(bodyDistance, clampSampler, vec3f(uvw.xy, w), 0.0).r + length(q - inside);
}
fn shapeNormal(visual: u32, q: vec3f) -> vec3f {
  if (visual == 0u) { return normalize(q); }
  let h = 0.04;
  return normalize(vec3f(shapeDistance(visual, q + vec3f(h, 0, 0)) - shapeDistance(visual, q - vec3f(h, 0, 0)),
    shapeDistance(visual, q + vec3f(0, h, 0)) - shapeDistance(visual, q - vec3f(0, h, 0)),
    shapeDistance(visual, q + vec3f(0, 0, h)) - shapeDistance(visual, q - vec3f(0, 0, h))));
}
fn sphereSpan(origin: vec3f, direction: vec3f, centre: vec3f, radius: f32) -> vec2f {
  let oc = origin - centre;
  let half_b = dot(oc, direction);
  let disc = half_b * half_b - (dot(oc, oc) - radius * radius);
  if (disc < 0.0) { return vec2f(1.0, -1.0); }
  let root = sqrt(disc);
  return vec2f(-half_b - root, -half_b + root);
}
// Nearest body along a ray: (t, index), t = 1e9 when none. Spheres analytically, shapes by bounded sphere tracing.
fn bodyHit(origin: vec3f, direction: vec3f) -> vec2f {
  var best = vec2f(1e9, -1.0);
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let visual = bodyVisual(b);
    if (visual == 0u) {
      let span = sphereSpan(origin, direction, c, r);
      if (span.x <= span.y && span.x > 1e-5 && span.x < best.x) { best = vec2f(span.x, f32(i)); }
      continue;
    }
    let span = sphereSpan(origin, direction, c, SHAPE_BOUND * r);
    if (span.x > span.y || span.y < 1e-5 || span.x >= best.x) { continue; }
    var t = max(span.x, 1e-5);
    for (var k = 0; k < 64; k++) {
      let d = shapeDistance(visual, bodyLocal(i, origin + direction * t)) * r;
      if (d < 0.0015 * r) { if (t < best.x) { best = vec2f(t, f32(i)); } break; }
      t += max(d, 0.004 * r);
      if (t > span.y || t >= best.x) { break; }
    }
  }
  return best;
}
// P10 jet nozzle: a capped tube on a capped flange, traced like the objects so that the glass and the water in front
// of it bend and tint it. Distance along a ray to a capped cylinder (base, unit axis, length, radius); 1e9 on a miss.
fn cylinderHit(origin: vec3f, direction: vec3f, base: vec3f, axis: vec3f, len: f32, radius: f32) -> f32 {
  let oc = origin - base;
  let dd = dot(direction, axis); let od = dot(oc, axis);
  let dp = direction - dd * axis; let op = oc - od * axis;
  let a = dot(dp, dp); let b = dot(dp, op); let c = dot(op, op) - radius * radius;
  var best = 1e9;
  if (a > 1e-12) {
    let disc = b * b - a * c;
    if (disc >= 0.0) {
      let t = (-b - sqrt(disc)) / a;
      let h = od + t * dd;
      if (t > 1e-5 && h >= 0.0 && h <= len) { best = t; }
    }
  }
  if (abs(dd) > 1e-9) {
    for (var k = 0; k < 2; k++) {
      let t = (f32(k) * len - od) / dd;
      let q = oc + t * direction;
      if (t > 1e-5 && t < best && length(q - dot(q, axis) * axis) <= radius) { best = t; }
    }
  }
  return best;
}
const MAX_JETS = 4u; // WaterRenderer.MAX_JETS
fn nozzleCount() -> u32 { return min(u32(F.jetCounts.y), MAX_JETS); }
fn jetCount() -> u32 { return min(u32(F.jetCounts.x), MAX_JETS); }
fn nozzleHit(origin: vec3f, direction: vec3f) -> f32 {
  var best = 1e9;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    best = min(best, cylinderHit(origin, direction, base.xyz, axis.xyz, axis.w, base.w));
    best = min(best, cylinderHit(origin, direction, base.xyz, wall.xyz, F.nozzleFlange.y, F.nozzleFlange.x));
  }
  return best;
}
// Signed distance and outward normal of a capped cylinder at p (x: distance, yzw: normal).
fn cylinderSurface(p: vec3f, base: vec3f, axis: vec3f, len: f32, radius: f32) -> vec4f {
  let q = p - base; let h = dot(q, axis); let radial = q - h * axis;
  let side = length(radial) - radius; let cap = max(-h, h - len);
  if (side > cap) { return vec4f(side, radial / max(length(radial), 1e-6)); }
  return vec4f(cap, select(-axis, axis, h > 0.5 * len));
}
fn shadeNozzle(p: vec3f, direction: vec3f) -> vec3f {
  // The surface the point lies on: the closest tube or flange of the drawn nozzles.
  var n = vec3f(0.0, 1.0, 0.0); var nearest = 1e9;
  for (var i = 0u; i < nozzleCount(); i++) {
    let base = F.nozzles[3u * i]; let axis = F.nozzles[3u * i + 1u]; let wall = F.nozzles[3u * i + 2u];
    let tube = cylinderSurface(p, base.xyz, axis.xyz, axis.w, base.w);
    let flange = cylinderSurface(p, base.xyz, wall.xyz, F.nozzleFlange.y, F.nozzleFlange.x);
    if (abs(tube.x) < nearest) { nearest = abs(tube.x); n = tube.yzw; }
    if (abs(flange.x) < nearest) { nearest = abs(flange.x); n = flange.yzw; }
  }
  // Polished chrome, as the tap (tapFs).
  return shadeSurfacePbr(n, -direction, vec3f(0.92, 0.92, 0.94), 1.0, 0.18);
}
// M2: an untextured surface lit by the panorama (its reflection blurred by the roughness) and the sun's GGX highlight,
// without shadows: the tap and the nozzles. Tank frame.
fn shadeSurfacePbr(n: vec3f, v: vec3f, colour: vec3f, metallic: f32, roughness: f32) -> vec3f {
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  let alpha = max(roughness * roughness, 0.002);
  let f0 = mix(vec3f(0.04), colour, metallic);
  let specular = envBrdf(f0, roughness, nv);
  var result = colour * (1.0 - metallic) * (1.0 - specular) * ambientLight(n) + glossyRadiance(reflect(-v, n), alpha) * specular;
  if (F.sunLight.w > 0.5) {
    let l = lightDirection(); let h = normalize(l + v);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
    result += F.sunLight.rgb * 0.9 * (colour * (1.0 - metallic) * (1.0 - fresnel) * max(dot(n, l), 0.0) + PI * fresnel * ggxLobe(n, v, l, alpha));
  }
  return result;
}
// P10 wave maker: a vertical plate across the tank's left end, its wet face at tank.min.x + offset; the space behind it
// is prescribed solid (no water to draw). Light grey acrylic, matte with a touch of gloss.
fn plateLo() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x - F.waveMaker.y, F.tankMin.y, F.tankMin.z); }
fn plateHi() -> vec3f { return vec3f(F.tankMin.x + F.waveMaker.x, F.tankMax.y, F.tankMax.z); }
fn plateHit(origin: vec3f, direction: vec3f) -> f32 {
  if (F.waveMaker.z < 0.5) { return 1e9; }
  let t = boxHit(origin, direction, plateLo(), plateHi());
  return select(1e9, t.x, t.y > max(t.x, 0.0) && t.x > 1e-5);
}
fn shadePlate(p: vec3f, direction: vec3f) -> vec3f {
  var n = faceNormal(p, plateLo(), plateHi());
  if (dot(n, direction) > 0.0) { n = -n; }
  let gloss = dielectricFresnel(max(dot(-direction, n), 0.0), 1.0, 1.49) * 0.5;
  return vec3f(0.78, 0.8, 0.82) * diffuseLight(n) * (1.0 - gloss) + environmentRadiance(reflect(direction, n)) * gloss;
}
// P18 fixed obstacles: oriented boxes of the scene (a sand beach), drawn only inside the tank. A ray that starts inside
// one (it crossed the glass into the sand) sees its cut at the glass.
const MAX_OBSTACLES = 4u;
fn quatConj(q: vec4f) -> vec4f { return vec4f(-q.xyz, q.w); }
fn obstacleLocal(i: u32, p: vec3f) -> vec3f { return quatRotate(quatConj(F.obstacles[3u * i + 2u]), p - F.obstacles[3u * i].xyz); }
fn obstacleHit(origin: vec3f, direction: vec3f) -> f32 {
  var best = 1e9;
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    let q = quatConj(F.obstacles[3u * i + 2u]);
    let half = F.obstacles[3u * i + 1u].xyz;
    let t = boxHit(obstacleLocal(i, origin), quatRotate(q, direction), -half, half);
    if (t.y > max(t.x, 0.0)) { best = min(best, max(t.x, 1e-5)); }
  }
  return best;
}
fn insideObstacle(p: vec3f, margin: f32) -> i32 {
  for (var i = 0u; i < min(u32(F.obstacleCount.x), MAX_OBSTACLES); i++) {
    if (all(abs(obstacleLocal(i, p)) <= F.obstacles[3u * i + 1u].xyz + margin)) { return i32(i); }
  }
  return -1;
}
fn shadeObstacle(i: u32, p: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  let half = F.obstacles[3u * i + 1u].xyz;
  let q = obstacleLocal(i, p);
  let slack = half - abs(q);
  var n: vec3f;
  if (min(slack.x, min(slack.y, slack.z)) > 0.6 * F.volumeMin.w) { n = faceNormal(p, F.tankMin.xyz, F.tankMax.xyz); } // the cut at the glass
  else {
    var local = vec3f(0.0, 0.0, sign(q.z));
    if (slack.x <= min(slack.y, slack.z)) { local = vec3f(sign(q.x), 0.0, 0.0); } else if (slack.y <= slack.z) { local = vec3f(0.0, sign(q.y), 0.0); }
    n = quatRotate(F.obstacles[3u * i + 2u], local);
  }
  if (dot(n, direction) > 0.0) { n = -n; }
  // Sand: warm grains, darker once wet (below the water it was drawn through).
  let grain = 0.85 + 0.3 * valueNoise(p * 900.0);
  let albedo = vec3f(0.78, 0.66, 0.47) * grain * select(1.0, 0.62, inWater);
  let light = diffuseLight(n) * select(1.0, caustic(p), inWater);
  return albedo * light;
}
fn solidHit(origin: vec3f, direction: vec3f) -> f32 { return min(plateHit(origin, direction), obstacleHit(origin, direction)); }
fn shadeSolid(p: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  let i = insideObstacle(p, 1e-3);
  if (i >= 0 && !(F.waveMaker.z > 0.5 && all(p >= plateLo() - 1e-4) && all(p <= plateHi() + 1e-4))) { return shadeObstacle(u32(i), p, direction, inWater); }
  return shadePlate(p, direction);
}
// Soft visibility of the light from p through the bodies (penumbra from the closest approach along the ray). A
// transparent object lets most of the light through (its focusing is not drawn).
fn bodyShadow(p: vec3f, light: vec3f) -> f32 { return bodyShadowExcept(p, light, 0xffffffffu); }
fn bodyShadowExcept(p: vec3f, light: vec3f, skip: u32) -> f32 {
  var visibility = 1.0;
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || i == skip) { continue; }
    let clear = 0.7 * bodyLookOf(i).transmission;
    var seen = 1.0;
    let c = bodyCentre(b);
    let r = bodyRadius(b);
    let span = sphereSpan(p, light, c, 2.0 * SHAPE_BOUND * r);
    if (span.x > span.y || span.y <= 0.0) { continue; }
    let visual = bodyVisual(b);
    var t = max(span.x, 0.002);
    for (var k = 0; k < 32; k++) {
      let d = shapeDistance(visual, bodyLocal(i, p + light * t)) * r;
      seen = min(seen, clamp(4.0 * d / t, 0.0, 1.0));
      if (d < 0.001 * r) { seen = 0.0; break; }
      t += max(d, 0.01 * r);
      if (t > span.y) { break; }
    }
    visibility = min(visibility, max(seen, clear));
  }
  return visibility;
}
fn hash3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn valueNoise(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), u.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), u.x), u.y),
    mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), u.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
// M1 look of an object's material. An object of no material keeps the pattern its baked shape names (oak, stone).
const BAKED_PATTERN = 255u;
struct Look { roughness: f32, metallic: f32, transmission: f32, pattern: u32, ior: f32, porosity: f32 }
fn bodyLookOf(i: u32) -> Look {
  let a = F.bodyLooks[2u * i]; let b = F.bodyLooks[2u * i + 1u];
  if (b.x < 1.0) { return Look(0.5, 0.0, 0.0, BAKED_PATTERN, 1.5, 0.0); }
  return Look(a.x, a.y, a.z, u32(round(a.w)), b.x, b.y);
}
// What a pattern paints at a point: albedo (or F0 for a metal), roughness, and a bump (gradient of the relief, in body
// radii per radius, body frame) that tilts the normal.
struct Surface { albedo: vec3f, roughness: f32, bump: vec3f }
// Material of a shape point: 0 duck body (scene colour), 1 beak, 2 eye, 3 oak (scene colour, rings), 4 stone (scene colour, grain).
// A sphere carries the pattern of its material; q is in body radii, body frame.
fn shapeSurface(b: Body, look: Look, visual: u32, q: vec3f) -> Surface {
  let scale = bodyRadius(b) / 0.025; // patterns are authored for a 2.5 cm ball: q x scale is in 2.5 cm units
  var pattern = look.pattern;
  var beak = 0.0; var eye = 0.0;
  if (visual != 0u) {
    // M4: the parts' boundaries (beak, eyes) follow the trilinear half-level of each part's indicator over the eight
    // nearest cells, a smooth curve, instead of the cells' staircase.
    let n = i32(F.bodyField.x);
    let g = (q + F.bodyField.z) / (2.0 * F.bodyField.z) * F.bodyField.x - 0.5;
    let corner = vec3i(floor(g)); let f = g - floor(g);
    var nearest = 0u; var nearestWeight = -1.0;
    for (var c = 0u; c < 8u; c++) {
      let o = vec3i(i32(c & 1u), i32((c >> 1u) & 1u), i32(c >> 2u));
      let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1) * select(1.0 - f.z, f.z, o.z == 1);
      let cell = clamp(corner + o, vec3i(0), vec3i(n - 1));
      let id = textureLoad(bodyMaterial, cell + vec3i(0, 0, i32(visual - 1u) * n), 0).r;
      beak += select(0.0, w, id == 1u); eye += select(0.0, w, id == 2u);
      if (w > nearestWeight) { nearestWeight = w; nearest = id; }
    }
    // The oak cube's and the pebble's baked parts paint them only when the object has no material (an aluminium cube
    // has the oak cube's shape).
    if (pattern == BAKED_PATTERN) { pattern = select(select(0u, 5u, nearest == 4u), 2u, nearest == 3u); }
  }
  let p = q * scale;
  var surface = Surface(b.colour.rgb, look.roughness, vec3f(0.0));
  if (pattern >= 1u && pattern <= 3u) { surface = woodSurface(b.colour.rgb, p, pattern, look.roughness); }
  else if (pattern == 4u) { surface = corkSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 5u) { surface = graniteSurface(b.colour.rgb, p, look.roughness); }
  else if (pattern == 6u) { surface = iceSurface(b.colour.rgb, p, look.roughness); }
  let toBeak = smoothstep(0.4, 0.6, beak); let toEye = smoothstep(0.4, 0.6, eye);
  surface = Surface(mix(surface.albedo, vec3f(0.9, 0.28, 0.03), toBeak), mix(surface.roughness, 0.35, toBeak), surface.bump * (1.0 - toBeak));
  return Surface(mix(surface.albedo, vec3f(0.01), toEye), mix(surface.roughness, 0.15, toEye), surface.bump * (1.0 - toEye));
}
// Fractal value noise, four octaves (0..1).
fn fbm(p: vec3f) -> f32 {
  var sum = 0.0; var amplitude = 0.5; var q = p;
  for (var i = 0; i < 4; i++) { sum += amplitude * valueNoise(q); q = q * 2.03 + vec3f(1.7, 9.2, 4.1); amplitude *= 0.5; }
  return sum / 0.9375;
}
// Gradient of valueNoise(p * frequency) per unit of p, by forward differences (a bump from the noise as relief).
fn noiseSlope(p: vec3f, frequency: f32) -> vec3f {
  let q = p * frequency; let h = 0.25; let c = valueNoise(q);
  return (vec3f(valueNoise(q + vec3f(h, 0, 0)), valueNoise(q + vec3f(0, h, 0)), valueNoise(q + vec3f(0, 0, h))) - c) / h * frequency;
}
// Wood cut from a trunk whose axis runs along the body's z, off to one side: growth rings (pale earlywood, darker
// latewood) wobbling with the grain, fibres stretched along it, scattered pores; oak adds the flecks of its rays.
// Ring spacing and contrast by species (visual choices): pine wide and contrasted, oak finer with rays, balsa faint.
// Latewood is denser and a little glossier; pores are open and rougher.
fn woodSurface(base: vec3f, q: vec3f, species: u32, roughness: f32) -> Surface {
  let spacing = select(select(0.16, 0.11, species == 2u), 0.2, species == 3u);
  let contrast = select(select(0.42, 0.3, species == 2u), 0.1, species == 3u);
  let warped = q + 0.3 * (vec3f(fbm(q * vec3f(1.3, 1.3, 0.35)), fbm(q * vec3f(1.3, 1.3, 0.35) + 7.1), 0.0) - 0.5);
  let radius = length(warped.xy - vec2f(1.6, -2.2));
  let ring = fract(radius / spacing + 0.35 * fbm(q * vec3f(4.0, 4.0, 0.8)));
  let latewood = smoothstep(0.62, 0.9, ring) * (1.0 - smoothstep(0.9, 1.0, ring));
  let fibres = valueNoise(q * vec3f(70.0, 70.0, 3.0)) * 0.6 + valueNoise(q * vec3f(160.0, 160.0, 6.0)) * 0.4;
  let pores = smoothstep(0.82, 0.9, valueNoise(q * vec3f(110.0, 110.0, 9.0))) * select(0.35, 0.6, species == 2u);
  var tone = mix(1.1, 1.0 - contrast, latewood) * (0.9 + 0.2 * fibres) * (1.0 - pores * 0.5);
  if (species == 2u) { // medullary rays: thin pale flecks across the rings
    let ray = smoothstep(0.93, 0.98, valueNoise(vec3f(atan2(warped.y + 2.2, warped.x - 1.6) * 60.0, radius * 6.0, q.z * 2.0)));
    tone *= 1.0 + 0.25 * ray;
  }
  // Latewood is a little redder than earlywood.
  let colour = base * tone * mix(vec3f(1.0), vec3f(1.04, 0.94, 0.86), latewood * contrast * 2.0);
  // Relief: the grain raised across the fibres (a sanded, not polished, surface).
  let grain = noiseSlope(q * vec3f(1.0, 1.0, 0.05), 70.0) * 0.0015;
  return Surface(colour, clamp(roughness * mix(1.0, 0.8, latewood) + 0.15 * pores, 0.05, 1.0), grain);
}
// Cork: a mottle of cells, dark lenticel pits sunk into the surface.
fn corkSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let mottle = fbm(q * 6.0);
  let pits = smoothstep(0.78, 0.86, valueNoise(q * 22.0));
  let colour = base * mix(0.78, 1.12, mottle) * (1.0 - 0.45 * pits) * (0.92 + 0.16 * valueNoise(q * 90.0));
  return Surface(colour, roughness, noiseSlope(q, 22.0) * 0.012 + noiseSlope(q, 90.0) * 0.002);
}
// Granite: grains of three minerals, quartz (grey, glassy), feldspar (the stone's tint, pinkish) and biotite (black),
// a few millimetres across, over a fine grain. Quartz and biotite take a polish the feldspar does not; each grain
// stands a little proud of its neighbours.
fn graniteSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let grain = valueNoise(q * 30.0) * 0.7 + valueNoise(q * 75.0) * 0.3;
  let mineral = valueNoise(q * 18.0 + 3.3);
  let quartz = smoothstep(0.58, 0.64, mineral); let biotite = smoothstep(0.74, 0.78, grain);
  var colour = base * vec3f(1.45, 1.3, 1.25);                     // feldspar, pinkish grey
  colour = mix(colour, vec3f(0.55, 0.56, 0.58), quartz);          // quartz, glassy grey
  colour = mix(colour, vec3f(0.03, 0.03, 0.035), biotite);        // biotite, black flecks
  let relief = noiseSlope(q, 30.0) * 0.006 + noiseSlope(q + 3.3, 18.0) * 0.004;
  return Surface(colour * (0.9 + 0.2 * valueNoise(q * 140.0)), roughness * mix(1.0, 0.55, max(quartz, biotite)), relief);
}
// Ice: clear, with a frost that roughens it in patches (its colour is the tint of the clear ice, its body transmits).
fn iceSurface(base: vec3f, q: vec3f, roughness: f32) -> Surface {
  let frost = smoothstep(0.45, 0.75, fbm(q * 3.0));
  return Surface(base, mix(roughness, 0.45, frost), noiseSlope(q, 12.0) * 0.004 * frost);
}

// ---------- water field ----------
fn density(p: vec3f) -> f32 {
  let uvw = (p - F.volumeMin.xyz) / (F.volumeMin.w * F.volumeDims.xyz);
  return textureSampleLevel(volume, clampSampler, uvw, 0.0).r;
}
fn wet(p: vec3f) -> bool { return density(p) > F.volumeDims.w; }
// Outward normal of the water (pointing to decreasing density).
fn waterNormal(p: vec3f) -> vec3f {
  let h = F.volumeMin.w;
  let g = vec3f(density(p + vec3f(h, 0, 0)) - density(p - vec3f(h, 0, 0)), density(p + vec3f(0, h, 0)) - density(p - vec3f(0, h, 0)),
    density(p + vec3f(0, 0, h)) - density(p - vec3f(0, 0, h)));
  let length2 = dot(g, g);
  return select(vec3f(0.0, 1.0, 0.0), -g / sqrt(length2), length2 > 1e-12);
}
// First crossing of the iso-level along [0, limit], leaving water if `inWater`, entering it otherwise; -1 if none.
fn marchSurface(origin: vec3f, direction: vec3f, limit: f32, inWater: bool) -> f32 {
  let stepMetres = 0.5 * F.volumeMin.w;
  var previous = 0.0;
  for (var i = 1u; i < 1024u; i++) {
    let t = min(f32(i) * stepMetres, limit);
    if (wet(origin + direction * t) != inWater) {
      var lo = previous; var hi = t;
      for (var k = 0; k < 6; k++) {
        let mid = 0.5 * (lo + hi);
        if (wet(origin + direction * mid) != inWater) { hi = mid; } else { lo = mid; }
      }
      return hi;
    }
    if (t >= limit) { break; }
    previous = t;
  }
  return -1.0;
}
// The oil tracer samples the already two-voxel-blurred density once per voxel, with the same six
// bisections. The half-voxel marcher above remains the exact path for every oil-free frame.
fn marchOilSurface(origin: vec3f, direction: vec3f, limit: f32, inWater: bool) -> f32 {
  let stepMetres = F.volumeMin.w;
  var previous = 0.0;
  for (var i = 1u; i < 1024u; i++) {
    let t = min(f32(i) * stepMetres, limit);
    if (wet(origin + direction * t) != inWater) {
      var lo = previous; var hi = t;
      for (var k = 0; k < 6; k++) {
        let mid = 0.5 * (lo + hi);
        if (wet(origin + direction * mid) != inWater) { hi = mid; } else { lo = mid; }
      }
      return hi;
    }
    if (t >= limit) { break; }
    previous = t;
  }
  return -1.0;
}
// P16c: one invocation per material column, once per frame. The topmost majority-oil sheet's lower
// iso-fraction crossing is linearly interpolated between cell centres. No extra density-volume traversal.
// A height field cannot represent overhangs or multiple oil sheets: only the upper sheet is used for optics.
@compute @workgroup_size(8, 8)
fn buildOilColumns(@builtin(global_invocation_id) id: vec3u) {
  let d = vec3u(F.materialDims.xyz);
  if (id.x >= d.x || id.y >= d.z) { return; }
  var previous = 0.0; var height = 0.0; var found = false;
  for (var y = 0u; y < d.y; y++) {
    let oil = textureLoad(materials, vec3i(i32(id.x), i32(y), i32(id.y)), 0).r;
    if (oil > 0.5 && previous <= 0.5) {
      height = F.dyeOrigin.y + (f32(y) - 0.5 + (0.5 - previous) / max(oil - previous, 1e-6)) * F.dyeOrigin.w;
      found = true;
    }
    previous = oil;
  }
  textureStore(oilColumnsOut, vec2i(id.xy), vec4f(height, select(0.0, 1.0, found), 0.0, 0.0));
  if (found) { atomicStore(&oilDraws[0], 0u); atomicStore(&oilDraws[4], 3u); }
}
fn oilColumn(p: vec3f) -> vec2f {
  return textureSampleLevel(oilColumns, clampSampler, (p.xz - F.dyeOrigin.xz) / (F.dyeOrigin.w * F.materialDims.xz), 0.0).rg;
}
fn oilAt(p: vec3f) -> bool { return materialsAt(p).r > 0.5; }
fn phaseIor(p: vec3f) -> f32 { return select(WATER_IOR, OIL_IOR, oilAt(p)); }
// Three safeguarded secants of the column surface. Reject dry columns and crossings at the free surface.
fn oilCrossing(origin: vec3f, direction: vec3f, limit: f32) -> f32 {
  let end = origin + direction * limit;
  let a = oilColumn(origin); let b = oilColumn(end);
  var lo = 0.0; var hi = limit; var flo = origin.y - a.x; var fhi = end.y - b.x;
  if (a.y < 0.99 || b.y < 0.99 || flo * fhi >= 0.0) { return -1.0; }
  for (var k = 0; k < 3; k++) {
    let t = mix(lo, hi, clamp(flo / (flo - fhi), 0.05, 0.95));
    let p = origin + direction * t; let column = oilColumn(p); let f = p.y - column.x;
    if (column.y < 0.99) { return -1.0; }
    if (f * flo > 0.0) { lo = t; flo = f; } else { hi = t; fhi = f; }
  }
  let t = mix(lo, hi, clamp(flo / (flo - fhi), 0.0, 1.0));
  let p = origin + direction * t;
  if (t < 0.1 * F.volumeMin.w || !wet(p)) { return -1.0; }
  return t;
}
// Match the normal to the column surface actually intersected: its height and four 2D neighbours replace
// six trilinear material-volume samples. Missing neighbouring columns extend the local height at the edge.
fn oilNormal(p: vec3f) -> vec3f {
  let h = 0.5 * F.dyeOrigin.w; let centre = oilColumn(p).x;
  let xp = oilColumn(p + vec3f(h, 0, 0)); let xm = oilColumn(p - vec3f(h, 0, 0));
  let zp = oilColumn(p + vec3f(0, 0, h)); let zm = oilColumn(p - vec3f(0, 0, h));
  let dx = (select(centre, xp.x, xp.y >= 0.99) - select(centre, xm.x, xm.y >= 0.99)) / (2.0 * h);
  let dz = (select(centre, zp.x, zp.y >= 0.99) - select(centre, zm.x, zm.y >= 0.99)) / (2.0 * h);
  return normalize(vec3f(dx, -1.0, dz));
}
// Exact unpolarised Fresnel for liquid/liquid, including total internal reflection. The existing air/glass
// Schlick approximation remains untouched.
fn liquidFresnel(cosine: f32, n1: f32, n2: f32) -> f32 {
  let c = clamp(cosine, 0.0, 1.0); let sin2 = (n1 / n2) * (n1 / n2) * (1.0 - c * c);
  if (sin2 >= 1.0) { return 1.0; }
  let ct = sqrt(1.0 - sin2);
  let rs = (n1 * c - n2 * ct) / max(n1 * c + n2 * ct, 1e-8);
  let rp = (n2 * c - n1 * ct) / max(n2 * c + n1 * ct, 1e-8);
  return 0.5 * (rs * rs + rp * rp);
}
// Water height above a floor point (column march refined by bisection), for the caustic estimate.
fn columnHeight(x: f32, z: f32) -> f32 {
  let stepMetres = 0.5 * F.volumeMin.w;
  let inside = clamp(vec2f(x, z), F.tankMin.xz + 0.5 * F.volumeMin.w, F.tankMax.xz - 0.5 * F.volumeMin.w);
  var lo = F.tankMin.y + 0.25 * F.volumeMin.w;
  for (var i = 0u; i < 256u; i++) {
    let hi = lo + stepMetres;
    if (hi >= F.tankMax.y) { return F.tankMax.y; }
    if (!wet(vec3f(inside.x, hi, inside.y))) {
      var a = lo; var b = hi;
      for (var k = 0; k < 8; k++) {
        let mid = 0.5 * (a + b);
        if (wet(vec3f(inside.x, mid, inside.y))) { a = mid; } else { b = mid; }
      }
      return 0.5 * (a + b);
    }
    lo = hi;
  }
  return lo;
}

// ---------- shading ----------
fn tiles(p: vec3f) -> vec3f {
  let cell = fract(p.xz / F.floorTiles.x);
  let border = F.floorTiles.y;
  let tile = step(border, cell.x) * step(border, cell.y) * step(cell.x, 1.0 - border) * step(cell.y, 1.0 - border);
  let grout = select(vec3f(F.floorColour.w), F.floorColour.rgb * (1.0 - F.floorTiles.z), F.floorColour.w < 0.0);
  return mix(grout, F.floorColour.rgb, tile);
}
// R2 caustics on the tank floor, by differential area (Evan Wallace, WebGL Water): a grid over the water surface, its
// vertices refracted along the sun (Snell, 1 / 1.333) and rasterised where they meet the floor, each fragment carrying
// the area its triangle had under a flat surface over the area it covers now. The surface is the rendered one (the
// density iso-level and its normal) tilted by the R1 ripples at their true slopes: millimetre ripples focus within
// centimetres, so the floor 18 cm down sees sharp filaments. r = light relative to a flat surface, g = coverage.
@group(0) @binding(34) var causticMap: texture_2d<f32>;
struct CausticVertex { @builtin(position) clip: vec4f, @location(0) flat: vec2f, @location(1) bent: vec2f, @location(2) valid: f32 }
fn floorClip(xz: vec2f) -> vec4f {
  let uv = (xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz);
  return vec4f(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y, 0.0, 1.0);
}
@vertex
fn causticVs(@builtin(vertex_index) index: u32) -> CausticVertex {
  // Two triangles per grid quad; the grid has CAUSTIC_STRIDE ripple texels per vertex.
  let columns = u32(ceil(R.grid.x / CAUSTIC_STRIDE));
  let quad = index / 6u; let corner = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[index % 6u];
  let cell = vec2u(quad % (columns - 1u), quad / (columns - 1u)) + corner;
  let xz = clamp(F.tankMin.xz + vec2f(cell) * CAUSTIC_STRIDE * R.domain.z, F.tankMin.xz, F.tankMax.xz);
  // A vertex with no refracted ray stays in place and voids its triangles (a far vertex would smear them across the floor).
  let away = CausticVertex(floorClip(xz), xz, xz, 0.0);
  let incoming = -lightDirection();
  if (incoming.y > -1e-3) { return away; }
  let level = columnHeight(xz.x, xz.y);
  if (level <= F.tankMin.y + F.volumeMin.w) { return away; }
  let p = vec3f(xz.x, level, xz.y);
  // Within a cell and a half of the glass the volume's surface bends towards the wall (thinner particle density there),
  // which would draw a bright line along every pane: the surface is taken level there.
  let wall = min(min(xz.x - F.tankMin.x, F.tankMax.x - xz.x), min(xz.y - F.tankMin.z, F.tankMax.z - xz.y));
  var n = normalize(mix(vec3f(0.0, 1.0, 0.0), waterNormal(p), smoothstep(0.5 * F.volumeMin.w, 1.5 * F.volumeMin.w, wall)));
  if (R.grid.w > 0.5) { n = levelNormal(p, n); let slope = rippleSlope(p, n); n = normalize(n + vec3f(-slope.x, 0.0, -slope.y)); }
  let straight = refract(incoming, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR);
  let depth = level - F.tankMin.y;
  let flatHit = xz + straight.xz * (depth / -straight.y);
  let bent = refract(incoming, n, 1.0 / WATER_IOR);
  let hit = xz + bent.xz * (depth / max(-bent.y, 1e-3));
  // Steep or breaking water spreads its triangles over the whole floor (and costs its whole fill); its light is left
  // out, the vertex kept where a flat surface would send it.
  if (n.y <= 0.5 || bent.y > -1e-3 || distance(hit, flatHit) > CAUSTIC_REACH_METRES) { return CausticVertex(floorClip(flatHit), flatHit, flatHit, 0.0); }
  return CausticVertex(floorClip(hit), flatHit, hit, 1.0);
}
const CAUSTIC_STRIDE = 2.0;
const CAUSTIC_REACH_METRES = 0.015;
@fragment
fn causticFs(v: CausticVertex) -> @location(0) vec4f {
  let before = abs(dpdx(v.flat).x * dpdy(v.flat).y - dpdx(v.flat).y * dpdy(v.flat).x);
  let after = abs(dpdx(v.bent).x * dpdy(v.bent).y - dpdx(v.bent).y * dpdy(v.bent).x);
  if (v.valid < 0.999) { discard; }
  return vec4f(min(before / max(after, 1e-14), CAUSTIC_MAX), 1.0, 0.0, 0.0);
}
const CAUSTIC_MAX = 12.0;
// Light on floor point p relative to a flat surface, mixed by the caustic strength (the panorama's light, without a
// sun). Floor not reached through the top surface (along the far wall, where the sun comes in through the glass) is
// lit as under flat water.
fn caustic(p: vec3f) -> f32 { return mix(1.0, causticLight(p), F.floorTiles.w); }
// The sun's light alone on floor point p relative to a flat surface (full strength: the focusing is physical). Four
// bilinear taps 0.6 texel off centre (a tent about two texels wide): focused triangles smaller than a texel otherwise
// leave a speckle.
fn causticLight(p: vec3f) -> f32 {
  if (F.floorTiles.w <= 0.0) { return 1.0; }
  let uv = (p.xz - F.tankMin.xz) / (F.tankMax.xz - F.tankMin.xz);
  let o = 0.6 / vec2f(textureDimensions(causticMap));
  let c = 0.25 * (textureSampleLevel(causticMap, clampSampler, uv + vec2f(o.x, o.y), 0.0) + textureSampleLevel(causticMap, clampSampler, uv + vec2f(-o.x, o.y), 0.0)
    + textureSampleLevel(causticMap, clampSampler, uv + vec2f(o.x, -o.y), 0.0) + textureSampleLevel(causticMap, clampSampler, uv - o, 0.0));
  return c.r + max(1.0 - c.g, 0.0);
}
// R3: light on the tank floor. With a sun, the panorama's irradiance is the ambient term (occluded at the foot of the
// objects) and the sun the direct one, which alone the water focuses into caustics and the objects shadow. Without one
// (the panorama alone), its light is modulated as a whole.
fn floorLight(p: vec3f, inWater: bool) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  let occlusion = bodyOcclusion(p, up);
  if (F.sunLight.w < 0.5) { return diffuseLight(up) * occlusion * select(1.0, caustic(p), inWater) * mix(0.4, 1.0, bodyShadow(p, lightDirection())); }
  let incoming = -lightDirection();
  // Under water the sun arrives refracted by the flat surface (the caustic map holds the departures from it).
  let arriving = select(incoming, refract(incoming, up, 1.0 / WATER_IOR), inWater && incoming.y < -1e-3);
  let direct = F.sunLight.rgb * 0.9 * max(-arriving.y, 0.0) * bodyShadow(p, lightDirection()) * select(1.0, causticLight(p), inWater);
  return shIrradiance(toWorldDir(up)) * F.glass.w * occlusion + direct;
}
// Ambient occlusion of the objects, as spheres (closed-form cosine-weighted solid angle, as in WebGL Water's sphere).
fn bodyOcclusion(p: vec3f, n: vec3f) -> f32 { return bodyOcclusionExcept(p, n, 0xffffffffu); }
fn bodyOcclusionExcept(p: vec3f, n: vec3f, skip: u32) -> f32 {
  var occlusion = 0.0;
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5 || i == skip) { continue; }
    let toCentre = bodyCentre(b) - p; let d2 = max(dot(toCentre, toCentre), 1e-8); let r = bodyRadius(b);
    occlusion += r * r / d2 * max(dot(n, toCentre) * inverseSqrt(d2), 0.0);
  }
  return clamp(1.0 - occlusion, 0.2, 1.0);
}
// M3: the tank's edges are glass seen along a pane, through centimetres of it: what lies behind (the room from inside,
// the tank's interior from outside), tinted green by the iron of soda-lime glass, and the reflection of the room.
// Absorption per metre of float glass: a visual choice of its colour, not a measurement.
const GLASS_EDGE_ABSORB = vec3f(9.0, 2.2, 6.0);
fn shadeEdge(behind: vec3f, normal: vec3f, direction: vec3f) -> vec3f {
  let fresnel = dielectricFresnel(dot(-direction, normal), 1.0, F.glass.x);
  return mix(behind * exp(-GLASS_EDGE_ABSORB * 0.06), environmentRadiance(reflect(direction, normal)), max(fresnel, 0.08));
}
// M2 split-sum environment term without its table: Karis's fit, "Physically Based Shading on Mobile" (2014).
fn envBrdf(f0: vec3f, roughness: f32, nv: f32) -> vec3f {
  let r = roughness * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let ab = vec2f(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}
// GGX lobe with the height-correlated Smith visibility, times n.l, without its Fresnel factor.
fn ggxLobe(n: vec3f, v: vec3f, l: vec3f, alpha: f32) -> f32 {
  let nl = dot(n, l);
  if (nl <= 0.0) { return 0.0; }
  let nv = max(dot(n, v), 1e-4);
  let a2 = alpha * alpha;
  let nh = max(dot(n, normalize(l + v)), 0.0);
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  return d * 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2)) * nl;
}
// Ambient light on a tank-frame normal: the panorama's irradiance (no sun).
fn ambientLight(tankNormal: vec3f) -> vec3f {
  if (F.eye.w < 0.5) { return vec3f(0.6); }
  return shIrradiance(toWorldDir(tankNormal)) * F.glass.w;
}
// World normal of body `index` at point (a world point on its surface), with its pattern's bump.
fn bodyNormal(index: u32, visual: u32, q: vec3f, bump: vec3f) -> vec3f {
  let orientation = poses[index].orientation;
  let local = shapeNormal(visual, q);
  return quatRotate(select(orientation, vec4f(0.0, 0.0, 0.0, 1.0), dot(orientation, orientation) < 0.5), normalize(local - (bump - dot(bump, local) * local)));
}
// M2: an object lit as metal or dielectric by its material's look (GGX, Smith, Schlick): the panorama's reflection blurred
// by the roughness, the sun's highlight and its shadow from the other objects, the panorama's irradiance occluded by
// them and by the floor. Under water the reflectance is that of the material against water (a plastic nearly loses its
// sheen there). Porous materials darken where wet; out of the water a wet film makes them glossy.
fn shadeBody(index: u32, point: vec3f, direction: vec3f, inWater: bool) -> vec3f {
  let b = bodies[index];
  let look = bodyLookOf(index);
  let visual = bodyVisual(b);
  let q = bodyLocal(index, point);
  let surface = shapeSurface(b, look, visual, q);
  let n = bodyNormal(index, visual, q, surface.bump);
  let v = -direction;
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  let wetness = look.porosity * select(0.0, 1.0, inWater || wet(point + n * 0.5 * F.volumeMin.w));
  let albedo = surface.albedo * (1.0 - 0.45 * wetness);
  let roughness = mix(surface.roughness, 0.12, select(wetness, 0.0, inWater));
  let alpha = max(roughness * roughness, 0.002);
  let outsideIor = select(1.0, WATER_IOR, inWater);
  let f0 = mix(vec3f(pow((look.ior - outsideIor) / (look.ior + outsideIor), 2.0)), albedo, look.metallic);
  let specular = envBrdf(f0, roughness, nv);
  // Light: under water the sun arrives refracted by a flat surface.
  let l = lightDirection();
  let arriving = select(-l, refract(-l, vec3f(0.0, 1.0, 0.0), 1.0 / WATER_IOR), inWater && l.y > 1e-3);
  let toSun = -arriving;
  let occlusion = bodyOcclusionExcept(point, n, index) * (1.0 - 0.6 * max(-n.y, 0.0) * exp(-3.0 * (point.y - F.tankMin.y) / bodyRadius(b)));
  var colour = albedo * (1.0 - look.metallic) * (1.0 - specular) * ambientLight(n) * occlusion
    + glossyRadiance(reflect(direction, n), alpha) * specular * occlusion;
  if (F.sunLight.w > 0.5 || F.eye.w < 0.5) {
    let sun = select(vec3f(0.5), F.sunLight.rgb, F.eye.w > 0.5) * 0.9 * bodyShadowExcept(point + n * 1e-3, toSun, index);
    let h = normalize(toSun + v);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(v, h), 0.0, 1.0), 5.0);
    colour += sun * (albedo * (1.0 - look.metallic) * (1.0 - fresnel) * max(dot(n, toSun), 0.0) + PI * fresnel * ggxLobe(n, v, toSun, alpha));
  }
  // G7 selection: a rim of the interface accent on the object itself, so it follows its shape, rotation and refraction.
  if (f32(index) == F.selection.x) {
    let accent = pow(F.selection.yzw, vec3f(2.2));
    colour += accent / max(max(accent.r, accent.g), max(accent.b, 1e-3)) * 1.6 * pow(1.0 - nv, 4.0);
  }
  return colour;
}
// M3: a ray through a transparent ball (glass, ice): reflected at entry, refracted in, absorbed along the chord (the
// object's colour is the tint of 3 cm of it), refracted out (or reflected inside once more on total internal
// reflection). The ray carries on outside, in the medium it came from.
struct BallRay { origin: vec3f, direction: vec3f, reflected: vec3f, transmittance: vec3f }
fn throughBall(index: u32, p: vec3f, direction: vec3f, inWater: bool) -> BallRay {
  let b = bodies[index];
  let look = bodyLookOf(index);
  let c = bodyCentre(b); let r = bodyRadius(b);
  let q = bodyLocal(index, p);
  let surface = shapeSurface(b, look, 0u, q);
  let n = bodyNormal(index, 0u, q, surface.bump);
  let outsideIor = select(1.0, WATER_IOR, inWater);
  let alpha = max(surface.roughness * surface.roughness, 0.002);
  let entry = liquidFresnel(dot(-direction, n), outsideIor, look.ior);
  var reflected = glossyRadiance(reflect(direction, n), alpha) * entry;
  if (F.sunLight.w > 0.5) {
    let toSun = lightDirection();
    reflected += F.sunLight.rgb * 0.9 * PI * entry * ggxLobe(n, -direction, toSun, alpha) * bodyShadowExcept(p, toSun, index);
  }
  let absorption = -log(clamp(surface.albedo, vec3f(0.02), vec3f(1.0))) / 0.03;
  var d = normalize(refract(direction, n, outsideIor / look.ior));
  var at = p;
  var transmittance = vec3f(1.0 - entry);
  for (var bounce = 0; bounce < 2; bounce++) {
    let chord = max(sphereSpan(at, d, c, r).y, 0.0);
    transmittance *= exp(-absorption * chord);
    at = at + d * chord;
    let inward = normalize(c - at);
    let leaving = refract(d, inward, look.ior / outsideIor);
    if (dot(leaving, leaving) > 1e-8) {
      transmittance *= 1.0 - liquidFresnel(dot(d, -inward), look.ior, outsideIor);
      return BallRay(at + leaving * 1e-4 * r, normalize(leaving), reflected, transmittance);
    }
    d = reflect(d, inward);
  }
  return BallRay(at + d * 1e-4 * r, d, reflected, transmittance);
}
fn lightDirection() -> vec3f { return toTankDir(normalize(F.sun.xyz)); } // tank frame
// Closed-form cosine-weighted solid angle of the tank box seen from a table point: soft contact shadow.
fn boxPlaneOcclusion(receiver: vec3f, lo: vec3f, hi: vec3f) -> f32 {
  var corners: array<vec3f, 8>;
  var directions: array<vec3f, 8>;
  for (var i = 0u; i < 8u; i++) {
    corners[i] = vec3f(select(lo.x, hi.x, (i & 1u) != 0u), select(lo.y, hi.y, (i & 2u) != 0u), select(lo.z, hi.z, (i & 4u) != 0u));
    directions[i] = normalize(corners[i] - receiver);
  }
  let faces = array<vec4u, 6>(vec4u(0,4,6,2), vec4u(1,3,7,5), vec4u(0,1,5,4), vec4u(2,6,7,3), vec4u(0,2,3,1), vec4u(4,5,7,6));
  let normals = array<vec3f, 6>(vec3f(-1,0,0),vec3f(1,0,0),vec3f(0,-1,0),vec3f(0,1,0),vec3f(0,0,-1),vec3f(0,0,1));
  var integral = 0.0;
  for (var face = 0u; face < 6u; face++) {
    if (dot(receiver - corners[faces[face][0]], normals[face]) <= 0.0) { continue; }
    for (var edge = 0u; edge < 4u; edge++) {
      let a = directions[faces[face][edge]];
      let b = directions[faces[face][(edge + 1u) % 4u]];
      let area = cross(a, b); let sine = length(area);
      if (sine > 1e-7) { integral += atan2(sine, dot(a, b)) * area.y / sine; }
    }
  }
  return clamp(-integral / 6.283185307179586, 0.0, 1.0);
}
const TABLE_TILE = 1.5; // m, the scanned wood's physical size (environment/assets/SOURCE.json)
struct TableSample { albedo: vec3f, normal: vec3f, roughness: f32 }
// Scanned oak at world point p of the top, filtered over the pixel's footprint there: a cone of one pixel's angle at the
// distance travelled, stretched by 1/cos along the ray's ground direction (anisotropic filtering does the rest).
// The grain runs along the table's long side (x): u = z, v = -x keeps the tangent frame right-handed about +y.
fn sampleTable(p: vec3f, distance: f32, direction: vec3f) -> TableSample {
  if (F.table.z < 0.5) { return TableSample(vec3f(0.45, 0.32, 0.2), vec3f(0.0, 1.0, 0.0), 0.5); }
  let uv = vec2f(p.z, -p.x) / TABLE_TILE;
  let width = distance * 2.0 * F.viewport.w / F.proj[1][1];
  let ground = direction.xz / max(length(direction.xz), 1e-6);
  let major = ground * width / max(abs(direction.y), 0.03);
  let minor = vec2f(-ground.y, ground.x) * width;
  let ddx = vec2f(major.y, -major.x) / TABLE_TILE;
  let ddy = vec2f(minor.y, -minor.x) / TABLE_TILE;
  let surface = textureSampleGrad(tableSurface, tableSampler, uv, ddx, ddy);
  let xy = surface.xy * 2.0 - 1.0;
  let normal = normalize(vec3f(xy.y, sqrt(max(1.0 - dot(xy, xy), 0.0)), xy.x));
  return TableSample(textureSampleGrad(tableAlbedo, tableSampler, uv, ddx, ddy).rgb, normal, surface.z);
}
// GGX with the height-correlated Smith visibility (Heitz 2014, "Understanding the Masking-Shadowing Function in
// Microfacet-Based BRDFs", JCGT 3(2)), times n.l: the sun's highlight on the varnish per unit of its irradiance.
fn ggxSpecular(n: vec3f, v: vec3f, l: vec3f, alpha: f32) -> f32 {
  let nl = dot(n, l);
  if (nl <= 0.0) { return 0.0; }
  let nv = max(dot(n, v), 1e-4);
  let h = normalize(l + v);
  let a2 = alpha * alpha;
  let nh = max(dot(n, h), 0.0);
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  let visibility = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
  return d * visibility * dielectricFresnel(max(dot(v, h), 0.0), 1.0, 1.5) * nl;
}
// Table top (textured within its extent) or the environment.
fn outside(tankOrigin: vec3f, tankDirection: vec3f) -> vec3f {
  let tableY = F.tankMin.y - F.tankMin.w;
  let origin = toWorldPoint(tankOrigin);
  let direction = toWorldDir(tankDirection);
  if (direction.y < -1e-4) {
    let t = (tableY - origin.y) / direction.y;
    let p = origin + direction * t;
    if (t > 0.0 && all(abs(p.xz) <= F.table.xy)) {
      let top = sampleTable(p, length(tankOrigin - F.eye.xyz) + t, direction);
      let receiver = toTankPoint(p); // the tank and its objects cast their shadows in the tank's frame
      let occlusion = 1.0 - F.table.w * boxPlaneOcclusion(receiver, outerLo(), outerHi());
      let shadow = occlusion * mix(0.35, 1.0, bodyShadow(receiver, lightDirection()));
      let v = -direction;
      let alpha = max(top.roughness * top.roughness, 0.002);
      let fresnel = dielectricFresnel(max(dot(top.normal, v), 0.0), 1.0, 1.5);
      var colour = top.albedo * diffuseLight(toTankDir(top.normal)) * shadow * (1.0 - fresnel)
        + glossyRadiance(toTankDir(reflect(direction, top.normal)), alpha) * fresnel * occlusion;
      // diffuseLight's sun term is albedo x 0.9 x sunLight x n.l, an irradiance of 0.9 pi sunLight.
      if (F.sunLight.w > 0.5) { colour += F.sunLight.rgb * (0.9 * PI) * ggxSpecular(top.normal, v, normalize(F.sun.xyz), alpha) * shadow; }
      return colour;
    }
  }
  return environmentRadiance(tankDirection);
}

struct PaneRay { origin: vec3f, direction: vec3f, reflection: vec3f, reflectance: f32 }
// A parallel pane of the prescribed thickness: refract in, cross, refract out. Bevelled normal near the edges.
fn throughPane(point: vec3f, direction: vec3f, lo: vec3f, hi: vec3f, incidentIor: f32, outgoingIor: f32, inset: f32) -> PaneRay {
  var flat = faceNormal(point, lo, hi);
  let core = clamp(point, lo + (1.0 - abs(flat)) * inset + F.glass.y, hi - (1.0 - abs(flat)) * inset - F.glass.y);
  var normal = normalize(point - core + flat * 1e-6);
  if (dot(normal, direction) > 0.0) { normal = -normal; flat = -flat; }
  let glassDirection = refract(direction, normal, incidentIor / F.glass.x);
  let reflection = reflect(direction, normal);
  let distance = F.tankMin.w / max(abs(dot(glassDirection, flat)), 1e-4);
  var outgoing = refract(glassDirection, flat, F.glass.x / outgoingIor);
  var reflectance = 1.0;
  if (dot(outgoing, outgoing) > 1e-8) {
    let entry = dielectricFresnel(dot(-direction, normal), incidentIor, F.glass.x);
    let exit = dielectricFresnel(dot(-glassDirection, flat), F.glass.x, outgoingIor);
    reflectance = entry + (1.0 - entry) * exit;
  } else { outgoing = reflection; }
  return PaneRay(point + glassDirection * distance + outgoing * 1e-4, outgoing, reflection, reflectance);
}

// A ray inside the tank interior: alternate water/air spans through the field, then floor, body, pane or open top.
fn traceInterior(start: vec3f, startDirection: vec3f, startInWater: bool) -> vec3f {
  var origin = start;
  var direction = startDirection;
  var inWater = startInWater;
  var colour = vec3f(0.0);
  var throughput = vec3f(1.0);
  let nudge = 0.6 * F.volumeMin.w;
  if (startInWater) { meetWater(start); }
  for (var event = 0; event < 6; event++) {
    let box = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
    let body = bodyHit(origin, direction);
    let nozzle = nozzleHit(origin, direction);
    let plate = solidHit(origin, direction);
    let limit = max(0.0, min(box.y, min(body.x, min(nozzle, plate))));
    let t = marchSurface(origin, direction, limit, inWater);
    let travelled = select(limit, t, t >= 0.0);
    if (inWater) {
      let transmission = select(exp(-F.absorb.rgb * travelled), exp(-opticalDepth(origin, direction, travelled)), F.dyeDims.w > 0.5 || F.materialDims.w > 0.5);
      colour += throughput * F.scatter.rgb * F.scatter.w * (1.0 - transmission.g);
      if (jetCount() > 0u) { colour += throughput * jetLight(origin, direction, travelled); }
      throughput *= transmission;
    } else if (jetCount() > 0u) { colour += throughput * jetThreads(origin, direction, travelled); }
    if (t >= 0.0) {
      let p = origin + direction * t;
      let outward = rippledNormal(p, waterNormal(p));
      if (!inWater) { meetWater(p); }
      let facing = select(outward, -outward, inWater);
      let n1 = select(1.0, WATER_IOR, inWater);
      let n2 = select(WATER_IOR, 1.0, inWater);
      let refracted = refract(direction, facing, n1 / n2);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, facing); origin = p + direction * nudge; continue; }
      let fresnel = dielectricFresnel(dot(-direction, facing), n1, n2);
      if (!inWater) { colour += throughput * fresnel * environmentRadiance(reflect(direction, facing)); }
      throughput *= 1.0 - fresnel;
      direction = normalize(refracted);
      inWater = !inWater;
      origin = p + direction * nudge;
      continue;
    }
    let p = origin + direction * limit;
    if (plate <= min(body.x, nozzle) && plate <= box.y + 1e-4) { return colour + throughput * shadeSolid(p, direction, inWater); }
    if (nozzle < body.x && nozzle <= box.y + 1e-4) { return colour + throughput * shadeNozzle(p, direction); }
    if (body.y >= 0.0 && body.x <= box.y) {
      if (bodyLookOf(u32(body.y)).transmission > 0.5 && bodyVisual(bodies[u32(body.y)]) == 0u) {
        let ball = throughBall(u32(body.y), p, direction, inWater);
        colour += throughput * ball.reflected; throughput *= ball.transmittance;
        origin = ball.origin; direction = ball.direction;
        continue;
      }
      return colour + throughput * shadeBody(u32(body.y), p, direction, inWater);
    }
    if (p.y <= F.tankMin.y + 1e-4) { return colour + throughput * tiles(p) * floorLight(p, inWater); }
    if (p.y >= F.tankMax.y - 1e-4) { return colour + throughput * outside(p, direction); }
    let pane = throughPane(p, direction, F.tankMin.xyz, F.tankMax.xyz, n1Of(inWater), 1.0, 0.0);
    if (frameAtPoint(pane.origin)) { return colour + throughput * shadeEdge(outside(pane.origin, direction), -faceNormal(pane.origin, outerLo(), outerHi()), direction); }
    colour += throughput * pane.reflectance * environmentRadiance(pane.reflection);
    return colour + throughput * (1.0 - pane.reflectance) * outside(pane.origin, pane.direction);
  }
  return colour + throughput * environmentRadiance(direction);
}
fn traceOilInterior(start: vec3f, startDirection: vec3f, startInWater: bool) -> vec3f {
  var origin = start;
  var direction = startDirection;
  var inWater = startInWater;
  var colour = vec3f(0.0);
  var throughput = vec3f(1.0);
  let nudge = 0.6 * F.volumeMin.w;
  if (startInWater) { meetWater(start); }
  for (var event = 0; event < 6; event++) {
    let box = boxHit(origin, direction, F.tankMin.xyz, F.tankMax.xyz);
    let body = bodyHit(origin, direction);
    let nozzle = nozzleHit(origin, direction);
    let plate = solidHit(origin, direction);
    let limit = max(0.0, min(box.y, min(body.x, min(nozzle, plate))));
    var oilDistance = -1.0;
    if (inWater) { oilDistance = oilCrossing(origin, direction, limit); }
    // Truncate the existing density march at the material boundary. Each liquid cell is still visited only once.
    var t = marchOilSurface(origin, direction, select(limit, oilDistance, oilDistance >= 0.0), inWater);
    let phaseBoundary = oilDistance >= 0.0 && t < 0.0;
    if (phaseBoundary) { t = oilDistance; }
    let travelled = select(limit, t, t >= 0.0);
    if (inWater) {
      let transmission = select(exp(-F.absorb.rgb * travelled), exp(-opticalDepth(origin, direction, travelled)), F.dyeDims.w > 0.5 || F.materialDims.w > 0.5);
      colour += throughput * F.scatter.rgb * F.scatter.w * (1.0 - transmission.g);
      if (jetCount() > 0u) { colour += throughput * jetLight(origin, direction, travelled); }
      throughput *= transmission;
    } else if (jetCount() > 0u) { colour += throughput * jetThreads(origin, direction, travelled); }
    if (t >= 0.0) {
      let p = origin + direction * t;
      if (phaseBoundary) {
        var normal = oilNormal(p); if (dot(direction, normal) > 0.0) { normal = -normal; }
        let inOil = oilAt(origin); let n1 = select(WATER_IOR, OIL_IOR, inOil); let n2 = select(OIL_IOR, WATER_IOR, inOil);
        let bent = refract(direction, normal, n1 / n2);
        if (dot(bent, bent) < 1e-8) {
          direction = reflect(direction, normal); origin = p + direction * (0.1 * nudge); continue;
        }
        let r = liquidFresnel(dot(-direction, normal), n1, n2);
        colour += throughput * r * environmentRadiance(reflect(direction, normal)); throughput *= 1.0 - r;
        direction = normalize(bent); origin = p + direction * (0.1 * nudge); continue;
      }
      let outward = rippledNormal(p, waterNormal(p));
      if (!inWater) { meetWater(p); }
      let facing = select(outward, -outward, inWater);
      let ior = phaseIor(p - outward * nudge);
      let n1 = select(1.0, ior, inWater);
      let n2 = select(ior, 1.0, inWater);
      let refracted = refract(direction, facing, n1 / n2);
      if (dot(refracted, refracted) < 1e-8) { direction = reflect(direction, facing); origin = p + direction * nudge; continue; }
      let fresnel = dielectricFresnel(dot(-direction, facing), n1, n2);
      if (!inWater) { colour += throughput * fresnel * environmentRadiance(reflect(direction, facing)); }
      throughput *= 1.0 - fresnel;
      direction = normalize(refracted);
      inWater = !inWater;
      origin = p + direction * nudge;
      continue;
    }
    let p = origin + direction * limit;
    if (plate <= min(body.x, nozzle) && plate <= box.y + 1e-4) { return colour + throughput * shadeSolid(p, direction, inWater); }
    if (nozzle < body.x && nozzle <= box.y + 1e-4) { return colour + throughput * shadeNozzle(p, direction); }
    if (body.y >= 0.0 && body.x <= box.y) {
      if (bodyLookOf(u32(body.y)).transmission > 0.5 && bodyVisual(bodies[u32(body.y)]) == 0u) {
        let ball = throughBall(u32(body.y), p, direction, inWater);
        colour += throughput * ball.reflected; throughput *= ball.transmittance;
        origin = ball.origin; direction = ball.direction;
        continue;
      }
      return colour + throughput * shadeBody(u32(body.y), p, direction, inWater);
    }
    if (p.y <= F.tankMin.y + 1e-4) { return colour + throughput * tiles(p) * floorLight(p, inWater); }
    if (p.y >= F.tankMax.y - 1e-4) { return colour + throughput * outside(p, direction); }
    let pane = throughPane(p, direction, F.tankMin.xyz, F.tankMax.xyz, select(1.0, phaseIor(p - direction * nudge), inWater), 1.0, 0.0);
    if (frameAtPoint(pane.origin)) { return colour + throughput * shadeEdge(outside(pane.origin, direction), -faceNormal(pane.origin, outerLo(), outerHi()), direction); }
    colour += throughput * pane.reflectance * environmentRadiance(pane.reflection);
    return colour + throughput * (1.0 - pane.reflectance) * outside(pane.origin, pane.direction);
  }
  return colour + throughput * environmentRadiance(direction);
}
fn n1Of(inWater: bool) -> f32 { return select(1.0, WATER_IOR, inWater); }
// In-scattered glow of the guided light along a water segment (eight samples; the jet is thin, the segment short).
fn jetLight(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  var glow = 0.0;
  for (var j = 0u; j < jetCount(); j++) {
    if (!jetNear(j, origin, direction, travelled)) { continue; }
    for (var i = 0u; i < 8u; i++) { glow += jetGlowOf(j, origin + direction * (f32(i) + 0.5) / 8.0 * travelled); }
  }
  return vec3f(1.0, 0.95, 0.8) * glow * travelled / 8.0 * 60.0;
}
// P10: several jets at once. Their arcs are searched on flight times up to JET_FLIGHT_SECONDS; a segment far from the
// box of an arc (enlarged by three jet radii) skips that jet, so four jets cost little more than one where they are not.
const JET_FLIGHT_SECONDS = 1.2;
fn jetBoxLo(j: u32) -> vec3f {
  if (F.gravity.w > 0.0) { return J.bounds[2u * j].xyz; }
  let n = F.jets[2u * j].xyz; let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let T = JET_FLIGHT_SECONDS;
  let end = n + v * T + 0.5 * g * T * T;
  // Per axis, the arc's extreme lies at an end or at its vertex t = -v / g, when that falls inside the flight.
  let tv = clamp(select(vec3f(0.0), -v / select(g, vec3f(1.0), abs(g) <= vec3f(1e-6)), abs(g) > vec3f(1e-6)), vec3f(0.0), vec3f(T));
  let vertex = n + v * tv + 0.5 * g * tv * tv;
  return max(min(min(n, end), vertex), F.tankMin.xyz) - vec3f(3.0 * F.jets[2u * j].w);
}
fn jetBoxHi(j: u32) -> vec3f {
  if (F.gravity.w > 0.0) { return J.bounds[2u * j + 1u].xyz; }
  let n = F.jets[2u * j].xyz; let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let T = JET_FLIGHT_SECONDS;
  let end = n + v * T + 0.5 * g * T * T;
  let tv = clamp(select(vec3f(0.0), -v / select(g, vec3f(1.0), abs(g) <= vec3f(1e-6)), abs(g) > vec3f(1e-6)), vec3f(0.0), vec3f(T));
  let vertex = n + v * tv + 0.5 * g * tv * tv;
  return min(max(max(n, end), vertex), F.tankMax.xyz) + vec3f(3.0 * F.jets[2u * j].w);
}
fn jetNear(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> bool {
  let span = boxHit(origin, direction, jetBoxLo(j), jetBoxHi(j));
  return span.y >= max(span.x, 0.0) && span.x <= travelled;
}
fn jetThreads(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  var colour = vec3f(0.0);
  for (var j = 0u; j < jetCount(); j++) {
    if (jetNear(j, origin, direction, travelled)) { colour += jetThread(j, origin, direction, travelled); }
  }
  return colour;
}

// The jet in the air is thinner than the density volume resolves (about two cells): the lit thread is drawn from the
// parabola itself. Nearest approach between the ray's air span and the parabola (sampled on the flight time, then
// refined), so a thin bright arc never falls between ray samples. The glow leaks along the arc as in jetGlow.
fn jetThread(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  if (F.gravity.w > 0.0) { return curvedJetThread(j, origin, direction, travelled); }
  let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let n = F.jets[2u * j].xyz; let r = F.jets[2u * j].w;
  var best = 1e9; var bestT = 0.0;
  for (var i = 0u; i <= 24u; i++) {
    let t = f32(i) * 0.05;
    let q = n + v * t + 0.5 * g * t * t;
    if (q.y < F.tankMin.y) { break; }
    let d = distance(q, origin + direction * clamp(dot(q - origin, direction), 0.0, travelled));
    if (d < best) { best = d; bestT = t; }
  }
  var lo = max(bestT - 0.05, 0.0); var hi = bestT + 0.05;
  for (var k = 0u; k < 8u; k++) {
    let m1 = mix(lo, hi, 0.382); let m2 = mix(lo, hi, 0.618);
    let q1 = n + v * m1 + 0.5 * g * m1 * m1; let q2 = n + v * m2 + 0.5 * g * m2 * m2;
    let d1 = distance(q1, origin + direction * clamp(dot(q1 - origin, direction), 0.0, travelled));
    let d2 = distance(q2, origin + direction * clamp(dot(q2 - origin, direction), 0.0, travelled));
    if (d1 < d2) { hi = m2; } else { lo = m1; }
  }
  let t = 0.5 * (lo + hi);
  let q = n + v * t + 0.5 * g * t * t;
  let d = distance(q, origin + direction * clamp(dot(q - origin, direction), 0.0, travelled));
  let water = min(1.0, density(q) / F.volumeDims.w); // only where the jet's water has arrived
  let core = 1.0 - smoothstep(0.4 * r, 1.0 * r, d);   // the water thread, lit from inside
  let halo = 1.0 - smoothstep(r, 3.0 * r, d);          // light leaking at the thread's breaks
  return vec3f(1.0, 0.9, 0.7) * (core * 0.9 + halo * 0.05) * water * exp(-t * 1.5) * F.jets[2u * j + 1u].w;
}

// P16: piecewise-linear path, integrated once per force/nozzle change on the CPU. Segment distances keep the thin
// thread continuous between samples. With no fluid field the original analytical parabola remains untouched.
fn curvedJetThread(j: u32, origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  var bestSquared = 1e18; var bestTime = 0.0; var bestPoint = F.jets[2u * j].xyz;
  for (var i = 0u; i < 24u; i++) {
    let a = J.points[j * 25u + i]; let b = J.points[j * 25u + i + 1u]; let edge = b.xyz - a.xyz;
    let e2 = dot(edge, edge); if (e2 < 1e-12) { continue; }
    // Conservative sphere around the segment's three-radius halo: skip distant segments before the divisions.
    let centre = 0.5 * (a.xyz + b.xyz);
    let separation = centre - (origin + direction * clamp(dot(centre - origin, direction), 0.0, travelled));
    let radius = F.jets[2u * j].w;
    if (dot(separation, separation) > 0.5 * e2 + 18.0 * radius * radius) { continue; }
    let along = dot(edge, direction); let offset = a.xyz - origin;
    var t = clamp((along * dot(direction, offset) - dot(edge, offset)) / max(e2 - along * along, 1e-12), 0.0, 1.0);
    var rayT = clamp(dot(a.xyz + t * edge - origin, direction), 0.0, travelled);
    t = clamp(dot(origin + rayT * direction - a.xyz, edge) / e2, 0.0, 1.0);
    let q = a.xyz + t * edge;
    rayT = clamp(dot(q - origin, direction), 0.0, travelled);
    let delta = q - (origin + rayT * direction); let d2 = dot(delta, delta);
    if (d2 < bestSquared) { bestSquared = d2; bestTime = mix(a.w, b.w, t); bestPoint = q; }
  }
  let best = sqrt(bestSquared);
  let r = F.jets[2u * j].w;
  let core = 1.0 - smoothstep(0.4 * r, r, best);
  let halo = 1.0 - smoothstep(r, 3.0 * r, best);
  return vec3f(1.0, 0.9, 0.7) * (core * 0.9 + halo * 0.05) * min(1.0, density(bestPoint) / F.volumeDims.w)
    * exp(-bestTime * 1.5) * F.jets[2u * j + 1u].w;
}
fn curvedJetGlow(j: u32, p: vec3f) -> f32 {
  if (any(p < J.bounds[2u * j].xyz) || any(p > J.bounds[2u * j + 1u].xyz)) { return 0.0; }
  var bestSquared = 1e18; var bestTime = 0.0;
  for (var i = 0u; i < 24u; i++) {
    let a = J.points[j * 25u + i]; let b = J.points[j * 25u + i + 1u]; let edge = b.xyz - a.xyz;
    let t = clamp(dot(p - a.xyz, edge) / max(dot(edge, edge), 1e-12), 0.0, 1.0);
    let delta = p - (a.xyz + t * edge); let d2 = dot(delta, delta);
    if (d2 < bestSquared) { bestSquared = d2; bestTime = mix(a.w, b.w, t); }
  }
  let best = sqrt(bestSquared);
  let r = F.jets[2u * j].w;
  return (1.0 - smoothstep(0.6 * r, 1.4 * r, best)) * exp(-bestTime * 1.5) * F.jets[2u * j + 1u].w;
}

// P6 ink: subtractive pigments. Absorption per metre at full concentration (visual choice, no measured ink): each
// pigment removes mostly its complementary channel. Salt is tinted by its own pigment in the scene, not here.
const INK_CYAN = vec3f(28.0, 4.0, 1.0);
const INK_MAGENTA = vec3f(3.5, 28.0, 5.0);
const INK_YELLOW = vec3f(0.8, 3.0, 28.0);
fn dyeAt(p: vec3f) -> vec4f {
  let uvw = (p - F.dyeOrigin.xyz) / (F.dyeOrigin.w * F.dyeDims.xyz);
  return textureSampleLevel(dye, clampSampler, uvw, 0.0);
}
// P7 liquids as absorption per metre at full fraction (visual choices from their look, not spectrophotometry):
// sunflower oil is a clear yellow, honey a deep amber; salt water is colourless (its scene dye shows it).
const OIL_ABSORB = vec3f(0.6, 1.6, 7.0);
const HONEY_ABSORB = vec3f(2.0, 9.0, 24.0);
fn materialsAt(p: vec3f) -> vec4f {
  let uvw = (p - F.dyeOrigin.xyz) / (F.dyeOrigin.w * F.materialDims.xyz);
  return textureSampleLevel(materials, clampSampler, uvw, 0.0);
}
// P8 Colladon: light guided in the jet by total internal reflection. The jet is the parabola from the nozzle under
// gravity; a water point within the jet radius of it scatters the light that entered at the nozzle, attenuated along the
// arc (the glow fades as the beam leaks at the jet's breaks). The nearest parabola point is found by a short search on the
// flight time t: p(t) = nozzle + v t + g t² / 2.
fn jetGlow(p: vec3f) -> f32 {
  var glow = 0.0;
  for (var j = 0u; j < jetCount(); j++) {
    if (all(p >= jetBoxLo(j)) && all(p <= jetBoxHi(j))) { glow += jetGlowOf(j, p); }
  }
  return glow;
}
fn jetGlowOf(j: u32, p: vec3f) -> f32 {
  if (F.gravity.w > 0.0) { return curvedJetGlow(j, p); }
  let v = F.jets[2u * j + 1u].xyz; let g = F.gravity.xyz; let n = F.jets[2u * j].xyz; let r = F.jets[2u * j].w;
  if (r <= 0.0) { return 0.0; }
  var best = 1e9; var bestT = 0.0;
  for (var i = 0u; i <= 24u; i++) {
    let t = f32(i) * 0.05;
    let q = n + v * t + 0.5 * g * t * t;
    let d = distance(p, q);
    if (d < best) { best = d; bestT = t; }
  }
  // Refine between the neighbouring samples.
  var lo = max(bestT - 0.05, 0.0); var hi = bestT + 0.05;
  for (var k = 0u; k < 8u; k++) {
    let m1 = mix(lo, hi, 0.382); let m2 = mix(lo, hi, 0.618);
    let d1 = distance(p, n + v * m1 + 0.5 * g * m1 * m1); let d2 = distance(p, n + v * m2 + 0.5 * g * m2 * m2);
    if (d1 < d2) { hi = m2; } else { lo = m1; }
  }
  let t = 0.5 * (lo + hi);
  let d = distance(p, n + v * t + 0.5 * g * t * t);
  let inside = 1.0 - smoothstep(0.6 * r, 1.4 * r, d);
  return inside * exp(-t * 1.5) * F.jets[2u * j + 1u].w;
}
// Optical depth of a water segment: water absorption plus the pigments and liquids met along it (midpoint samples,
// one per cell).
fn opticalDepth(origin: vec3f, direction: vec3f, travelled: f32) -> vec3f {
  let step = F.dyeOrigin.w;
  let count = clamp(u32(ceil(travelled / step)), 1u, 64u);
  let ds = travelled / f32(count);
  var depth = F.absorb.rgb * travelled;
  for (var i = 0u; i < count; i++) {
    let p = origin + direction * (f32(i) + 0.5) * ds;
    if (F.dyeDims.w > 0.5) {
      let c = dyeAt(p);
      depth += (INK_CYAN * c.r + INK_MAGENTA * c.g + INK_YELLOW * c.b) * ds;
    }
    if (F.materialDims.w > 0.5) {
      let m = materialsAt(p);
      depth += (OIL_ABSORB * m.r + HONEY_ABSORB * m.g) * ds;
    }
  }
  return depth;
}


@vertex
fn fullscreenVs(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  var points = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(points[v], 0.0, 1.0);
}

// Depth target: x = distance to the first opaque thing (a body, the floor, the table, the tap), y = distance to the
// first water the camera ray meets (a surface from the air, or the glass when the ray enters water through a pane);
// 1e6 for none. Spray, drops and foam hide behind the water in front of them, as the composite has drawn it.
struct CompositeOut { @location(0) colour: vec4f, @location(1) depth: vec2f }
var<private> firstWater: f32 = 1e6;
fn meetWater(p: vec3f) { firstWater = min(firstWater, distance(F.eye.xyz, p)); }
// Distance along the camera ray to the first thing a sprite cannot be seen through: a body, the tank floor, the table.
fn opaqueDepth(eye: vec3f, direction: vec3f) -> f32 {
  var depth = min(min(min(bodyHit(eye, direction).x, nozzleHit(eye, direction)), solidHit(eye, direction)), 1e6);
  if (direction.y < -1e-4) {
    let floor = (F.tankMin.y - eye.y) / direction.y;
    let p = eye + direction * floor;
    if (floor > 0.0 && all(p.xz >= F.tankMin.xz) && all(p.xz <= F.tankMax.xz)) { depth = min(depth, floor); }
  }
  let worldEye = toWorldPoint(eye); let worldDirection = toWorldDir(direction);
  if (worldDirection.y < -1e-4) {
    let table = (F.tankMin.y - F.tankMin.w - worldEye.y) / worldDirection.y;
    if (table > 0.0) { depth = min(depth, table); }
  }
  return depth;
}
@fragment
fn compositeFs(@builtin(position) fragment: vec4f) -> CompositeOut {
  var depthOut = opaqueDepth(F.eye.xyz, cameraDirection(fragment.xy));
  if (F.tapFlags.x > 0.5) { depthOut = min(depthOut, textureLoad(tapDepth, vec2i(fragment.xy), 0).x); } // sprites hide behind the tap
  let colour = compositeColour(fragment);
  return CompositeOut(colour, vec2f(depthOut, select(firstWater, 1e6, eyeInTank())));
}
fn cameraDirection(pixel: vec2f) -> vec3f {
  let ndc = vec2f(pixel.x * F.viewport.z * 2.0 - 1.0, 1.0 - pixel.y * F.viewport.w * 2.0);
  let farWorld = F.invView * (F.invProj * vec4f(ndc, 1.0, 1.0));
  return normalize(farWorld.xyz / farWorld.w - F.eye.xyz);
}
// Where the camera ray enters the tank's interior, and what it gathered before: the interior is traced once per pixel
// (a second call site of the tracer would double the composite's code). An edge seen from outside lets the interior
// through when the ray goes on into it.
struct Entry { colour: vec3f, weight: f32, origin: vec3f, direction: vec3f, inWater: bool, traced: bool, edge: bool, normal: vec3f }
fn cameraEntry(fragment: vec4f, oil: bool) -> Entry {
  let ndc = vec2f(fragment.x * F.viewport.z * 2.0 - 1.0, 1.0 - fragment.y * F.viewport.w * 2.0);
  let farWorld = F.invView * (F.invProj * vec4f(ndc, 1.0, 1.0));
  let direction = normalize(farWorld.xyz / farWorld.w - F.eye.xyz);
  let eye = F.eye.xyz;
  var entry = Entry(vec3f(0.0), 1.0, eye, direction, false, false, false, vec3f(0.0));
  // P6: the eye inside the tank (diving): the interior trace starts at the eye, in water or in the air above it.
  if (all(eye > F.tankMin.xyz) && all(eye < F.tankMax.xyz)) { entry.inWater = wet(eye); entry.traced = true; return entry; }
  let outer = boxHit(eye, direction, outerLo(), outerHi());
  if (F.tapFlags.x > 0.5) {
    let tapAt = textureLoad(tapDepth, vec2i(fragment.xy), 0).x;
    let first = select(opaqueDepth(eye, direction), outer.x, outer.x > 0.0 && outer.x < outer.y);
    if (tapAt < first) { entry.colour = textureLoad(tapColour, vec2i(fragment.xy), 0).rgb; return entry; }
  }
  if (!(outer.x > 0.0 && outer.x < outer.y)) { entry.colour = outside(eye, direction); return entry; }
  let point = eye + direction * outer.x;
  let flat = faceNormal(point, outerLo(), outerHi());
  if (frameAtPoint(point)) {
    let inner = boxHit(point, direction, F.tankMin.xyz, F.tankMax.xyz);
    if (inner.y <= max(inner.x, 0.0)) { entry.colour = shadeEdge(outside(point, direction), flat, direction); return entry; }
    entry.origin = point + direction * (max(inner.x, 0.0) + 1e-4); entry.inWater = wet(entry.origin);
    entry.traced = true; entry.edge = true; entry.normal = flat;
    return entry;
  }
  if (abs(flat.y) < 0.5) {
    // Front pane: the medium at the ray's actual exit from the glass decides air-glass-air or air-glass-water.
    let dry = throughPane(point, direction, outerLo(), outerHi(), 1.0, 1.0, F.glass.z);
    let water = wet(dry.origin + dry.direction * 0.25 * F.volumeMin.w);
    var ior = n1Of(water);
    if (oil && water) { ior = phaseIor(dry.origin + dry.direction * 0.25 * F.volumeMin.w); }
    let pane = throughPane(point, direction, outerLo(), outerHi(), 1.0, ior, F.glass.z);
    entry.colour = pane.reflectance * environmentRadiance(pane.reflection);
    entry.weight = 1.0 - pane.reflectance;
    entry.origin = pane.origin; entry.direction = pane.direction; entry.inWater = water; entry.traced = pane.reflectance < 1.0;
    return entry;
  }
  if (flat.y > 0.5) {
    entry.origin = eye + direction * max(boxHit(eye, direction, F.tankMin.xyz, F.tankMax.xyz).x, outer.x) + direction * 1e-4;
    entry.traced = true;
    return entry;
  }
  entry.colour = outside(eye, direction);
  return entry;
}
fn compositeColour(fragment: vec4f) -> vec4f {
  let entry = cameraEntry(fragment, false);
  if (!entry.traced) { return vec4f(entry.colour, 1.0); }
  let inside = traceInterior(entry.origin, entry.direction, entry.inWater);
  if (entry.edge) { return vec4f(shadeEdge(inside, entry.normal, entry.direction), 1.0); }
  return vec4f(entry.colour + entry.weight * inside, 1.0); // linear HDR; post.wgsl tone maps
}

@fragment
fn oilCompositeFs(@builtin(position) fragment: vec4f) -> CompositeOut {
  var depthOut = opaqueDepth(F.eye.xyz, cameraDirection(fragment.xy));
  if (F.tapFlags.x > 0.5) { depthOut = min(depthOut, textureLoad(tapDepth, vec2i(fragment.xy), 0).x); }
  let colour = oilCompositeColour(fragment);
  return CompositeOut(colour, vec2f(depthOut, select(firstWater, 1e6, eyeInTank())));
}
// Diving (P6): everything is seen through water, nothing is hidden by it.
fn eyeInTank() -> bool { return all(F.eye.xyz > F.tankMin.xyz) && all(F.eye.xyz < F.tankMax.xyz);
}
fn oilCompositeColour(fragment: vec4f) -> vec4f {
  let entry = cameraEntry(fragment, true);
  if (!entry.traced) { return vec4f(entry.colour, 1.0); }
  let inside = traceOilInterior(entry.origin, entry.direction, entry.inWater);
  if (entry.edge) { return vec4f(shadeEdge(inside, entry.normal, entry.direction), 1.0); }
  return vec4f(entry.colour + entry.weight * inside, 1.0); // linear HDR; post.wgsl tone maps
}

// ---------- R1 fine ripples (presentation only, simulated time) ----------
// Ripples finer than the solver grid (1.74 cm at 65 k), after Evan Wallace's WebGL Water: a height field over the tank
// interior, about a millimetre per texel, under the damped wave equation h_tt = c² ∇²h − β h_t at the single phase speed
// of water ripples (ripples.ts). Sources: the pointer, objects crossing the surface, particles plunging into it. The
// composite reads its slopes as a perturbation of the volume's normal on top surfaces. Nothing here reaches the solver.
// Texel: r = height (mm), g = vertical velocity (mm/s), b = 1 where water stands free (0: dry, obstacle, object),
// a = the solver's water level there (m), for the composite.
struct Ripple {
  domain: vec4f,      // tank interior min x, z (m), texel (m), 1 / texel
  grid: vec4f,        // texels x, z, substep (s), enabled (1/0)
  wave: vec4f,        // c² (m²/s²), damping β (1/s), drop capacity, object gain
  surface: vec4f,     // solver column heights (m, −1 dry): origin x, z (m), cell (m), row stride (floats)
  surfaceDims: vec4f, // columns x, z, impact dent (mm per m/s), impact onset (m/s)
  look: vec4f,        // slope gain of the shading (visual choice), share of an object's motion followed this frame,
                      // the least distance (m) it must move this frame to push water aside, kinematic viscosity (m²/s)
}
@group(0) @binding(27) var rippleIn: texture_2d<f32>;
@group(0) @binding(28) var rippleOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(29) var<storage, read_write> rippleKick: array<atomic<i32>>; // height change per texel, mm x RIPPLE_FIXED
struct RippleDrops { count: atomic<u32>, pad0: u32, pad1: u32, pad2: u32, items: array<vec4f> } // x, z (m), radius (m), dent (mm)
@group(0) @binding(30) var<storage, read_write> rippleDrops: RippleDrops;
@group(0) @binding(31) var<storage, read> surfaceHeights: array<f32>;
// [i]: object i as the ripples follow it, centre (m) and radius (m; 0 unknown); [8 + i].x: water level around it now.
@group(0) @binding(32) var<storage, read_write> rippleBodies: array<vec4f, 16>;
@group(0) @binding(33) var<uniform> R: Ripple;
// Slopes per ripple texel, once per frame (rippleGradients): ripples (xy, m/m) and the solver's water level (zw, m/m).
@group(0) @binding(37) var rippleSlopesOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(38) var rippleSlopes: texture_2d<f32>;
const RIPPLE_FIXED = 4096.0;
const RIPPLE_MAX_MM = 4.0;
const RIPPLE_IMPACT_MAX_MM = 1.2;
const RIPPLE_BODY_MAX_MM = 1.5;
const RIPPLE_KICK_MAX_MM = 1.0; // drops landing on one texel in one frame, at most

// Water level (m) over a tank point from the solver's column heights, bilinear over wet columns; −1 where all are dry.
fn surfaceAt(xz: vec2f) -> f32 {
  let g = (xz - R.surface.xy) / R.surface.z - 0.5;
  let base = vec2i(floor(g)); let f = g - floor(g);
  var height = 0.0; var weight = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1u);
    let c = clamp(base + o, vec2i(0), vec2i(R.surfaceDims.xy) - 1);
    let h = surfaceHeights[u32(c.x) + u32(c.y) * u32(R.surface.w)];
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    if (h >= 0.0 && w > 0.0) { height += h * w; weight += w; }
  }
  return select(-1.0, height / weight, weight > 0.0);
}

// The pointer's drops (written by the CPU) and the particles' (appended by emitDiffuse), one workgroup each.
@compute @workgroup_size(64)
fn splatRippleDrops(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let i = group.x;
  if (i >= min(atomicLoad(&rippleDrops.count), u32(R.wave.z))) { return; }
  let drop = rippleDrops.items[i];
  let centre = (drop.xy - R.domain.xy) * R.domain.w;
  let reach = i32(ceil(drop.z * R.domain.w));
  let side = 2 * reach + 1;
  let dims = vec2i(R.grid.xy);
  for (var k = i32(lane); k < side * side; k += 64) {
    let t = vec2i(floor(centre)) + vec2i(k % side, k / side) - reach;
    if (any(t < vec2i(0)) || any(t >= dims)) { continue; }
    let r = length(vec2f(t) + 0.5 - centre) / (drop.z * R.domain.w);
    if (r >= 1.0) { continue; }
    // A dent with a raised rim at two thirds of its radius: the ring leaves as a crest, a trough and a crest.
    atomicAdd(&rippleKick[u32(t.x + t.y * dims.x)], i32(round(drop.w * cos(1.5 * PI * r) * (0.5 + 0.5 * cos(PI * r)) * RIPPLE_FIXED)));
  }
}

// A particle that crossed the surface downward this frame, from the air, dents the ripples where it entered, if the
// surface there is calm (a breaking crest carries foam, not ripples).
fn rippleImpact(p: vec3f, v: vec3f, dt: f32) {
  let down = -v.y;
  if (R.grid.w < 0.5 || down <= R.surfaceDims.w || density(p) < 0.5 || density(p - v * dt) >= 0.35 || waterNormal(p).y < 0.8) { return; }
  let slot = atomicAdd(&rippleDrops.count, 1u);
  if (slot >= u32(R.wave.z)) { return; }
  rippleDrops.items[slot] = vec4f(p.x, p.z, 0.4 * F.particle.w, -min(R.surfaceDims.z * (down - R.surfaceDims.w), RIPPLE_IMPACT_MAX_MM));
}

// Height (m) of an object's column under the water level at a horizontal point, the object as a sphere whose chord is
// rounded off towards its rim (half-chord r (1 − d²/r²)^1.5 instead of r (1 − d²/r²)^0.5): the true chord is infinitely
// steep there, and the slightest motion would kick single texels.
fn submergedColumn(xz: vec2f, centre: vec3f, radius: f32, level: f32) -> f32 {
  let q = dot(xz - centre.xz, xz - centre.xz) / (radius * radius);
  if (q >= 1.0) { return 0.0; }
  let chord = radius * pow(1.0 - q, 1.5);
  return clamp(level - (centre.y - chord), 0.0, 2.0 * chord);
}

// Water level around each object, from eight columns on a ring just outside it (its own columns hold the object).
@compute @workgroup_size(8)
fn rippleBodyLevels(@builtin(local_invocation_index) i: u32) {
  if (i >= u32(F.tankMax.w) || bodies[i].velocity.w < 0.5) { rippleBodies[8u + i] = vec4f(-1.0); return; }
  let c = bodyCentre(bodies[i]); let ring = 1.3 * bodyRadius(bodies[i]);
  var sum = 0.0; var count = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let angle = f32(k) * 0.25 * PI;
    let h = surfaceAt(c.xz + ring * vec2f(cos(angle), sin(angle)));
    if (h >= 0.0) { sum += h; count += 1.0; }
  }
  rippleBodies[8u + i] = vec4f(select(-1.0, sum / count, count > 0.0), 0.0, 0.0, 0.0);
}
// The ripples follow an object through a low-pass of its centre: the solver's contacts shake a floating object by a
// fraction of a millimetre from one frame to the next, which as a piston would fill the tank with 30 Hz ripples.
fn followedCentre(i: u32) -> vec3f {
  let before = rippleBodies[i];
  return select(bodyCentre(bodies[i]), mix(before.xyz, bodyCentre(bodies[i]), R.look.y), before.w == bodyRadius(bodies[i]));
}
@compute @workgroup_size(8)
fn rippleBodyStore(@builtin(local_invocation_index) i: u32) {
  let present = i < u32(F.tankMax.w) && bodies[i].velocity.w > 0.5;
  rippleBodies[i] = select(vec4f(0.0), vec4f(followedCentre(i), bodyRadius(bodies[i])), present);
}

// Once per frame, before the wave steps: the drops, the water pushed aside by moving objects (the change of their
// submerged column, as in WebGL Water), and where water stands free.
@compute @workgroup_size(8, 8)
fn rippleSources(@builtin(global_invocation_id) id: vec3u) {
  let dims = vec2i(R.grid.xy); let t = vec2i(id.xy);
  if (any(t >= dims)) { return; }
  let xz = R.domain.xy + (vec2f(t) + 0.5) * R.domain.z;
  let here = textureLoad(rippleIn, t, 0);
  var h = here.r + clamp(f32(atomicExchange(&rippleKick[u32(t.x + t.y * dims.x)], 0)) / RIPPLE_FIXED, -RIPPLE_KICK_MAX_MM, RIPPLE_KICK_MAX_MM);
  let level = surfaceAt(xz);
  // Ripples fade within a few frames where the solver's surface is steep (breaking, sloshing): its own detail rules.
  let e = R.surface.z;
  let steepness = length(vec2f(surfaceAt(xz + vec2f(e, 0.0)) - surfaceAt(xz - vec2f(e, 0.0)), surfaceAt(xz + vec2f(0.0, e)) - surfaceAt(xz - vec2f(0.0, e)))) / (2.0 * e);
  let calm = mix(0.6, 1.0, 1.0 - smoothstep(0.25, 0.5, steepness));
  var free = level >= 0.0 && insideObstacle(vec3f(xz.x, level, xz.y), 0.0) < 0;
  var pushed = 0.0;
  for (var i = 0u; i < u32(F.tankMax.w); i++) {
    let b = bodies[i]; let at = rippleBodies[8u + i].x;
    if (b.velocity.w < 0.5 || at < 0.0) { continue; }
    let c = bodyCentre(b); let r = bodyRadius(b); let before = rippleBodies[i];
    // Only an object really moving pushes water aside (a floating one drifts and bobs at a few mm/s).
    let followed = followedCentre(i);
    if (before.w == r && length(followed - before.xyz) > R.look.z) { pushed -= 1000.0 * (submergedColumn(xz, followed, r, at) - submergedColumn(xz, before.xyz, r, at)); }
    // Under the object where it cuts the water level: its own shape (a cube's tilted square), not its ball.
    let visual = bodyVisual(b);
    if (abs(at - c.y) < select(SHAPE_BOUND, 1.0, visual == 0u) * r && shapeDistance(visual, bodyLocal(i, vec3f(xz.x, at, xz.y))) < 0.0) { free = false; }
  }
  h += clamp(R.wave.w * pushed, -RIPPLE_BODY_MAX_MM, RIPPLE_BODY_MAX_MM);
  textureStore(rippleOut, t, select(vec4f(0.0), vec4f(calm * clamp(h, -RIPPLE_MAX_MM, RIPPLE_MAX_MM), calm * here.g, 1.0, level), free));
}

// A neighbour's height and velocity, or this texel's at a wall or where the water is not free (no gradient: the ripple
// reflects).
fn rippleNeighbour(t: vec2i, offset: vec2i, own: vec2f) -> vec2f {
  let n = t + offset;
  if (any(n < vec2i(0)) || any(n >= vec2i(R.grid.xy))) { return own; }
  let s = textureLoad(rippleIn, n, 0);
  return select(own, s.rg, s.b > 0.5);
}
@compute @workgroup_size(8, 8)
fn rippleStep(@builtin(global_invocation_id) id: vec3u) {
  let t = vec2i(id.xy);
  if (any(t >= vec2i(R.grid.xy))) { return; }
  let here = textureLoad(rippleIn, t, 0);
  if (here.b < 0.5) { textureStore(rippleOut, t, vec4f(0.0)); return; }
  let sum = rippleNeighbour(t, vec2i(1, 0), here.rg) + rippleNeighbour(t, vec2i(-1, 0), here.rg)
    + rippleNeighbour(t, vec2i(0, 1), here.rg) + rippleNeighbour(t, vec2i(0, -1), here.rg);
  let dt = R.grid.z; let laplacian = (sum - 4.0 * here.rg) * R.domain.w * R.domain.w;
  // Restoring force; viscous decay of the amplitude at 2νk² (Lamb, Hydrodynamics, 1932, §348), which is 4ν∇² acting on
  // the velocity: it spares centimetre ripples and kills millimetre ones within hundredths of a second; then a uniform
  // loss for the surface film.
  let v = (here.g + dt * (R.wave.x * laplacian.x + 4.0 * R.look.w * laplacian.y)) * exp(-R.wave.y * dt);
  textureStore(rippleOut, t, vec4f(clamp(here.r + dt * v, -RIPPLE_MAX_MM, RIPPLE_MAX_MM), v, 1.0, here.a));
}

// The volume's normal tilted by the ripples' slopes, on top surfaces only: facing up, and within a cell and a half of
// the solver's water level. Returned unchanged where the ripples are flat, so still water renders exactly as before.
fn rippledNormal(p: vec3f, outward: vec3f) -> vec3f {
  if (R.grid.w < 0.5) { return outward; }
  let level = levelNormal(p, outward);
  let slope = rippleSlope(p, level);
  if (all(slope == vec2f(0.0))) { return level; }
  return normalize(level + vec3f(-R.look.x * slope.x, 0.0, -R.look.x * slope.y));
}
// On top surfaces, the normal of the solver's water level instead of the density's: the level set is flat to a hundredth
// of a millimetre at rest, while the particles' density ripples by about a millimetre and makes still water look uneven
// in grazing reflections. The level's slope is taken over a cell on each side (continuous across cells); the density's
// normal is kept away from top surfaces (overhangs, drops, the sides of a crest).
fn levelNormal(p: vec3f, outward: vec3f) -> vec3f {
  let weight = smoothstep(0.55, 0.85, outward.y);
  if (R.grid.w < 0.5 || weight <= 0.0) { return outward; }
  let uv = (p.xz - R.domain.xy) / (R.grid.xy * R.domain.z);
  let here = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  if (here.b < 0.5) { return outward; }
  let close = 1.0 - smoothstep(0.5 * R.surface.z, 1.5 * R.surface.z, abs(p.y - here.a / here.b));
  if (close <= 0.0) { return outward; }
  let gradient = textureSampleLevel(rippleSlopes, clampSampler, uv, 0.0).zw;
  return normalize(mix(outward, normalize(vec3f(-gradient.x, 1.0, -gradient.y)), weight * close));
}
// The solver's water level stored with the ripples (a), over the share of free water (b) in the bilinear tap; and that share.
fn levelAt(uv: vec2f) -> vec2f {
  let s = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  return vec2f(s.a / max(s.b, 1e-3), s.b);
}
// The level's slope along one axis over `metres` on each side of uv; one-sided where a side holds no free water, none
// where neither does. A side under an object (or dry) reads as level 0, which tilted the normal steeply all around an
// object: a ring that mirrored it.
fn levelSlope(uv: vec2f, offset: vec2f, metres: f32) -> f32 {
  let here = levelAt(uv); let ahead = levelAt(uv + offset); let behind = levelAt(uv - offset);
  let free = vec3<bool>(behind.y > 0.1, here.y > 0.1, ahead.y > 0.1);
  if (free.x && free.z) { return (ahead.x - behind.x) / (2.0 * metres); }
  if (free.y && free.z) { return (ahead.x - here.x) / metres; }
  if (free.x && free.y) { return (here.x - behind.x) / metres; }
  return 0.0;
}
// The ripples' slope (dh/dx, dh/dz) at a point of the volume's surface, weighted to zero away from top surfaces:
// facing down or steep, or more than a cell and a half from the solver's water level (a bubble, a drop in the air).
fn rippleSlope(p: vec3f, outward: vec3f) -> vec2f {
  let weight = smoothstep(0.55, 0.85, outward.y);
  if (weight <= 0.0) { return vec2f(0.0); }
  let uv = (p.xz - R.domain.xy) / (R.grid.xy * R.domain.z);
  let here = textureSampleLevel(rippleIn, clampSampler, uv, 0.0);
  if (here.b < 0.5 || abs(p.y - here.a / here.b) > 1.5 * R.surface.z) { return vec2f(0.0); }
  return weight * textureSampleLevel(rippleSlopes, clampSampler, uv, 0.0).xy;
}
// Once per frame after the wave steps: each texel's ripple slope (centred differences) and the slope of the solver's
// level over a cell on each side, so that the composite reads two texels per surface hit instead of nine.
@compute @workgroup_size(8, 8)
fn rippleGradients(@builtin(global_invocation_id) id: vec3u) {
  let t = vec2i(id.xy);
  if (any(t >= vec2i(R.grid.xy))) { return; }
  let last = vec2i(R.grid.xy) - 1;
  let h = vec4f(textureLoad(rippleIn, min(t + vec2i(1, 0), last), 0).r, textureLoad(rippleIn, max(t - vec2i(1, 0), vec2i(0)), 0).r,
    textureLoad(rippleIn, min(t + vec2i(0, 1), last), 0).r, textureLoad(rippleIn, max(t - vec2i(0, 1), vec2i(0)), 0).r);
  let ripple = vec2f(h.x - h.y, h.z - h.w) * 0.001 * 0.5 * R.domain.w;
  let uv = (vec2f(t) + 0.5) / R.grid.xy; let e = R.surface.z / (R.grid.xy * R.domain.z);
  let level = vec2f(levelSlope(uv, vec2f(e.x, 0.0), R.surface.z), levelSlope(uv, vec2f(0.0, e.y), R.surface.z));
  textureStore(rippleSlopesOut, t, vec4f(ripple, level));
}

// ---------- splashes: diffuse particles (visual only, simulated time) ----------
fn hash1(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}
fn fluidVelocity(p: vec3f) -> vec3f {
  let uvw = (p - F.volumeMin.xyz) / (F.volumeMin.w * F.volumeDims.xyz);
  return textureSampleLevel(volume, clampSampler, uvw, 0.0).gba;
}
// Same softened-quadratic-v1 profile, authored order and scope as apic3d.wgsl gravityAt, in metres here.
fn gravityAt(p: vec3f) -> vec3f {
  var acceleration = F.gravity.xyz;
  if (any(p < F.fieldWorldLo.xyz) || any(p > F.fieldWorldHi.xyz)) { return acceleration; }
  for (var i = 0u; i < u32(F.gravity.w); i++) {
    let bounds = F.fields[2u * i]; let force = F.fields[2u * i + 1u];
    let delta = p - bounds.xyz; let radius = length(delta);
    if (radius == 0.0 || radius >= bounds.w) { continue; }
    var fade = 1.0;
    if (force.z < 0.5) {
      let distances = min(p - F.tankMin.xyz, F.tankMax.xyz - p);
      fade = clamp(min(distances.x, min(distances.y, distances.z)) / force.y, 0.0, 1.0);
    }
    let falloff = 1.0 - radius / bounds.w;
    acceleration += delta * (force.x * fade * falloff * falloff / max(radius, force.y));
  }
  return acceleration;
}
fn upAxis(p: vec3f) -> vec3f { let acceleration = gravityAt(p); let g = length(acceleration); return select(vec3f(0.0, 1.0, 0.0), -acceleration / g, g > 1e-3); }

// Emission per solver particle, when it breaks away from the local flow: fast particles that left the surface throw spray, fast ones near it make foam,
// fast downward ones just under it entrain bubbles. Expected count per frame = rate x simulated seconds.
const SPRAY_RATE = 2.5; // per second per particle at full energy (visual choice)
const BUBBLE_RATE = 1.5;
const BREAKING_SPEED = 0.25; // m/s of particle speed relative to the local flow below which nothing is emitted (visual choice)
// Wave crests (Ihmsen et al. 2012, the "wave crest" potential): a breaking crest moves with the water around it, so the
// relative speed misses it; it is a convex stretch of surface whose water runs out of it. Rate per second per particle at
// full potential, the crest's sharpness (curvature x voxel) from which it counts and where it is full, and its speed.
const CREST_RATE = 20.0;  // (visual choice)
const CREST_SHARP = vec2f(0.4, 1.4);
const CREST_SPEED = vec2f(0.4, 1.2); // m/s
const REFERENCE_DX = 0.0174; // m, cell of the 44 cm tank at 65 k, where the rates were tuned
// Impact entrainment: the air dragged under is BUBBLE_AIR x (speed² - onset²) of the entering water's volume, at most that
// volume itself (visual choice, of the order measured under plunging jets).
const BUBBLE_AIR = 0.15; // s²/m²
const ENTRAINMENT_ONSET = 0.8; // m/s, impact speed below which a plunging jet drags no air down
const MAX_BUBBLES_PER_ENTRY = 8u;
// Entrained bubbles are millimetric, 0.35 to 4 mm in radius, half of them under 0.48 mm; a bubble's radius follows its
// ring slot. MEAN_BUBBLE_VOLUME is the mean volume of that distribution.
fn bubbleRadius(slot: u32) -> f32 { let h = hash1(slot * 31u); return 0.00035 * pow(4.0 / 0.35, h * h * h); }
const MEAN_BUBBLE_VOLUME = 1.38e-8; // m³
// Terminal rise speed in still water (m/s) under gravity g: Stokes drag for the fine ones, the 0.23 m/s plateau of
// millimetre bubbles in tap water (Clift, Grace & Weber 1978, "Bubbles, Drops, and Particles", ch. 7), joined harmonically.
fn bubbleRise(radius: f32, g: f32) -> f32 {
  let stokes = 2.0 / 9.0 * g * radius * radius / 1.0e-6;
  let plateau = 0.23 * sqrt(g / 9.81);
  return 1.0 / (1.0 / max(stokes, 1e-6) + 1.0 / max(plateau, 1e-6));
}
@compute @workgroup_size(64)
fn emitDiffuse(@builtin(global_invocation_id) id: vec3u) {
  let dt = F.diffuse.x;
  if (id.x >= u32(F.absorb.w) || dt <= 0.0) { return; }
  let p = F.particle.xyz + particles[id.x * u32(F.tapFlags.w)].xyz * F.particle.w;
  let v = particles[id.x * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  rippleImpact(p, v, dt); // R1, also with the splashes off
  if (F.diffuse.w < 0.5) { return; }
  let speed = length(v);
  // Breaking, not just speed: a smooth wave moves with the water around it (a large standing wave in a shaken tank
  // would foam everywhere), a splash or a breaking crest does not. Relative speed to the blurred local flow is the
  // trapped-air cue of Ihmsen et al. 2012, "Unified spray, foam and bubbles for particle-based fluids".
  let relative = length(v - fluidVelocity(p));
  let energy = clamp((speed - 0.3) / 0.9, 0.0, 1.0) * clamp((relative - BREAKING_SPEED) / 0.3, 0.0, 1.0);
  let rho = density(p);
  let crest = crestPotential(p, v, rho);
  if (energy <= 0.0 && crest <= 0.0) { return; }
  let up = upAxis(p);
  let seed = id.x * 9781u + u32(F.diffuse.y);
  // Impact: a particle that crossed the surface downward this frame drags air under, as a jet plunging into a pool or a
  // splash falling back does. The air is a share of its own volume, so the count follows the jet's flow (particles per
  // second) and the square of its speed.
  if (rho >= 0.5 && dot(v, up) < 0.0 && density(p - v * dt) < 0.5) {
    let air = min(BUBBLE_AIR * max(relative * relative - ENTRAINMENT_ONSET * ENTRAINMENT_ONSET, 0.0), 1.0);
    let count = min(u32(air * pow(F.particle.w, 3.0) / MEAN_BUBBLE_VOLUME + hash1(seed)), MAX_BUBBLES_PER_ENTRY);
    let first = atomicAdd(&diffuseCursor, count);
    for (var k = 0u; k < count; k++) {
      let s = seed + 16u * (k + 1u);
      let jitter = vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5;
      // Spread over the stretch of its path under the surface and about a cell across; carried down by the plunge.
      let spot = p - v * dt * 0.5 * hash1(s + 4u) + jitter * F.particle.w;
      diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(spot, 1.0 + 2.0 * hash1(s + 5u)), vec4f(v * (0.2 + 0.5 * hash1(s + 6u)), 2.0));
    }
    return;
  }
  // The rates were chosen for the 44 cm tank (dx 1,74 cm). Foam belongs to the breaking area, not to the particle
  // count: a finer mesh (small tanks, the 262 k tier) emits per unit of surface, not 37 times more per litre.
  let perArea = clamp(pow(F.particle.w / REFERENCE_DX, 2.0), 0.05, 1.0);
  var rate = 0.0;
  var kind = 0.0;
  if (crest > energy) { rate = CREST_RATE * crest; kind = 1.0; }
  else if (rho < 0.45) { rate = SPRAY_RATE * energy; }
  else if (rho < 0.85) { rate = 0.4 * SPRAY_RATE * energy; kind = select(1.0, 0.0, dot(v, up) > 0.4); }
  else if (dot(v, up) < -0.35 && rho < 1.3) { rate = BUBBLE_RATE * energy; kind = 2.0; }
  rate *= perArea;
  if (hash1(seed) >= rate * dt) { return; }
  let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
  let jitter = vec3f(hash1(seed + 1u), hash1(seed + 2u), hash1(seed + 3u)) - 0.5;
  // Foam lasts 11 to 22 s at its decay rate: long enough to gather into sheets and streaks on the surface flow.
  let life = select(select(0.8 + 0.8 * hash1(seed + 4u), 5.0 + 5.0 * hash1(seed + 4u), kind == 1.0), 1.0 + 2.0 * hash1(seed + 4u), kind == 2.0);
  diffuse[slot] = Diffuse(vec4f(p + jitter * F.particle.w, life), vec4f(v * (0.9 + 0.2 * hash1(seed + 5u)) + jitter * 0.3 * speed, kind));
}

// How much a particle stands on a breaking crest, 0 to 1: in the surface layer, running fast out of it (its velocity at
// least half along the outward normal) where the surface is convex (the outward normals spread: their divergence, times a
// voxel, is the crest's sharpness; flat water reads 0, a crest a voxel or two across about 1).
fn crestPotential(p: vec3f, v: vec3f, rho: f32) -> f32 {
  let speed = length(v);
  if (rho < 0.3 || rho > 0.85 || speed < CREST_SPEED.x) { return 0.0; }
  let n = waterNormal(p);
  let outward = dot(v, n) / speed;
  if (outward < 0.5) { return 0.0; }
  let h = F.volumeMin.w;
  let spread = (waterNormal(p + vec3f(h, 0, 0)).x - waterNormal(p - vec3f(h, 0, 0)).x + waterNormal(p + vec3f(0, h, 0)).y
    - waterNormal(p - vec3f(0, h, 0)).y + waterNormal(p + vec3f(0, 0, h)).z - waterNormal(p - vec3f(0, 0, h)).z) * 0.5;
  return smoothstep(CREST_SHARP.x, CREST_SHARP.y, spread) * smoothstep(CREST_SPEED.x, CREST_SPEED.y, speed) * smoothstep(0.5, 0.8, outward);
}

// Spray flies ballistically in air, foam rides the surface flow, bubbles rise through the water; each kind becomes the
// next when the medium changes (spray landing turns to foam, a bubble rising into the surface layer bursts).
@compute @workgroup_size(64)
fn updateDiffuse(@builtin(global_invocation_id) id: vec3u) {
  let dt = F.diffuse.x;
  if (id.x >= u32(F.diffuse.z) || dt <= 0.0) { return; }
  var d = diffuse[id.x];
  if (d.pos.w <= 0.0) { return; }
  var p = d.pos.xyz;
  var v = d.vel.xyz;
  let rho = density(p);
  let up = upAxis(p);
  var kind = d.vel.w;
  // A bubble rising into the surface layer bursts (one just dragged under, still going down, is not surfacing). In clean
  // water its film is soon gone: it leaves a fleck of foam for one to two seconds, so that a plume does not pile up a
  // raft at the impact; a jet drags some of these flecks back under, which keeps its plume fed in a shallow pool.
  if (kind == 2.0 && rho < 0.8 && dot(v, up) > 0.0) {
    let slot = atomicAdd(&popCount, 1u);
    if (slot < POP_CAPACITY) { pops[slot] = vec4f(p, bubbleRadius(id.x)); }
    kind = 1.0; d.pos.w = 0.5 + 0.5 * hash1(id.x * 19u);
  }
  // Foam the flow drags well under the surface (about a voxel down: the density, 0.5 at the surface and 1 in the bulk,
  // past 0.92) and still going down is air carried down, not foam: it
  // goes on as bubbles, seen through the water, which rise and burst back into foam (Ihmsen et al. 2012 class their
  // particles by depth the same way). A breaking wave thus shows its whitewater instead of foam hidden under it.
  if (kind == 1.0 && rho > 0.92 && dot(v, up) < -0.1) { kind = 2.0; d.pos.w = min(d.pos.w, 1.5 + 1.5 * hash1(id.x * 23u)); }
  // Bubbles keep their own motion until they burst, even while a plunge carries them down through the surface layer.
  if (kind != 2.0 && rho < 0.3) {
    if (kind == 1.0 && rho < 0.05) { kind = 0.0; }
    if (kind == 0.0) { v = (v + gravityAt(p) * dt) * (1.0 - 0.4 * dt); }
    else { v = mix(v, fluidVelocity(p), 1.0 - exp(-6.0 * dt)); }
  } else if (kind != 2.0 && (rho < 0.8 || kind == 1.0)) {
    if (kind == 0.0) { kind = 1.0; d.pos.w = min(d.pos.w + 4.0, 8.0); }
    let flow = fluidVelocity(p);
    // Foam floats: it follows the surface flow and is pulled back to the 0.5 level from either side.
    v = mix(v, flow - up * dot(flow, up) + up * (rho - 0.5) * 0.6, 1.0 - exp(-6.0 * dt));
  } else {
    if (kind == 0.0) { kind = 2.0; }
    // Each bubble rises at the speed of its radius; from about a millimetre up its path zigzags (a millimetre or two at
    // about 7 Hz), its remaining life, spent at 0.6 per second, serving as its clock.
    let radius = bubbleRadius(id.x);
    let rise = bubbleRise(radius, length(gravityAt(p)));
    let side = normalize(cross(up, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(up.x) > 0.9)));
    let phase = d.pos.w * 73.0 + 6.283 * hash1(id.x * 7u);
    let wobble = (side * sin(phase) + cross(up, side) * 0.5 * cos(phase)) * 0.3 * rise * smoothstep(0.0008, 0.002, radius);
    v = mix(v, fluidVelocity(p) + up * rise + wobble, 1.0 - exp(-8.0 * dt));
  }
  p += v * dt;
  // A bubble keeps its whole radius inside the glass; the others, two millimetres.
  let margin = select(0.002, max(0.002, bubbleRadius(id.x)), kind == 2.0);
  let lo = F.tankMin.xyz + margin;
  let hi = vec3f(F.tankMax.x, F.tankMax.y + 0.3, F.tankMax.z) - margin;
  if (any(p < lo) || any(p > hi)) { v = v * select(vec3f(1.0), vec3f(-0.2), (p < lo) | (p > hi)); p = clamp(p, lo, hi); }
  let decay = select(select(1.0, 0.45, kind == 1.0), 0.6, kind == 2.0);
  d.pos = vec4f(p, d.pos.w - decay * dt);
  if (p.y <= F.tankMin.y + 0.003 && kind == 0.0) { d.pos.w = 0.0; }
  d.vel = vec4f(v, kind);
  diffuse[id.x] = d;
}

struct SpriteOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) style: vec4f, // kind (0 spray, 1 foam, 2 bubble, 3 droplet), opacity, view depth, radius (droplet: how much it overlaps others, 0 to 1)
  @location(2) world: vec3f,
  @location(3) @interpolate(flat) normal: vec3f, // foam: the water's outward normal, the plane of its disc; droplet: screen axis of its streak (xy), half-length in radii (z)
  @location(4) @interpolate(flat) foam: vec2f, // foam: its own offset in the bubble pattern, its remaining life (s); bubble: radius (m)
  @location(5) @interpolate(flat) stretch: f32, // foam: how much longer than wide the patch is drawn (R5)
}
fn billboard(centre: vec3f, radius: f32, corner: vec2f) -> vec4f {
  let view = (F.view * vec4f(centre, 1.0)).xyz;
  return F.proj * vec4f(view + vec3f(corner * radius, 0.0), 1.0);
}
fn spriteCorner(v: u32) -> vec2f {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  return corners[v];
}
// Foam bubbles: about 1.6 mm across a cell (sea and pool foam holds bubbles of a millimetre or a few; visual choice).
const FOAM_BUBBLE = 0.0016;
// Edges of a cell pattern (the second-nearest minus the nearest of jittered points, Worley 1996): 1 on a wall, 0 inside a
// bubble; `walls` is the wall thickness in cells.
fn foamLace(q: vec2f, walls: f32) -> f32 {
  let cell = floor(q); let f = fract(q);
  var d1 = 8.0; var d2 = 8.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec2f(f32(x), f32(y));
    let d = length(o + vec2f(hash3(vec3f(cell + o, 1.0)), hash3(vec3f(cell + o, 7.0))) - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }}
  return 1.0 - smoothstep(0.0, walls, d2 - d1);
}
fn hidden() -> SpriteOut { var out: SpriteOut; out.clip = vec4f(2.0, 2.0, 2.0, 1.0); return out; }

// A drop is drawn as the streak a 1/60 s exposure records, so that the particles of a jet, about a radius apart along
// it, overlap into one rod instead of a string of beads; capped so that a fast splash does not draw long lines.
const DROP_EXPOSURE = 1.0 / 60.0; // s (visual choice)
const DROP_MAX_STRETCH = 3.0; // half-length of the straight part, in drop radii (visual choice)
// Solver particles outside the iso-surface: real water the surface cannot show (drops, sheets, jets). `fade` is 0 for a
// particle the traced surface already shows.
struct Drop { centre: vec3f, velocity: vec3f, fade: f32, crowd: f32 }
fn detachedDrop(i: u32) -> Drop {
  var drop = Drop(F.particle.xyz + particles[i * u32(F.tapFlags.w)].xyz * F.particle.w, vec3f(0.0), 0.0, 0.0);
  let rho = density(drop.centre);
  if (rho >= 0.45 || any(drop.centre < F.tankMin.xyz)) { return drop; }
  // Only water that has left: well outside the surface, or breaking away from the local flow. A still particle of the
  // top layer against a wall (where the blurred density dips) is surface, not a drop.
  drop.velocity = particles[i * u32(F.tapFlags.w) + 1u].xyz * F.particle.w;
  let relative = length(drop.velocity - fluidVelocity(drop.centre));
  if (rho >= 0.15 && relative < BREAKING_SPEED) { return drop; }
  // Fades in as it leaves the surface, so that a jet runs on from the traced water instead of starting as a bundle of rods;
  // over a narrow band, or a thin sheet running up a wall (density 0.1 to 0.35) would vanish with it.
  drop.fade = smoothstep(0.45, 0.38, rho);
  drop.crowd = smoothstep(0.03, 0.12, rho); // a jet one or two particles wide already splats about 0.1
  return drop;
}
// A capsule in the view plane, along the velocity as the camera sees it (its depth component foreshortens away): screen
// axis (xy), radius (m), half-length of the straight part in radii, at most `maxStretch` radii.
fn dropCapsule(drop: Drop, exposure: f32, maxStretch: f32) -> vec4f {
  let across = (F.view * vec4f(drop.velocity, 0.0)).xy;
  let speed = length(across);
  let axis = select(vec2f(1.0, 0.0), across / max(speed, 1e-6), speed > 1e-4);
  let roundRadius = 0.3 * F.particle.w;
  let halfLength = min(0.5 * speed * exposure, maxStretch * roundRadius); // m, straight part
  // Where drops crowd (a jet, a sheet: the splatted density is up), a fast one is drawn thinner, as a falling stream
  // narrows: the several particles across a jet then make a rod about as wide as the jet itself, not one drop radius
  // wider on each side. A lone drop of spray keeps its width, or it would vanish.
  let radius = roundRadius * (1.0 - 0.4 * drop.crowd * halfLength / (maxStretch * roundRadius));
  return vec4f(axis, radius, halfLength / radius);
}
@vertex
fn dropletVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SpriteOut {
  let drop = detachedDrop(i);
  if (drop.fade <= 0.0) { return hidden(); }
  let capsule = dropCapsule(drop, DROP_EXPOSURE, DROP_MAX_STRETCH);
  let axis = capsule.xy; let radius = capsule.z; let stretch = capsule.w;
  let view = (F.view * vec4f(drop.centre, 1.0)).xyz;
  let corner = spriteCorner(v);
  let offset = (axis * corner.x * (1.0 + stretch) + vec2f(-axis.y, axis.x) * corner.y) * radius;
  var out: SpriteOut;
  out.clip = F.proj * vec4f(view + vec3f(offset, 0.0), 1.0); out.uv = vec2f(corner.x * (1.0 + stretch), corner.y);
  out.style = vec4f(3.0, drop.fade, distance(drop.centre, F.eye.xyz), drop.crowd); out.world = drop.centre; out.normal = vec3f(axis, stretch);
  return out;
}
@vertex
fn diffuseVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SpriteOut {
  let d = diffuseRead[i];
  if (d.pos.w <= 0.0) { return hidden(); }
  let kind = d.vel.w;
  // A foam disc lying in the surface covers less of the screen than a camera-facing patch did: it is drawn wider.
  let size = select(select(0.0018, 0.0065, kind == 1.0), 0.0016, kind == 2.0) * (0.7 + 0.6 * hash1(i * 31u));
  var out: SpriteOut;
  out.uv = spriteCorner(v);
  out.style = vec4f(kind, clamp(d.pos.w * 1.5, 0.0, 1.0), distance(d.pos.xyz, F.eye.xyz), size); out.world = d.pos.xyz;
  out.foam = vec2f(97.0 * hash1(i * 13u), d.pos.w);
  if (kind == 1.0) {
    // Foam lies on the water: a disc in the surface's tangent plane, seen edge-on at grazing angles, not a ball facing
    // the camera. Its fragments then sit at their own depth, interpolated from the corners.
    let n = waterNormal(d.pos.xyz);
    // R5: drawn along the flow that carries it and drawn out by it, up to three times its width, so that foam on a
    // current or behind a crest lies in streaks; still foam stays round.
    let along = d.vel.xyz - n * dot(d.vel.xyz, n);
    let drift = length(along);
    let tangent = select(normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(n.x) > 0.9))), along / max(drift, 1e-6), drift > 0.01);
    let stretch = select(1.0, 1.0 + min(drift / 0.15, 2.0), F.nozzleFlange.z > 0.5);
    let world = d.pos.xyz + (tangent * out.uv.x * stretch + cross(n, tangent) * out.uv.y) * size;
    out.stretch = stretch;
    out.clip = F.proj * (F.view * vec4f(world, 1.0)); out.world = world; out.normal = n;
    return out;
  }
  if (kind == 2.0) {
    // A bubble at its own radius, flattened along the vertical from a millimetre or so as real ones are. One smaller than
    // a pixel and a half is drawn that wide, fainter by what it lacks (w), so a cloud of fine bubbles reads as a haze.
    let radius = bubbleRadius(i);
    let view = (F.view * vec4f(d.pos.xyz, 1.0)).xyz;
    let drawn = max(radius, 1.5 * 2.0 * -view.z / (F.proj[1][1] * F.viewport.y));
    let vertical = (F.view * vec4f(upAxis(d.pos.xyz), 0.0)).xy;
    let upward = select(vec2f(0.0, 1.0), normalize(vertical), length(vertical) > 1e-3);
    let offset = (vec2f(upward.y, -upward.x) * out.uv.x + upward * out.uv.y * mix(1.0, 0.7, smoothstep(0.001, 0.003, radius))) * drawn;
    out.clip = F.proj * vec4f(view + vec3f(offset, 0.0), 1.0); out.style.w = radius / drawn;
    out.normal = vec3f(upward, 0.0); // the sprite's axes on screen, for its shading
    out.foam = vec2f(radius, 0.0);
    return out;
  }
  out.clip = billboard(d.pos.xyz, size, out.uv);
  return out;
}
// A foam patch at a fragment: its light (rgb, premultiplied) and how much of the pixel it covers (a).
// A patch of bubbles: the films where they meet scatter the light, the bubbles between let the water show. Thick and fresh
// it is nearly solid white; draining as it ages, its walls thin to filaments and the holes open. Overlapping patches fill
// each other's holes, so that foam piled up reads white and a thin sheet as lace.
fn foamPatch(in: SpriteOut, r2: f32, toEye: vec3f) -> vec4f {
  // The bubbles stay round in a patch drawn out by the flow: the pattern is laid along its true length.
  let cells = vec2f(in.uv.x * max(in.stretch, 1.0), in.uv.y) * (in.style.w / FOAM_BUBBLE) + in.foam.x;
  let walls = mix(0.18, 0.7, smoothstep(0.5, 6.0, in.foam.y));
  // A ragged outline, a few bubbles deep and in two sizes, so that a patch, even alone, never shows as a disc.
  let ragged = r2 + 0.9 * (valueNoise(vec3f(cells * 0.35, in.foam.x)) - 0.5) + 0.45 * (valueNoise(vec3f(cells * 0.9, in.foam.x + 3.0)) - 0.5);
  // Seen from under the water it is lit through: daylight diffused by its bubbles, a neutral white as bright as the light
  // falling on it, thinner than from above, a soft glow rather than a net; edge-on it is a thin layer, not a long smear.
  if (dot(in.normal, toEye) < 0.0) {
    let through = dot(diffuseLight(upAxis(in.world)), vec3f(0.2126, 0.7152, 0.0722)); // lit from above, through itself
    let glow = 0.45 * in.style.y * (1.0 - smoothstep(0.0, 0.75, ragged)) * smoothstep(0.05, 0.3, -dot(in.normal, toEye));
    return vec4f(vec3f(1.1 * through) * glow, glow);
  }
  let cover = 0.9 * in.style.y * foamLace(cells, walls) * (1.0 - smoothstep(0.15, 0.75, ragged));
  // Diffuse white, under the sky and in the sun (it scatters what falls on it, as the floor does).
  var light = diffuseLight(in.normal);
  if (F.sunLight.w > 0.5) { light += F.sunLight.rgb * 0.9 * max(dot(in.normal, lightDirection()), 0.0); }
  return vec4f(0.85 * light * cover, cover);
}
// Whether a sprite's fragment is hidden: behind an opaque thing, behind a jet's surface (R4) or, but for bubbles, behind
// water nearer than it (foam, which lies on the surface, within a voxel of it).
fn spriteHidden(in: SpriteOut) -> bool {
  let depths = textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy;
  let seen = distance(in.world, F.eye.xyz);
  let kind = in.style.x;
  if (seen > depths.x) { return true; }
  let jet = textureLoad(jetDepth, vec2i(in.clip.xy), 0).x;
  if (jet > 0.0 && -(F.view * vec4f(in.world, 1.0)).z > jet + 0.3 * F.particle.w) { return true; }
  if (kind == 2.0 || F.jetCounts.z > 0.5 || seen <= depths.y + select(0.25, 1.0, kind == 1.0) * F.volumeMin.w) { return false; }
  // Behind water: hidden, as a free surface (a crest in front, the surface seen from above) would show it elsewhere than
  // a sprite can be drawn. Foam seen through the tank's flat glass, where the water was met, is shifted by little and
  // stays (the whitewater of a wave seen from the side): unless the surface is crossed on the way.
  return kind != 1.0 || !throughGlass(in.world, depths.y);
}
// Whether the line from the eye to p meets the water first at the glass (an eye outside the tank, entering it through a
// side or the floor, the water met within the glass's thickness of the pane), not at a free surface.
fn throughGlass(p: vec3f, firstWater: f32) -> bool {
  if (eyeInTank()) { return false; }
  let direction = normalize(p - F.eye.xyz);
  let entry = boxHit(F.eye.xyz, direction, F.tankMin.xyz, F.tankMax.xyz).x;
  let at = F.eye.xyz + direction * entry;
  return at.y < F.tankMax.y - 1e-3 && abs(firstWater - entry) < 2.0 * F.tankMin.w + 0.005;
}

// ---------- R5: foam as one layer (after Akinci et al. 2013, "Screen space foam rendering") ----------
// The foam patches are not blended one over another, which showed each patch's outline: their light and coverage are
// summed into one buffer, and the composite turns the summed coverage into opacity, 1 - exp(-k c). Overlapping patches
// then merge with no seam, thin foam stays lace and piled-up foam goes solid white.
@group(0) @binding(48) var foamLayer: texture_2d<f32>; // summed foam light (rgb) and coverage (a)
@group(0) @binding(49) var foamNearest: texture_2d<f32>; // distance from the eye to the nearest foam (m), FOAM_NONE where none
const FOAM_NONE = 60000.0; // m, beyond any scene (and within half floats)
const FOAM_OPACITY = 1.6; // per unit of summed coverage (visual choice: one fresh patch alone covers about three quarters)
struct FoamOut { @location(0) layer: vec4f, @location(1) nearest: f32 }
@fragment
fn foamSplatFs(in: SpriteOut) -> FoamOut {
  if (in.style.x != 1.0) { discard; }
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || spriteHidden(in)) { discard; }
  let layer = foamPatch(in, r2, normalize(F.eye.xyz - in.world));
  return FoamOut(layer, select(FOAM_NONE, distance(F.eye.xyz, in.world), layer.a > 0.05)); // the nearest wins (min blend)
}
// Opacity of the foam layer at a pixel for a thing `seen` metres from the eye: the foam hides it only from behind.
fn foamCover(pixel: vec2i, seen: f32) -> f32 {
  if (seen <= textureLoad(foamNearest, pixel, 0).x) { return 0.0; }
  return 1.0 - exp(-FOAM_OPACITY * textureLoad(foamLayer, pixel, 0).a);
}
@fragment
fn foamShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let summed = textureLoad(foamLayer, vec2i(fragment.xy), 0);
  if (summed.a < 1e-3) { discard; }
  return vec4f(summed.rgb / summed.a, 1.0 - exp(-FOAM_OPACITY * summed.a));
}

// ---------- R5: the cloud of fine bubbles ----------
// Under a plunging jet or a breaking wave the water drags down mostly fine bubbles (three quarters of the entrained ones
// are under a millimetre across here, bubbleRadius): too many and too small to be seen one by one, together they scatter
// the light and the water goes milky white. Each fine bubble stands for a puff of them; the puffs' light and density are
// summed in one layer, as the foam's, and laid over the scene as 1 - exp(-k d). The larger bubbles stay beads.
@group(0) @binding(50) var bubbleCloud: texture_2d<f32>; // summed light of the puffs (rgb) and their density (a)
const FINE_BUBBLE = 0.0005;   // m of radius under which a bubble belongs to the cloud
const CLOUD_PUFF = 0.8;       // radius of the puff of fine bubbles one stands for, in solver cells (visual choice: wide
                              // enough that the puffs of a plume touch, a cloud and not dots)
const CLOUD_OPACITY = 1.2;    // per unit of summed density (visual choice)
fn fineInCloud(radius: f32) -> bool { return F.nozzleFlange.w > 0.5 && radius < FINE_BUBBLE; }
@vertex
fn bubbleCloudVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SpriteOut {
  let d = diffuseRead[i];
  if (d.pos.w <= 0.0 || d.vel.w != 2.0 || !fineInCloud(bubbleRadius(i))) { return hidden(); }
  var out: SpriteOut;
  out.uv = spriteCorner(v);
  out.clip = billboard(d.pos.xyz, CLOUD_PUFF * F.particle.w, out.uv);
  out.style = vec4f(2.0, clamp(d.pos.w, 0.0, 1.0), distance(d.pos.xyz, F.eye.xyz), CLOUD_PUFF * F.particle.w); out.world = d.pos.xyz;
  return out;
}
@fragment
fn bubbleCloudFs(in: SpriteOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || spriteHidden(in)) { discard; }
  let depths = textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy;
  let seen = distance(in.world, F.eye.xyz);
  // Lit from above through the water, its light crossing the water in front as a bead's does.
  let crossed = select(max(seen - depths.y, 0.0), seen, eyeInTank() && wet(F.eye.xyz));
  let density = 0.2 * in.style.y * exp(-3.0 * r2) * (1.0 - r2);
  return vec4f(diffuseLight(upAxis(in.world)) * exp(-F.absorb.rgb * crossed) * density, density);
}
@fragment
fn cloudShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let summed = textureLoad(bubbleCloud, vec2i(fragment.xy), 0);
  if (summed.a < 1e-3) { discard; }
  return vec4f(summed.rgb / summed.a, 1.0 - exp(-CLOUD_OPACITY * summed.a));
}

@fragment
fn spriteFs(in: SpriteOut) -> @location(0) vec4f {
  // Offset from the sprite's axis in radii, view axes: a disc for every kind but the droplet, whose straight part is
  // removed first, leaving a round end cap or the cross-section of a rod.
  var lateral = in.uv;
  // A bubble's sprite stands along the up of gravity as seen on screen (sideways under a turned gravity): its offset in
  // view axes, so that its silver band and its glint sit where the light really is.
  if (in.style.x == 2.0) { lateral = vec2f(in.normal.y, -in.normal.x) * in.uv.x + in.normal.xy * in.uv.y; }
  if (in.style.x == 3.0) {
    let q = vec2f(sign(in.uv.x) * max(abs(in.uv.x) - in.normal.z, 0.0), in.uv.y);
    lateral = in.normal.xy * q.x + vec2f(-in.normal.y, in.normal.x) * q.y;
  }
  let r2 = dot(lateral, lateral);
  if (r2 > 1.0) { discard; }
  // in.world is the sprite's centre for billboards, the fragment's own point on a foam disc. Bubbles live in the water
  // and are seen through it; the rest hides behind water nearer than it (spriteHidden).
  if (spriteHidden(in)) { discard; }
  let depths = textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy;
  let seen = distance(in.world, F.eye.xyz);
  let kind = in.style.x;
  let toEye = normalize(F.eye.xyz - in.world);
  if (kind == 1.0) { // foam: a patch of bubbles on the surface, lit along the water's normal
    if (F.nozzleFlange.z > 0.5) { discard; } // R5: drawn as one layer (foamSplatFs, foamShadeFs)
    let lone = foamPatch(in, r2, toEye);
    return vec4f(lone.rgb / max(lone.a, 1e-6), lone.a);
  }
  // spray, droplet and bubble: a small sphere, reflection and refraction of the room; a bubble is an empty rim.
  let viewNormal = vec3f(lateral, sqrt(1.0 - r2));
  let normal = normalize((F.invView * vec4f(viewNormal, 0.0)).xyz);
  let incident = -toEye;
  let fresnel = dielectricFresnel(dot(toEye, normal), 1.0, WATER_IOR);
  // A drop transmits what lies behind it, which this pass cannot read: it is drawn as its reflection (rim and
  // highlight) over the composite, transparent in the middle.
  let reflection = environmentRadiance(reflect(incident, normal));
  let highlight = pow(max(dot(reflect(incident, normal), lightDirection()), 0.0), 60.0) * 3.0;
  var colour = reflection + vec3f(highlight);
  if (kind == 3.0 && jetCount() > 0u) { colour += vec3f(1.0, 0.95, 0.8) * jetGlow(in.world) * 2.0; }
  var alpha = in.style.y * clamp(1.6 * fresnel + 0.12 + highlight, 0.0, 0.95);
  // A streak's ends fade, as in an exposure: overlapping streaks blend into one rod with no row of round tips. Only
  // where drops overlap: a lone streak of spray keeps its whole length.
  if (kind == 3.0) { alpha *= mix(1.0, 1.0 - smoothstep(0.5 * in.normal.z, in.normal.z + 1.0, abs(in.uv.x)), saturate(in.normal.z) * in.style.w); }
  if (kind == 2.0) {
    if (fineInCloud(in.foam.x)) { discard; } // R5: drawn in the cloud (bubbleCloudFs)
    // A resolved bubble is a bead of air: light meeting its wall farther than 1 / 1.33 of its radius from its centre
    // (r² > 0.57) passes the critical angle and is totally reflected, a silver band lit by the bright water above; inside
    // it the light goes through, a little brightened; the light above glints near its top. An unresolved one is a speck
    // as bright as its share of the pixel.
    let up = upAxis(in.world);
    let silver = smoothstep(0.5, 0.6, r2) * (1.0 - 0.5 * smoothstep(0.9, 1.0, r2));
    let lit = diffuseLight(up) * (1.0 + 0.5 * max(dot(normal, up), 0.0));
    let bead = clamp(0.18 + 0.75 * silver + highlight, 0.0, 0.95);
    alpha = in.style.y * clamp(mix(0.9 * in.style.w * (1.0 - r2), bead, smoothstep(0.6, 1.0, in.style.w)), 0.0, 0.95);
    // Its light crosses the water between it and the eye, as the composite's does: from the surface it is seen through
    // (depths.y), or all the way from an eye under the water (the depth target holds no surface then).
    let crossed = select(max(seen - depths.y, 0.0), seen, eyeInTank() && wet(F.eye.xyz));
    colour = (1.2 * lit + vec3f(highlight)) * exp(-F.absorb.rgb * crossed);
    // A bubble under the foam layer is hidden by it; one in front of it (through the glass, or from under the water) is not.
    alpha *= 1.0 - foamCover(vec2i(in.clip.xy), seen);
  }
  return vec4f(colour, alpha);
}

// ---------- R4: jets and sheets, a screen-space surface of the detached particles ----------
// After screen-space fluid rendering (van der Laan, Green & Sainz 2009) with the narrow-range filter of Truong & Yuksel
// (2018): the detached particles are drawn as the D1 capsules into a buffer of view depth (nearest wins) and one of
// thickness (summed); both are smoothed, the depth across neighbouring particles but not across depth gaps, and the
// surface is shaded once per pixel: reflection, refraction of the scene behind it, absorption over its thickness. Its
// normal comes from the thickness rather than the depth: a jet here is one or two particles across, too few for a
// smoothed depth to be round. A jet is then one smooth transparent rod and a lone drop a round bead.
struct JetParticle { centre: vec4f, velocity: vec4f } // xyz m, fade; xyz m/s, crowd
@group(0) @binding(39) var<storage, read_write> jetParticlesOut: array<JetParticle>;
// [0..4] indexed indirect draw of the capsules: 6, instances, 0, 0, 0; [8..11] the full-screen passes: 3, 1 when any, 0, 0.
@group(0) @binding(40) var<storage, read_write> jetDraw: array<atomic<u32>>;
// 16-pixel screen tiles a capsule touches (1), cleared each frame: the full-screen passes skip the others.
@group(0) @binding(47) var<storage, read_write> jetTiles: array<u32>;
const JET_TILE = 16;
@group(0) @binding(41) var<storage, read> jetParticles: array<JetParticle>;
@group(0) @binding(42) var jetIn: texture_2d<f32>;          // view depth (m) to filter, 0 where no jet
@group(0) @binding(46) var jetThicknessIn: texture_2d<f32>; // summed thickness (m) of the particles to filter, faded near the surface
@group(0) @binding(43) var jetThickness: texture_2d<f32>;   // smoothed thickness (m)
@group(0) @binding(44) var jetBehind: texture_2d<f32>;    // the scene as composited, seen through the jets
@group(0) @binding(45) var jetDepth: texture_2d<f32>;     // filtered view depth (m), 0 where no jet
const JET_FILTER_REACH = 12;     // pixels on each side, at most
const JET_EXPOSURE = 1.0 / 30.0; // s, streak of a crowded drop (visual choice)
const JET_CROWN = 1.5;           // drop radii: height at which overlapping particles stop raising the surface (visual choice)
const JET_LENS_REACH = 0.03;     // m, farthest the bent ray is followed to the scene behind (visual choice)
const JET_MAX_STRETCH = 8.0;     // radii (visual choice)

@compute @workgroup_size(64)
fn selectJetParticles(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let drop = detachedDrop(id.x);
  if (drop.fade <= 0.0) { return; }
  let slot = atomicAdd(&jetDraw[1], 1u);
  if (slot == 0u) { atomicStore(&jetDraw[9], 1u); }
  jetParticlesOut[slot] = JetParticle(vec4f(drop.centre, drop.fade), vec4f(drop.velocity, drop.crowd));
}
fn jetTileIndex(tile: vec2i) -> u32 { return u32(tile.x) + u32(tile.y) * u32((i32(F.viewport.x) + JET_TILE - 1) / JET_TILE); }
// A tile or one of its eight neighbours holds a capsule: the smoothing (less than a tile in reach) can reach this pixel.
fn nearJet(pixel: vec2i) -> bool {
  let tile = pixel / JET_TILE;
  let last = (vec2i(F.viewport.xy) + JET_TILE - 1) / JET_TILE - 1;
  for (var y = max(tile.y - 1, 0); y <= min(tile.y + 1, last.y); y++) {
    for (var x = max(tile.x - 1, 0); x <= min(tile.x + 1, last.x); x++) { if (jetTiles[jetTileIndex(vec2i(x, y))] != 0u) { return true; } }
  }
  return false;
}

struct JetOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) axis: vec3f,   // screen axis of the capsule (xy), half-length of its straight part in radii (z)
  @location(2) @interpolate(flat) centre: vec4f, // view-space centre (m), radius (m)
  @location(3) @interpolate(flat) fade: f32,
}
@vertex
fn jetVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> JetOut {
  let p = jetParticles[i];
  // Crowded drops (a jet, a sheet) are streaked over a longer exposure, so that the particles strung along a stream
  // join into one surface; a lone drop keeps the D1 streak.
  let crowd = p.velocity.w;
  let capsule = dropCapsule(Drop(p.centre.xyz, p.velocity.xyz, p.centre.w, crowd), mix(DROP_EXPOSURE, JET_EXPOSURE, crowd), mix(DROP_MAX_STRETCH, JET_MAX_STRETCH, crowd));
  let axis = capsule.xy; let radius = capsule.z; let stretch = capsule.w;
  let view = (F.view * vec4f(p.centre.xyz, 1.0)).xyz;
  let corner = spriteCorner(v);
  var out: JetOut;
  out.clip = F.proj * vec4f(view + vec3f((axis * corner.x * (1.0 + stretch) + vec2f(-axis.y, axis.x) * corner.y) * radius, 0.0), 1.0);
  out.uv = vec2f(corner.x * (1.0 + stretch), corner.y); out.axis = vec3f(axis, stretch); out.centre = vec4f(view, radius); out.fade = p.centre.w;
  return out;
}
// The capsule's front surface at this fragment (view space), with its half-thickness in w; discarded off the capsule and
// behind what hides it: an opaque thing, or water nearer than it (the jet that has entered the pool is the surface's).
fn jetFragment(in: JetOut) -> vec4f {
  let along = sign(in.uv.x) * max(abs(in.uv.x) - in.axis.z, 0.0);
  let r2 = along * along + in.uv.y * in.uv.y;
  if (r2 > 1.0) { discard; }
  let half = sqrt(1.0 - r2) * in.centre.w;
  let offset = (in.axis.xy * in.uv.x + vec2f(-in.axis.y, in.axis.x) * in.uv.y) * in.centre.w;
  let p = in.centre.xyz + vec3f(offset, half);
  let depths = textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy;
  let seen = length(p);
  if (seen > depths.x || (F.jetCounts.z < 0.5 && seen > depths.y + 0.25 * F.volumeMin.w)) { discard; }
  return vec4f(p, half);
}
struct JetDepthOut { @location(0) depth: f32, @builtin(frag_depth) test: f32 }
@fragment
fn jetDepthFs(in: JetOut) -> JetDepthOut {
  let p = jetFragment(in);
  jetTiles[jetTileIndex(vec2i(in.clip.xy) / JET_TILE)] = 1u;
  return JetDepthOut(-p.z, clamp(-p.z * 0.01, 0.0, 1.0)); // nearest wins; 100 m of depth range is plenty
}
@fragment
fn jetThicknessFs(in: JetOut) -> @location(1) f32 {
  return 2.0 * jetFragment(in).w * in.fade;
}

// One axis of the smoothing, both buffers at once. Thickness: a Gaussian, also into empty pixels, so that the particles
// strung along a stream merge and its outline is smooth. Depth: the narrow-range filter over the neighbours of the same
// surface (one farther than `range` behind is another surface, or none, and is left out; one nearer than `range` in front
// counts as at the edge of the range, so that a nearer jet does not pull this one forward); an empty pixel takes the
// weighted depth of its neighbours, so that the smoothed outline has a depth. The reach follows the drop's size on screen.
struct JetFilterOut { @location(0) depth: f32, @location(1) thickness: f32 }
fn jetFilter(pixel: vec2i, step: vec2i) -> JetFilterOut {
  if (!nearJet(pixel)) { return JetFilterOut(0.0, 0.0); }
  let z = textureLoad(jetIn, pixel, 0).x;
  let last = vec2i(textureDimensions(jetIn)) - 1;
  let radius = 0.3 * F.particle.w;
  let range = radius;
  // Without a depth here, the reach of the nearest drop is unknown: that of one 30 cm from the eye bounds it.
  let onScreen = radius * F.proj[1][1] * 0.5 * F.viewport.y / select(0.3, z, z > 0.0); // pixels
  let reach = i32(clamp(ceil(onScreen), 1.0, f32(JET_FILTER_REACH)));
  let sigma = 0.5 * f32(reach) + 0.5;
  var thickness = textureLoad(jetThicknessIn, pixel, 0).x;
  var thicknessWeight = 1.0;
  var depthSum = z; var depthWeight = select(0.0, 1.0, z > 0.0);
  for (var k = 1; k <= reach; k++) {
    let w = exp(-f32(k * k) / (2.0 * sigma * sigma));
    for (var s = -1; s <= 1; s += 2) {
      let q = clamp(pixel + step * k * s, vec2i(0), last);
      thickness += w * textureLoad(jetThicknessIn, q, 0).x; thicknessWeight += w;
      let d = textureLoad(jetIn, q, 0).x;
      if (d <= 0.0 || (z > 0.0 && d > z + range)) { continue; }
      depthSum += w * select(d, max(d, z - range), z > 0.0); depthWeight += w;
    }
  }
  return JetFilterOut(select(0.0, depthSum / depthWeight, depthWeight > 0.0), thickness / thicknessWeight);
}
@fragment
fn jetFilterXFs(@builtin(position) fragment: vec4f) -> JetFilterOut { return jetFilter(vec2i(fragment.xy), vec2i(1, 0)); }
@fragment
fn jetFilterYFs(@builtin(position) fragment: vec4f) -> JetFilterOut { return jetFilter(vec2i(fragment.xy), vec2i(0, 1)); }

fn jetViewPoint(pixel: vec2f, z: f32) -> vec3f {
  let ndc = vec2f(pixel.x * F.viewport.z * 2.0 - 1.0, 1.0 - pixel.y * F.viewport.w * 2.0);
  let far = F.invProj * vec4f(ndc, 1.0, 1.0);
  let ray = far.xyz / far.w;
  return ray * (z / -ray.z);
}
fn jetThicknessAt(pixel: vec2i) -> f32 { return textureLoad(jetThickness, clamp(pixel, vec2i(0), vec2i(textureDimensions(jetThickness)) - 1), 0).x; }
// Height of the front surface over the screen plane: half the thickness, as for a round jet or drop, saturating at
// JET_CROWN drop radii so that particles overlapping in a jet (whose thicknesses add) do not raise bumps on it.
fn jetHeight(pixel: vec2i, radius: f32) -> f32 { return JET_CROWN * radius * (1.0 - exp(-0.5 * jetThicknessAt(pixel) / (JET_CROWN * radius))); }
@fragment
fn jetShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(fragment.xy);
  if (!nearJet(pixel)) { discard; }
  let z = textureLoad(jetDepth, pixel, 0).x;
  let radius = 0.3 * F.particle.w;
  let thickness = jetThicknessAt(pixel);
  // The outline: where the smoothed thickness passes a fraction of a drop's; a thin rim (or a jet fading into the pool)
  // lets the scene through.
  let alpha = smoothstep(0.15 * radius, 0.6 * radius, thickness);
  if (z <= 0.0 || alpha <= 0.0) { discard; }
  // Normal: the front of a body symmetric about the screen plane stands half its thickness out of that plane, which is
  // exact for a round jet or drop; overlapping particles only add bumps to it.
  let metresPerPixel = z / (F.proj[1][1] * 0.5 * F.viewport.y);
  let slope = 0.5 * vec2f(jetHeight(pixel + vec2i(1, 0), radius) - jetHeight(pixel - vec2i(1, 0), radius),
    jetHeight(pixel - vec2i(0, 1), radius) - jetHeight(pixel + vec2i(0, 1), radius)) / metresPerPixel;
  let nView = normalize(vec3f(-slope, 1.0));
  let p = jetViewPoint(fragment.xy, z);
  let n = normalize((F.invView * vec4f(nView, 0.0)).xyz);
  let world = (F.invView * vec4f(p, 1.0)).xyz;
  let v = normalize(F.eye.xyz - world);
  let fresnel = dielectricFresnel(max(dot(n, v), 0.0), 1.0, WATER_IOR);
  // Through the jet: the ray bent at the front surface and again, about as much, at the back (a thin lens), carried on
  // to what the composite drew behind (the first opaque thing or water, `sceneDepth`) and looked up there, at most
  // JET_LENS_REACH away: farther, the slightest bump of the smoothed surface would scatter the image; beyond the tank and
  // the table, the panorama in the bent direction. A drop thus shows a bent patch of the scene and absorbs over the water
  // crossed.
  let crossed = min(thickness, 4.0 * radius);
  let entering = refract(-v, n, 1.0 / WATER_IOR);
  let bent = normalize(-v + 2.0 * (entering + v) * select(0.0, 1.0, dot(entering, entering) > 0.0));
  let depths = textureLoad(sceneDepth, pixel, 0).xy;
  let seen = length(p);
  let background = min(depths.x, depths.y);
  var behind = environmentRadiance(bent);
  if (background < 1e5) {
    let landing = F.proj * (F.view * vec4f(world + bent * clamp(background - seen, 0.0, JET_LENS_REACH), 1.0));
    let uv = vec2f(0.5, -0.5) * landing.xy / landing.w + 0.5;
    if (landing.w > 0.0 && all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) { behind = textureSampleLevel(jetBehind, clampSampler, uv, 0.0).rgb; }
  }
  var colour = mix(behind * exp(-F.absorb.xyz * crossed), environmentRadiance(reflect(-v, n)), fresnel);
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    let h = normalize(l + v);
    colour += F.sunLight.rgb * 0.9 * PI * dielectricFresnel(max(dot(v, h), 0.0), 1.0, WATER_IOR) * ggxLobe(n, v, l, 0.01);
  }
  // P8: the light guided along a lit jet, scattered over the water crossed (as jetLight in the traced water).
  if (jetCount() > 0u) { colour += vec3f(1.0, 0.95, 0.8) * jetGlow(world - n * 0.5 * crossed) * crossed * 60.0; }
  // Development views (renderer.jetDebug): 1 the normal, 2 the thickness (one particle diameter white).
  if (F.jetCounts.w == 1.0) { return vec4f(nView * 0.5 + 0.5, 1.0); }
  if (F.jetCounts.w == 2.0) { return vec4f(vec3f(thickness / (2.0 * radius)), 1.0); }
  return vec4f(colour, alpha);
}

// ---------- P7: the tap, a rasterised PBR mesh (factor materials from Blender) ----------
struct TapVertex { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) colour: vec3f, @location(3) metallic: f32, @location(4) roughness: f32 }
struct TapOut { @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) colour: vec3f, @location(3) metallic: f32, @location(4) roughness: f32 }
struct TapFragment { @location(0) colour: vec4f, @location(1) depth: f32 }
@vertex
fn tapVs(in: TapVertex) -> TapOut {
  let world = (F.tapModel * vec4f(in.position, 1.0)).xyz;
  var out: TapOut;
  out.clip = F.proj * (F.view * vec4f(world, 1.0));
  out.world = world;
  out.normal = normalize((F.tapModel * vec4f(in.normal, 0.0)).xyz);
  out.colour = in.colour; out.metallic = in.metallic; out.roughness = in.roughness;
  return out;
}
@fragment
fn tapFs(in: TapOut) -> TapFragment {
  let n = normalize(in.normal);
  let view = normalize(F.eye.xyz - in.world);
  let facing = select(n, -n, dot(n, view) < 0.0);
  let colour = shadeSurfacePbr(facing, view, in.colour, in.metallic, in.roughness);
  return TapFragment(vec4f(colour, 1.0), distance(F.eye.xyz, in.world));
}
