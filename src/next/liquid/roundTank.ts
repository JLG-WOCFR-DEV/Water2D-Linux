import type { Vec3 } from '../contracts/common';
import type { SceneDoc4 } from '../scene-v2/types';

/** K4: the vessel's clear base, in wall thicknesses, unless the scene gives its foot. */
const VESSEL_BASE_WALLS = 2.5;
/** From the inside's floor down to the table (03-geometry baseThickness). */
export const footMetres = ({ tank, world }: Pick<SceneDoc4, 'tank' | 'world'>): number =>
  world.tankShape === 'cylinder'
    ? (world.footMetres ?? VESSEL_BASE_WALLS * tank.wallThicknessMetres)
    : tank.wallThicknessMetres;
/**
 * K5: the held gestures were set by eye in the resting tank, 18 cm of water in 60 cm. In the vessel, a spout as wide and
 * as strong threw two thirds of the water over the rim in a second and a half. Half the vessel's radius at most, and 0.7
 * of the speed: the spout rises half as high, as a tank half as deep has it (Froude).
 */
export const VESSEL_GESTURE = { radiusShare: 0.5, strength: 0.7 } as const;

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
