import { describe, expect, it } from 'vitest';
import { plageShoreline } from '../src/next/dev/plageMetrics';
import { apicLayout, DEFAULT_TIER, type ApicLayout } from '../src/next/liquid/apic/layout';
import { plageScene, PLAGE_PROFILE } from '../src/next/content/scenes/plageScene';

function layout(): ApicLayout {
  const result = apicLayout(plageScene, DEFAULT_TIER);
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}
function field(grid: ApicLayout, value: (x: number, y: number, z: number) => number) {
  const [nx, ny, nz] = grid.dims,
    phi = new Float32Array(nx * ny * nz),
    dx = grid.dxMetres;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        phi[x + nx * (y + ny * z)] =
          value(
            grid.originMetres[0] + (x + 0.5) * dx,
            grid.originMetres[1] + (y + 0.5) * dx,
            grid.originMetres[2] + (z + 0.5) * dx,
          ) / dx;
      }
  return phi;
}
describe('P18 connected shoreline measurement', () => {
  it('recovers a plane surface analytically, including the declared probe bias and a known rise', () => {
    const grid = layout(),
      { slope, depthMetres: depth } = PLAGE_PROFILE;
    const measure = (height: number) =>
      plageShoreline(
        field(grid, (_x, y) => y - height),
        grid,
      );
    const rest = measure(depth),
      risen = measure(depth + 0.025);
    expect(rest.bounded).toBe(false);
    expect(risen.bounded).toBe(false);
    expect(rest.y).toBeCloseTo(depth - (0.25 * grid.dxMetres) / Math.sqrt(1 + slope * slope), 7);
    expect(risen.y - rest.y).toBeCloseTo(0.025, 7);
  });
  it('keeps the connected front when an isolated droplet is farther up the beach', () => {
    const grid = layout(),
      plane = field(grid, (_x, y) => y - 0.08);
    const withDroplet = field(grid, (x, y, z) =>
      Math.min(y - 0.08, Math.hypot(x - 1.43, y - 0.145, z) - 0.02),
    );
    expect(plageShoreline(withDroplet, grid).y).toBe(plageShoreline(plane, grid).y);
  });
  it('marks fully wet or fully dry search windows as unbounded instead of claiming a runup', () => {
    const grid = layout();
    expect(
      plageShoreline(
        field(grid, () => -1),
        grid,
      ).bounded,
    ).toBe(true);
    expect(
      plageShoreline(
        field(grid, () => 1),
        grid,
      ).bounded,
    ).toBe(true);
  });
});
