/** The tap slides on the +Z coping; its spout always points into the tank. */
export const TAP_MODEL_SCALE = 400;
export const TAP_OUTLET_LOCAL = [0.21, 0.2091, 0] as const;
export function tapAnchorOnRim(
  min: ArrayLike<number>,
  max: ArrayLike<number>,
  fraction: number,
): [number, number, number] {
  const x = Number.isFinite(fraction) ? Math.max(0.08, Math.min(0.92, fraction)) : 0.3;
  const rimY = max[1] + (7 * (max[1] - min[1])) / 300;
  const rimZ = max[2] + (8 * (max[2] - min[2])) / 440;
  return [
    min[0] + (max[0] - min[0]) * x,
    rimY + 24 + TAP_OUTLET_LOCAL[1] * TAP_MODEL_SCALE,
    rimZ + 38 - TAP_OUTLET_LOCAL[0] * TAP_MODEL_SCALE,
  ];
}
export function tapModelOrigin(anchor: ArrayLike<number>): number[] {
  return [
    anchor[0],
    anchor[1] - 24 - TAP_OUTLET_LOCAL[1] * TAP_MODEL_SCALE,
    anchor[2] - 38 + TAP_OUTLET_LOCAL[0] * TAP_MODEL_SCALE,
  ];
}
