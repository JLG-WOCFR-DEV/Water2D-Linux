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
  frameColour: vec4f, // xy: foot of the tap that stands behind a round vessel (tank x, z); z: its size against the model's, 0 without one; w: from the inside's floor down to the table (m)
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
  obstacleCount: vec4f, // P18: fixed boxes drawn (MAX_OBSTACLES at most), desk floor, then the aquarium's glass: thickness
                        // of the solver's wall (0: drawn where the solver has it) and of the pane drawn in its place (m)
  // P18 fixed obstacles (scene colliders, tank frame): per box i, [3i] centre (m), [3i + 1] half extents (m), [3i + 2]
  // orientation quaternion xyzw, local → tank. [1].w, [4].w: half the inside of the glass along x and z; [7].w, [10].w:
  // where the outside is the solver's again (solverAt, m).
  obstacles: array<vec4f, 24>,
  // M1: per object slot i, the look of its material (liquid/solidLooks.ts): [2i] roughness, metallic, transmission,
  // pattern (SOLID_PATTERNS index); [2i + 1] IOR, porosity. Zeros read as a plain plastic.
  bodyLooks: array<vec4f, 16>,
  tapFlags: vec4f,    // x = 1 when the tap is drawn; y: how long before the solver's state the picture is (s), z: how long ago
                      // spray and foam last moved (s), both 0 but in slow motion (liquid/shownTime.ts); w = particle stride in vec4 units
  sh: array<vec4f, 9>,
  roomMood: vec4f,               // x: nightAmount [0..1], y: roomLamp [0..1], z: waterLightCount, w: windowGlow [0..1]
  waterLights: array<vec4f, 18>, // up to 6 submersible LEDs/neons x 3 vec4f (pos+kind, axis+size, colour+intensity)
  viewFlags: vec4f,              // x: diorama (1 = glass-free water), y: vizMode (0 water, 1 pressure, 2 velocity, 3 forces, 4 vorticity), z: vizOpacity, w: simTime (s)
  pressureDims: vec4f,           // Lot 1: solver pressure volume, cells per axis (origin, cell size: F.particle); w = 1 when bound
  levelMarks: vec4f,             // O3 level marks on the front and back panes: step (m), major every n steps, scale count, shown (1/0)
  levelScales: array<vec4f, 2>,  // per scale: x of its ticks (tank frame, m), label side (+1 towards +x, -1 towards -x); two per vec4
  calmLevel: vec4f,              // O3: x = share of the surface drawn at the solver's column heights (0 live, 1 calm water),
                                 // y = foam decay time (s): 2.54 tap water, 3.85 sea water; bath foam: clock of its ageing, 60 (08-splashes foamLife),
                                 // z = R8 anisotropic surface max ratio (0 = off / isotropic baseline, e.g. 2.5 = Yu & Turk),
                                 // w = bench flags: 1 = R13 wet glass film on the side panes (13-wetness), 2 = R12 air pockets (08-splashes),
                                 // 4 = beach film, plus 8 x R13 meniscus slope a/w in thousandths (07-ripples meniscusNormal; 0 = off)
  deskWater: vec4f,              // G1a: grid of the water spilled on the desk (14-desk-water)
  deskCells: vec4f,
  glow: vec4f,                   // K1 glowing plankton (08-splashes glowSource): linear colour, radiance per metre of fully lit water (0 = off)
  glowRange: vec4f,              // K1: speed where spray starts to light and where it is full (m/s), gain of drops and of foam
  // Light in the water (15-light, `?light=1`): cells of its volume and w = 1 when it is on; reduced scattering of the
  // suspended matter (1/m) and its asymmetry; photons per side, their offset in a cell, their first step; share of the new
  // light per frame, cones per cell, steps of a cone, length of a step in widths of the cone.
  lightGrid: vec4f,
  lightMedium: vec4f,
  lightRays: vec4f,
  lightField: vec4f,
  // The lamp of the scene's light (`spot`), seen with the light volume only: place (tank frame, m) and cosine of the
  // cone's edge; direction and cosine where the edge starts to fade; irradiance at its target, target distance squared
  // (m2; 0: no lamp).
  spotPlace: vec4f,
  spotAxis: vec4f,
  spotColour: vec4f,
  // A5: water sliding on the four outer vertical glass faces (14-desk-water, 04-bodies).
  glassBounds: vec4f, // outerLo.x, outerLo.z, outerHi.x, outerHi.z (solver space, m)
  glassGrid: vec4f,   // outerLo.y (m), cellMetres (m), nuZ, nuX (nv lives in F.deskCells.w; 0 = off)
  rock: vec4f,        // the scene's rock (16-rock): first node of its lattice (tank frame, m), node spacing (m)
  inspect: vec4f,     // the view that looks at the simulation (17-inspect, 0: none); where it starts across the picture (scene pixels);
                      // z: where its cut is, from one side of the tank (0) to the other (1)
  // What the visitor set (liquid/waterStyle.ts), 1 = as the experience has it: reflections, ripples, foam born, its opacity;
  // size of its flecks, how it gathers, bubbles born, their rise; drops thrown, their size, then the kind of foam (0 tap, 1 sea, 2 bath).
  styleWater: vec4f,
  styleFoam: vec4f,
  styleDrops: vec4f,
  // The sun through the tank onto the table (19-table-light): the part of the table reckoned (tank frame, corner xz and size,
  // m; 0: off), then the shares of the caustic map that hold the floor and the table.
  tableSun: vec4f,
  sunMap: vec4f,
  sunRays: vec4f, // where the lattice of rays aims but for its outer ring (corner, a cell's sides), moved within a cell at each picture
  // The laser (21-laser): its place (tank frame, m) and half the angle of its fan; its direction and the beam's width (one
  // standard deviation, m); its power by colour, and its rays (0: off).
  laserPlace: vec4f,
  laserAxis: vec4f,
  laserColour: vec4f,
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
struct Diffuse { pos: vec4f, vel: vec4f } // xyz m, remaining life s; xyz m/s, kind (0 spray, 1 foam, 2 bubble, 4 mist) + tag / 2 (08-splashes.wgsl diffuseTag)
@group(0) @binding(12) var<storage, read_write> diffuse: array<Diffuse>;
@group(0) @binding(13) var<storage, read_write> diffuseCursor: atomic<u32>;
@group(0) @binding(14) var sceneDepth: texture_2d<f32>;
@group(0) @binding(15) var<storage, read> diffuseRead: array<Diffuse>;
// Lot 2: the live slots, compacted by updateDiffuse each simulated frame into two lists, foam and the rest, and the two
// indirect draws that cover them only ([0..5): foam, [5..10): the rest; index count 6, instance count = live slots), so
// that an idle ring of 131 k slots costs nothing to draw and each pass draws only the kinds it shows.
@group(0) @binding(51) var<storage, read_write> diffuseLive: array<u32>;      // foam
@group(0) @binding(56) var<storage, read_write> diffuseLiveOther: array<u32>; // spray, bubbles, mist
@group(0) @binding(52) var<storage, read_write> diffuseDraw: array<atomic<u32>, 10>;
@group(0) @binding(53) var<storage, read> diffuseLiveRead: array<u32>;        // the list the draw covers
// P7 audio events: bubbles that reach the surface this frame (position xyz m, radius m), at most POP_CAPACITY per frame.
@group(0) @binding(18) var<storage, read_write> pops: array<vec4f>;
@group(0) @binding(19) var<storage, read_write> popCount: atomic<u32>;
const POP_CAPACITY = 64u;
// S2 orientations from the solver (apic3d.wgsl Pose): quaternion body frame to world, angular velocity and shape id.
struct Pose { orientation: vec4f, angular: vec4f, inverseInertia0: vec4f, inverseInertia1: vec4f, inverseInertia2: vec4f, squash: vec4f, squashRate: vec4f, press: vec4f }
@group(0) @binding(16) var<storage, read> poses: array<Pose, 8>;
@group(0) @binding(17) var dye: texture_3d<f32>; // P6: R, G, B, A = cyan, magenta, yellow, salt fractions at cell centres
// P7: the tap, rasterised before the composite (linear colour, distance from the eye); the composite shows it wherever
// it is nearer than the first thing a ray would meet.
@group(0) @binding(22) var materials: texture_3d<f32>; // P7: same grid as the dye volume; in a scene with a rock, its distances (16-rock)
@group(0) @binding(23) var oilColumnsOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(24) var oilColumns: texture_2d<f32>;
// Two indirect draws, plain then oil. Column writers agree on the same integer counts (no reduction order).
@group(0) @binding(26) var<storage, read_write> oilDraws: array<atomic<u32>>;
// K2: light of the water per solver cell, 0 to 1 (liquid/apic/glow.wgsl; the solver's grid: origin and cell of F.particle).
@group(0) @binding(70) var glowVolume: texture_3d<f32>;
@group(0) @binding(20) var tapColour: texture_2d<f32>;
@group(0) @binding(21) var tapDepth: texture_2d<f32>;
// The solver's walls of glass are two cells thick (15 mm), the panes drawn 5 mm (liquid/shownGlass.ts). Outside them the
// drawn space is the solver's moved in against the pane, back in place at the tray: what is read from the solver at a
// drawn point is read at solverAt of it, what comes from the solver is drawn at shownAt. Both are p without such glass.
fn solverAt(p: vec3f) -> vec3f { return glassMapped(p, F.obstacleCount.w, F.obstacleCount.z); }
fn shownAt(p: vec3f) -> vec3f { return glassMapped(p, F.obstacleCount.z, F.obstacleCount.w); }
fn glassMapped(p: vec3f, before: f32, after: f32) -> vec3f {
  if (F.obstacleCount.z <= 0.0) { return p; }
  let inner = vec2f(F.obstacles[1].w, F.obstacles[4].w); let outer = vec2f(F.obstacles[7].w, F.obstacles[10].w);
  let r = abs(p.xz);
  let wall = inner + (r - inner) * (after / before);
  let beyond = outer - (outer - r) * (outer - inner - after) / (outer - inner - before);
  let mapped = select(select(select(beyond, wall, r < inner + before), r, r <= inner), r, r >= outer) * select(vec2f(1.0), vec2f(-1.0), p.xz < vec2f(0.0));
  return vec3f(mapped.x, p.y, mapped.y);
}
// The picture may be of an instant before the solver's last state: its particles are moved back along their velocity, those
// inside the tank kept in it.
fn particleVelocity(i: u32) -> vec3f { return particles[i * u32(F.tapFlags.w) + 1u].xyz * F.particle.w; }
fn particleAt(i: u32) -> vec3f {
  let now = F.particle.xyz + particles[i * u32(F.tapFlags.w)].xyz * F.particle.w;
  if (F.tapFlags.y <= 0.0) { return now; }
  let then = now - particleVelocity(i) * F.tapFlags.y;
  if (any(now < F.tankMin.xyz) || any(now > F.tankMax.xyz)) { return then; }
  return vec3f(clamp(then.x, F.tankMin.x, F.tankMax.x), max(then.y, F.tankMin.y), clamp(then.z, F.tankMin.z, F.tankMax.z));
}
fn quatRotate(q: vec4f, v: vec3f) -> vec3f { let t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
// Body-frame point (radius units) of world point p for body i.
fn bodyLocal(i: u32, p: vec3f) -> vec3f {
  let b = bodies[i];
  let q = poses[i].orientation;
  let pose = poses[i];
  let offset = vec3f(pose.inverseInertia0.w, pose.inverseInertia1.w, pose.inverseInertia2.w); // ballast: centre of mass minus centroid
  // The duck flattened against a pane (`softened`, liquid/apic/apic3d.wgsl), undone.
  var away = p - bodyCentre(b);
  let flat = length(pose.squash.xyz);
  if (flat > 1e-4) { let n = pose.squash.xyz / flat; let along = n * dot(away, n); away = along / (1.0 - flat) + (away - along) / (1.0 + 0.5 * flat); }
  return quatRotate(vec4f(-q.xyz, select(q.w, 1.0, dot(q, q) < 0.5)), away) / bodyRadius(b) + offset;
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

