import type { Vec3 } from '../contracts/common';
import type { GravityField, SceneDoc4 } from './types';

/**
 * CPU semantic reference for validated SceneDoc4, not a backend force application.
 * a = sign * A * min(r/softening, 1) * (1-r/range)^2 * radial unit vector.
 * Force is m*a; work/impulse belong to prescribed external contributions.
 */
export function referenceGravityFieldAcceleration(
  field: GravityField,
  scene: SceneDoc4,
  positionMetres: Vec3,
  target: 'fluid' | 'body',
): Vec3 {
  if (!positionMetres.every(Number.isFinite) || (scene.dimension === 2 && positionMetres[2] !== 0))
    throw new Error('Expected finite position in scene dimension');
  const within = (bounds: SceneDoc4['world']['bounds']) =>
    positionMetres.every((component, axis) => component >= bounds.min[axis] && component <= bounds.max[axis]);
  if (
    !field.enabled ||
    !(target === 'fluid' ? field.affectFluid : field.affectBodies) ||
    !within(scene.world.bounds) ||
    (!field.affectOutsideTank && !within(scene.tank.bounds))
  )
    return [0, 0, 0];
  const delta = field.centerMetres.map((component, axis) => positionMetres[axis] - component);
  const radius = Math.hypot(...delta);
  if (radius === 0 || radius >= field.rangeMetres) return [0, 0, 0];
  const sign = field.kind === 'attractor' ? -1 : 1;
  const boundaryDistances = positionMetres
    .slice(0, scene.dimension)
    .flatMap((component, axis) => [
      component - scene.tank.bounds.min[axis],
      scene.tank.bounds.max[axis] - component,
    ]);
  const tankFade = field.affectOutsideTank
    ? 1
    : Math.min(1, Math.max(0, Math.min(...boundaryDistances)) / field.softeningMetres);
  if (tankFade === 0) return [0, 0, 0];
  // Divide by softening directly near zero to avoid reciprocal-radius overflow.
  const factor =
    (sign * field.maxAccelerationMPerSecond2 * tankFade * (1 - radius / field.rangeMetres) ** 2) /
    Math.max(radius, field.softeningMetres);
  return delta.map((component) => component * factor) as unknown as Vec3;
}
