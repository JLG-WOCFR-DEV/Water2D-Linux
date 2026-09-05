/** Coverage of an interface crossing between two pixel samples. A depth
 * discontinuity can cross zero without either endpoint being close to zero. */
export function waterContactCrossing(gap: number, neighborGap: number): number {
  if (!Number.isFinite(gap) || !Number.isFinite(neighborGap) || gap * neighborGap > 0) return 0;
  const fraction = Math.abs(gap) / Math.max(Math.abs(gap) + Math.abs(neighborGap), 1e-5);
  return 1 - fraction * fraction * (3 - 2 * fraction);
}

export const WATER_CONTACT_WGSL = /* wgsl */`
fn waterContactCrossing(gap: f32, neighborGap: f32) -> f32 {
  if (gap * neighborGap > 0.0) { return 0.0; }
  let fraction = abs(gap) / max(abs(gap) + abs(neighborGap), 1e-5);
  return 1.0 - smoothstep(0.0, 1.0, fraction);
}
`;
