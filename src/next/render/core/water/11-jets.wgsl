// ---------- R4: jets and sheets, a screen-space surface of the detached particles ----------
// After screen-space fluid rendering (van der Laan, Green & Sainz 2009) with the narrow-range filter of Truong & Yuksel
// (2018): the detached particles are drawn as the D1 capsules into a buffer of view depth (nearest wins) and one of
// thickness (summed); both are smoothed, the depth across neighbouring particles but not across depth gaps, and the
// surface is shaded once per pixel: reflection, refraction of the scene behind it, absorption over its thickness. Its
// normal comes from the thickness rather than the depth: a jet here is one or two particles across, too few for a
// smoothed depth to be round. A jet is then one smooth transparent rod and a lone drop a round bead.
struct JetParticle { centre: vec4f, velocity: vec4f } // xyz m, fade; xyz m/s, crowd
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
const JET_MAX_STRETCH = 8.0;     // radii (visual choice)

// R19: how much of a detached particle belongs to a stream from a nozzle, 1 within its radius and a cell, 0 beyond two
// cells. Only those join the smoothed surface: a spray of scattered drops welded into one sheet would lose its relief,
// hence its refraction, and draw as a flat slab (or nothing at all against a plain wall).
fn streamShare(p: vec3f) -> f32 {
  var share = 0.0;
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
    share = max(share, 1.0 - smoothstep(r + cell, r + 2.0 * cell, sqrt(nearest)));
  }
  return share;
}

@compute @workgroup_size(64)
fn selectJetParticles(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(F.absorb.w)) { return; }
  let drop = detachedDrop(id.x);
  if (drop.fade <= 0.0) { return; }
  // Complementary fades: a drop leaving a stream passes from one drawing to the other without a jump.
  let share = streamShare(drop.centre);
  if (share < 1.0) {
    dropParticlesOut[atomicAdd(&jetDraw[13], 1u)] = JetParticle(vec4f(drop.centre, drop.fade * (1.0 - share)), vec4f(drop.velocity, drop.crowd));
  }
  if (share <= 0.0) { return; }
  let slot = atomicAdd(&jetDraw[1], 1u);
  if (slot == 0u) { atomicStore(&jetDraw[9], 1u); }
  jetParticlesOut[slot] = JetParticle(vec4f(drop.centre, drop.fade * share), vec4f(drop.velocity, drop.crowd));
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
  // R19: the back face mirrors the front one about the screen plane, so a round jet bends the ray twice and a sheet
  // (parallel faces) shifts it without turning it. Past the critical angle the ray keeps its direction in the water.
  let back = normalize((F.invView * vec4f(nView.xy, -nView.z, 0.0)).xyz);
  let leaving = refract(entering, -back, WATER_IOR);
  let bent = select(entering, leaving, dot(leaving, leaving) > 0.0);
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

