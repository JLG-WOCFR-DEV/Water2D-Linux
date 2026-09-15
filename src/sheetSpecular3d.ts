/** Lobe solaire GGX de nappe. Pas un hash, pas une mer FFT. */

export const SHEET_SOLAR_ROUGH_MIN_3D = 0.045;
export const SHEET_SOLAR_ROUGH_MAX_3D = 0.18;
export const SHEET_SOLAR_GAIN_3D = 4.5;

export function sheetSolarSlope3D(nx: number, ny: number, nz: number): number {
  if (![nx, ny, nz].every(Number.isFinite)) return 0;
  const len = Math.hypot(nx, ny, nz) || 1;
  return Math.min(1, Math.max(0, 1 - Math.abs(ny / len)));
}

export function sheetSolarRoughness3D(slope: number): number {
  const t = Number.isFinite(slope) ? Math.min(1, Math.max(0, slope)) : 0;
  return SHEET_SOLAR_ROUGH_MIN_3D + (SHEET_SOLAR_ROUGH_MAX_3D - SHEET_SOLAR_ROUGH_MIN_3D) * t;
}

export function sheetSolarGgxD3D(NoH: number, roughness: number): number {
  const r = Math.min(SHEET_SOLAR_ROUGH_MAX_3D, Math.max(SHEET_SOLAR_ROUGH_MIN_3D, roughness));
  const a2 = r * r;
  const nh = Math.max(0, NoH);
  const d = nh * nh * (a2 - 1) + 1;
  return a2 / Math.max(Math.PI * d * d, 1e-8);
}

export function sheetSolarGgxG3D(NoV: number, NoL: number, roughness: number): number {
  const r = Math.min(SHEET_SOLAR_ROUGH_MAX_3D, Math.max(SHEET_SOLAR_ROUGH_MIN_3D, roughness));
  const k = (r + 1) * (r + 1) * 0.125;
  const nv = Math.max(0, NoV);
  const nl = Math.max(0, NoL);
  return (nv / Math.max(nv * (1 - k) + k, 1e-4)) * (nl / Math.max(nl * (1 - k) + k, 1e-4));
}

/** Cook-Torrance sans F (le Fresnel du hit reste à l’appelant). Amount 0 ou clé 0 → 0. */
export function sheetSolarSpec3D(opts: {
  NoH: number;
  NoV: number;
  NoL: number;
  slope: number;
  amount: number;
  keyI: number;
}): number {
  const amt = Number.isFinite(opts.amount) ? Math.min(4, Math.max(0, opts.amount)) : 0;
  const key = Number.isFinite(opts.keyI) ? Math.max(0, opts.keyI) : 0;
  if (amt <= 0 || key <= 0) return 0;
  const r = sheetSolarRoughness3D(opts.slope);
  const NoL = Math.max(0, opts.NoL);
  const NoV = Math.max(0, opts.NoV);
  const D = sheetSolarGgxD3D(opts.NoH, r);
  const G = sheetSolarGgxG3D(NoV, NoL, r);
  const spec = D * G / Math.max(4 * Math.max(NoV, 1e-4) * Math.max(NoL, 1e-4), 1e-4);
  return spec * NoL * amt * key * SHEET_SOLAR_GAIN_3D;
}

/** WGSL aligné sur sheetSolarSpec3D. Noms propres : ne pas ombrer ggxD des meshes. */
export const SHEET_SOLAR_SPEC_WGSL = /* wgsl */`
fn sheetSolarRoughnessFrom(slope : f32) -> f32 {
  let t = clamp(slope, 0.0, 1.0);
  return 0.045 + 0.135 * t;
}
fn sheetSolarGgxD(NoH : f32, r : f32) -> f32 {
  let a2 = r * r;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-8);
}
fn sheetSolarGgxG(NoV : f32, NoL : f32, r : f32) -> f32 {
  let k = (r + 1.0) * (r + 1.0) * 0.125;
  return (NoV / max(NoV * (1.0 - k) + k, 1e-4)) * (NoL / max(NoL * (1.0 - k) + k, 1e-4));
}
fn sheetSolarSpecFrom(n : vec3f, V : vec3f, L : vec3f, slope : f32, amount : f32, keyI : f32) -> vec3f {
  let amt = clamp(amount, 0.0, 4.0);
  let key = max(keyI, 0.0);
  if (amt <= 0.0 || key <= 0.0) { return vec3f(0.0); }
  let r = sheetSolarRoughnessFrom(slope);
  let H = normalize(V + L);
  let NoL = max(dot(n, L), 0.0);
  let NoV = max(dot(n, V), 0.0);
  let NoH = max(dot(n, H), 0.0);
  let spec = sheetSolarGgxD(NoH, r) * sheetSolarGgxG(NoV, NoL, r) / max(4.0 * max(NoV, 1e-4) * max(NoL, 1e-4), 1e-4);
  return spec * NoL * amt * key * 4.5 * vec3f(0.92, 0.97, 1.0);
}
`;
