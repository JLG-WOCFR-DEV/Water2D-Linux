import type { Aabb, Vec3 } from '../../contracts/common';
import type { ObjectiveReading, ObjectiveSpec } from './model';

/** APIC uses equal-volume samples: m/rho = dx³/8, including oil, honey and salt water.
 * Reduce integer populations (capacity < 2^32), never rounded litres or float sums.
 * Height is the highest live particle centre + a quarter cell (2×2×2 seeding).
 * This is an instantaneous +Y envelope, including droplets, not a temporal peak or a phi surface.
 */
export const OBJECTIVE_GROUP_SIZE = 256;
export const inObjectiveBounds = (p: Vec3, box: Aabb) =>
  p.every((v, a) => v >= box.min[a] && v <= box.max[a]);
export function objectiveReading(
  objective: ObjectiveSpec,
  count: number,
  height: number,
  dx: number,
  clock: { tick: number; simSeconds: number },
): ObjectiveReading {
  if (objective.kind === 'body-in-region')
    return { ...clock, kind: objective.kind, unit: 'boolean', value: count ? 1 : 0 };
  if (objective.kind === 'max-height')
    return {
      ...clock,
      kind: objective.kind,
      unit: 'metres',
      value: count ? Math.min(objective.parameters.regionMetres.max[1], height + dx / 4) : null,
    };
  return { ...clock, kind: objective.kind, unit: 'litres', value: count * ((dx ** 3 / 8) * 1000) };
}

/** Independent CPU oracle for GPU qualification and synthetic data tests; never a runtime fallback.
 * Canonical snapshot records are 80 bytes; code 0 and pos.w < 0 are inactive/reservoir slots.
 */
export function measureObjectiveParticles(
  objective: ObjectiveSpec,
  data: Float32Array,
  codes: Uint32Array,
  origin: Vec3,
  dx: number,
  overflow: Uint32Array,
  useOverflow: boolean,
  bodies: readonly { id: string; positionMetres: Vec3 }[],
  clock: { tick: number; simSeconds: number },
): ObjectiveReading {
  if (objective.kind === 'body-in-region') {
    const body = bodies.find((b) => b.id === objective.parameters.bodyId);
    return objectiveReading(
      objective,
      body && inObjectiveBounds(body.positionMetres, objective.parameters.regionMetres) ? 1 : 0,
      0,
      dx,
      clock,
    );
  }
  const p = objective.parameters,
    box = 'tankBoundsMetres' in p ? p.tankBoundsMetres : p.regionMetres;
  const ids = ['eau', 'eau-salee', 'miel', 'huile-tournesol'];
  const filter = p.materialId === null ? 0 : ids.indexOf(p.materialId) + 1;
  let count = 0,
    height = -Infinity;
  for (let i = 0; i < data.length / 20; i++) {
    if (!codes[i] || data[i * 20 + 3] < 0 || (filter && codes[i] !== filter)) continue;
    const point = [0, 1, 2].map((a) => origin[a] + data[i * 20 + a] * dx) as unknown as Vec3;
    const inside = inObjectiveBounds(point, box);
    if (objective.kind === 'max-spill' ? !inside : inside) {
      count++;
      height = Math.max(height, point[1]);
    }
  }
  if (objective.kind === 'max-spill' && useOverflow)
    count += overflow.subarray(0, 4).reduce((sum, n, i) => sum + (!filter || filter === i + 1 ? n : 0), 0);
  return objectiveReading(objective, count, height, dx, clock);
}
