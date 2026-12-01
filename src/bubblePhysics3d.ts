/**
 * Air bubble model for the 3D whitewater pool.
 *
 * One aquarium unit is read as one millimetre for bubble size. The solver's
 * gravity (`P.grav`, about 1,400 units/s²) is weaker than 9,810 mm/s², so the
 * water moves sqrt(9810 / P.grav) times slower than a real aquarium. Bubble
 * speeds use the same time scale so they stay consistent with the water.
 *
 * The TypeScript functions are the reference for the WGSL in BUBBLE_WGSL.
 */

/** Smallest and largest bubble radius, in units (≈ mm). */
export const BUBBLE_R_MIN = 0.5;
export const BUBBLE_R_MAX = 6.0;
/** Number-size power law N(r) ∝ r^-α, between the r^-3/2 and r^-10/3 regimes. */
export const BUBBLE_SIZE_EXPONENT = 2.5;
/** Type codes: underwater bubbles live in [3, 3.44], surface bubbles in [2.05, 2.49]. */
export const BUBBLE_TYPE_UNDERWATER = 3.0;
export const BUBBLE_TYPE_SURFACE = 2.05;
export const BUBBLE_TYPE_SPAN = 0.44;
/** Path oscillation Strouhal number, f·d / v. */
export const BUBBLE_STROUHAL = 0.1;

const REAL_GRAVITY_MM = 9810;
const SURFACE_TENSION = 0.072; // N/m, water–air
const WATER_DENSITY = 998; // kg/m³

/** Ratio between simulated and real speed for the same length in millimetres. */
export function bubbleTimeScale(simGravity: number): number {
  return Math.sqrt(Math.max(simGravity, 1e-6) / REAL_GRAVITY_MM);
}

/**
 * Terminal rise speed in m/s for a bubble of diameter `diameterMm` in tap water.
 * Small bubbles follow a contaminated-sphere fit; large ones Mendelson's wave
 * analogy. The p = 4 blend matches Clift et al.'s contaminated-water curve within
 * about 10% from 1 to 20 mm. `gravityRatio` scales gravity relative to Earth.
 */
export function bubbleRiseSpeedReal(diameterMm: number, gravityRatio = 1): number {
  if (!(diameterMm > 0) || !(gravityRatio > 0)) return 0;
  const d = diameterMm * 1e-3;
  const small = 0.1 * Math.pow(diameterMm, 0.85);
  const large = Math.sqrt(2 * SURFACE_TENSION / (WATER_DENSITY * d) + 9.81 * d / 2);
  return Math.pow(small ** -4 + large ** -4, -0.25) * Math.sqrt(gravityRatio);
}

/** Terminal rise speed in units/s for a bubble of radius `radius` units. */
export function bubbleRiseSpeedSim(radius: number, simGravity: number, gravityRatio = 1): number {
  return bubbleRiseSpeedReal(2 * radius, gravityRatio) * 1000 * bubbleTimeScale(simGravity);
}

/** Height/width aspect ratio from Wellek et al. (1966), E = 1 / (1 + 0.163 Eo^0.757). */
export function bubbleAspect(radius: number, gravityRatio = 1): number {
  const d = 2 * radius * 1e-3;
  const eotvos = 9.81 * Math.max(gravityRatio, 0) * WATER_DENSITY * d * d / SURFACE_TENSION;
  return 1 / (1 + 0.163 * Math.pow(eotvos, 0.757));
}

/** Lateral path amplitude as a fraction of the rise speed; zero for straight rise. */
export function bubbleWobbleAmplitude(radius: number): number {
  const d = 2 * radius;
  const t = Math.min(1, Math.max(0, (d - 1.6) / (2.6 - 1.6)));
  return 0.35 * t * t * (3 - 2 * t);
}

/** Inverse CDF of the truncated power law over [r0, r1]. */
export function sampleBubbleRadius(u: number, r0 = BUBBLE_R_MIN, r1 = BUBBLE_R_MAX): number {
  const k = 1 - BUBBLE_SIZE_EXPONENT;
  const a = r0 ** k, b = r1 ** k;
  const x = Math.min(1, Math.max(0, u));
  return (a + x * (b - a)) ** (1 / k);
}

export function encodeBubble(base: number, radius: number): number {
  const s = Math.min(1, Math.max(0, (radius - BUBBLE_R_MIN) / (BUBBLE_R_MAX - BUBBLE_R_MIN)));
  return base + BUBBLE_TYPE_SPAN * s;
}

export function decodeBubbleRadius(type: number): number {
  const offset = type > 2.5 ? type - BUBBLE_TYPE_UNDERWATER : type - BUBBLE_TYPE_SURFACE;
  const s = Math.min(1, Math.max(0, offset / BUBBLE_TYPE_SPAN));
  return BUBBLE_R_MIN + s * (BUBBLE_R_MAX - BUBBLE_R_MIN);
}

/** Jet-drop launch height in units: about 45 mm / r, capped at 60 mm. */
export function bubbleJetHeight(radius: number): number {
  return Math.min(60, 45 / Math.max(radius, 0.25));
}

/**
 * Floating bubbles relax toward the local free surface at this rate (1/s),
 * with at most BUBBLE_FLOAT_SPEED units/s along the vertical.
 */
export const BUBBLE_FLOAT_GAIN = 12;
export const BUBBLE_FLOAT_SPEED = 60;

/**
 * Local free-surface height along `up`: the highest liquid neighbour centre plus
 * half the particle spacing, the same offset as the measured water level.
 */
export function bubbleLocalSurface(highestNeighbourUp: number, spacing: number): number {
  return highestNeighbourUp + 0.5 * spacing;
}

/**
 * Radius (units) of the spherical cap that discounts a neighbour by its
 * horizontal offset in the local surface estimate. Against the highest
 * particle within 12 units horizontally (+ half a spacing), sampled on GPU
 * snapshots of a filling, sloshing bath, 40 was the least biased of 28-80
 * (median -0.5, 90th percentile +1.8 units on a surface grid), where the
 * plain highest neighbour read +2.5 and +6.5.
 */
export const BUBBLE_SURFACE_CAP = 40;

/** Height a neighbour loses at squared horizontal offset `across2`. */
export function bubbleSurfaceCapDrop(across2: number): number {
  const r = BUBBLE_SURFACE_CAP;
  return r - Math.sqrt(Math.max(r * r - across2, 0));
}

/** An underwater bubble starts to float once its top reaches the local surface. */
export function bubbleReachesSurface(centreUp: number, radius: number, surfaceUp: number): boolean {
  return centreUp + radius >= surfaceUp;
}

/** Vertical velocity that holds a floating bubble's centre at the local surface. */
export function bubbleFloatLift(centreUp: number, surfaceUp: number): number {
  const v = (surfaceUp - centreUp) * BUBBLE_FLOAT_GAIN;
  return Math.min(BUBBLE_FLOAT_SPEED, Math.max(-BUBBLE_FLOAT_SPEED, v));
}

const f = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** WGSL helpers shared by the whitewater kernels and the billboard renderer. */
export const BUBBLE_WGSL = /* wgsl */`
const BUBBLE_R_MIN : f32 = ${f(BUBBLE_R_MIN)};
const BUBBLE_R_MAX : f32 = ${f(BUBBLE_R_MAX)};
const BUBBLE_TYPE_UNDERWATER : f32 = ${f(BUBBLE_TYPE_UNDERWATER)};
const BUBBLE_TYPE_SURFACE : f32 = ${f(BUBBLE_TYPE_SURFACE)};
const BUBBLE_TYPE_SPAN : f32 = ${f(BUBBLE_TYPE_SPAN)};
// Distinct spray and foam records keep water-entry momentum through landing.
const IMPACT_SPRAY : f32 = 0.75;
const IMPACT_FOAM : f32 = 1.75;
const BOARD_WAKE : f32 = 1.625;
// A crown record shares the whitewater pool. Its negative, finite tag stores
// a 12-bit neighbour slot, half-float launch height and six rim thicknesses.
// High nibbles 9..14 are all normal, negative f32 values.
fn crownTag(next : u32, level : f32, thickness : f32) -> f32 {
  let sizeClass = u32(round(5.0 * clamp(thickness, 0.0, 1.0)));
  return bitcast<f32>(((9u + sizeClass) << 28u) | (next << 16u) | pack2x16float(vec2f(level, 0.0)));
}
fn crownNext(tag : f32) -> u32 { return (bitcast<u32>(tag) >> 16u) & 0xfffu; }
fn crownLevel(tag : f32) -> f32 { return unpack2x16float(bitcast<u32>(tag)).x; }
// Detached crown drops occupy positive spray tags 1/16 through 6/16.
fn crownDropTag(film : f32) -> f32 { return f32((bitcast<u32>(film) >> 28u) - 8u) / 16.0; }
fn isCrownDrop(tag : f32) -> bool { return tag > 0.0 && tag <= 0.375; }
fn crownDropRadius(tag : f32) -> f32 {
  let size = clamp((16.0 * tag - 1.0) / 5.0, 0.0, 1.0);
  return 0.65 + 3.85 * size * size;
}
// Drawn size of a crown drop. Smaller than its drag radius above, so the
// largest drops read as water beads next to a board, not as soap bubbles.
fn crownDropDrawRadius(tag : f32) -> f32 {
  let size = clamp((16.0 * tag - 1.0) / 5.0, 0.0, 1.0);
  return 0.5 + 1.7 * size * size;
}
fn bubbleIsSurface(typ : f32) -> bool { return typ > 2.04 && typ < 2.5; }
fn bubbleEncode(base : f32, radius : f32) -> f32 {
  return base + BUBBLE_TYPE_SPAN * clamp((radius - BUBBLE_R_MIN) / (BUBBLE_R_MAX - BUBBLE_R_MIN), 0.0, 1.0);
}
fn bubbleRadius(typ : f32) -> f32 {
  let offset = select(typ - BUBBLE_TYPE_SURFACE, typ - BUBBLE_TYPE_UNDERWATER, typ > 2.5);
  return BUBBLE_R_MIN + clamp(offset / BUBBLE_TYPE_SPAN, 0.0, 1.0) * (BUBBLE_R_MAX - BUBBLE_R_MIN);
}
fn bubbleSampleRadius(u : f32, r0 : f32, r1 : f32) -> f32 {
  let k = ${f(1 - BUBBLE_SIZE_EXPONENT)};
  let a = pow(r0, k);
  let b = pow(r1, k);
  return pow(a + clamp(u, 0.0, 1.0) * (b - a), 1.0 / k);
}
fn bubbleTimeScale(simGravity : f32) -> f32 { return sqrt(max(simGravity, 1e-6) / ${f(REAL_GRAVITY_MM)}); }
fn bubbleRiseSpeedReal(diameterMm : f32, gravityRatio : f32) -> f32 {
  if (diameterMm <= 0.0 || gravityRatio <= 0.0) { return 0.0; }
  let d = diameterMm * 1e-3;
  let small = 0.1 * pow(diameterMm, 0.85);
  let large = sqrt(${f(2 * SURFACE_TENSION / WATER_DENSITY)} / d + 4.905 * d);
  return pow(pow(small, -4.0) + pow(large, -4.0), -0.25) * sqrt(gravityRatio);
}
fn bubbleAspect(radius : f32, gravityRatio : f32) -> f32 {
  let d = 2.0 * radius * 1e-3;
  let eotvos = ${f(9.81 * WATER_DENSITY / SURFACE_TENSION)} * max(gravityRatio, 0.0) * d * d;
  return 1.0 / (1.0 + 0.163 * pow(max(eotvos, 1e-6), 0.757));
}
fn bubbleWobbleAmplitude(radius : f32) -> f32 { return 0.35 * smoothstep(1.6, 2.6, 2.0 * radius); }
fn bubbleJetHeight(radius : f32) -> f32 { return min(60.0, 45.0 / max(radius, 0.25)); }
fn bubbleLocalSurface(highestNeighbourUp : f32, spacing : f32) -> f32 { return highestNeighbourUp + 0.5 * spacing; }
fn bubbleSurfaceCapDrop(across2 : f32) -> f32 {
  return ${f(BUBBLE_SURFACE_CAP)} - sqrt(max(${f(BUBBLE_SURFACE_CAP * BUBBLE_SURFACE_CAP)} - across2, 0.0));
}
fn bubbleReachesSurface(centreUp : f32, radius : f32, surfaceUp : f32) -> bool { return centreUp + radius >= surfaceUp; }
fn bubbleFloatLift(centreUp : f32, surfaceUp : f32) -> f32 {
  return clamp((surfaceUp - centreUp) * ${f(BUBBLE_FLOAT_GAIN)}, ${f(-BUBBLE_FLOAT_SPEED)}, ${f(BUBBLE_FLOAT_SPEED)});
}
`;
