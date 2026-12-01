import { expect, it } from 'vitest';
import { rayleighMetrics } from '../src/next/dev/matterMetrics';
import type { ApicLayout } from '../src/next/liquid/apic/layout';

const layout: ApicLayout = {
  dims: [16, 24, 16],
  dxMetres: 0.01,
  originMetres: [0, 0, 0],
  lo: [1, 1, 1],
  hi: [15, 23, 15],
  tank: { min: [0.01, 0.01, 0.01], max: [0.15, 0.23, 0.15] },
};
const cell = (x: number, y: number, z: number) => (z * 24 + y) * 16 + x;
it('counts three known disconnected descending columns, with two-cell support, on an analytic grid', () => {
  const grid = new Float32Array(16 * 24 * 16 * 4),
    mass = new Float32Array(16 * 24 * 16).fill(1);
  for (const [x, z] of [
    [3, 3],
    [8, 3],
    [3, 9],
  ])
    for (let y = 4; y < 12; y++) for (let a = 0; a < 2; a++) grid[cell(x + a, y, z) * 4 + 3] = 1;
  const result = rayleighMetrics(grid, mass, layout, 0.12, false);
  expect(result.fingers).toBe(3);
  expect(result.frontMetres).toBeCloseTo(0.045, 14);
  expect(result.slices.filter((s) => s.occupied).every((s) => s.columns === 3)).toBe(true);
});
it('locates the half-concentration interface of a flat stable layer independently of the finger counter', () => {
  const grid = new Float32Array(16 * 24 * 16 * 4),
    mass = new Float32Array(16 * 24 * 16).fill(1);
  for (let z = 0; z < 16; z++)
    for (let x = 0; x < 16; x++) for (let y = 0; y < 5; y++) grid[cell(x, y, z) * 4 + 3] = 1;
  const result = rayleighMetrics(grid, mass, layout, 0.05, true);
  expect(result.interfaceMeanMetres).toBeCloseTo(0.05, 14);
  expect(result.interfaceMaxErrorCells).toBeLessThan(1e-12);
});
