import { describe, expect, it } from 'vitest';
import { packTransfer3d, type TransferParticle3d } from '../src/next/mpm/transfer3d';
import { params } from '../src/next/params';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const source = freshPreviewGravityScene();
const scene = { ...source, gravityMPerSecond2: [0, 0, 0] as const,
  tank: { ...source.tank, bounds: { min: [0.5, 0.5, 0.5] as const, max: [1.5, 1.5, 1.5] as const } },
  world: { bounds: { min: [0, 0, 0] as const, max: [2.4, 2.4, 2.4] as const },
    boundary: 'closed' as const, tankTopBoundary: 'open' as const, exteriorColliderIds: [] } };
const grid = { nodeDimensions: [25, 25, 25] as const, originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 1000, jBounds: [0.5, 1.5] as const, nodeOccupancyMax: 2,
  massMaxKg: 0.3, restVolumeMaxM3: 0.0003, speedMaxMPerSecond: 3, affineMaxPerSecond: 10 };
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const particle = (positionMetres: readonly [number, number, number]): TransferParticle3d => ({
  positionMetres, velocityMPerSecond: [1, 0, 0], massKg: 0.216, restVolumeM3: 0.000216, J: 1,
  affine: Array(9).fill(0), deformation: identity });
const particles = [particle([1.1, 1.2, 1]), particle([1.8, 1, 1])];

describe('RF-23 bounded 3D particle transfer packet', () => {
  it('packs full 3D APIC/deformation state and the same node slots as radial force', () => {
    const accepted = packTransfer3d(scene, params, grid, 0.005, particles, limits);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.value.slots).toBe(31250);
    expect(accepted.value.particles.length).toBe(72);
    expect(accepted.value.particles[0]).toBeCloseTo(1.1, 6);
    expect(accepted.value.particles[3]).toBe(0);
    expect(accepted.value.particles[8]).toBeCloseTo(0.216, 6);
    expect(accepted.value.particles[11]).toBe(1);
    expect(Array.from(accepted.value.particles.slice(24, 36))).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    const f = new Float32Array(accepted.value.uniform), u = new Uint32Array(accepted.value.uniform);
    expect(Array.from(u.slice(0, 4))).toEqual([25, 25, 25, 2]);
    expect(f[4]).toBeCloseTo(0.1, 7);
    expect(f[5]).toBeCloseTo(0.005, 8);
    expect(f[6]).toBe(1000);
    expect(f[7]).toBe(accepted.value.massScale);
    expect(f[8]).toBe(accepted.value.momentumScale);
    expect(Array.from(u.slice(24, 27))).toEqual([2, 1, 31250]);
    expect(accepted.value.maximumMassQuantizationKg).toBeLessThan(1e-4);
  });
  it('rejects incomplete stencils, invalid deformation, nonfinite data and undersized limits', () => {
    expect(packTransfer3d(scene, params, grid, 0.005, [particle([0.01, 1, 1]), particles[1]], limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005,
      [{ ...particles[0], deformation: [2, 0, 0, 0, 1, 0, 0, 0, 1] }, particles[1]], limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005,
      [{ ...particles[0], velocityMPerSecond: [Infinity, 0, 0] }, particles[1]], limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005, particles,
      { ...limits, massMaxKg: 0.1 }).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005, particles,
      { ...limits, nodeOccupancyMax: 3 }).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005,
      [{ ...particles[0], massKg: 1e-45 }, particles[1]], limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 0.005,
      [{ ...particles[0], restVolumeM3: 1e-50 }, particles[1]], limits).ok).toBe(false);
  });
  it('admits its own f32 mass and volume at the configured limits, but rejects the next f32 mass', () => {
    const exactLimits = { ...limits, massMaxKg: 0.216, restVolumeMaxM3: 0.000216 };
    const roundTrip = { ...particles[0], massKg: Math.fround(0.216),
      restVolumeM3: Math.fround(0.000216) };
    expect(packTransfer3d(scene, params, grid, 0.005,
      [roundTrip, particles[1]], exactLimits).ok).toBe(true);
    const bits = new Uint32Array(new Float32Array([roundTrip.massKg]).buffer);
    const nextMass = new Float32Array(new Uint32Array([bits[0] + 1]).buffer)[0];
    expect(packTransfer3d(scene, params, grid, 0.005,
      [{ ...roundTrip, massKg: nextMass }, particles[1]], exactLimits).ok).toBe(false);
  });
  it('refuses any 2D scene or timestep/world incompatible with the radial-grid pass', () => {
    expect(packTransfer3d({ ...scene, dimension: 2 }, params, grid, 0.005, particles, limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, grid, 1e-50, particles, limits).ok).toBe(false);
    expect(packTransfer3d(scene, params, { ...grid, nodeDimensions: [20, 20, 20] }, 0.005, particles, limits).ok).toBe(false);
  });
});
