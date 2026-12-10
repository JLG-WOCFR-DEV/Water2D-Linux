import type { Aabb, Vec3 } from '../contracts/common';

/** Lot 2: where a new probe goes: the middle of the tank, a quarter of its height above the floor. */
export function probeStart(tank: Aabb): Vec3 {
  return [
    (tank.min[0] + tank.max[0]) / 2,
    tank.min[1] + 0.25 * (tank.max[1] - tank.min[1]),
    (tank.min[2] + tank.max[2]) / 2,
  ];
}
/** Kept one centimetre inside the walls, so that it always reads a solver cell of the tank. */
export function clampProbe(point: Vec3, tank: Aabb): Vec3 {
  return point.map((v, a) =>
    Math.min(tank.max[a] - 0.01, Math.max(tank.min[a] + 0.01, v)),
  ) as unknown as Vec3;
}
