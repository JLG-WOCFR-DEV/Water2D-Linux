/** Brackbill, Kothe & Zemach, A continuum method for modeling surface tension, Elsevier/JCP, 1992,
 * https://doi.org/10.1016/0021-9991(92)90240-Y (consulted 2026-10-19).
 * SI units: at dx=0.0174 m this bound is ~0.107 s, not milliseconds.
 */
export function capillaryTimeStep(rho: number, dx: number, sigma: number): number {
  return sigma > 0 ? Math.sqrt((rho * dx ** 3) / (2 * Math.PI * sigma)) : Infinity;
}
export function capillarySubsteps(rho: number, dx: number, sigma: number, quantum = 1 / 120): number {
  return Math.max(2, Math.ceil(quantum / (0.5 * capillaryTimeStep(rho, dx, sigma))));
}
/** Same centred div(normalised centred grad(phi)) stencil as surfaceTension.wgsl; analytic CPU oracle. */
export function levelSetCurvature(
  phi: (x: number, y: number, z: number) => number,
  p: readonly number[],
  dx: number,
): number {
  const normal = (q: readonly number[]) => {
    const g = [0, 1, 2].map((a) => {
      const lo = [...q],
        hi = [...q];
      lo[a] -= dx;
      hi[a] += dx;
      return (phi(hi[0], hi[1], hi[2]) - phi(lo[0], lo[1], lo[2])) / (2 * dx);
    });
    const length = Math.max(1e-10, Math.hypot(...g));
    return g.map((v) => v / length);
  };
  return [0, 1, 2].reduce((sum, a) => {
    const lo = [...p],
      hi = [...p];
    lo[a] -= dx;
    hi[a] += dx;
    return sum + (normal(hi)[a] - normal(lo)[a]) / (2 * dx);
  }, 0);
}
