import type { Vec3 } from '../contracts/common';
import type { BodyState } from '../liquid/apic/ApicSim3d';
import { toCells, type ApicLayout } from '../liquid/apic/layout';

/** Trilinear cell-centred phi, used only by the CPU diagnostic (never the simulation). */
export function samplePhi(phi: Float32Array, layout: ApicLayout, position: Vec3): number {
  const q = toCells(layout, position).map((c) => c - 0.5),
    base = q.map(Math.floor),
    f = q.map((c, a) => c - base[a]);
  const [nx, ny, nz] = layout.dims;
  let sum = 0;
  for (let z = 0; z <= 1; z++)
    for (let y = 0; y <= 1; y++)
      for (let x = 0; x <= 1; x++) {
        const c = [base[0] + x, base[1] + y, base[2] + z];
        if (c[0] < 0 || c[0] >= nx || c[1] < 0 || c[1] >= ny || c[2] < 0 || c[2] >= nz) return Infinity;
        sum +=
          phi[c[0] + nx * (c[1] + ny * c[2])] *
          (x ? f[0] : 1 - f[0]) *
          (y ? f[1] : 1 - f[1]) *
          (z ? f[2] : 1 - f[2]);
      }
  return sum;
}

/** Equal-solid-angle rays: outermost liquid→air phi zero, excluding the ball's local cavity/wake. */
export function planetSurface(
  phi: Float32Array,
  layout: ApicLayout,
  center: Vec3,
  bodies: readonly BodyState[],
) {
  const radii: number[] = [],
    dx = layout.dxMetres,
    rays = 512;
  for (let i = 0; i < rays; i++) {
    const y = 1 - (2 * (i + 0.5)) / rays,
      h = Math.sqrt(1 - y * y),
      angle = i * 2.399963229728653;
    const direction = [h * Math.cos(angle), y, h * Math.sin(angle)];
    const point = (r: number) => center.map((v, a) => v + direction[a] * r) as unknown as Vec3;
    const end = Math.min(
      ...direction.map((v, a) =>
        v === 0 ? Infinity : (layout.tank[v > 0 ? 'max' : 'min'][a] - center[a]) / v,
      ),
    );
    let previous = samplePhi(phi, layout, center),
      crossing: number | null = null;
    for (let r = dx / 4; r <= end - dx / 2; r += dx / 4) {
      const value = samplePhi(phi, layout, point(r));
      if (previous <= 0 && value > 0) crossing = r - dx / 4 + ((dx / 4) * -previous) / (value - previous);
      previous = value;
    }
    if (crossing === null) continue;
    const p = point(crossing);
    if (bodies.some((b) => Math.hypot(...p.map((v, a) => v - b.centerMetres[a])) < b.radiusMetres + 2 * dx))
      continue;
    radii.push(crossing);
  }
  const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
  return {
    meanRadiusM: mean,
    radiusStdDevM: Math.sqrt(radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / radii.length),
    minRadiusM: Math.min(...radii),
    maxRadiusM: Math.max(...radii),
    sampledRays: radii.length,
    totalRays: rays,
  };
}

/** Grid estimate (one-cell linear Heaviside); independent of direction, includes the body's cavity. */
export function phiVolume(phi: Float32Array, layout: ApicLayout): number {
  const [nx, ny] = layout.dims;
  let volumeCells = 0;
  for (let i = 0; i < phi.length; i++) {
    const c = [(i % nx) + 0.5, (Math.floor(i / nx) % ny) + 0.5, Math.floor(i / (nx * ny)) + 0.5];
    if (c.some((v, a) => v < layout.lo[a] || v > layout.hi[a])) continue;
    volumeCells += Math.min(1, Math.max(0, 0.5 - phi[i]));
  }
  return volumeCells * layout.dxMetres ** 3;
}

/** Analytic intersection of two spheres: radial immersion of the ball in the measured water sphere. */
export function immersedPlanetBallFraction(
  waterRadius: number,
  ballRadius: number,
  distance: number,
): number {
  if (distance >= waterRadius + ballRadius) return 0;
  if (distance <= Math.abs(waterRadius - ballRadius))
    return waterRadius >= ballRadius ? 1 : (waterRadius / ballRadius) ** 3;
  const intersection =
    (Math.PI *
      (waterRadius + ballRadius - distance) ** 2 *
      (distance ** 2 + 2 * distance * (waterRadius + ballRadius) - 3 * (waterRadius - ballRadius) ** 2)) /
    (12 * distance);
  return intersection / ((4 / 3) * Math.PI * ballRadius ** 3);
}
