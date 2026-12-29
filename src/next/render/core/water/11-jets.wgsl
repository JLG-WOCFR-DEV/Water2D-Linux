// ---------- R4: jets and sheets, a screen-space surface of the detached particles ----------
// After screen-space fluid rendering (van der Laan, Green & Sainz 2009) with the narrow-range filter of Truong & Yuksel
// (2018): the detached particles are drawn as the D1 capsules into a buffer of view depth (nearest wins) and one of
// thickness (summed); both are smoothed, the depth across neighbouring particles but not across depth gaps, and the
// surface is shaded once per pixel: reflection, refraction of the scene behind it, absorption over its thickness. Its
// normal comes from the thickness rather than the depth: a jet here is one or two particles across, too few for a
// smoothed depth to be round. A jet is then one smooth transparent rod and a lone drop a round bead.
struct JetParticle { centre: vec4f, velocity: vec4f } // xyz m, fade; xyz m/s, crowd (below zero in a sheet)
@group(0) @binding(39) var<storage, read_write> jetParticlesOut: array<JetParticle>;
// [0..4] indexed indirect draw of the capsules: 6, instances, 0, 0, 0; [8..11] the full-screen passes: 3, 1 when any, 0, 0;
// [12..16] R19: indexed indirect draw of the lone drops (droplets of 08-splashes): 6, instances, 0, 0, 0.
@group(0) @binding(40) var<storage, read_write> jetDraw: array<atomic<u32>>;
// R19: the detached particles away from every stream, drawn one by one as droplets (dropletListVs reads them at 41).
@group(0) @binding(66) var<storage, read_write> dropParticlesOut: array<JetParticle>;
// R19: the flight paths of every active emitter, as JetPaths (bounds[2j].w = 1 when stream j exists, bounds[2j + 1].w its
// radius in m), vertical pours included: they only decide which particles join the stream surface.
@group(0) @binding(67) var<storage, read> streamPaths: JetPaths;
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
const ROD_LENS_REACH = 0.4;      // m, the same through a tap's stream, whose surface is smooth (visual choice)
const JET_MAX_STRETCH = 8.0;     // radii (visual choice)
const SHEET_RADIUS = 0.42;        // cells, a drop of a sheet: it closes on the next one, half a cell to a cell away (visual choice)

// R19: how much of a detached particle belongs to a stream from a nozzle, 1 within its radius and a cell, 0 beyond two
// cells. Only those join the smoothed surface: a spray of scattered drops welded into one sheet would lose its relief,
// hence its refraction, and draw as a flat slab (or nothing at all against a plain wall).
// y: how far downstream of that stream's nozzle (m).
fn streamShare(p: vec3f) -> vec2f {
  var share = vec2f(0.0);
  let cell = F.particle.w;
  for (var j = 0u; j < 4u; j++) {
    if (streamPaths.bounds[2u * j].w < 0.5) { continue; }
    if (any(p < streamPaths.bounds[2u * j].xyz - 2.0 * cell) || any(p > streamPaths.bounds[2u * j + 1u].xyz + 2.0 * cell)) { continue; }
    var nearest = 1e18;
    for (var i = 0u; i < 24u; i++) {
      let a = streamPaths.points[j * 25u + i].xyz; let b = streamPaths.points[j * 25u + i + 1u].xyz; let edge = b - a;
      let delta = p - (a + edge * clamp(dot(p - a, edge) / max(dot(edge, edge), 1e-12), 0.0, 1.0));
      nearest = min(nearest, dot(delta, delta));
    }
    let r = streamPaths.bounds[2u * j + 1u].w;
    let part = 1.0 - smoothstep(r + cell, r + 2.0 * cell, sqrt(nearest));
    if (part > share.x) {
      let nozzle = streamPaths.points[j * 25u].xyz;
      share = vec2f(part, dot(p - nozzle, normalize(streamPaths.points[j * 25u + 1u].xyz - nozzle)));
    }
  }
  return share;
}

// R19: a stream is slow, hence packed, near its nozzle: there its core reaches about half the rest density, too dense to
// be a drop (detachedDrop stops at 0.45) and too thin for the traced surface (0.5), so it was drawn in pieces or not at
// all. A particle moving along a stream joins it up to STREAM_RHO; the still water at its foot stays the pool's.
const STREAM_RHO = 0.62;
const STREAM_MIN_SPEED = 0.3; // m/s: a tap's stream leaves at about 0.45
fn streamParticle(i: u32) -> Drop {
  let stride = u32(F.tapFlags.w);
  var drop = Drop(shownAt(F.particle.xyz + particles[i * stride].xyz * F.particle.w), vec3f(0.0), 0.0, 1.0);
  let rho = density(drop.centre);
  if (rho >= STREAM_RHO || any(drop.centre < F.tankMin.xyz)) { return drop; }
  drop.velocity = particles[i * stride + 1u].xyz * F.particle.w;
  if (dot(drop.velocity, drop.velocity) < STREAM_MIN_SPEED * STREAM_MIN_SPEED) { return drop; }
  drop.fade = smoothstep(STREAM_RHO, STREAM_RHO - 0.08, rho);
  return drop;
}

// A particle of a stream is drawn as a streak centred on it: one just poured has no path behind it, so its streak (its
// velocity in the list, which serves nothing else) stops at the nozzle instead of standing out above it.
fn streamParticleOut(drop: Drop, share: vec2f) -> JetParticle {
  let halfStreak = 0.5 * length(drop.velocity) * JET_EXPOSURE;
  let kept = clamp(share.y / max(halfStreak, 1e-6), 0.0, 1.0);
  return JetParticle(vec4f(drop.centre, drop.fade * share.x), vec4f(drop.velocity * kept, drop.crowd));
}

@compute @workgroup_size(64)
fn selectJetParticles(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let drop = detachedDrop(id.x);
  if (drop.fade <= 0.0) {
    let packed = streamParticle(id.x);
    if (packed.fade <= 0.0) { return; }
    let along = streamShare(packed.centre);
    if (along.x <= 0.0) { return; }
    let slot = atomicAdd(&jetDraw[1], 1u);
    if (slot == 0u) { atomicStore(&jetDraw[9], 1u); }
    jetParticlesOut[slot] = streamParticleOut(packed, along);
    return;
  }
  // Complementary fades: a drop leaving a stream passes from one drawing to the other without a jump.
  let share = streamShare(drop.centre);
  if (share.x < 1.0) {
    dropParticlesOut[atomicAdd(&jetDraw[13], 1u)] = JetParticle(vec4f(drop.centre, drop.fade * (1.0 - share.x)), vec4f(drop.velocity, packedDrop(id.x, drop.crowd)));
  }
  if (share.x <= 0.0) { return; }
  let slot = atomicAdd(&jetDraw[1], 1u);
  if (slot == 0u) { atomicStore(&jetDraw[9], 1u); }
  jetParticlesOut[slot] = streamParticleOut(drop, share);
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
  // Below zero (K5, a sheet over the vessel's rim): the long streak, but its full width, since its neighbours lie beside it.
  let crowd = abs(p.velocity.w); let thinned = max(p.velocity.w, 0.0);
  let capsule = dropCapsule(Drop(p.centre.xyz, p.velocity.xyz, p.centre.w, thinned), mix(DROP_EXPOSURE, JET_EXPOSURE, crowd), mix(DROP_MAX_STRETCH, JET_MAX_STRETCH, crowd), select(0.3, SHEET_RADIUS, p.velocity.w < 0.0) * F.particle.w);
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
  let depths = waterMet(textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy);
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
// The front of a tap's stream at `p`, seen along `v`: that of a round rod about the stream's path. Wide against the
// particles, the stream's summed thickness is even across it: its normal alone drew a flat pane, unseen against a plain
// wall. xyz: view-space normal, w: its share, 0 away from every stream that falls straight down.
// `tapSpill`: how far outside the rod the point is, just under the mouth, where drops as wide as they are would stick out.
var<private> tapSpill: f32;
fn tapRod(p: vec3f, v: vec3f, drop: f32) -> vec4f {
  var rod = vec4f(0.0, 0.0, 1.0, 0.0); var nearest = 1e9;
  for (var j = 0u; j < 4u; j++) {
    if (streamPaths.bounds[2u * j].w < 0.5) { continue; }
    let start = streamPaths.points[j * 25u].xyz; let first = streamPaths.points[j * 25u + 1u].xyz - start;
    if (first.y >= -0.985 * length(first)) { continue; }
    for (var i = 0u; i < 24u; i++) {
      let a = streamPaths.points[j * 25u + i].xyz; let edge = streamPaths.points[j * 25u + i + 1u].xyz - a;
      if (dot(edge, edge) < 1e-10) { break; }
      let along = dot(p - a, edge) / dot(edge, edge);
      if (along < select(0.0, -0.2, i == 0u) || along > 1.0) { continue; }
      // Across the path and the sight line: how far from the rod's middle the ray passes.
      let side = normalize(cross(edge, v)); let offset = dot(p - a, side);
      // The same flow, faster, is thinner; never drawn thinner than its drops.
      let radius = max(streamPaths.bounds[2u * j + 1u].w * sqrt(length(first) / length(edge)), 1.2 * drop) + 0.5 * drop;
      if (abs(offset) >= nearest) { continue; }
      nearest = abs(offset);
      let x = clamp(offset / radius, -0.96, 0.96);
      let toEye = normalize(v - side * dot(v, side) - normalize(edge) * dot(v, normalize(edge)));
      let n = side * x + toEye * sqrt(1.0 - x * x);
      rod = vec4f(normalize((F.view * vec4f(n, 0.0)).xyz), 1.0 - smoothstep(1.2, 1.8, abs(offset) / radius));
      tapSpill = smoothstep(0.95, 1.1, abs(offset) / radius) * (1.0 - smoothstep(0.012, 0.03, distance(p, start)));
    }
  }
  return rod;
}
@fragment
fn jetShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let pixel = vec2i(fragment.xy);
  if (!nearJet(pixel)) { discard; }
  let z = textureLoad(jetDepth, pixel, 0).x;
  let radius = 0.3 * F.particle.w;
  let thickness = jetThicknessAt(pixel);
  // The outline: where the smoothed thickness passes a fraction of a drop's; a thin rim (or a jet fading into the pool)
  // lets the scene through.
  var alpha = smoothstep(0.15 * radius, 0.6 * radius, thickness);
  if (z <= 0.0 || alpha <= 0.0) { discard; }
  // Normal: the front of a body symmetric about the screen plane stands half its thickness out of that plane, which is
  // exact for a round jet or drop; overlapping particles only add bumps to it.
  let metresPerPixel = z / (F.proj[1][1] * 0.5 * F.viewport.y);
  let slope = 0.5 * vec2f(jetHeight(pixel + vec2i(1, 0), radius) - jetHeight(pixel - vec2i(1, 0), radius),
    jetHeight(pixel - vec2i(0, 1), radius) - jetHeight(pixel + vec2i(0, 1), radius)) / metresPerPixel;
  let p = jetViewPoint(fragment.xy, z);
  let rod = tapRod((F.invView * vec4f(p, 1.0)).xyz, normalize(F.eye.xyz - (F.invView * vec4f(p, 1.0)).xyz), radius);
  alpha *= 1.0 - tapSpill;
  let nView = normalize(mix(normalize(vec3f(-slope, 1.0)), rod.xyz, 0.8 * rod.w));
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
  // R19: the back face mirrors the front one about the screen plane, so a round jet bends the ray twice and a sheet
  // (parallel faces) shifts it without turning it. Past the critical angle the ray keeps its direction in the water.
  let back = normalize((F.invView * vec4f(nView.xy, -nView.z, 0.0)).xyz);
  let leaving = refract(entering, -back, WATER_IOR);
  let bent = select(entering, leaving, dot(leaving, leaving) > 0.0);
  let depths = waterMet(textureLoad(sceneDepth, pixel, 0).xy);
  let seen = length(p);
  let background = min(depths.x, depths.y);
  var behind = environmentRadiance(bent);
  if (background < 1e5) {
    let landing = F.proj * (F.view * vec4f(world + bent * clamp(background - seen, 0.0, mix(JET_LENS_REACH, ROD_LENS_REACH, rod.w)), 1.0));
    let uv = vec2f(0.5, -0.5) * landing.xy / landing.w + 0.5;
    if (landing.w > 0.0 && all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) { behind = textureSampleLevel(jetBehind, clampSampler, uv, 0.0).rgb; }
  }
  var absorb = F.absorb.xyz;
  if (F.materialDims.w > 0.5) { // oil and honey keep their colour in the stream
    let m = materialsAt(world - v * 0.5 * crossed);
    absorb += (OIL_ABSORB * m.r + HONEY_ABSORB * m.g) / max(m.a, 0.25);
  }
  // As a lone drop's: the rays bent the most, at the rod's two edges, skim its inner face and lose light there.
  let rim = 1.0 - rod.w * DROP_RIM_DARK * smoothstep(0.45, 1.0, 1.0 - dot(rod.xyz, normalize(-p)) * dot(rod.xyz, normalize(-p)));
  var colour = mix(behind * exp(-absorb * crossed) * rim, environmentRadiance(reflect(-v, n)), fresnel);
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    let h = normalize(l + v);
    colour += F.sunLight.rgb * 0.9 * PI * dielectricFresnel(max(dot(v, h), 0.0), 1.0, WATER_IOR) * ggxLobe(n, v, l, 0.01);
  }
  // P8: the light guided along a lit jet, scattered over the water crossed (as jetLight in the traced water).
  if (jetCount() > 0u) { colour += vec3f(1.0, 0.95, 0.8) * jetGlow(world - n * 0.5 * crossed) * crossed * 60.0; }
  if (glowing()) { colour += glowSource(world - n * 0.5 * crossed) * crossed * F.glowRange.z; }
  // Development views (renderer.jetDebug): 1 the normal, 2 the thickness (one particle diameter white).
  if (F.jetCounts.w == 1.0) { return vec4f(nView * 0.5 + 0.5, 1.0); }
  if (F.jetCounts.w == 2.0) { return vec4f(vec3f(thickness / (2.0 * radius)), 1.0); }
  return vec4f(colour, alpha);
}


// R19 (point 4): a lone drop is a small ball lens. Through it the scene behind is seen upside down and shrunk, from a
// field nearly as wide as a half-space, the light crossing the water twice; its rim, where the rays are bent the most and
// skim its inner face, is darker; the room and the light shine off its front. Under DROP_LENS_PIXELS of radius none of
// this can be told apart and its details would only flicker from frame to frame: it is then drawn as the same lens
// averaged over its disc, a point as bright as the drop.
const DROP_LENS_PIXELS = 3.0; // screen radius from which a drop shows its image of the scene (visual choice)
const DROP_RIM_DARK = 0.5;    // how much of the light through the outer rim is lost (visual choice)
// What a ray leaving the drop at `origin` along `direction` meets: the composite where it lands (what the camera saw
// there: right for the near scene, about right for the far one), the panorama when it leaves the screen.
fn behindDrop(origin: vec3f, direction: vec3f, pixel: vec2i, seen: f32) -> vec3f {
  let depths = waterMet(textureLoad(sceneDepth, pixel, 0).xy);
  let background = min(depths.x, depths.y);
  if (background < 1e5) {
    let landing = F.proj * (F.view * vec4f(origin + direction * max(background - seen, 0.0), 1.0));
    let uv = vec2f(0.5, -0.5) * landing.xy / landing.w + 0.5;
    if (landing.w > 0.0 && all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) { return textureSampleLevel(jetBehind, clampSampler, uv, 0.0).rgb; }
  }
  return environmentRadiance(direction);
}
// The lens at `lateral` (view axes, in radii from its axis) without the light's highlight.
fn dropLens(lateral: vec2f, centre: vec3f, radius: f32, pixel: vec2i) -> vec3f {
  let r2 = min(dot(lateral, lateral), 0.999);
  let toEye = normalize(F.eye.xyz - centre);
  let n = normalize((F.invView * vec4f(lateral, sqrt(1.0 - r2), 0.0)).xyz);
  let fresnel = dielectricFresnel(dot(toEye, n), 1.0, WATER_IOR);
  // In through the front, across the sphere (a chord of -2 n·t radii) and out of the far side, bent again.
  let inside = refract(-toEye, n, 1.0 / WATER_IOR);
  let chord = -2.0 * dot(inside, n);
  let exitNormal = n + chord * inside;
  let leaving = refract(inside, -exitNormal, WATER_IOR);
  let bent = select(inside, leaving, dot(leaving, leaving) > 0.0);
  let rim = 1.0 - DROP_RIM_DARK * smoothstep(0.55, 1.0, r2);
  let through = behindDrop(centre + exitNormal * radius, bent, pixel, distance(centre, F.eye.xyz)) * exp(-F.absorb.xyz * chord * radius) * rim;
  return mix(through, environmentRadiance(reflect(-toEye, n)), fresnel);
}
@fragment
fn dropletFs(in: SpriteOut) -> @location(0) vec4f {
  // Offset from the streak's axis in radii, its straight part removed: a round end cap or the cross-section of a rod.
  let q = vec2f(sign(in.uv.x) * max(abs(in.uv.x) - in.normal.z, 0.0), in.uv.y);
  let lateral = in.normal.xy * q.x + vec2f(-in.normal.y, in.normal.x) * q.y;
  let r2 = dot(lateral, lateral);
  if (r2 > 1.0 || spriteHidden(in)) { discard; }
  let toEye = normalize(F.eye.xyz - in.world);
  let n = normalize((F.invView * vec4f(lateral, sqrt(1.0 - r2), 0.0)).xyz);
  let reflected = reflect(-toEye, n);
  let sunVis = select(envNightScale(), clamp(dot(F.sunLight.rgb, vec3f(0.2126, 0.7152, 0.0722)), 0.0, 2.0), F.sunLight.w > 0.5);
  let highlight = pow(max(dot(reflected, lightDirection()), 0.0), 60.0) * 3.0 * sunVis;
  var colour: vec3f;
  var alpha = in.style.y;
  if (in.stretch < 0.5) {
    // Without the jet layer (?jets=0) the composite is not copied: the drop is its reflection over the scene.
    let fresnel = dielectricFresnel(dot(toEye, n), 1.0, WATER_IOR);
    colour = environmentRadiance(reflected) + vec3f(highlight);
    alpha *= clamp(1.6 * fresnel + 0.12 + highlight, 0.0, 0.95);
  } else {
    let pixel = vec2i(in.clip.xy);
    let detail = smoothstep(DROP_LENS_PIXELS - 1.0, DROP_LENS_PIXELS, in.foam.y);
    if (detail >= 1.0) {
      colour = dropLens(lateral, in.world, in.foam.x, pixel) + vec3f(highlight);
    } else {
      // The disc's mean: its centre and six points around it, equal areas; the highlight's mean is 3/122 of its peak
      // (a mirror ball sends its projected area evenly over all directions; a cos⁶⁰ lobe holds 2π/61 of them).
      var mean = dropLens(vec2f(0.0), in.world, in.foam.x, pixel);
      for (var k = 0; k < 6; k++) {
        let a = f32(k) * PI / 3.0 + 0.5;
        mean += dropLens(0.76 * vec2f(cos(a), sin(a)), in.world, in.foam.x, pixel);
      }
      mean = mean / 7.0 + vec3f(3.0 / 122.0 * 3.0 * sunVis);
      colour = mix(mean, dropLens(lateral, in.world, in.foam.x, pixel) + vec3f(highlight), detail);
    }
    // Its edge anti-aliased over about a pixel. A streak is the drop's path over the exposure: each of its points held the
    // drop for a diameter's share of the path, 1 / (1 + stretch) of the time, and shows the scene the rest of it.
    alpha *= (1.0 - smoothstep(1.0 - 2.0 / max(in.foam.y, 1.0), 1.0, r2)) / (1.0 + in.normal.z);
  }
  if (jetCount() > 0u) { colour += vec3f(1.0, 0.95, 0.8) * jetGlow(in.world) * 2.0; }
  if (glowing()) { colour += glowSource(in.world) * 2.0 * in.foam.x * F.glowRange.z; }
  // A streak's ends fade, as in an exposure: overlapping streaks blend into one rod with no row of round tips. Only
  // where drops overlap: a lone streak of spray keeps its whole length.
  alpha *= mix(1.0, 1.0 - smoothstep(0.5 * in.normal.z, in.normal.z + 1.0, abs(in.uv.x)), saturate(in.normal.z) * in.style.w);
  return vec4f(colour, alpha);
}
