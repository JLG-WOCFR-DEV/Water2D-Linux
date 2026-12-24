import type { Vec3 } from '../contracts/common';

/** K4: a point brought back inside the upright cylinder inscribed in the tank bounds, `margin` metres from its glass. */
export function intoRoundTank(
  point: Vec3,
  bounds: { readonly min: Vec3; readonly max: Vec3 },
  margin = 0,
): Vec3 {
  const x = (bounds.min[0] + bounds.max[0]) / 2,
    z = (bounds.min[2] + bounds.max[2]) / 2,
    limit = Math.max(0, (bounds.max[0] - bounds.min[0]) / 2 - margin),
    distance = Math.hypot(point[0] - x, point[2] - z);
  if (distance <= limit) return point;
  const share = limit / distance;
  return [x + (point[0] - x) * share, point[1], z + (point[2] - z) * share];
}
