import type { Aabb, Vec3 } from '../contracts/common';

const WALL_MARGIN_METRES = 0.01;

function intersectAabb(a: Aabb, b: Aabb): Aabb | null {
  const min = [0, 1, 2].map((i) => Math.max(a.min[i], b.min[i])) as unknown as Vec3;
  const max = [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i])) as unknown as Vec3;
  return min.every((v, i) => v < max[i]) ? { min, max } : null;
}

function aabbVolume(box: Aabb): number {
  return (box.max[0] - box.min[0]) * (box.max[1] - box.min[1]) * (box.max[2] - box.min[2]);
}

/**
 * Lot 2: where a new probe goes — inside the largest initial fluid region (horizontal centre, 45 % of its depth) when
 * provided, so partitioned scenes (Vases communicants, Jets de Torricelli) start in the water rather than in a wall or
 * empty basin. Falls back to the tank centre, a quarter of its height above the floor.
 */
export function probeStart(tank: Aabb, fluidRegions?: readonly { readonly bounds: Aabb }[]): Vec3 {
  let best: Aabb | null = null;
  let bestVolume = 0;
  for (const region of fluidRegions ?? []) {
    const clipped = intersectAabb(region.bounds, tank);
    if (!clipped) continue;
    const volume = aabbVolume(clipped);
    if (volume > bestVolume) {
      best = clipped;
      bestVolume = volume;
    }
  }
  if (best) {
    const candidate: Vec3 = [
      (best.min[0] + best.max[0]) / 2,
      best.min[1] + 0.45 * (best.max[1] - best.min[1]),
      (best.min[2] + best.max[2]) / 2,
    ];
    return clampProbe(candidate, tank);
  }
  return clampProbe(
    [
      (tank.min[0] + tank.max[0]) / 2,
      tank.min[1] + 0.25 * (tank.max[1] - tank.min[1]),
      (tank.min[2] + tank.max[2]) / 2,
    ],
    tank,
  );
}

/** Kept one centimetre inside the walls, so that it always reads a solver cell of the tank. */
export function clampProbe(point: Vec3, tank: Aabb): Vec3 {
  return point.map((v, a) => {
    const lo = tank.min[a] + WALL_MARGIN_METRES;
    const hi = tank.max[a] - WALL_MARGIN_METRES;
    return lo >= hi ? (tank.min[a] + tank.max[a]) / 2 : Math.min(hi, Math.max(lo, v));
  }) as unknown as Vec3;
}
