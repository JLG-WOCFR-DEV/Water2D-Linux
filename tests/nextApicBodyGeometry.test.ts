import { describe, expect, it } from 'vitest';
import { pressureQuadratureReference, remoteGhostSurface, submergedSphereVolume, voxelVolumeCells, voxelVolumeDiagnostic } from '../src/next/liquid/apic/bodyGeometry';
import type { ApicLayout } from '../src/next/liquid/apic/layout';

describe('M1 body geometry diagnostics', () => {
  it('measures an independent planar ghost interface and excludes the body and guard columns', () => {
    const layout: ApicLayout = { dims: [7, 7, 7], dxMetres: 0.1, lo: [1, 1, 1], hi: [6, 6, 6],
      originMetres: [-0.35, -0.1, -0.35], tank: { min: [-0.25, 0, -0.25], max: [0.25, 0.5, 0.25] } };
    const phi = Float32Array.from({ length: 343 }, (_, index) => {
      const x = index % 7, y = Math.floor(index / 7) % 7, z = Math.floor(index / 49);
      const nearBody = Math.hypot((x - 3) * 0.1, (z - 3) * 0.1) <= 0.12;
      const guard = x === 0 || x === 6 || z === 0 || z === 6;
      return y + 0.5 - (nearBody || guard ? 4.7 : 3.1);
    });
    const surface = remoteGhostSurface(phi, layout, 0.04);
    expect(surface.columns).toBe(20);
    expect(surface.meanM).toBeCloseTo(0.21, 7);
    expect(surface.minM).toBeCloseTo(surface.maxM, 10);
    expect(() => remoteGhostSurface(new Float32Array(343).fill(1), layout, 0)).toThrow('No remote');
    expect(() => remoteGhostSurface(new Float32Array(1), layout, 0)).toThrow('does not match');
  });
  it('counts strict cell-centre inclusion, including negative coordinates and integer translations', () => {
    expect(voxelVolumeCells([0.5, 0.5, 0.5], 0.5)).toBe(1);
    expect(voxelVolumeCells([0, 0, 0], 0.5)).toBe(0);
    expect(voxelVolumeCells([0.5, 0.5, 0.5], 1)).toBe(1); // neighbours on the boundary are outside
    for (const row of voxelVolumeDiagnostic()) {
      expect(voxelVolumeCells(row.centerCells.map(c => c - 8) as [number, number, number], row.radiusCells)).toBe(row.voxelVolume);
    }
  });
  it('reports both radii at twelve phases, exposing a greater-than-ten-percent volume error', () => {
    const rows = voxelVolumeDiagnostic();
    expect(rows).toHaveLength(24);
    for (const radius of [1.47, 1.76]) {
      const ratios = rows.filter(row => row.radiusCells === radius).map(row => row.ratio);
      expect(Math.max(...ratios) - Math.min(...ratios)).toBeGreaterThan(0.1);
      expect(Math.max(...ratios.map(ratio => Math.abs(ratio - 1)))).toBeGreaterThan(0.1);
    }
  });
  it('clamps spherical caps at dry/full and gives exact half-volume', () => {
    const r = 0.03, full = 4 / 3 * Math.PI * r ** 3;
    expect(submergedSphereVolume(r, -1)).toBe(0);
    expect(submergedSphereVolume(r, r)).toBeCloseTo(full / 2, 14);
    expect(submergedSphereVolume(r, 2 * r)).toBeCloseTo(full, 14);
    expect(submergedSphereVolume(r, 1)).toBeCloseTo(full, 14);
  });
  it('integrates hydrostatic pressure as minus gravity times immersed volume, without a supplied buoyancy force', () => {
    // Cell units: p(x) = gravity.y * (x.y - surface); k*F + gravity cancels at rho_body*V = rho_water*V_sub.
    const radius = 1.76, gravityY = -9.81;
    for (const fraction of [0.25, 0.5, 0.75, 1]) {
      const depth = 2 * radius * fraction, center = [0, radius - depth, 0] as const;
      const force = pressureQuadratureReference(center, radius, point => Math.max(0, gravityY * point[1]));
      const expected = -gravityY * submergedSphereVolume(radius, depth);
      expect(Math.abs(force[1] / expected - 1)).toBeLessThan(0.001);
      const rhoWater = 998.2, rhoBody = rhoWater * submergedSphereVolume(radius, depth) / submergedSphereVolume(radius, 2 * radius);
      const k = rhoWater / (rhoBody * submergedSphereVolume(radius, 2 * radius));
      expect(Math.abs(k * force[1] + gravityY)).toBeLessThan(0.01);
    }
  });
});
