import type { ApicLayout } from '../liquid/apic/layout';

/** Upper aqueous/oil crossing at mass fraction 1/2 in every occupied column, then median of those heights.
 * Report coverage: a dispersed phase without a coherent crossing must not silently pass an interface criterion.
 */
export function medianOilInterface(
  fractions: Float32Array,
  densityViscosityMass: Float32Array,
  layout: Pick<ApicLayout, 'dims' | 'originMetres' | 'dxMetres'>,
) {
  const [nx, ny, nz] = layout.dims,
    heights = [];
  let columns = 0;
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      let occupied = false,
        height: number | undefined;
      for (let y = 0; y < ny; y++) {
        const i = (z * ny + y) * nx + x,
          j = i + nx;
        occupied ||= densityViscosityMass[i * 4 + 2] > 0;
        if (y + 1 >= ny) continue;
        const low = fractions[i * 4],
          high = fractions[j * 4];
        if (
          densityViscosityMass[i * 4 + 2] > 0 &&
          densityViscosityMass[j * 4 + 2] > 0 &&
          low < 0.5 &&
          high >= 0.5
        ) {
          height = layout.originMetres[1] + (y + 0.5 + (0.5 - low) / (high - low)) * layout.dxMetres;
        }
      }
      if (occupied) columns++;
      if (height !== undefined) heights.push(height);
    }
  heights.sort((a, b) => a - b);
  return {
    medianM: heights.length
      ? (heights[Math.floor((heights.length - 1) / 2)] + heights[Math.floor(heights.length / 2)]) / 2
      : undefined,
    coverage: heights.length / Math.max(1, columns),
    columns,
    crossings: heights.length,
  };
}
