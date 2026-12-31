// ---------- splashes: diffuse particles (visual only, simulated time) ----------
fn hash1(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}
fn fluidVelocity(p: vec3f) -> vec3f {
  let uvw = (solverAt(p) - F.volumeMin.xyz) / (F.volumeMin.w * F.volumeDims.xyz);
  return textureSampleLevel(volume, clampSampler, uvw, 0.0).gba;
}
// K1, K2: water that lights up where it moves, as plankton does when the flow shears it, and fades in under a second. The
// solver's grid is far too coarse to resolve the shear that sets off a real cell (0.02 to 0.3 N/m2, Latz, Nauen & Rohr
// 2004): what lights it here is a visual setting (GlowField.ts). Radiance added per metre of water (linear).
fn glowing() -> bool { return USES_LIGHTS && F.glow.w > 0.0; }
fn glowAtSpeed(speed: f32) -> vec3f { return F.glow.rgb * F.glow.w * smoothstep(F.glowRange.x, F.glowRange.y, speed); }
fn glowSource(p: vec3f) -> vec3f {
  if (vessel() && spilling(p)) { return F.glow.rgb * F.glow.w; }
  let size = glowSize();
  let cell = clamp((p - F.particle.xyz) / glowCell(), vec3f(0.5), size - 0.5); // never into the sparks behind
  return F.glow.rgb * F.glow.w * textureSampleLevel(glowVolume, clampSampler, cell / (size * vec3f(1.0, 1.0, 2.0)), 0.0).r;
}
// K5: past the glass there are only drops in the air, out of the solver's grid; they fall faster than it takes to light up.
fn spilling(p: vec3f) -> bool { return distance(p.xz, bowlCentre().xz) > bowlRadius() + F.tankMin.w; }
const GLOW_DETAIL = 2.0; // GlowField.ts
fn glowCell() -> f32 { return F.particle.w / GLOW_DETAIL; }
fn glowSize() -> vec3f { return vec3f(textureDimensions(glowVolume)) * vec3f(1.0, 1.0, 0.5); }
// A living sea glows by points: part of the light is gathered in a few of the particles (glow.wgsl), found one cell after
// the other along the segment. Each is a ball of light GLOW_SPARK wide, or as wide as a pixel, for the same light.
const GLOW_SPARK = 0.0007;      // radius (m)
const GLOW_SPARK_SHARE = 0.3;  // share of the light in the sparks
const GLOW_SPARK_LIGHT = 5.5e-6; // water whose light the brightest sparks gather (m3): 1 / SPARKS_PER_LITRE over their mean brightness, 0.36
// One spark at most to a box of this many cells a side, about 6 mm: the ray looks into half as many of them as it has cells to
// cross, and few sparks share one (GlowField.ts sparkCells).
fn sparkCells() -> f32 { return clamp(round(0.0063 / glowCell()), 1.0, 4.0); }
var<private> sparkling = true; // K6: not along the mirrored branch of a ray
fn sparksAlong(origin: vec3f, direction: vec3f, begin: f32, end: f32) -> vec3f {
  let wide = sparkCells(); let size = ceil(glowSize() / wide); let cellSize = glowCell() * wide;
  let way = select(direction, vec3f(1e-7), abs(direction) < vec3f(1e-7)) / cellSize;
  let start = (origin - F.particle.xyz) / cellSize;
  var cell = floor(start + way * (begin + 1e-5));
  let forward = sign(way); let across = abs(1.0 / way);
  var next = (cell + max(forward, vec3f(0.0)) - start) / way;
  let pixel = 1.2 * F.viewport.w / max(F.proj[1][1], 1e-3); // 0.6 of a pixel, per metre
  let behind = i32(glowSize().z);
  var light = vec3f(0.0); var t = begin;
  for (var i = 0u; i < 400u && t < end; i++) {
    if (all(cell >= vec3f(0.0)) && all(cell < size)) {
      let spark = textureLoad(glowVolume, vec3i(cell) + vec3i(0, 0, behind), 0);
      if (spark.a > 0.0) {
        let place = F.particle.xyz + (cell + spark.rgb) * cellSize;
        let along = dot(place - origin, direction);
        let aside = place - origin - direction * along;
        let radius = max(GLOW_SPARK, pixel * length(place - F.eye.xyz));
        let shape = exp(-dot(aside, aside) / (radius * radius));
        if (along > begin && along < end && shape > 0.01) {
          light += exp(-F.absorb.rgb * along) * (spark.a * shape / (PI * radius * radius));
        }
      }
    }
    t = min(next.x, min(next.y, next.z));
    let step = vec3f(next.xyz <= vec3f(t));
    cell += step * forward; next += step * across;
  }
  return F.glow.rgb * F.glow.w * GLOW_SPARK_SHARE * GLOW_SPARK_LIGHT * light;
}
const GLOW_MAX_STEPS = 40u; // one midpoint sample per voxel up to this many: a longer path takes longer steps
// The light of a water segment that reaches its start: each point's, dimmed by the water before it. `transmission` is the
// whole segment's, dyes included.
fn glowAlong(origin: vec3f, direction: vec3f, travelled: f32, transmission: vec3f) -> vec3f {
  if (travelled <= 1e-4) { return vec3f(0.0); }
  let count = clamp(u32(ceil(travelled / F.volumeMin.w)), 1u, GLOW_MAX_STEPS);
  let ds = travelled / f32(count);
  let stepLoss = pow(max(transmission, vec3f(1e-6)), vec3f(1.0 / f32(count)));
  var reach = sqrt(stepLoss);
  var light = vec3f(0.0);
  var first = count; var last = 0u; // the sparks are looked for in the lit part only
  for (var i = 0u; i < count; i++) {
    let source = glowSource(origin + direction * ((f32(i) + 0.5) * ds));
    if (source.b > 0.0) { first = min(first, i); last = i + 1u; }
    light += reach * source;
    reach *= stepLoss;
  }
  if (last == 0u) { return vec3f(0.0); }
  let begin = max(f32(first) - 0.5, 0.0) * ds; let end = min((f32(last) + 0.5) * ds, travelled);
  light *= ds * (1.0 - GLOW_SPARK_SHARE);
  if (sparkling) { light += sparksAlong(origin, direction, begin, end); }
  return light;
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
// A stream that enters whole moves with itself: neither the speed against the flow around nor the crossing of the surface
// tells its plunge. What does is the water ahead, slower and deep enough (idea of jeantimex/foam, MIT, written anew,
// 31 December). Each particle gives its air once, over the PLUNGE_REACH cells it takes to be slowed down.
const PLUNGE_REACH = 2.5; // solver cells
const PLUNGE_SHARE = 0.4; // of that air: the rest is counted as its particles cross the surface (visual choice)
fn plungeInto(p: vec3f, v: vec3f, speed: f32, up: vec3f) -> f32 {
  if (speed < ENTRAINMENT_ONSET || dot(v, up) > -0.25 * speed) { return 0.0; }
  let way = v / speed;
  let ahead = p + way * PLUNGE_REACH * F.particle.w;
  if (density(ahead) < 0.8 || density(ahead + way * 1.5 * F.particle.w) < 0.8) { return 0.0; }
  return speed - dot(fluidVelocity(ahead), way);
}
// Le verre d'eau: so thin a stream goes through a small depth of water almost unslowed, and nothing ahead tells its plunge.
// The level beside it does: it was in the air a moment ago, it now has water around.
const BESIDE_STREAM = 3.0; // cells
fn waterAround(p: vec3f) -> f32 {
  var sides = 0.0;
  for (var a = 0u; a < 4u; a++) {
    let turn = f32(a) * 1.5707963;
    sides += step(0.5, density(p + BESIDE_STREAM * F.particle.w * vec3f(cos(turn), 0.0, sin(turn))));
  }
  return sides;
}
// Down there the stream still reads thinner than the water it goes through (0.3 to 0.45): that is no air.
fn bubbleWater(p: vec3f) -> f32 {
  let rho = density(p);
  if (!thickFoot() || rho >= 0.68 || rho < 0.12 || waterAround(p) < 3.0) { return rho; }
  return 1.0;
}
fn entersPool(p: vec3f, v: vec3f, speed: f32, dt: f32) -> bool {
  return speed > ENTRAINMENT_ONSET && v.y < -0.8 * speed && waterAround(p) >= 3.0 && waterAround(p - v * dt) < 3.0;
}
fn airDrawn(speed: f32) -> f32 { return min(BUBBLE_AIR * max(speed * speed - ENTRAINMENT_ONSET * ENTRAINMENT_ONSET, 0.0), 1.0); }
// Entrained bubbles are millimetric, 0.35 to 2.2 mm in radius, most of them under 0.5 mm; a bubble's radius follows its
// tag. MEAN_BUBBLE_VOLUME is kept fixed so impact entrainment counts stay calibrated.
// With the raft of bubbles the water has its say (29 December). In tap water bubbles merge as they touch: few, 0.45 to
// 2.6 mm. Salt (from 0.175 mol/L, Lessard & Zieminski 1971; the sea holds about 0.5) or a surfactant prevents it: more of
// them for the same air, most under half a millimetre, 0.25 to 2 mm (Harb & Foroutan 2019; Harb & Foroutan 2022). Fine ones
// rise about half as fast: the plume of the sea stays milky longer, and feeds its foam longer.
fn foamOf(kinds: vec3f) -> f32 { return kinds[u32(clamp(F.styleDrops.z, 0.0, 2.0))]; } // tap, sea, bath
fn bathFoam() -> bool { return F.styleDrops.z > 1.5 && F.nozzleFlange.z > 1.5; }
// Le verre d'eau: a stream as thin as a pencil, looked at from a hand's breadth. It draws down more of them, and finer; clean
// water keeps few of those that reach the surface (visual choices).
const GLASS_BUBBLES = vec3f(0.00016, 0.0011, 8.0); // m, m, how many more
const GLASS_PLUNGED = 0.7; // the same for those of the stream
const GLASS_FOAM = 0.04;
fn foamKept() -> f32 { return select(1.0, GLASS_FOAM, thickFoot()); }
fn bubbleRadius(tag: u32) -> f32 {
  let h = hash1(tag * 31u);
  if (thickFoot()) { return GLASS_BUBBLES.x * pow(GLASS_BUBBLES.y / GLASS_BUBBLES.x, h * h * h); }
  if (F.nozzleFlange.z <= 1.5) { return 0.00035 * pow(2.2 / 0.35, h * h * h); }
  let finest = foamOf(vec3f(0.00045, 0.00025, 0.00025));
  return finest * pow(foamOf(vec3f(0.0026, 0.0020, 0.0016)) / finest, h * h * h);
}
// For the same air drawn under, their number goes as one over their mean volume, here against that of the single law above.
fn bubbleCount() -> f32 { if (thickFoot()) { return GLASS_BUBBLES.z; } return select(1.0, foamOf(vec3f(0.57, 1.55, 2.6)), F.nozzleFlange.z > 1.5); }
// R15: each particle carries its own random tag, drawn at birth from the particle of water that spawned it, in the
// fraction of its kind (vel.w = kind + tag / 2). Its size, radius, lace and lifetimes follow the tag; they followed its
// ring slot, which atomicAdd hands out in a different order on every run, so the same instant drew other bubbles.
fn diffuseKind(d: Diffuse) -> f32 { return floor(d.vel.w); }
fn diffuseTag(d: Diffuse) -> u32 { return u32(fract(d.vel.w) * 1048576.0); }
fn bornTag(seed: u32) -> f32 { return 0.499 * hash1(seed * 2654435761u + 977u); }
const MEAN_BUBBLE_VOLUME = 1.38e-8; // m³
// The flow read next to a pane is that of half a cell away, towards the pane too: bubbles were pressed into the edges of the
// tank and rose there in columns. Water does not go through the glass: that part of the flow fades within a cell of it.
fn besideGlass(p: vec3f, flow: vec3f) -> vec3f {
  if (vessel()) {
    let off = p.xz - bowlCentre().xz; let r = max(length(off), 1e-6); let radial = vec3f(off.x, 0.0, off.y) / r;
    let kept = flow - radial * max(dot(flow, radial), 0.0) * (1.0 - saturate((bowlRadius() - r) / F.particle.w));
    return vec3f(kept.x, max(kept.y, 0.0) + min(kept.y, 0.0) * saturate((p.y - F.tankMin.y) / F.particle.w), kept.z);
  }
  let low = saturate((p - F.tankMin.xyz) / F.particle.w);
  let high = saturate((F.tankMax.xyz - p) / F.particle.w);
  return max(flow, vec3f(0.0)) * high + min(flow, vec3f(0.0)) * low;
}
// What the solver's cells are too large to show of a troubled flow: it scatters bubbles that would follow one another in lines.
const BUBBLE_WANDER = vec2f(0.02, 0.16); // m/s in still and in troubled water, drawn anew every 1/60 s
fn bubbleWander(tag: u32, flow: vec3f, dt: f32) -> vec3f {
  let seed = tag * 7919u + u32(F.diffuse.y);
  let any = vec3f(hash1(seed), hash1(seed + 1u), hash1(seed + 2u)) - 0.5;
  return any * mix(BUBBLE_WANDER.x, BUBBLE_WANDER.y, smoothstep(0.05, 0.4, length(flow))) / sqrt(max(60.0 * dt, 0.05));
}
// Terminal rise speed in still water (m/s) under gravity g: Stokes drag for the fine ones, the 0.23 m/s plateau of
// millimetre bubbles in tap water (Clift, Grace & Weber 1978, "Bubbles, Drops, and Particles", ch. 7), joined harmonically.
fn bubbleRise(radius: f32, g: f32) -> f32 {
  let stokes = 2.0 / 9.0 * g * radius * radius / 1.0e-6;
  let plateau = 0.23 * sqrt(g / 9.81);
  return 1.0 / (1.0 / max(stokes, 1e-6) + 1.0 / max(plateau, 1e-6));
}
const SPRAY_CEILING = 2.0; // m above the rim: spray flies over it as the solver's drops do (apic3d.wgsl freeFlight)
// Lot 2, mist (kind 4): only fast breaking spray tears into a brief fine haze inside the tank that thins out quickly.
const MIST_RATE = 2.5;
const MIST_SPEED = vec2f(1.8, 3.2); // m/s
const MIST_LIFE = 0.65; // s, at most
// O3 (10 December), foam measured: a whitecap's foam fades exponentially, with a decay time of about 2.5 s in fresh water
// and 3.9 s in salt water (Monahan & Zietlow 1969, laboratory, as cited by Wu 2000; 1.4 to 4.8 s at sea, Callaghan et al.
// 2012); a lone bubble at the surface lasts 2.2 s on average on tap water and 3.9 s on sea water. Each fleck of foam
// draws its life from that exponential law (the patch then fades as the measured foam does), at most four decay times.
// Before, foam lasted 10 to 21 s, chosen to gather into sheets: four to eight times longer than water does.
fn foamDecaySeconds() -> f32 { return select(2.5, F.calmLevel.y, F.calmLevel.y > 0.0); }
// With the raft of bubbles the field holds the foam and lets it fade (09-foam foamFieldStep): a fleck only brings it there.
// As long as flecks lived, they fed it, and it lasted several times what is measured (29 December).
fn foamLife(u: f32) -> f32 {
  if (F.nozzleFlange.z > 1.5) { return 0.4 + 0.5 * u; }
  let tau = foamDecaySeconds();
  return min(-tau * log(max(u, 1e-4)), 4.0 * tau);
}
// Lot 2, eddies (the vorticity cue of production whitewater tools): water swirling hard just under the surface, behind a
// body or a plunging jet, draws air down into fine bubbles. Curl of the blurred flow (1/s) over which it starts and is
// full, and the rate per second per particle (visual choices).
const EDDY_CURL = vec2f(12.0, 30.0);
const EDDY_RATE = 0.6;
// R12 air pockets (bench switch, F.calmLevel.w bit 2).
const POCKET_SPEED = 0.35;    // m/s: below it no pocket is looked for (calm water, slow sloshing)
const POCKET_SAMPLING = 4.0;  // one particle in this many tests a frame
const POCKET_REACH = 4;       // voxels: water must close the pocket within this distance on every side but
const POCKET_OPEN_SIDES = 1;  // this many (the tube under a roller is open at its ends)
const POCKET_RATE = 6.0;      // bubble bursts per second for a particle beside a pocket (visual tuning)
fn airPocketsOn() -> bool { return fract(F.calmLevel.w * 0.25) >= 0.5; }
fn closedPocket(p: vec3f) -> vec4f {
  let h = F.volumeMin.w;
  for (var a = 0; a < 6; a++) {
    let axis = pocketAxis(a);
    let q = p + axis * h;
    if (density(q) >= 0.5) { continue; }
    var open = 0;
    var dryNeighbour = false;
    for (var b = 0; b < 6 && open <= POCKET_OPEN_SIDES; b++) {
      let d = pocketAxis(b);
      var found = false;
      for (var k = 1; k <= POCKET_REACH; k++) {
        let wetHere = density(q + d * f32(k) * h) >= 0.5;
        if (k == 1 && !wetHere) { dryNeighbour = true; }
        if (wetHere) { found = true; break; }
      }
      if (!found) { open++; }
    }
    if (open <= POCKET_OPEN_SIDES && dryNeighbour) { return vec4f(q, 1.0); }
  }
  return vec4f(p, 0.0);
}
fn pocketAxis(a: i32) -> vec3f {
  let s = select(-1.0, 1.0, (a & 1) == 1);
  if (a < 2) { return vec3f(s, 0.0, 0.0); }
  if (a < 4) { return vec3f(0.0, s, 0.0); }
  return vec3f(0.0, 0.0, s);
}
// Churned water (27 December, after Intertidal's `force`): where a wave is crushed against a rock or a wall the flow changes
// from one cell to the next, and the skin of the water takes in air all over, with neither a crest nor a drop leaving.
// Rate per second per particle of the surface layer, rate of deformation (1/s) and speed (m/s) at which it starts and is
// full. A travelling wave deforms by its speed over its length, a few per second, and stays clear.
const CHURN_RATE = 30.0;            // (visual choice)
const CHURN_STRAIN = vec2f(8.0, 24.0);
const CHURN_SPEED = vec2f(0.3, 0.8);
// Tuned at High in the cove, 11.5 mm cells. Larger cells round the shocks off, and fewer of them make up a surface.
fn churnScale() -> f32 { return clamp(F.particle.w / 0.0115, 0.5, 2.0); }
fn churn(p: vec3f, speed: f32, rho: f32) -> f32 {
  if (rho < 0.35 || rho > 0.9 || speed < CHURN_SPEED.x) { return 0.0; }
  let h = F.volumeMin.w;
  let x = fluidVelocity(p + vec3f(h, 0.0, 0.0)) - fluidVelocity(p - vec3f(h, 0.0, 0.0));
  let y = fluidVelocity(p + vec3f(0.0, h, 0.0)) - fluidVelocity(p - vec3f(0.0, h, 0.0));
  let z = fluidVelocity(p + vec3f(0.0, 0.0, h)) - fluidVelocity(p - vec3f(0.0, 0.0, h));
  let strain = sqrt(dot(x, x) + dot(y, y) + dot(z, z)) / (2.0 * h);
  return smoothstep(CHURN_STRAIN.x, CHURN_STRAIN.y, strain * churnScale()) * smoothstep(CHURN_SPEED.x, CHURN_SPEED.y, speed);
}
fn flowCurl(p: vec3f) -> f32 {
  let h = F.volumeMin.w;
  let dx = (fluidVelocity(p + vec3f(h, 0.0, 0.0)) - fluidVelocity(p - vec3f(h, 0.0, 0.0))) / (2.0 * h);
  let dy = (fluidVelocity(p + vec3f(0.0, h, 0.0)) - fluidVelocity(p - vec3f(0.0, h, 0.0))) / (2.0 * h);
  let dz = (fluidVelocity(p + vec3f(0.0, 0.0, h)) - fluidVelocity(p - vec3f(0.0, 0.0, h))) / (2.0 * h);
  return length(vec3f(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x));
}
// The crown (24 December): a body hitting the water throws a ring of drops outward and up from the line where it meets the
// surface, during the first instants, while its lower half goes in (Worthington 1908; Thoroddsen et al. 2004, "Impact jetting
// by a solid sphere": ejecta faster than the sphere, then a slower, steeper crown). It is thinner than a cell, so the
// solver has none. Drawn drops only, as the rest of the spray. The count follows the depth gone in during the frame, not its
// duration, and the water's area swept: the same crown at any frame rate and mesh.
const CROWN_SPEED = vec2f(0.8, 2.0); // m/s of plunge at which it starts and is full: a body laid down or bobbing throws nothing
const CROWN_DROPS = 60000.0;         // drops per m² of the ring at full strength (visual choice: about 400 for a 7 cm pebble)
const CROWN_FINGERS = 17.0;          // the ring breaks up into jets, it is not even
const MAX_CROWN_PER_PARTICLE = 8u;
const CROWN_KIND = 5.0;              // flies like spray, born in the surface layer; gone where it falls back, with no foam
fn emitCrown(p: vec3f, rho: f32, up: vec3f, seed: u32, dt: f32) {
  if (rho < 0.2 || rho > 0.9 || density(p - up * 2.0 * F.particle.w) < 0.8) { return; } // the surface layer of a body of water
  for (var i = 0u; i < min(u32(F.tankMax.w), 8u); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let plunge = -dot(b.velocity.xyz, up) * F.particle.w;
    if (plunge <= CROWN_SPEED.x) { continue; }
    let radius = bodyRadius(b); let offset = p - shownAt(bodyCentre(b));
    let height = dot(offset, up);      // of the water above the body's centre, now; at the start of the frame it was
    let before = height - plunge * dt; // lower by the way the body has gone since
    let entered = min(height, 0.0) - max(before, -radius);
    if (entered <= 0.0) { continue; }
    let radial = offset - up * height; let far = length(radial);
    if (far < 0.6 * radius || far > 1.15 * radius + F.particle.w) { continue; }
    let outward = radial / far;
    let side = normalize(cross(up, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(up.x) > 0.9)));
    let azimuth = atan2(dot(outward, cross(up, side)), dot(outward, side)) / 6.2832 + 0.5;
    let finger = hash1(u32(azimuth * CROWN_FINGERS) * 53u + i * 7919u);
    let area = 0.125 * F.particle.w * F.particle.w; // of surface per particle: eight a cell, two layers deep in this band
    let expected = CROWN_DROPS * area * smoothstep(CROWN_SPEED.x, CROWN_SPEED.y, plunge) * entered / radius * 2.5 * finger * finger * F.styleDrops.x;
    let count = min(u32(expected + hash1(seed + 60u)), MAX_CROWN_PER_PARTICLE);
    if (count == 0u) { continue; }
    let first = atomicAdd(&diffuseCursor, count);
    for (var k = 0u; k < count; k++) {
      let s = seed + 64u + 8u * k;
      // Fast and low first, slower and steeper after; most drops are slow ones.
      let u = hash1(s + 1u); let fast = u * u;
      let elevation = 1.25 - 0.45 * hash1(s + 2u) - 0.25 * fast; // rad: 32 to 72 degrees
      let speed = plunge * (0.45 + 0.35 * finger + 0.75 * fast);
      let turn = (hash1(s + 3u) - 0.5) * 0.35;
      let heading = normalize(outward + cross(up, outward) * turn);
      let velocity = (heading * cos(elevation) + up * sin(elevation)) * speed;
      let spot = p + outward * max(1.05 * radius - far, 0.0) + (vec3f(hash1(s + 4u), hash1(s + 5u), hash1(s + 6u)) - 0.5) * 0.5 * F.particle.w;
      diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(spot + up * 0.4 * F.particle.w + velocity * dt * hash1(s + 7u), 1.2), vec4f(velocity, CROWN_KIND + bornTag(s)));
    }
  }
}
// Two behaviours of Intertidal's whitewater (jeantimex, MIT, emit.wgsl; written anew, 29 December).
// Thin water thrown up tears into drops: a sheet or a tongue, still rising and fast. The particle
// spray above asks for a motion of its own against the flow, which a sheet does not have, so sheets stayed smooth. Rising
// water only: a stream from a tap or a spout falls whole.
const TEAR_SPEED = vec2f(0.55, 1.3); // m/s at which it starts and is full: a splash about 2 and 9 cm high
const TEAR_FILL = 0.4;              // density (1 in the bulk) under which the water is a sheet, a tongue or its edge
const TEAR_RATE = 12.0;             // drops per second per particle at full strength (visual choice)
fn emitTorn(p: vec3f, v: vec3f, speed: f32, rho: f32, up: vec3f, seed: u32, perCell: f32, dt: f32) {
  if (speed < TEAR_SPEED.x || rho > TEAR_FILL || dot(v, up) < 0.3 * speed) { return; }
  if (hash1(seed + 200u) >= TEAR_RATE * smoothstep(TEAR_SPEED.x, TEAR_SPEED.y, speed) * perCell * F.styleDrops.x * dt) { return; }
  let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
  let scatter = 2.0 * vec3f(hash1(seed + 201u), hash1(seed + 202u), hash1(seed + 203u)) - 1.0;
  let velocity = v * (1.0 + 0.25 * hash1(seed + 204u)) + scatter * 0.2 * speed;
  diffuse[slot] = Diffuse(vec4f(p + scatter * 0.3 * F.particle.w, 1.2), vec4f(velocity, CROWN_KIND + bornTag(seed + 205u)));
}
// Foam born in a hard crash is beaten under: it starts below the surface as a bubble, mostly just under, a few deep (the
// cube of a random number), and comes back up as foam. How deep the crash drives it follows its strength; where there is no
// water that deep the foam stays on top.
const BEATEN_DEPTH = 0.05;          // m, at most (visual choice)
fn beatenUnder(p: vec3f, strength: f32, up: vec3f, seed: u32) -> vec4f {
  let depth = BEATEN_DEPTH * strength * pow(hash1(seed + 210u), 3.0);
  if (depth < 0.5 * F.particle.w || hash1(seed + 211u) >= F.styleFoam.z) { return vec4f(p, 0.0); }
  let below = p - up * depth;
  if (below.y < F.tankMin.y + 0.004 || density(below) < 0.9) { return vec4f(p, 0.0); } // (no water inside a solid either)
  return vec4f(below, 1.0);
}
// The cavity a body opens behind it slams shut: the water rushes in from every side and tears the air it held into
// bubbles, a cloud left between the body and the surface. Water closing on the axis above a body, on both sides of it at
// once (a current or a wave past a body comes from one side only), emits them. Rate per second per litre of it.
const CAVITY_SPEED = vec2f(0.25, 0.9); // m/s towards the axis at which bubbles start and are full (visual choice)
const CAVITY_RATE = 30000.0;           // bubbles per second per litre of closing water (visual choice)
fn emitCavity(p: vec3f, v: vec3f, rho: f32, up: vec3f, seed: u32, dt: f32) {
  if (rho < 0.6) { return; }
  for (var i = 0u; i < min(u32(F.tankMax.w), 8u); i++) {
    let b = bodies[i];
    if (b.velocity.w < 0.5) { continue; }
    let radius = bodyRadius(b); let offset = p - shownAt(bodyCentre(b)); let height = dot(offset, up);
    let radial = offset - up * height; let far = length(radial);
    if (height < 0.3 * radius || height > 5.0 * radius || far > 1.1 * radius || far < 1e-4) { continue; }
    let inward = -radial / far;
    let across = min(dot(v, inward), -dot(fluidVelocity(p - 2.0 * radial), inward));
    let expected = CAVITY_RATE * 125.0 * pow(F.particle.w, 3.0) * smoothstep(CAVITY_SPEED.x, CAVITY_SPEED.y, across) * F.styleFoam.z * bubbleCount() * dt;
    let count = min(u32(expected + hash1(seed + 130u)), MAX_BUBBLES_PER_ENTRY);
    if (count == 0u) { continue; }
    let first = atomicAdd(&diffuseCursor, count);
    for (var k = 0u; k < count; k++) {
      let s = seed + 140u + 8u * k;
      let jitter = vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5;
      diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(p + jitter * F.particle.w, 0.8 + 2.0 * hash1(s + 4u)), vec4f(0.4 * v, 2.0 + bornTag(s + 5u)));
    }
  }
}
@compute @workgroup_size(64)
fn emitDiffuse(@builtin(global_invocation_id) id: vec3u) {
  let dt = F.diffuse.x;
  if (id.x >= u32(F.absorb.w) || dt <= 0.0) { return; }
  let p = shownAt(particleAt(id.x));
  let v = particleVelocity(id.x);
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
  let up = upAxis(p);
  let seed = id.x * 9781u + u32(F.diffuse.y);
  let perCell = clamp(pow(F.particle.w / REFERENCE_DX, 2.0), 0.05, 1.0);
  emitCrown(p, rho, up, seed, dt);
  emitCavity(p, v, rho, up, seed, dt);
  emitTorn(p, v, speed, rho, up, seed, perCell, dt);
  // Eddy bubbles: submerged, the surface within two voxels above, the flow around turning fast.
  if (rho > 0.85 && density(p + up * 2.0 * F.volumeMin.w) < 0.5) {
    let eddy = smoothstep(EDDY_CURL.x, EDDY_CURL.y, flowCurl(p));
    if (eddy > 0.0 && hash1(seed + 7u) < EDDY_RATE * eddy * perCell * F.styleFoam.z * bubbleCount() * dt) {
      let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
      let jitter = vec3f(hash1(seed + 8u), hash1(seed + 9u), hash1(seed + 10u)) - 0.5;
      diffuse[slot] = Diffuse(vec4f(p + jitter * F.particle.w, 1.0 + 1.5 * hash1(seed + 11u)), vec4f(fluidVelocity(p), 2.0 + bornTag(seed + 17u)));
    }
  }
  // R12: an air pocket the moving water has closed over (under a plunging roller, behind a splash falling back) breaks
  // up into bubbles where it is, instead of standing as a clean hole in the water. A dry voxel next to the particle is a
  // pocket when water closes it within POCKET_REACH voxels in all six directions and a neighbour of it is dry too (a
  // single dry voxel is the splat's noise: 72 to 79 % of the one-cell pockets in N3.3). Moving water only, so calm water
  // keeps none; one particle in POCKET_SAMPLING tests a frame.
  if (airPocketsOn() && rho > 0.5 && speed > POCKET_SPEED && hash1(seed + 30u) * POCKET_SAMPLING < 1.0) {
    let pocket = closedPocket(p);
    if (pocket.w > 0.0 && hash1(seed + 31u) < POCKET_RATE * POCKET_SAMPLING * perCell * F.styleFoam.z * dt) {
      let count = 1u + u32(3.0 * hash1(seed + 32u));
      let first = atomicAdd(&diffuseCursor, count);
      let flow = fluidVelocity(pocket.xyz);
      for (var k = 0u; k < count; k++) {
        let s = seed + 40u + 8u * k;
        let jitter = vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5;
        diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(pocket.xyz + jitter * 1.6 * F.volumeMin.w, 0.8 + 2.2 * hash1(s + 4u)), vec4f(flow * (0.6 + 0.4 * hash1(s + 5u)), 2.0 + bornTag(s + 6u)));
      }
    }
  }
  // Mist: a drop flying fast through the air.
  if (rho < 0.3) {
    let tear = smoothstep(MIST_SPEED.x, MIST_SPEED.y, speed);
    if (tear > 0.0 && hash1(seed + 12u) < MIST_RATE * tear * perCell * F.styleDrops.x * dt) {
      let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
      let jitter = vec3f(hash1(seed + 13u), hash1(seed + 14u), hash1(seed + 15u)) - 0.5;
      diffuse[slot] = Diffuse(vec4f(p + jitter * F.particle.w, MIST_LIFE * (0.6 + 0.4 * hash1(seed + 16u))), vec4f(v * 0.3, 4.0 + bornTag(seed + 18u)));
    }
  }
  let churned = churn(p, speed, rho);
  if (churned > 0.0 && hash1(seed + 20u) < CHURN_RATE * churnScale() * churnScale() * churned * perCell * F.styleWater.z * foamKept() * dt) {
    let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
    let jitter = vec3f(hash1(seed + 21u), hash1(seed + 22u), hash1(seed + 23u)) - 0.5;
    let spot = beatenUnder(p, churned, up, seed);
    let life = select(foamLife(hash1(seed + 24u)), 1.0 + 2.0 * hash1(seed + 24u), spot.w > 0.5);
    diffuse[slot] = Diffuse(vec4f(spot.xyz + jitter * F.particle.w, life), vec4f(v, 1.0 + spot.w + bornTag(seed + 25u)));
  }
  if (thickFoot()) {
    if (entersPool(p, v, speed, dt)) {
      let count = min(u32(airDrawn(speed) * F.styleFoam.z * GLASS_PLUNGED * pow(F.particle.w, 3.0) / MEAN_BUBBLE_VOLUME + hash1(seed + 220u)), MAX_BUBBLES_PER_ENTRY);
      if (count == 0u) { return; }
      let first = atomicAdd(&diffuseCursor, count);
      for (var k = 0u; k < count; k++) {
        let s = seed + 224u + 8u * k;
        let turn = 6.2832 * hash1(s + 1u);
        // At the edge of the stream, where the surface closes on it.
        let edge = vec3f(cos(turn), 0.0, sin(turn)) * (0.5 + 0.8 * hash1(s + 3u)) * F.particle.w;
        let back = p - v * dt * hash1(s + 2u) + edge;
        let spot = select(p + edge, back, bubbleWater(back) > 0.6);
        let life = select(0.0, 1.0 + 2.0 * hash1(s + 4u), bubbleWater(spot) > 0.6);
        diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(spot, life), vec4f(v * (0.3 + 0.6 * hash1(s + 5u)), 2.0 + bornTag(s + 7u)));
      }
      return;
    }
  }
  let crossing = energy > 0.0 && rho >= 0.5 && dot(v, up) < 0.0 && density(p - v * dt) < 0.5; // counted below
  if (!crossing && rho >= 0.12) { // a stream thinner than a cell reads thin
    let closing = plungeInto(p, v, speed, up);
    let share = PLUNGE_SHARE * min(speed * dt / (PLUNGE_REACH * F.particle.w), 1.0);
    let count = min(u32(share * airDrawn(closing) * F.styleFoam.z * bubbleCount() * pow(F.particle.w, 3.0) / MEAN_BUBBLE_VOLUME + hash1(seed + 220u)), MAX_BUBBLES_PER_ENTRY);
    if (closing > ENTRAINMENT_ONSET && count > 0u) {
      let first = atomicAdd(&diffuseCursor, count);
      for (var k = 0u; k < count; k++) {
        let s = seed + 224u + 8u * k;
        let jitter = vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5;
        let spot = p + v / speed * (0.5 + 2.0 * hash1(s + 4u)) * F.particle.w + 1.5 * jitter * F.particle.w;
        let deep = select(0.0, 1.0 + 2.0 * hash1(s + 5u), density(spot) > 0.75);
        diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(spot, deep), vec4f(v * (0.4 + 0.5 * hash1(s + 6u)), 2.0 + bornTag(s + 7u)));
      }
    }
  }
  if (energy <= 0.0 && crest <= 0.0) { return; }
  // Impact: a particle that crossed the surface downward this frame drags air under, as a jet plunging into a pool or a
  // splash falling back does. The air is a share of its own volume, so the count follows the jet's flow (particles per
  // second) and the square of its speed.
  if (crossing) {
    let air = airDrawn(relative);
    let count = min(u32(air * F.styleFoam.z * bubbleCount() * pow(F.particle.w, 3.0) / MEAN_BUBBLE_VOLUME + hash1(seed)), MAX_BUBBLES_PER_ENTRY);
    let first = atomicAdd(&diffuseCursor, count);
    for (var k = 0u; k < count; k++) {
      let s = seed + 16u * (k + 1u);
      let jitter = vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5;
      // Spread over the stretch of its path under the surface and about a cell across; carried down by the plunge.
      let spot = p - v * dt * 0.5 * hash1(s + 4u) + jitter * F.particle.w;
      diffuse[(first + k) % u32(F.diffuse.z)] = Diffuse(vec4f(spot, 1.0 + 2.0 * hash1(s + 5u)), vec4f(v * (0.2 + 0.5 * hash1(s + 6u)), 2.0 + bornTag(s + 7u)));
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
  rate *= perArea * select(select(F.styleDrops.x, F.styleWater.z * foamKept(), kind == 1.0), F.styleFoam.z * bubbleCount(), kind == 2.0);
  if (hash1(seed) >= rate * dt) { return; }
  let slot = atomicAdd(&diffuseCursor, 1u) % u32(F.diffuse.z);
  let jitter = vec3f(hash1(seed + 1u), hash1(seed + 2u), hash1(seed + 3u)) - 0.5;
  let life = select(select(0.8 + 0.8 * hash1(seed + 4u), foamLife(hash1(seed + 4u)), kind == 1.0), 1.0 + 2.0 * hash1(seed + 4u), kind == 2.0);
  diffuse[slot] = Diffuse(vec4f(p + jitter * F.particle.w, life), vec4f(v * (0.9 + 0.2 * hash1(seed + 5u)) + jitter * 0.3 * speed, kind + bornTag(seed + 6u)));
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

// Foam in rafts (27 December), after two ideas of Intertidal (jeantimex, MIT, cohere.wgsl and diffuse.wgsl; written anew):
// bubbles drain slower among others than alone, and floating ones draw together (Vella & Mahadevan 2005, "The Cheerios
// effect", American Journal of Physics 73, https://doi.org/10.1119/1.1898523). The flecks are counted on a flat grid seen
// from above; each reads the grid of the frame before. Thin foam goes first, thick foam stays: a sheet opens into holes and
// threads instead of fading all at once. The two rates stand either side of the measured one (foamDecaySeconds).
const COVER_SIDE = 128; // cells (WaterRenderer.ts)
const FOAM_ALONE = 1.4;     // life spent per second by a lone fleck
const FOAM_IN_RAFT = 0.6;   // and by one in a raft
const FOAM_DRAW = 0.022;    // m/s: how fast flecks close up, or spread when they pile up (visual choice)
@group(0) @binding(79) var<storage, read_write> foamCounts: array<atomic<u32>>;
@group(0) @binding(80) var<storage, read> foamCounted: array<u32>;
fn coverCell() -> f32 { let size = F.tankMax.xz - F.tankMin.xz; return max(max(size.x, size.y) / f32(COVER_SIDE), 0.006); }
fn coverIndex(c: vec2i) -> i32 { let q = clamp(c, vec2i(0), vec2i(COVER_SIDE - 1)); return q.x + COVER_SIDE * q.y; }
// Layers of foam over a point: about 1 where the flecks just cover the water.
fn foamCoverAt(xz: vec2f) -> f32 {
  let g = (xz - F.tankMin.xz) / coverCell() - 0.5;
  let c = vec2i(floor(g)); let f = g - floor(g);
  let near = mix(f32(foamCounted[coverIndex(c)]), f32(foamCounted[coverIndex(c + vec2i(1, 0))]), f.x);
  let far = mix(f32(foamCounted[coverIndex(c + vec2i(0, 1))]), f32(foamCounted[coverIndex(c + vec2i(1, 1))]), f.x);
  return mix(near, far, f.y) * 5e-5 / (coverCell() * coverCell()); // a fleck covers about half a square centimetre
}
fn foamGathering(p: vec3f, cover: f32) -> vec3f {
  let h = 1.5 * coverCell();
  let slope = vec2f(foamCoverAt(p.xz + vec2f(h, 0.0)) - foamCoverAt(p.xz - vec2f(h, 0.0)), foamCoverAt(p.xz + vec2f(0.0, h)) - foamCoverAt(p.xz - vec2f(0.0, h)));
  let steep = length(slope);
  if (steep < 1e-3) { return vec3f(0.0); }
  let pull = FOAM_DRAW * F.styleFoam.y * min(steep, 1.0) * (1.0 - 2.0 * smoothstep(1.2, 3.0, cover));
  return vec3f(slope.x, 0.0, slope.y) / steep * pull;
}
// True only on an open water-air interface inside the tank (never underwater against a glass pane or fixed obstacle).
fn freeSurfaceAir(p: vec3f, n: vec3f) -> bool {
  let outPt = p + n * 1.5 * F.volumeMin.w;
  if (any(outPt.xz < F.tankMin.xz) || any(outPt.xz > F.tankMax.xz) || outPt.y < F.tankMin.y) { return false; }
  if (vessel() && !insideVessel(outPt)) { return false; }
  if (insideObstacle(outPt, 0.0) >= 0) { return false; }
  return density(outPt) < 0.45;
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
  var kind = diffuseKind(d);
  var rho = density(p);
  if (kind == 2.0) { rho = bubbleWater(p); }
  let up = upAxis(p);
  let tag = diffuseTag(d);
  // Bubbles cannot survive in empty air or inside solid obstacles (a receding wave or plunging splash drops rho).
  if (kind == 2.0 && (rho < 0.45 || insideObstacle(p, 0.0) >= 0)) { d.pos.w = 0.0; }
  // A bubble rising into the surface layer bursts (one just dragged under, still going down, is not surfacing). In clean
  // water its film is soon gone: it leaves a fleck of foam for one to two seconds, so that a plume does not pile up a
  // raft at the impact; a jet drags some of these flecks back under, which keeps its plume fed in a shallow pool.
  if (kind == 2.0 && rho < 0.68 && dot(v, up) > 0.0 && freeSurfaceAir(p, waterNormal(p))) {
    let slot = atomicAdd(&popCount, 1u);
    if (slot < POP_CAPACITY) { pops[slot] = vec4f(p, bubbleRadius(tag)); }
    kind = 1.0; d.pos.w = foamLife(hash1(tag * 19u + u32(F.diffuse.y)));
    if (foamKept() < 1.0 && hash1(tag * 37u) > foamKept()) { d.pos.w = 0.0; }
  }
  // Foam the flow drags well under the surface (about a voxel down: the density, 0.5 at the surface and 1 in the bulk,
  // past 0.92) and still going down is air carried down, not foam: it
  // goes on as bubbles, seen through the water, which rise and burst back into foam (Ihmsen et al. 2012 class their
  // particles by depth the same way). A breaking wave thus shows its whitewater instead of foam hidden under it.
  // Not in clean water seen from near: a fleck that fell back under went up again as a bubble, over and over.
  if (kind == 1.0 && rho > 0.92 && dot(v, up) < -0.1 && !thickFoot()) { kind = 2.0; d.pos.w = 1.0 + hash1(tag * 23u); }
  // Bubbles keep their own motion until they burst, even while a plunge carries them down through the surface layer.
  var lostFoam = false;
  var cover = 0.0;
  if (kind == 1.0) { cover = foamCoverAt(p.xz); }
  if (kind == 4.0) {
    // Mist: braked by the air within a fifth of a second, then settling slowly (droplets of some ten micrometres fall at
    // about a centimetre per second); gone in water.
    v = mix(v, -up * 0.01, 1.0 - exp(-5.0 * dt));
    if (rho > 0.5) { d.pos.w = 0.0; }
  } else if (kind == CROWN_KIND) {
    v = (v + gravityAt(p) * dt) * (1.0 - 0.4 * dt);
    if (rho > 0.5 && dot(v, up) < 0.0) { d.pos.w = 0.0; }
  } else if (kind == 1.0) {
    if (rho < 0.16) {
      // Foam detached into air (e.g. a receding wave trough): fall back quickly with gravity and dissolve fast.
      v = (v + gravityAt(p) * dt) * (1.0 - 0.5 * dt);
      lostFoam = true;
    } else {
      let n = waterNormal(p);
      if (!freeSurfaceAir(p, n)) {
        if (rho > 0.72 && !thickFoot()) { kind = 2.0; d.pos.w = 1.2; }
        else { lostFoam = true; }
      }
      let flow = fluidVelocity(p) + foamGathering(p, cover);
      v = mix(v, flow - n * dot(flow, n), 1.0 - exp(-9.0 * dt));
    }
  } else if (kind != 2.0 && rho < 0.3) {
    v = (v + gravityAt(p) * dt) * (1.0 - 0.4 * dt);
  } else if (kind != 2.0 && rho < 0.8) {
    if (kind == 0.0) { kind = 1.0; d.pos.w = foamLife(hash1(tag * 29u + u32(F.diffuse.y))); }
    let n = waterNormal(p);
    let flow = fluidVelocity(p);
    v = mix(v, flow - n * dot(flow, n), 1.0 - exp(-9.0 * dt));
  } else {
    if (kind == 0.0) { kind = 2.0; }
    // Each bubble rises at the speed of its radius; from about a millimetre up its path zigzags (a millimetre or two at
    // about 7 Hz), its height serving as its clock.
    let radius = bubbleRadius(tag);
    let rise = F.styleFoam.w * bubbleRise(radius, length(gravityAt(p)));
    let side = normalize(cross(up, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(up.x) > 0.9)));
    let phase = dot(p, up) * 190.0 + 6.283 * hash1(tag * 7u);
    let wobble = (side * sin(phase) + cross(up, side) * 0.5 * cos(phase)) * 0.3 * rise * smoothstep(0.0008, 0.002, radius);
    let flow = fluidVelocity(p);
    v = mix(v, besideGlass(p, flow) + up * rise + wobble, 1.0 - exp(-8.0 * dt));
    p += besideGlass(p, bubbleWander(tag, flow, dt)) * dt;
  }
  p += v * dt;
  // Direct one-step projection onto the 0.5 iso-surface so foam stays glued to moving waves and crests.
  if (kind == 1.0 && !lostFoam) {
    let rhoAfter = density(p);
    if (rhoAfter >= 0.16 && rhoAfter <= 0.96) {
      let nAfter = waterNormal(p);
      let corr = clamp((rhoAfter - F.volumeDims.w) * 1.35 * F.volumeMin.w, -0.75 * F.volumeMin.w, 0.75 * F.volumeMin.w);
      p += nAfter * corr;
    }
  }
  // A bubble keeps its whole radius inside the glass; mist dissipates before reaching the panes so puffs never poke out.
  let margin = select(select(0.002, max(0.002, bubbleRadius(tag)), kind == 2.0), 0.012, kind == 4.0);
  let lo = F.tankMin.xyz + margin;
  let hi = vec3f(F.tankMax.x, select(F.tankMax.y + SPRAY_CEILING, F.tankMax.y, kind == 4.0), F.tankMax.z) - margin;
  if (any(p < lo) || any(p > hi)) {
    if (kind == 4.0) { d.pos.w = 0.0; }
    else { v = v * select(vec3f(1.0), vec3f(-0.2), (p < lo) | (p > hi)); p = clamp(p, lo, hi); }
  }
  if (vessel()) {
    // The round glass; what is well past it belongs to the water that spilled over the rim, which carries no foam.
    let off = p.xz - bowlCentre().xz;
    let r = length(off);
    let most = bowlRadius() - margin;
    if (r > bowlRadius() + F.volumeMin.w || (r > most && kind == 4.0)) { d.pos.w = 0.0; }
    else if (r > most) {
      let out = off / r;
      let outward = max(dot(v.xz, out), 0.0);
      v -= vec3f(out.x, 0.0, out.y) * 1.2 * outward;
      p = vec3f(bowlCentre().x + out.x * most, p.y, bowlCentre().z + out.y * most);
    }
  }
  // Foam spends its life in seconds (foamLife); mist and spray too. A bubble does not burst in the water: it ends at the
  // surface (31 December: 14 to 22 % of them went out on their way up). Held under a roof or in a current it goes at last,
  // within a second or so, and sooner without gravity, where none rises.
  let decay = select(select(1.0, select(select(mix(FOAM_ALONE, FOAM_IN_RAFT, smoothstep(0.25, 1.5, cover)), 1.0, F.nozzleFlange.z > 1.5), 3.2, lostFoam), kind == 1.0), select(0.6, 0.06, d.pos.w > 0.7 && length(gravityAt(p)) > 0.5), kind == 2.0);
  d.pos = vec4f(p, d.pos.w - decay * dt);
  if (p.y <= F.tankMin.y + 0.003 && (kind == 0.0 || kind == CROWN_KIND)) { d.pos.w = 0.0; }
  d.vel = vec4f(v, kind + fract(d.vel.w));
  diffuse[id.x] = d;
  if (d.pos.w > 0.0) {
    if (kind == 1.0) { atomicAdd(&foamCounts[coverIndex(vec2i(floor((p.xz - F.tankMin.xz) / coverCell())))], 1u); }
    if (kind == 1.0) { diffuseLive[atomicAdd(&diffuseDraw[1], 1u)] = id.x; }
    else { diffuseLiveOther[atomicAdd(&diffuseDraw[6], 1u)] = id.x; }
  }
}

struct SpriteOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) style: vec4f, // kind (0 spray, 1 foam, 2 bubble, 3 droplet), opacity, distance from the eye (bubble: along the bent path), radius (droplet: how much it overlaps others, 0 to 1)
  @location(2) world: vec3f,
  @location(3) @interpolate(flat) normal: vec3f, // foam: the water's outward normal, the plane of its disc; droplet: screen axis of its streak (xy), half-length in radii (z); spray, mist: velocity (m/s)
  @location(4) @interpolate(flat) foam: vec2f, // foam: its own offset in the bubble pattern, its remaining life (s); bubble: radius (m)
  @location(5) @interpolate(flat) stretch: f32, // foam: how much longer than wide the patch is drawn (R5); bubble: the side it is seen through (waterSide)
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
  var drop = Drop(shownAt(particleAt(i)), vec3f(0.0), 0.0, 0.0);
  let rho = density(drop.centre);
  if (rho >= 0.45 || any(drop.centre < F.tankMin.xyz)) { return drop; }
  // Only water that has left: well outside the surface, or breaking away from the local flow. A still particle of the
  // top layer against a wall (where the blurred density dips) is surface, not a drop.
  drop.velocity = particleVelocity(i);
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
fn dropCapsule(drop: Drop, exposure: f32, maxStretch: f32, roundRadius: f32) -> vec4f {
  let across = (F.view * vec4f(drop.velocity, 0.0)).xy;
  let speed = length(across);
  let axis = select(vec2f(1.0, 0.0), across / max(speed, 1e-6), speed > 1e-4);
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
  return dropletSprite(drop, v, 0.0, 0.3 * F.particle.w * F.styleDrops.y);
}
// R19: the lone drops listed by selectJetParticles (11-jets), the streams' particles left out.
@vertex
fn dropletListVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SpriteOut {
  let p = jetParticles[i];
  var drop = Drop(p.centre.xyz, p.velocity.xyz, p.centre.w, saturate(fract(p.velocity.w) * 32.0 / 31.0));
  let whole = 0.3 * F.particle.w;
  let parts = clamp(ceil(pow(whole / DROP_RADIUS, 3.0)), 1.0, f32(DROP_PARTS));
  let part = v / 6u;
  if (part >= u32(parts)) { return hidden(); }
  if (parts < 2.0) { return dropletSprite(drop, v, 1.0, whole * F.styleDrops.y); }
  let s = u32(p.velocity.w) * 9176u + part * 131u;
  let direction = normalize(vec3f(hash1(s + 1u), hash1(s + 2u), hash1(s + 3u)) - 0.5 + vec3f(1e-4));
  let inside = all(drop.centre.xz > F.tankMin.xz) && all(drop.centre.xz < F.tankMax.xz);
  drop.centre += direction * DROP_SPREAD * F.particle.w * pow(hash1(s + 4u), 1.0 / 3.0) * (1.0 - 0.6 * drop.crowd);
  let radius = whole * pow(parts, -1.0 / 3.0) * (0.55 + 0.75 * hash1(s + 5u)) * F.styleDrops.y;
  if (inside) { drop.centre = vec3f(clamp(drop.centre.xz, F.tankMin.xz + radius, F.tankMax.xz - radius), drop.centre.y).xzy; }
  return dropletSprite(drop, v % 6u, 1.0, radius);
}
// A particle of water that has left stands for up to a millilitre: drawn whole it is a marble a centimetre across, which
// water never makes (a falling drop breaks up past 5 to 6 mm, those of a splash are 1 to 5 mm). It is drawn as the
// droplets it would have broken up into, the same water in all, spread over its share of the spray so that no lattice of
// particles shows; each keeps its place around it. In a small tank (fine cells) the particle already is such a drop.
const DROP_PARTS = 12u;      // at most (WaterRenderer.ts DROP_PARTS)
const DROP_RADIUS = 0.0022;  // m, the droplets' usual radius
const DROP_SPREAD = 0.8;     // cells around the particle (visual choice)
// The particle's number, which places its droplets, and its crowding in 1/32: 19 + 5 bits, exact in a float.
fn packedDrop(id: u32, crowd: f32) -> f32 { return f32(id & 0x7ffffu) + floor(saturate(crowd) * 31.0) / 32.0; }
// R19: a drop is drawn at least DROP_MIN_PIXELS of radius wide, fainter by the area it lacks, so that one smaller than a
// pixel is a steady faint point instead of one that a pixel's centre catches on one frame and misses on the next.
const DROP_MIN_PIXELS = 1.0;
// `lens` (1): the drop shows the scene through it (dropletFs, the composite is copied for the jets); 0: its reflection only.
fn dropletSprite(drop: Drop, v: u32, lens: f32, roundRadius: f32) -> SpriteOut {
  let capsule = dropCapsule(drop, DROP_EXPOSURE, DROP_MAX_STRETCH, roundRadius);
  let axis = capsule.xy; let radius = capsule.z;
  let view = (F.view * vec4f(drop.centre, 1.0)).xyz;
  let pixelsPerMetre = F.proj[1][1] * 0.5 * F.viewport.y / max(-view.z, 1e-4);
  let pixels = radius * pixelsPerMetre;
  let drawn = max(radius, DROP_MIN_PIXELS / pixelsPerMetre);
  let stretch = capsule.w * radius / drawn;
  let corner = spriteCorner(v);
  let offset = (axis * corner.x * (1.0 + stretch) + vec2f(-axis.y, axis.x) * corner.y) * drawn;
  var out: SpriteOut;
  out.clip = F.proj * vec4f(view + vec3f(offset, 0.0), 1.0); out.uv = vec2f(corner.x * (1.0 + stretch), corner.y);
  let coverage = min(pixels * pixels / (DROP_MIN_PIXELS * DROP_MIN_PIXELS), 1.0);
  out.style = vec4f(3.0, drop.fade * coverage, distance(drop.centre, F.eye.xyz), drop.crowd); out.world = drop.centre; out.normal = vec3f(axis, stretch);
  out.foam = vec2f(radius, pixels); out.stretch = lens;
  return out;
}
// Spray, foam and bubbles go on along their way until they move again (F.tapFlags.z).
fn diffuseShown(i: u32) -> Diffuse {
  var d = diffuseRead[i];
  d.pos = vec4f(d.pos.xyz + d.vel.xyz * F.tapFlags.z, d.pos.w);
  return d;
}
// ---- What is under the water is not seen where it is ----
// The picture bends the camera's ray at the glass and at the surface; a bubble drawn straight ahead stood up to several
// centimetres away from the thing it touches (31 December). An eye outside the water sees one image of it through each
// pane and one through the surface: a sprite is drawn once for each, where the bent ray through its centre meets the eye.
// A pixel shows an image only if the water it met first lies on that image's side (imageShown): cut along the tank's edge.
const IMAGES = 3u; // the pane across x, the pane across z, the surface
// Where to draw it; how far along the bent path (0: no image); its side; how much wider than high a round wall shows it.
struct Image { centre: vec3f, seen: f32, face: f32, wide: f32 }
// Not in the bowl, which draws no bubble, nor among the glass boxes of a desk.
fn bends() -> bool { return !bowl() && !deskFloor(); }
fn straightEye() -> bool { return !bends() || (eyeInTank() && wet(F.eye.xyz)); }
// `up` metres from the eye to a flat face, `down` from the face to the thing behind it, `across` between their feet: how
// far across the ray goes before the face (Snell, through `glass` metres of pane; the sum only grows, so bisected).
fn bentAcross(up: f32, down: f32, across: f32, glass: f32) -> f32 {
  var lo = 0.0; var hi = across;
  for (var i = 0; i < 14; i++) {
    let x = 0.5 * (lo + hi);
    let s2 = x * x / (x * x + up * up);
    let s = sqrt(s2);
    let far = x + glass * s / sqrt(F.glass.x * F.glass.x - s2) + down * s / sqrt(WATER_IOR * WATER_IOR - s2);
    if (far > across) { hi = x; } else { lo = x; }
  }
  return 0.5 * (lo + hi);
}
// The image of p through the plane `at` on `axis`, its water on the other side from the eye.
fn imageThrough(p: vec3f, axis: u32, at: f32, glass: f32) -> Image {
  var none = Image(p, 0.0, 0.0, 1.0);
  let eye = F.eye.xyz;
  let side = sign(eye[axis] - at);
  let up = (eye[axis] - at) * side - glass;
  let down = (at - p[axis]) * side;
  if (up <= 1e-3 || down < 0.0) { return none; }
  var flat = p - eye; flat[axis] = 0.0;
  let across = length(flat);
  let x = bentAcross(up, down, across, glass);
  var toFace = flat * (x / max(across, 1e-6)); toFace[axis] = -side * up;
  let before = length(toFace);
  let s2 = x * x / (before * before);
  let after = glass / sqrt(1.0 - s2 / (F.glass.x * F.glass.x)) + down / sqrt(1.0 - s2 / (WATER_IOR * WATER_IOR));
  // As large as it looks: the water brings it nearer, by its index straight ahead.
  return Image(eye + toFace * ((before + after / WATER_IOR) / before), before + after, 0.0, 1.0);
}
// Le verre d'eau: the image through the round wall. About the vessel's axis a bent ray keeps two things from the eye to the
// bubble: its slope along the axis times the index (`s`), and its distance to the axis times the index left across it (`b`,
// Bouguer). The angle it turns about the axis and the height it loses are then plain sums over the air, the glass and the
// water. A bubble may lie before the ray's nearest point to the axis or after it (`beyond`); near the sides no ray reaches it.
struct WallRay { turn: f32, fall: f32, before: f32, after: f32, spread: f32 }
fn wallRay(b: f32, s: f32, out: f32, r: f32, beyond: bool) -> WallRay {
  let n = sqrt(vec3f(1.0, F.glass.x * F.glass.x, WATER_IOR * WATER_IOR) - s * s);
  let inner = bowlRadius(); let outer = inner + F.tankMin.w;
  let near = b / n; // the ray's nearest point to the axis, in each of the three
  let a = sqrt(max(vec2f(out, outer) * vec2f(out, outer) - near.x * near.x, vec2f(1e-10)));
  let g = sqrt(max(vec2f(outer, inner) * vec2f(outer, inner) - near.y * near.y, vec2f(1e-10)));
  let w = sqrt(max(vec2f(inner, r) * vec2f(inner, r) - near.z * near.z, vec2f(1e-10)));
  let side = select(-1.0, 1.0, beyond);
  let lengths = vec3f(a.x - a.y, g.x - g.y, w.x + side * w.y);
  var ray: WallRay;
  ray.turn = atan2(a.x, near.x) - atan2(a.y, near.x) + atan2(g.x, near.y) - atan2(g.y, near.y) + atan2(w.x, near.z) + side * atan2(w.y, near.z);
  ray.fall = dot(lengths / n, vec3f(1.0));
  ray.before = lengths.x / n.x;
  ray.after = lengths.y * F.glass.x / n.y + lengths.z * WATER_IOR / n.z;
  // Metres across the ray, at the bubble, for a change of b.
  ray.spread = abs(w.y * (-1.0 / (n.x * a.x) + 1.0 / (n.x * a.y) - 1.0 / (n.y * g.x) + 1.0 / (n.y * g.y) - 1.0 / (n.z * w.x)) - side / n.z);
  return ray;
}
fn imageThroughWall(p: vec3f) -> Image {
  var none = Image(p, 0.0, 0.0, 1.0);
  let away = F.eye.xz - bowlCentre().xz; let out = length(away); let inner = bowlRadius();
  if (out <= inner + F.tankMin.w + 1e-3) { return none; }
  let off = p.xz - bowlCentre().xz; let r = clamp(length(off), 1e-4, inner - 1e-4);
  let toward = away / out; let across = vec2f(-toward.y, toward.x);
  let turned = atan2(dot(off, across), dot(off, toward)); let angle = abs(turned);
  let drop = F.eye.y - p.y;
  var s = clamp(drop / distance(p, F.eye.xyz), -0.95, 0.95);
  var b = 0.0; var beyond = false; var ray: WallRay;
  for (var i = 0; i < 4; i++) {
    let most = 0.9999 * min(sqrt(WATER_IOR * WATER_IOR - s * s) * r, sqrt(1.0 - s * s) * (inner + F.tankMin.w));
    beyond = angle > wallRay(most, s, out, r, false).turn;
    var lo = 0.0; var hi = most;
    if (beyond) {
      // From straight through the axis outwards, the ray first turns less and less: the bubble is met on the way, or never.
      var found = false;
      for (var k = 1; k <= 8; k++) {
        hi = most * f32(k) / 8.0;
        if (wallRay(hi, s, out, r, true).turn <= angle) { found = true; break; }
        lo = hi;
      }
      if (!found) { return none; }
    }
    for (var k = 0; k < 10; k++) {
      b = 0.5 * (lo + hi);
      if ((wallRay(b, s, out, r, beyond).turn < angle) != beyond) { lo = b; } else { hi = b; }
    }
    ray = wallRay(b, s, out, r, beyond);
    s = clamp(drop / ray.fall, -0.95, 0.95);
  }
  // Looked at from high above, no ray goes in by the wall and down to it.
  let last = wallRay(b, s, out, r, beyond);
  if (abs(s) > 0.949 || abs(last.fall * s - drop) > 0.002) { return none; }
  let level = sqrt(1.0 - s * s); let sine = min(b / (level * out), 0.999); let cosine = sqrt(1.0 - sine * sine);
  let flat = -toward * cosine + across * select(-sine, sine, turned > 0.0);
  let apparent = ray.before + ray.after / WATER_IOR;
  // The wall is a lens across, not along: a bubble behind the axis looks up to twice as wide as high.
  let wide = clamp(apparent / (level * out * cosine * max(ray.spread, 1e-4)), 0.4, 2.5);
  return Image(F.eye.xyz + vec3f(flat.x * level, -s, flat.y * level) * apparent, ray.before + ray.after, 1.0, wide);
}
fn pixelOf(p: vec3f) -> vec2i {
  let c = F.proj * (F.view * vec4f(p, 1.0));
  if (c.w <= 1e-4) { return vec2i(-1); }
  return vec2i(floor((vec2f(0.5, -0.5) * c.xy / c.w + 0.5) * F.viewport.xy));
}
// The water the eye meets first at a pixel, inside the tank too, where it is noted below zero (waterDepthOut).
fn firstWaterAt(pixel: vec2i) -> f32 {
  let size = vec2i(textureDimensions(sceneDepth));
  if (any(pixel < vec2i(0)) || any(pixel >= size)) { return 1e6; }
  return abs(textureLoad(sceneDepth, pixel, 0).y);
}
// Which side of the tank the first water of a ray lies on: 1 to 4 its panes, 5 the surface.
fn waterSide(p: vec3f) -> f32 {
  if (eyeInTank()) { return 5.0; }
  let near = 1.5e-3;
  if (vessel()) {
    let off = p.xz - bowlCentre().xz;
    return select(5.0, 1.0, length(off) > bowlRadius() - near && dot(off, F.eye.xz - p.xz) > 0.0);
  }
  if (F.eye.x < F.tankMin.x && p.x < F.tankMin.x + near) { return 1.0; }
  if (F.eye.x > F.tankMax.x && p.x > F.tankMax.x - near) { return 2.0; }
  if (F.eye.z < F.tankMin.z && p.z < F.tankMin.z + near) { return 3.0; }
  if (F.eye.z > F.tankMax.z && p.z > F.tankMax.z - near) { return 4.0; }
  return 5.0;
}
fn imageOf(p: vec3f, which: u32) -> Image {
  let eye = F.eye.xyz;
  if (straightEye()) { return Image(p, select(0.0, distance(p, eye), which == 0u), 0.0, 1.0); }
  if (vessel() && which == 1u) { return Image(p, 0.0, 0.0, 1.0); }
  if (vessel() && which == 0u) { return imageThroughWall(p); }
  let glass = select(F.tankMin.w, 0.0, diorama());
  if (which < 2u) {
    let axis = 2u * which;
    let low = eye[axis] < F.tankMin[axis];
    if (!low && eye[axis] < F.tankMax[axis]) { return Image(p, 0.0, 0.0, 1.0); }
    var image = imageThrough(p, axis, select(F.tankMax[axis], F.tankMin[axis], low), glass);
    image.face = f32(2u * which) + select(2.0, 1.0, low);
    return image;
  }
  if (eye.y <= p.y) { return Image(p, 0.0, 0.0, 1.0); }
  // The surface is as high as the picture shows it there: over the thing first, then where its image falls.
  var level = p.y;
  for (var i = 1; i < 24; i++) { level += 2.0 * F.volumeMin.w; if (level > F.tankMax.y || density(vec3f(p.x, level, p.z)) < F.volumeDims.w) { break; } }
  var image = imageThrough(p, 1u, level, 0.0);
  for (var i = 0; i < 3 && image.seen > 0.0; i++) {
    let water = firstWaterAt(pixelOf(image.centre));
    if (water > 1e5) { break; }
    let met = eye + normalize(image.centre - eye) * water;
    if (waterSide(met) < 5.0) { break; }
    image = imageThrough(p, 1u, max(met.y, p.y), 0.0);
  }
  image.face = 5.0;
  return image;
}
// Whether the pixel looks in by the side this image is seen through.
fn imageShown(pixel: vec2i, face: f32) -> bool {
  if (face < 0.5) { return true; }
  let water = firstWaterAt(pixel);
  return water < 1e5 && waterSide(F.eye.xyz + cameraDirection(vec2f(pixel) + 0.5) * water) == face;
}

@vertex
fn diffuseVs(@builtin(vertex_index) v: u32, @builtin(instance_index) live: u32) -> SpriteOut {
  let d = diffuseShown(diffuseLiveRead[live]); // the ring slot
  if (d.pos.w <= 0.0) { return hidden(); }
  let kind = diffuseKind(d);
  if (v >= 6u && kind != 2.0) { return hidden(); }
  let tag = diffuseTag(d); // size, radius and lace follow the particle, not its slot
  // A foam disc lying in the surface covers less of the screen than a camera-facing patch did; keep it tight to waves.
  var size = select(select(0.0018, 0.0052, kind == 1.0), 0.0016, kind == 2.0) * (0.7 + 0.6 * hash1(tag * 31u));
  // Mist spreads gently as it ages (3 to 8 mm radius), small enough to stay inside the glass.
  if (kind == CROWN_KIND) { let h = hash1(tag * 31u); size = 0.0009 + 0.0017 * h * h; }
  if (kind == 1.0) { size *= F.styleFoam.x; } else if (kind == 0.0 || kind == CROWN_KIND) { size *= F.styleDrops.y; }
  if (kind == 4.0) { size = (0.003 + 0.005 * (1.0 - clamp(d.pos.w / MIST_LIFE, 0.0, 1.0))) * (0.7 + 0.6 * hash1(tag * 31u)); }
  // Opt-in ?foam=bubbles: widen foam splats slightly so neighbors coalesce into a continuous density sheet carved by lace.
  if (kind == 1.0 && F.nozzleFlange.z > 1.5) { size *= 1.45; }
  var out: SpriteOut;
  out.uv = spriteCorner(v % 6u);
  out.style = vec4f(kind, clamp(d.pos.w * 1.5, 0.0, 1.0), distance(d.pos.xyz, F.eye.xyz), size); out.world = d.pos.xyz;
  out.foam = vec2f(97.0 * hash1(tag * 13u), d.pos.w);
  if (kind == 1.0) {
    // Foam lies on the water: a disc in the surface's tangent plane, seen edge-on at grazing angles, not a ball facing
    // the camera. Its fragments then sit at their own depth, interpolated from the corners.
    let n = waterNormal(d.pos.xyz);
    // R5: drawn along the flow that carries it and drawn out by it, up to three times its width, so that foam on a
    // current or behind a crest lies in streaks; still foam stays round.
    let along = d.vel.xyz - n * dot(d.vel.xyz, n);
    let drift = length(along);
    let tangent = select(normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(n.x) > 0.9))), along / max(drift, 1e-6), drift > 0.01);
    let stretch = select(1.0, 1.0 + min(drift / 0.18, 1.4), F.nozzleFlange.z > 0.5);
    let world = d.pos.xyz + (tangent * out.uv.x * stretch + cross(n, tangent) * out.uv.y) * size;
    out.stretch = stretch;
    out.clip = F.proj * (F.view * vec4f(world, 1.0)); out.world = world; out.normal = n;
    return out;
  }
  if (kind == 2.0) {
    // A bubble at its own radius, flattened along the vertical from a millimetre or so as real ones are. One smaller than
    // a pixel and a half is drawn that wide, fainter by what it lacks (w), so a cloud of fine bubbles reads as a haze.
    let radius = bubbleRadius(tag);
    let image = imageOf(d.pos.xyz, v / 6u);
    if (image.seen <= 0.0) { return hidden(); }
    out.style.z = image.seen; out.stretch = image.face;
    let view = (F.view * vec4f(image.centre, 1.0)).xyz;
    let drawn = max(radius, 1.5 * 2.0 * -view.z / (F.proj[1][1] * F.viewport.y));
    let vertical = (F.view * vec4f(upAxis(d.pos.xyz), 0.0)).xy;
    let upward = select(vec2f(0.0, 1.0), normalize(vertical), length(vertical) > 1e-3);
    let offset = (vec2f(upward.y, -upward.x) * out.uv.x * image.wide + upward * out.uv.y * mix(1.0, 0.7, smoothstep(0.001, 0.003, radius))) * drawn;
    out.clip = F.proj * vec4f(view + vec3f(offset, 0.0), 1.0); out.style.w = radius / drawn;
    out.normal = vec3f(upward, 0.0); // the sprite's axes on screen, for its shading
    out.foam = vec2f(radius, 0.0);
    return out;
  }
  out.clip = billboard(d.pos.xyz, size, out.uv);
  out.normal = d.vel.xyz; // K1: spray and mist light up by their own speed, the volume holding none in the air
  return out;
}
// A foam patch at a fragment: its light (rgb, premultiplied) and how much of the pixel it covers (a).
// A patch of bubbles: the films where they meet scatter the light, the bubbles between let the water show. Thick and fresh
// it is nearly solid white; draining as it ages, its walls thin to filaments and the holes open. Overlapping patches fill
// each other's holes, so that foam piled up reads white and a thin sheet as lace.
fn foamPatch(in: SpriteOut, r2: f32, toEye: vec3f) -> vec4f {
  // Per-fragment water-surface adhesion: fade out any part of the tangent disc overhanging into air off a curved wave,
  // and reject foam plastered underwater against glass panes or fixed obstacles.
  let fragRho = density(in.world);
  let glued = smoothstep(0.18, 0.44, fragRho) * (1.0 - smoothstep(0.92, 1.12, fragRho));
  if (glued <= 0.002 || !freeSurfaceAir(in.world, in.normal)) { return vec4f(0.0); }
  // Multi-scale cellular lace: fine micro-bubbles + larger organic foam webs, broken up softly at the edges.
  let cells = vec2f(in.uv.x * max(in.stretch, 1.0), in.uv.y) * (in.style.w / 0.00135) + in.foam.x;
  let age = smoothstep(0.15, 2.0, in.foam.y / foamDecaySeconds()); // fresh foam (life left) is dense, old foam lace
  let walls = mix(0.16, 0.62, age);
  let n1 = valueNoise(vec3f(cells * 0.34, in.foam.x));
  let n2 = valueNoise(vec3f(cells * 0.88, in.foam.x + 3.0));
  let ragged = r2 + 0.85 * (n1 - 0.5) + 0.42 * (n2 - 0.5);
  let envelope = 1.0 - smoothstep(0.10, 0.74, ragged);
  if (envelope <= 0.002) { return vec4f(0.0); }
  // Seen from under the water it is lit through: daylight diffused by its bubbles, a soft glow rather than a net.
  if (dot(in.normal, toEye) < 0.0) {
    let through = dot(diffuseLight(upAxis(in.world)), vec3f(0.2126, 0.7152, 0.0722));
    let glow = 0.42 * in.style.y * envelope * glued * smoothstep(0.05, 0.3, -dot(in.normal, toEye));
    return vec4f(vec3f(1.05 * through) * glow, glow);
  }
  let fineLace = foamLace(cells, walls);
  let macroWeb = foamLace(cells * 0.42 + vec2f(4.7, 2.3), mix(0.24, 0.72, age));
  let pattern = clamp(mix(macroWeb * 0.78, max(fineLace, macroWeb * 0.65), 0.65) * (0.72 + 0.45 * n1), 0.0, 1.0);
  let cover = 0.88 * in.style.y * pattern * envelope * glued;
  // Diffuse white with subtle micro-bubble sheen and clean night/LED illumination.
  var light = diffuseLight(in.normal);
  let nAmt = nightAmount();
  if (nAmt > 0.01) {
    let luma = dot(light, vec3f(0.2126, 0.7152, 0.0722));
    light = mix(light, vec3f(luma) * vec3f(0.88, 0.95, 1.12), 0.65 * nAmt);
  }
  if (F.sunLight.w > 0.5) {
    let l = lightDirection();
    let glint = pow(max(dot(in.normal, normalize(l + toEye)), 0.0), 22.0) * 0.25;
    light += F.sunLight.rgb * (0.9 * max(dot(in.normal, l), 0.0) + glint);
  }
  if (waterLightCount() > 0u) { light += waterLightsSimple(in.world, in.normal) * 0.6; }
  if (glowing()) { light += glowSource(in.world) * F.glowRange.w; } // lit through by the water it lies on
  return vec4f(0.92 * light * cover, cover);
}
// Whether a sprite's fragment is hidden: behind an opaque thing, behind a jet's surface (R4) or, but for bubbles, behind
// water nearer than it (foam, which lies on the surface, within a voxel of it).
fn spriteHidden(in: SpriteOut) -> bool {
  let depths = waterMet(textureLoad(sceneDepth, vec2i(in.clip.xy), 0).xy);
  let kind = in.style.x;
  let seen = select(distance(in.world, F.eye.xyz), in.style.z, kind == 2.0); // a bubble along the bent path
  if (seen > depths.x) { return true; }
  if (kind == 2.0 && !imageShown(vec2i(in.clip.xy), in.stretch)) { return true; }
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
  let entry = tankSpan(F.eye.xyz, direction).x;
  let at = F.eye.xyz + direction * entry;
  return at.y < F.tankMax.y - 1e-3 && abs(firstWater - entry) < 2.0 * F.tankMin.w + 0.005;
}

