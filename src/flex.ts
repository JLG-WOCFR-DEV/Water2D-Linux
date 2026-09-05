/**
 * Contacts unifiés Macklin 2014 (Flex) : Coulomb sur la composante
 * tangentielle (2D et 3D). En 3D le nuage 12 pts / corps pose le mesh CSG.
 */

export const FLEX_MU = 0.42;

export function dampTangential(
  vrel: readonly [number, number, number],
  n: readonly [number, number, number],
  mu: number
): [number, number, number] {
  const nx = n[0], ny = n[1], nz = n[2];
  const vn = vrel[0] * nx + vrel[1] * ny + vrel[2] * nz;
  const s = Math.max(0, 1 - Math.min(1, Math.max(0, mu)));
  return [
    nx * vn + (vrel[0] - nx * vn) * s,
    ny * vn + (vrel[1] - ny * vn) * s,
    nz * vn + (vrel[2] - nz * vn) * s
  ];
}

export function sphereInertia(radius: number): number {
  const r = Math.max(radius, 8);
  return 0.4 * r * r * r * r;
}

/** Sépare deux disques 2D (pénétration + rebond 0,52 + Coulomb). */
export function resolveDisks2(
  ax: number, ay: number, avx: number, avy: number, ar: number,
  bx: number, by: number, bvx: number, bvy: number, br: number,
  mu = FLEX_MU
): { ax: number; ay: number; avx: number; avy: number; bx: number; by: number; bvx: number; bvy: number } {
  const dx = bx - ax, dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const minD = Math.max(ar, 1) + Math.max(br, 1) + 2;
  if (!(dist < minD && dist > 1e-3)) {
    return { ax, ay, avx, avy, bx, by, bvx, bvy };
  }
  const nx = dx / dist, ny = dy / dist;
  const pen = minD - dist;
  const x0 = ax - nx * pen * 0.5, y0 = ay - ny * pen * 0.5;
  const x1 = bx + nx * pen * 0.5, y1 = by + ny * pen * 0.5;
  let vx0 = avx, vy0 = avy, vx1 = bvx, vy1 = bvy;
  const vn = (vx1 - vx0) * nx + (vy1 - vy0) * ny;
  if (vn < 0) {
    const j = vn * 0.52;
    vx0 += nx * j; vy0 += ny * j;
    vx1 -= nx * j; vy1 -= ny * j;
  }
  const vtx = (vx1 - vx0) - nx * ((vx1 - vx0) * nx + (vy1 - vy0) * ny);
  const vty = (vy1 - vy0) - ny * ((vx1 - vx0) * nx + (vy1 - vy0) * ny);
  const k = Math.min(1, Math.max(0, mu)) * 0.35;
  return {
    ax: x0, ay: y0, avx: vx0 + vtx * k, avy: vy0 + vty * k,
    bx: x1, by: y1, bvx: vx1 - vtx * k, bvy: vy1 - vty * k
  };
}
