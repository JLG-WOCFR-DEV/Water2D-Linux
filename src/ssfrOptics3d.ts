/**
 * Core optical and differential-geometry algorithms for 3D fluid rendering:
 * - Dynamic Asymmetric Narrow-Range depth filter (Truong & Yuksel, i3D 2018)
 * - Projective Mean Curvature Flow (van der Laan, Green & Sainz, i3D 2009)
 * - AgX filmic tonemapping (Troy Sobotka / Benjamin Wrensch, 2024) + IEC sRGB OETF
 * - Physical aquarium soda-lime/low-iron glass slab absorption & bevel response
 * - Chromatic water dispersion (Cauchy / Abbe Vd ≈ 55.8) & 2x2 Jacobian caustics
 *
 * Each algorithm is provided as an exact CPU reference oracle (unit-tested in
 * TypeScript) paired with its WGSL implementation constants/snippets.
 */

export interface DepthSample3D {
  depth: number;
  isolation: number;
  owner: number;
}

export interface NarrowRangeConfig3D {
  range: number;
  ptR: number;
  focal: number;
  depthRadiusScale: number;
  depthMaxRadiusPx: number;
  taps: number;
}

export interface CurvatureFlowConfig3D {
  range: number;
  ptR: number;
  focal: number;
}

export const WATER_ABBE_DISPERSION_R = -0.0040;
export const WATER_ABBE_DISPERSION_B = 0.0055;
export const GLASS_IOR_3D = 1.52;
export const GLASS_WALL_THICKNESS_3D = 8.0;
export const GLASS_ABSORPTION_3D = [0.0085, 0.0022, 0.0055] as const;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Water chromatic dispersion IOR triplet (R, G, B) derived from base IOR
 * (default 1.333, water Abbe number Vd ≈ 55.8).
 */
export function waterDispersionIor(baseIor = 1.333): [number, number, number] {
  const g = clamp(Number.isFinite(baseIor) ? baseIor : 1.333, 1.01, 2.5);
  const r = Math.max(1.005, g + WATER_ABBE_DISPERSION_R);
  const b = Math.min(2.6, g + WATER_ABBE_DISPERSION_B);
  return [r, g, b];
}

/**
 * Truong & Yuksel (PACMCGIT / i3D 2018) 1D Dynamic Asymmetric Narrow-Range Filter.
 *
 * Unlike a symmetric bilateral gate, samples are visited outward in symmetric
 * pairs around the center pixel while maintaining an asymmetric depth band
 * `[lower, upper]`:
 * - Samples deeper than `upper` belong to a background surface and are rejected.
 * - Samples closer than `lower` belong to a foreground silhouette/drop and are
 *   clamped to `lower` (preventing dark fringes without smearing across layers).
 * - In-band samples adapt `[lower, upper]` gently within `[z0 - 1.5*th, z0 + 1.5*th]`.
 */
export function narrowRangeFilter1D(
  profile: readonly DepthSample3D[],
  centerIndex: number,
  config: NarrowRangeConfig3D,
): number {
  const center = profile[centerIndex];
  if (!center || !(center.depth > 0.4)) return 0;
  const isolation = clamp(center.isolation, 0, 1);
  const owner = Math.round(clamp(center.owner, 0, 2));
  if (owner > 0.5) return center.depth;

  const lim = Math.max(config.range, 0.5);
  const radiusPx = clamp(
    (config.focal * Math.max(config.ptR, 1) / Math.max(center.depth, 1)) * config.depthRadiusScale,
    2.0,
    config.depthMaxRadiusPx,
  );
  const taps = Math.max(1, Math.trunc(config.taps));
  const tapScale = radiusPx / taps;
  const sigma = Math.max(radiusPx / 3.0, 1.0);
  const invTwoSigma2 = 0.5 / (sigma * sigma);

  const threshold = lim * 0.55;
  const hardMin = center.depth - threshold * 1.5;
  const hardMax = center.depth + threshold * 1.5;
  let lower = center.depth - threshold;
  let upper = center.depth + threshold;

  let sumDepth = center.depth;
  let sumWeight = 1.0;

  for (let k = 1; k <= taps; k++) {
    const distPx = k * tapScale;
    const spatialW = Math.exp(-distPx * distPx * invTwoSigma2);
    for (const dir of [-1, 1] as const) {
      const idx = clamp(Math.round(centerIndex + dir * distPx), 0, profile.length - 1);
      const s = profile[idx];
      if (!s || s.depth < 0.4 || s.owner > 0.5) continue;
      if (s.depth > upper) continue;

      const sIso = clamp(s.isolation, 0, 1);
      const w = spatialW * (1.0 - sIso);
      if (w <= 1e-5) continue;

      if (s.depth < lower) {
        // Foreground discontinuity: clamp contribution to lower bound (Truong & Yuksel 2018)
        // with reduced pull so silhouettes stay crisp and halo-free.
        const fgW = w * 0.35;
        sumDepth += lower * fgW;
        sumWeight += fgW;
      } else {
        sumDepth += s.depth * w;
        sumWeight += w;
        upper = Math.min(hardMax, Math.max(upper, s.depth + threshold));
        lower = Math.max(hardMin, Math.min(lower, s.depth - threshold * 0.5));
      }
    }
  }

  const filtered = sumDepth / Math.max(sumWeight, 1e-4);
  return filtered * (1 - isolation) + center.depth * isolation;
}

/**
 * van der Laan, Green & Sainz (i3D 2009) Projective Mean Curvature Flow step.
 *
 * Computes the true 3D view-space mean curvature H from a 3x3 depth stencil
 * (center, L, R, U, D, and 4 diagonals) taking perspective projection `focal`
 * into account:
 *   D = zx^2 + zy^2 + (C * z)^2
 *   2H = -(Ex + Ey) / D^(3/2) * (C * z)
 * Only convex particle caps (H > 0, i.e., surface protruding toward the camera)
 * are relaxed inward (`z + k`), keeping wave troughs and silhouettes sharp.
 */
export function projectiveCurvatureFlowStep(
  stencil: {
    c: DepthSample3D;
    r: DepthSample3D;
    l: DepthSample3D;
    u: DepthSample3D;
    d: DepthSample3D;
    ru: DepthSample3D;
    lu: DepthSample3D;
    rd: DepthSample3D;
    ld: DepthSample3D;
  },
  config: CurvatureFlowConfig3D,
): number {
  const c = stencil.c;
  if (!(c.depth > 0.4)) return 0;
  const isolation = clamp(c.isolation, 0, 1);
  if (Math.round(clamp(c.owner, 0, 2)) > 0.5) return c.depth;

  const lim = Math.max(config.range, 0.5);
  const z = c.depth;
  const valid = (s: DepthSample3D) =>
    s.depth > 0.4 && s.owner < 0.5 && Math.abs(s.depth - z) < lim;

  if (!valid(stencil.r) || !valid(stencil.l) || !valid(stencil.u) || !valid(stencil.d)) {
    return z;
  }

  const rPx = (config.focal * Math.max(config.ptR, 1)) / Math.max(z, 1);
  const cfPx = clamp(rPx * 0.28, 2.2, 4.0);
  const invFocal = cfPx / Math.max(config.focal, 1.0);

  const zx = 0.5 * (stencil.r.depth - stencil.l.depth);
  const zy = 0.5 * (stencil.u.depth - stencil.d.depth);
  const zxx = stencil.r.depth + stencil.l.depth - 2.0 * z;
  const zyy = stencil.u.depth + stencil.d.depth - 2.0 * z;

  let zxy = 0;
  if (valid(stencil.ru) && valid(stencil.lu) && valid(stencil.rd) && valid(stencil.ld)) {
    zxy = 0.25 * (stencil.ru.depth - stencil.lu.depth - stencil.rd.depth + stencil.ld.depth);
  }

  const cz = invFocal * z;
  const cz2 = cz * cz;
  const D = zx * zx + zy * zy + cz2;
  const Dx = 2.0 * (zx * zxx + zy * zxy) + 2.0 * invFocal * invFocal * z * zx;
  const Dy = 2.0 * (zx * zxy + zy * zyy) + 2.0 * invFocal * invFocal * z * zy;

  const Ex = 0.5 * zx * Dx - zxx * D;
  const Ey = 0.5 * zy * Dy - zyy * D;

  // Convex protrusion toward the camera has zxx > 0 (neighbors further than center) => -(Ex+Ey) > 0.
  const denom = Math.pow(Math.max(D, 1e-6), 1.5);
  const meanCurvature = -(Ex + Ey) / (2.0 * denom);
  // Convert dimensionless view-space curvature back to a CFL-safe depth step in world units.
  const push = Math.max(meanCurvature * cz * cz, 0.0) * 0.45;
  const k = clamp(push, 0.0, Math.max(config.ptR, 1.0) * 0.42);
  return z + k * (1.0 - isolation);
}

/** Exact IEC 61966-2-1 linear-to-sRGB transfer function. */
export function linearToSrgbChannel(linear: number): number {
  const c = clamp(linear, 0, 1);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/**
 * AgX Filmic Tonemapper (Troy Sobotka / Benjamin Wrensch 6th-order sigmoid).
 * Output is display-referred (already encodes the ~2.2 display OETF, matching
 * `filmicOut`'s contract without double-gamma). Prevents the Narkowicz ACES
 * cyan→magenta/purple hue shift on bright water highlights and caustics.
 */
export function agxTonemapDisplayRgb(rgb: readonly [number, number, number]): [number, number, number] {
  const r = Math.max(0, Number.isFinite(rgb[0]) ? rgb[0] : 0);
  const g = Math.max(0, Number.isFinite(rgb[1]) ? rgb[1] : 0);
  const b = Math.max(0, Number.isFinite(rgb[2]) ? rgb[2] : 0);

  // AgX inset matrix (linear sRGB -> AgX working space)
  let x = 0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b;
  let y = 0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b;
  let z = 0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b;

  const minEv = -12.47393;
  const maxEv = 4.026069;
  const logEncode = (v: number) =>
    clamp((Math.log2(Math.max(v, 1e-10)) - minEv) / (maxEv - minEv), 0, 1);

  x = logEncode(x);
  y = logEncode(y);
  z = logEncode(z);

  const poly = (v: number) => {
    const v2 = v * v;
    const v4 = v2 * v2;
    return (
      15.5 * v4 * v2 -
      40.14 * v4 * v +
      31.96 * v4 -
      6.868 * v2 * v +
      0.4298 * v2 +
      0.1191 * v -
      0.00232
    );
  };

  x = poly(x);
  y = poly(y);
  z = poly(z);

  // AgX outset matrix (AgX -> sRGB display-referred)
  const or = 1.19687900512017 * x - 0.0980208811401368 * y - 0.0990297440797205 * z;
  const og = -0.0528968517574562 * x + 1.15190312990417 * y - 0.0989611768448433 * z;
  const ob = -0.0529716355144438 * x - 0.0980434501171241 * y + 1.15107367264116 * z;

  return [clamp(or, 0, 1), clamp(og, 0, 1), clamp(ob, 0, 1)];
}

/** Linear-light AgX output (applies EOTF^2.2 to display-referred AgX). */
export function agxTonemapLinearRgb(rgb: readonly [number, number, number]): [number, number, number] {
  const [r, g, b] = agxTonemapDisplayRgb(rgb);
  return [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
}

/**
 * Physical aquarium glass transmittance along refracted slab path.
 * Grazing angles traverse a longer path inside glass (n = 1.52), naturally
 * producing the characteristic low-iron / soda-lime emerald tint near edges.
 */
export function aquariumGlassTransmittance(
  cosIncident: number,
  thickness = GLASS_WALL_THICKNESS_3D,
  edgeFactor = 0,
): [number, number, number] {
  const ci = clamp(Math.abs(cosIncident), 0, 1);
  const sin2I = Math.max(0, 1 - ci * ci);
  const invN = 1 / GLASS_IOR_3D;
  const cosT = Math.sqrt(Math.max(1 - sin2I * invN * invN, 0.0625));
  const path = Math.max(thickness, 0) / Math.max(cosT, 0.25) * (1 + clamp(edgeFactor, 0, 1) * 3.5);
  return [
    Math.exp(-GLASS_ABSORPTION_3D[0] * path),
    Math.exp(-GLASS_ABSORPTION_3D[1] * path),
    Math.exp(-GLASS_ABSORPTION_3D[2] * path),
  ];
}

/**
 * Exact 2D Jacobian area ratio caustic intensity (Wallace 2010):
 * Given four refracted floor landing points around a surface patch of half-size
 * (dx, dz), returns `oldArea / newArea` clamped to `[minGain, maxGain]`.
 */
export function jacobianCausticGain(
  pPosX: readonly [number, number],
  pNegX: readonly [number, number],
  pPosZ: readonly [number, number],
  pNegZ: readonly [number, number],
  dx: number,
  dz: number,
  minGain = 0.38,
  maxGain = 2.6,
): number {
  const oldArea = Math.abs(4 * dx * dz);
  if (!(oldArea > 1e-8) || !Number.isFinite(oldArea)) return 1;
  const ex0 = pPosX[0] - pNegX[0];
  const ex1 = pPosX[1] - pNegX[1];
  const ez0 = pPosZ[0] - pNegZ[0];
  const ez1 = pPosZ[1] - pNegZ[1];
  const newArea = Math.abs(ex0 * ez1 - ex1 * ez0);
  if (!Number.isFinite(newArea)) return 1;
  return clamp(oldArea / Math.max(newArea, oldArea * 0.12), minGain, maxGain);
}

/**
 * Exact analytical derivative of Snell's refracted direction with respect to
 * relative IOR `eta` (dT/dEta = d + (cosI + eta*(1-cosI^2)/sqrt(k)) * n).
 * Enables single-ray chromatic dispersion along Snell's window & steep ripples
 * without tracing three independent refracted scene rays.
 */
export function snellDispersionDerivative(
  incident: readonly [number, number, number],
  normal: readonly [number, number, number],
  eta: number,
): { direction: [number, number, number]; dT_dEta: [number, number, number]; k: number } | null {
  const cosI = clamp(-(incident[0] * normal[0] + incident[1] * normal[1] + incident[2] * normal[2]), 0, 1);
  const sin2I = Math.max(0, 1 - cosI * cosI);
  const k = 1 - eta * eta * sin2I;
  if (!(k > 1e-6)) return null;
  const sqrtK = Math.sqrt(k);
  const scale = eta * cosI - sqrtK;
  const tx = eta * incident[0] + scale * normal[0];
  const ty = eta * incident[1] + scale * normal[1];
  const tz = eta * incident[2] + scale * normal[2];
  const len = Math.hypot(tx, ty, tz) || 1;
  const dScale = cosI + (eta * sin2I) / Math.max(sqrtK, 1e-4);
  return {
    direction: [tx / len, ty / len, tz / len],
    dT_dEta: [
      incident[0] + dScale * normal[0],
      incident[1] + dScale * normal[1],
      incident[2] + dScale * normal[2],
    ],
    k,
  };
}

/**
 * Multi-octave spectral capillary micro-ripple normal perturbation + Toksvig
 * distance-filtered roughness increase (breaks flat plastic look on calm water
 * while preventing far-field specular aliasing).
 */
export function capillaryMicroSlope(
  x: number,
  z: number,
  time: number,
  distance: number,
): { sx: number; sz: number; extraRoughness: number } {
  const fade = Math.exp(-Math.max(distance, 0) * 0.0026);
  const t = Number.isFinite(time) ? time : 0;
  // 4 incommensurate wave vectors with capillary dispersion omega(k) ~ sqrt(g*k + s*k^3)
  const waves: readonly [number, number, number, number, number][] = [
    [0.92, 0.39, 0.085, 2.35, 0.018],
    [-0.41, 0.91, 0.132, 3.40, 0.013],
    [0.64, -0.77, 0.215, 5.10, 0.009],
    [-0.83, -0.56, 0.340, 7.60, 0.006],
  ];
  let sx = 0;
  let sz = 0;
  let variance = 0;
  for (const [dx, dz, k, omega, amp] of waves) {
    const phase = (x * dx + z * dz) * k + t * omega;
    const slope = Math.cos(phase) * amp * fade;
    sx += dx * slope;
    sz += dz * slope;
    // Unresolved sub-pixel variance converts smoothly to Toksvig specular roughness
    const unresolved = 1 - fade;
    variance += 0.5 * (amp * unresolved) * (amp * unresolved);
  }
  const extraRoughness = clamp(Math.sqrt(variance) * 1.4, 0, 0.18);
  return { sx, sz, extraRoughness };
}

/**
 * Shared WGSL module for AgX tonemapping + IEC sRGB OETF, physical glass
 * absorption, analytical Snell dispersion, and capillary micro-ripples.
 */
/** AgX tonemap shared by every 3D renderer (SSFR, hybrid, heightfield) through ENV_SKY_WGSL. */
export const AGX_TONEMAP_WGSL = /* wgsl */`
fn agxDefaultContrastApprox(x : vec3f) -> vec3f {
  let x2 = x * x;
  let x4 = x2 * x2;
  return 15.5 * x4 * x2
    - 40.14 * x4 * x
    + 31.96 * x4
    - 6.868 * x2 * x
    + 0.4298 * x2
    + 0.1191 * x
    - 0.00232;
}
fn agxTonemap(hdr : vec3f) -> vec3f {
  let agxMat = mat3x3f(
    vec3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051),
    vec3f(0.0784335999999992, 0.878468636469772, 0.0784336),
    vec3f(0.0792237451477643, 0.0791661274605434, 0.879142973793104)
  );
  let agxMatInv = mat3x3f(
    vec3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
    vec3f(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
    vec3f(-0.0990297440797205, -0.0989611768448433, 1.15107367264116)
  );
  let minEv = -12.47393;
  let maxEv = 4.026069;
  var val = agxMat * max(hdr, vec3f(0.0));
  val = clamp((log2(max(val, vec3f(1e-10))) - minEv) / (maxEv - minEv), vec3f(0.0), vec3f(1.0));
  val = agxDefaultContrastApprox(val);
  val = agxMatInv * val;
  return clamp(val, vec3f(0.0), vec3f(1.0));
}
`;

/** Optical helpers of the SSFR shader. agxTonemap comes from AGX_TONEMAP_WGSL. */
export const AGX_OPTICS_WGSL = /* wgsl */`
fn linearToSrgb(c : vec3f) -> vec3f {
  let x = clamp(c, vec3f(0.0), vec3f(1.0));
  let lo = x * 12.92;
  let hi = pow(x, vec3f(1.0 / 2.4)) * 1.055 - vec3f(0.055);
  return select(hi, lo, x <= vec3f(0.0031308));
}
fn glassSlabTransmittance(cosI : f32, thickness : f32, edgeFactor : f32) -> vec3f {
  let ci = clamp(abs(cosI), 0.0, 1.0);
  let sin2I = max(0.0, 1.0 - ci * ci);
  let invN = 1.0 / 1.52;
  let cosT = sqrt(max(1.0 - sin2I * invN * invN, 0.0625));
  let path = max(thickness, 0.0) / max(cosT, 0.25) * (1.0 + clamp(edgeFactor, 0.0, 1.0) * 3.5);
  return exp(-vec3f(0.0085, 0.0022, 0.0055) * path);
}
fn snellDispersionShift(incident : vec3f, normal : vec3f, eta : f32, cosI : f32, k : f32) -> vec3f {
  let sin2I = max(0.0, 1.0 - cosI * cosI);
  let dScale = cosI + (eta * sin2I) / max(sqrt(max(k, 1e-4)), 0.04);
  return incident + dScale * normal;
}
fn capillaryMicroSlope(xz : vec2f, t : f32, dist : f32) -> vec3f {
  let fade = exp(-max(dist, 0.0) * 0.0026);
  let d0 = vec2f(0.92, 0.39);
  let d1 = vec2f(-0.41, 0.91);
  let d2 = vec2f(0.64, -0.77);
  let d3 = vec2f(-0.83, -0.56);
  let s = d0 * (cos(dot(xz, d0) * 0.085 + t * 2.35) * 0.018)
        + d1 * (cos(dot(xz, d1) * 0.132 + t * 3.40) * 0.013)
        + d2 * (cos(dot(xz, d2) * 0.215 + t * 5.10) * 0.009)
        + d3 * (cos(dot(xz, d3) * 0.340 + t * 7.60) * 0.006);
  let unresolved = 1.0 - fade;
  let extraR = clamp(unresolved * 0.042, 0.0, 0.18);
  return vec3f(s * fade, extraR);
}
`;
