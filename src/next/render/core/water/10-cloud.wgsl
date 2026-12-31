// ---------- R5: the cloud of fine bubbles ----------
// Under a plunging jet or a breaking wave the water drags down mostly fine bubbles (three quarters of the entrained ones
// are under a millimetre across here, bubbleRadius): too many and too small to be seen one by one, together they scatter
// the light and the water goes milky white. Each fine bubble stands for a puff of them (and is a speck of its own, spriteFs);
// the puffs' light and density are
// summed in one layer, as the foam's, and laid over the scene as 1 - exp(-k d). The larger bubbles stay beads.
@group(0) @binding(50) var bubbleCloud: texture_2d<f32>; // summed light of the puffs (rgb) and their density (a)
const FINE_BUBBLE = 0.0005;   // m of radius under which a bubble belongs to the cloud
const CLOUD_PUFF = 0.45;      // radius of a fine-bubble puff in solver cells, capped in metres so lone bubbles stay subtle
const CLOUD_PUFF_MAX = 0.006; // m, cap on puff radius in large tanks
const CLOUD_OPACITY = 0.85;   // per unit of summed density above the cloud onset floor
const CLOUD_ONSET = 0.09;     // summed density floor: a few fine bubbles are specks (spriteFs), only dense plumes turn milky
const CLOUD_MAX_ALPHA = 0.55; // keep heavy plumes translucent rather than solid white smoke
// With the raft of bubbles, plumes as filmed through a glass flume: solid white under a breaking wave, milky as they thin.
const BEAD_BELOW = 0.35; // of the light from above: what the floor and the table send up to the underside of a bubble
const BEAD_HAZE = 0.35;  // share of the light that the water around spreads into its mirror
const SPECK = 0.8;       // opacity of a bubble as wide as the pixel
fn plumes() -> f32 { return select(0.0, 1.0, F.nozzleFlange.z > 1.5); }
fn fineInCloud(radius: f32) -> bool { return F.nozzleFlange.w > 0.5 && radius < FINE_BUBBLE; }
@vertex
fn bubbleCloudVs(@builtin(vertex_index) v: u32, @builtin(instance_index) live: u32) -> SpriteOut {
  let d = diffuseShown(diffuseLiveRead[live]);
  if (d.pos.w <= 0.0 || diffuseKind(d) != 2.0 || !fineInCloud(bubbleRadius(diffuseTag(d)))) { return hidden(); }
  let image = imageOf(d.pos.xyz, v / 6u);
  if (image.seen <= 0.0) { return hidden(); }
  let puff = min(CLOUD_PUFF * F.particle.w, CLOUD_PUFF_MAX) * (1.0 + 0.5 * plumes());
  var out: SpriteOut;
  out.uv = spriteCorner(v % 6u);
  out.clip = billboard(image.centre, puff, out.uv);
  out.style = vec4f(2.0, clamp(d.pos.w, 0.0, 1.0), image.seen, puff); out.world = d.pos.xyz; out.stretch = image.face;
  return out;
}
// Clean underwater illumination for bubbles & fine bubble clouds: silvery-cool ambient at night (no muddy brown lamp cast)
// plus direct light from submerged LEDs/neons.
fn bubbleAmbient(world: vec3f, up: vec3f) -> vec3f {
  var lit = diffuseLight(up);
  let nAmt = nightAmount();
  if (nAmt > 0.01) {
    let luma = dot(lit, vec3f(0.2126, 0.7152, 0.0722));
    lit = mix(lit, vec3f(luma) * vec3f(0.84, 0.94, 1.16), 0.78 * nAmt);
  }
  if (waterLightCount() > 0u) { lit += waterLightsSimple(world, up) * 0.8; }
  if (glowing()) { lit += glowSource(world) * F.glowRange.w; }
  return lit;
}
// The opaque thing and the water at a pixel, for a bubble: an eye in the tank's air meets the water too.
fn bubbleDepths(pixel: vec2i) -> vec2f {
  let depths = textureLoad(sceneDepth, pixel, 0).xy;
  return vec2f(depths.x, select(abs(depths.y), 1e6, straightEye() && eyeInTank()));
}
@fragment
fn bubbleCloudFs(in: SpriteOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0 || spriteHidden(in) || density(in.world) < 0.48) { discard; }
  let depths = bubbleDepths(vec2i(in.clip.xy));
  let seen = in.style.z;
  let underwaterEye = eyeInTank() && wet(F.eye.xyz);
  // Clip underwater bubble puffs to the water silhouette so they never float in empty air above the surface.
  if (!underwaterEye && depths.y > 1e5) { discard; }
  let submerge = select(smoothstep(depths.y - 0.55 * in.style.w, depths.y + 0.1 * in.style.w, seen), 1.0, underwaterEye);
  if (submerge <= 0.001) { discard; }
  // Lit from above through the water, its light crossing the water in front as a bead's does.
  let crossed = select(max(seen - depths.y, 0.0), seen, underwaterEye);
  let up = upAxis(in.world);
  let lit = bubbleAmbient(in.world, up);
  let litBoost = clamp(length(waterLightsSimple(in.world, up)), 0.0, 1.0);
  let nightFade = mix(1.0, mix(0.45, 0.95, litBoost), nightAmount());
  let puffDensity = mix(0.08, foamOf(vec3f(0.15, 0.21, 0.21)), plumes()) * in.style.y * exp(-3.5 * r2) * (1.0 - r2) * submerge * nightFade
    * mix(1.0, 2.0 * valueNoise(in.world * 520.0), 0.75 * plumes()); // grain of the bubbles: a lone puff is no disc
  return vec4f(lit * exp(-F.absorb.rgb * crossed) * puffDensity, puffDensity);
}
@fragment
fn cloudShadeFs(@builtin(position) fragment: vec4f) -> @location(0) vec4f {
  let summed = textureLoad(bubbleCloud, vec2i(fragment.xy), 0);
  let effective = max(summed.a - CLOUD_ONSET * (1.0 + 2.8 * plumes()), 0.0);
  if (effective < 1e-3) { discard; }
  return vec4f(summed.rgb / summed.a, min(1.0 - exp(-CLOUD_OPACITY * effective), mix(CLOUD_MAX_ALPHA, 0.9, plumes())));
}

@fragment
fn spriteFs(in: SpriteOut) -> @location(0) vec4f {
  // Offset from the sprite's centre in radii, view axes: a disc (the solver's drops have their own dropletFs, 11-jets).
  var lateral = in.uv;
  // A bubble's sprite stands along the up of gravity as seen on screen (sideways under a turned gravity): its offset in
  // view axes, so that its silver band and its glint sit where the light really is.
  if (in.style.x == 2.0) { lateral = vec2f(in.normal.y, -in.normal.x) * in.uv.x + in.normal.xy * in.uv.y; }
  let r2 = dot(lateral, lateral);
  if (r2 > 1.0) { discard; }
  // in.world is the sprite's centre for billboards, the fragment's own point on a foam disc. Bubbles live in the water
  // and are seen through it; the rest hides behind water nearer than it (spriteHidden).
  if (spriteHidden(in)) { discard; }
  let kind = in.style.x;
  let depths = bubbleDepths(vec2i(in.clip.xy));
  let seen = select(distance(in.world, F.eye.xyz), in.style.z, kind == 2.0);
  let toEye = normalize(F.eye.xyz - in.world);
  if (kind == 4.0) {
    // Mist: a soft puff of droplets far smaller than a pixel. It scatters the light as foam does (diffuse, about white),
    // and forward the sun's (the silver lining of spray against the light); faint, so that only many overlapping puffs
    // read as a haze.
    let up = upAxis(in.world);
    var light = 0.85 * diffuseLight(up);
    if (F.sunLight.w > 0.5) { light += F.sunLight.rgb * (0.25 + 0.6 * pow(max(dot(-toEye, lightDirection()), 0.0), 6.0)); }
    if (waterLightCount() > 0u) { light += waterLightsSimple(in.world, up) * 0.4; }
    if (glowing()) { light += glowAtSpeed(length(in.normal)) * F.glowRange.w; }
    return vec4f(light, in.style.y * 0.025 * exp(-3.0 * r2) * (1.0 - r2));
  }
  if (kind == 1.0) { // foam: a patch of bubbles on the surface, lit along the water's normal
    if (F.nozzleFlange.z > 0.5) { discard; } // R5: drawn as one layer (foamSplatFs, foamShadeFs)
    let lone = foamPatch(in, r2, toEye);
    return vec4f(lone.rgb / max(lone.a, 1e-6), lone.a);
  }
  // spray and bubble: a small sphere, reflection and refraction of the room; a bubble is an empty rim.
  let viewNormal = vec3f(lateral, sqrt(1.0 - r2));
  let normal = normalize((F.invView * vec4f(viewNormal, 0.0)).xyz);
  let incident = -toEye;
  let fresnel = dielectricFresnel(dot(toEye, normal), 1.0, WATER_IOR);
  let reflection = environmentRadiance(reflect(incident, normal));
  let sunVis = select(envNightScale(), clamp(dot(F.sunLight.rgb, vec3f(0.2126, 0.7152, 0.0722)), 0.0, 2.0), F.sunLight.w > 0.5);
  let highlight = pow(max(dot(reflect(incident, normal), lightDirection()), 0.0), 60.0) * 3.0 * sunVis;
  var colour = reflection + vec3f(highlight);
  var alpha = in.style.y * clamp(1.6 * fresnel + 0.12 + highlight, 0.0, 0.95);
  if (kind != 2.0) {
    // Spray: the ball lens of the solver's own drops (11-jets), the scene seen upside down through it.
    colour = dropLens(lateral, in.world, in.style.w, vec2i(in.clip.xy)) + vec3f(highlight);
    alpha = in.style.y * (1.0 - smoothstep(0.6, 1.0, r2));
  }
  if (glowing() && kind == 0.0) { colour += glowAtSpeed(length(in.normal)) * 2.0 * in.style.w * F.glowRange.z; }
  if (kind == 2.0) {
    if (density(in.world) < 0.48) { discard; } // strictly underwater
    let underwaterEye = eyeInTank() && wet(F.eye.xyz);
    // A bubble lives strictly inside the water: discard pixels in empty air above or in front of the water surface.
    if (!underwaterEye && (depths.y > 1e5 || seen + in.foam.x * 1.5 < depths.y)) { discard; }
    // A resolved bubble is a bead of air (31 December, after the glass of jeantimex/foam). Light meeting its wall farther
    // than 1 / 1.33 of its radius from its centre is totally reflected: a band that mirrors the room, the window in one
    // place and the dark table in another, not a line of one colour. Just inside it little light comes through; the middle
    // is clear. The light glints on its side, and once more across it. An unresolved one is a speck as bright as its share
    // of the pixel: a fine bubble too, which alone shows as a point of light, and in number as the cloud (R5).
    let up = upAxis(in.world);
    let amb = bubbleAmbient(in.world, up);
    let litBoost = clamp(length(waterLightsSimple(in.world, up)), 0.0, 1.0);
    let nightOpacity = mix(1.0, mix(0.45, 0.9, litBoost), nightAmount());
    let off = sqrt(r2);
    let band = smoothstep(0.68, 0.78, off);
    let mirrored = reflect(incident, normal);
    let around = mix(mix(BEAD_BELOW * amb, reflection, smoothstep(-0.25, 0.2, dot(mirrored, up))), amb, BEAD_HAZE);
    let across = pow(max(dot(normal, normalize(-lightDirection() + 1.2 * toEye)), 0.0), 40.0);
    let glints = vec3f(1.5 * highlight) + 0.8 * across * amb;
    let clear = 0.05 + 0.3 * smoothstep(0.45, 0.72, off);
    let bead = clamp(mix(clear, 0.9, band) * nightOpacity + highlight + 0.5 * across, 0.0, 0.95) * (1.0 - smoothstep(0.88, 1.0, off));
    let resolved = smoothstep(0.6, 1.0, in.style.w);
    alpha = in.style.y * mix(SPECK * in.style.w * (1.0 - r2) * nightOpacity, bead, resolved);
    let speck = amb * 1.5 + vec3f(highlight);
    // Its light crosses the water between it and the eye, as the composite's does: from the surface it is seen through
    // (depths.y), or all the way from an eye under the water (the depth target holds no surface then).
    let crossed = select(max(seen - depths.y, 0.0), seen, underwaterEye);
    colour = mix(speck, mix(0.5 * amb, around, band) + glints, resolved) * exp(-F.absorb.rgb * crossed);
    // A bubble under the foam layer is hidden by it; one in front of it (through the glass, or from under the water) is not.
    alpha *= 1.0 - foamCover(vec2i(in.clip.xy), seen);
  }
  return vec4f(colour, alpha);
}

