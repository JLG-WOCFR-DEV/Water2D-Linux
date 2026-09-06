/** Coverage of an interface crossing between two pixel samples. A depth
 * discontinuity can cross zero without either endpoint being close to zero. */
export function waterContactCrossing(gap: number, neighborGap: number): number {
  if (!Number.isFinite(gap) || !Number.isFinite(neighborGap) || gap * neighborGap > 0) return 0;
  const fraction = Math.abs(gap) / Math.max(Math.abs(gap) + Math.abs(neighborGap), 1e-5);
  return 1 - fraction * fraction * (3 - 2 * fraction);
}

/** Inner/outer widths in pixels so luminance 0.18 covers the 1.5 px R4a tube. */
export const BODY_CONTACT_ISO_INNER = 1.35;
export const BODY_CONTACT_ISO_OUTER = 1.5;
export const BODY_CONTACT_LUMINANCE = 0.18;

export function bodyContactIso(distance: number, derivativeWidth: number): number {
  if (!Number.isFinite(distance) || !Number.isFinite(derivativeWidth)) return 0;
  const px = Math.max(derivativeWidth, 1e-5);
  const lo = BODY_CONTACT_ISO_INNER * px, hi = BODY_CONTACT_ISO_OUTER * px;
  const ad = Math.abs(distance);
  if (ad <= lo) return 1;
  if (ad >= hi) return 0;
  const t = (ad - lo) / (hi - lo);
  return 1 - t * t * (3 - 2 * t);
}

export const WATER_CONTACT_WGSL = /* wgsl */`
fn waterContactCrossing(gap: f32, neighborGap: f32) -> f32 {
  if (gap * neighborGap > 0.0) { return 0.0; }
  let fraction = abs(gap) / max(abs(gap) + abs(neighborGap), 1e-5);
  return 1.0 - smoothstep(0.0, 1.0, fraction);
}
fn bodyContactIso(distance: f32) -> f32 {
  let px = max(fwidth(distance), 1e-5);
  return 1.0 - smoothstep(1.35 * px, 1.5 * px, abs(distance));
}
/** Iso 1,5 px natif : fwidth d’un maillage nappe 256² suit la maille, pas le pixel. */
fn bodyContactIsoPx(distance: f32, pixelWorld: f32) -> f32 {
  let px = max(pixelWorld, 1e-5);
  return 1.0 - smoothstep(1.35 * px, 1.5 * px, abs(distance));
}
`;
