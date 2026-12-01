import type { ApicLayout } from '../liquid/apic/layout';
import { MATTER_LANES } from '../liquid/apic/matter';

export function matterTotals(particles: ArrayBuffer) {
  const data = new Float32Array(particles),
    totals = [0, 0, 0, 0];
  let minimum = Infinity,
    maximum = -Infinity,
    nonFinite = 0;
  for (let p = 0; p < data.length; p += 20)
    for (let a = 0; a < 4; a++) {
      const c = data[p + MATTER_LANES[a]];
      if (!Number.isFinite(c)) nonFinite++;
      totals[a] += c;
      minimum = Math.min(minimum, c);
      maximum = Math.max(maximum, c);
    }
  return { totals, minimum, maximum, nonFinite };
}

/** All thresholds in cells, fixed before the experiment: salt >= 0.25, two-cell vertical support. */
export function rayleighMetrics(
  concentrations: Float32Array,
  mass: Float32Array,
  layout: ApicLayout,
  interfaceMetres: number,
  stable: boolean,
) {
  const [nx, ny, nz] = layout.dims,
    dx = layout.dxMetres,
    origin = layout.originMetres;
  const idx = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const salt = (x: number, y: number, z: number) => concentrations[idx(x, y, z) * 4 + 3];
  // Include every tank column, including partially filled wall cells: the stable-interface criterion is global.
  const interior = (x: number, z: number) =>
    x + 1 > layout.lo[0] && x < layout.hi[0] && z + 1 > layout.lo[2] && z < layout.hi[2];
  const interfaces: number[] = [],
    slices: { heightMetres: number; columns: number; occupied: number }[] = [];
  let frontMetres = Infinity;
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      if (!interior(x, z)) continue;
      for (let y = 1; y + 1 < ny; y++) {
        const h = origin[1] + (y + 0.5) * dx;
        if (!mass[idx(x, y, z)]) continue;
        if (salt(x, y, z) >= 0.25) frontMetres = Math.min(frontMetres, h);
        const lo = salt(x, y, z),
          hi = salt(x, y + 1, z);
        if (mass[idx(x, y + 1, z)] && (stable ? lo >= 0.5 && hi < 0.5 : lo < 0.5 && hi >= 0.5)) {
          interfaces.push(h + (dx * (0.5 - lo)) / (hi - lo));
        }
      }
    }
  // Connected components in horizontal slices: each marked column has at least two vertical cells of salt.
  // Exclude single-cell speckles; report every slice, rather than choosing one favourable height after a run.
  for (let y = 1; y + 1 < ny; y++) {
    const h = origin[1] + (y + 0.5) * dx;
    if (h < layout.tank.min[1] + dx || h > interfaceMetres - 2 * dx) continue;
    const mask = new Uint8Array(nx * nz);
    for (let z = 0; z < nz; z++)
      for (let x = 0; x < nx; x++)
        if (
          interior(x, z) &&
          salt(x, y, z) >= 0.25 &&
          (salt(x, y + 1, z) >= 0.25 || salt(x, y - 1, z) >= 0.25)
        )
          mask[z * nx + x] = 1;
    const occupied = mask.reduce((sum, v) => sum + v, 0);
    let columns = 0;
    for (let i = 0; i < mask.length; i++)
      if (mask[i]) {
        const stack = [i];
        mask[i] = 0;
        let area = 0;
        while (stack.length) {
          const n = stack.pop()!;
          area++;
          for (const j of [
            n - nx,
            n + nx,
            ...(n % nx > 0 ? [n - 1] : []),
            ...((n % nx) + 1 < nx ? [n + 1] : []),
          ]) {
            if (j >= 0 && j < mask.length && mask[j]) {
              mask[j] = 0;
              stack.push(j);
            }
          }
        }
        if (area >= 2) columns++;
      }
    slices.push({ heightMetres: h, columns, occupied });
  }
  return {
    frontMetres: Number.isFinite(frontMetres) ? frontMetres : null,
    interfaceMeanMetres: interfaces.length ? interfaces.reduce((s, h) => s + h, 0) / interfaces.length : null,
    interfaceMinMetres: interfaces.length ? Math.min(...interfaces) : null,
    interfaceMaxMetres: interfaces.length ? Math.max(...interfaces) : null,
    interfaceMaxErrorCells: interfaces.length
      ? Math.max(...interfaces.map((h) => Math.abs(h - interfaceMetres) / dx))
      : null,
    fingers: Math.max(0, ...slices.map((s) => s.columns)),
    slices,
  };
}
