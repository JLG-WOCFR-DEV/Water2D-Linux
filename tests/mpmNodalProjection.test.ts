import { describe, expect, it } from 'vitest';
import { MpmReference, type MpmReferenceConfig } from './oracles/mpmReference';
import { particleAreaProxy2d } from './oracles/particleAreaProxy2d';

const lattice = (spacing: number, J = 1) => Array.from({ length: 49 }, (_, index) => ({
  position: [1.2 + (index % 7 - 3) * spacing,
    1.2 + (Math.floor(index / 7) - 3) * 0.1],
  velocity: [0, 0], mass: 0.01, restVolume: 0.01, J,
}));
const config: MpmReferenceConfig = {
  dimension: 2, cells: [30, 30], origin: [0, 0], dx: 0.1,
  gravity: [0, 0], bulkModulus: 0, jBounds: [0.5, 1.5],
  nodalProjection: { relaxationFraction: 0.1,
    compressionThreshold: 0.03, fluidCellThreshold: 0.45 },
};

describe('RF-21 nodal pressure bridge to f64 MLS-MPM', () => {
  it('keeps the regular lattice stationary without creating pressure', () => {
    const solver = new MpmReference(config, lattice(0.1));
    const audit = solver.step(0.001);
    expect(audit.nodalProjection?.compressedCells).toBe(0);
    expect(audit.nodalProjection?.relativeResidual).toBe(0);
    expect(solver.snapshot().particles.every(particle => particle.J === 1)).toBe(true);
  });

  it('moves a compressed patch apart with zero net pressure impulse', () => {
    const solver = new MpmReference(config, lattice(0.085));
    const baseline = new MpmReference({ ...config, nodalProjection: undefined }, lattice(0.085));
    const before = solver.densityRatios()[24];
    const audit = solver.step(0.001);
    baseline.step(0.001);
    expect(audit.nodalProjection?.compressedCells).toBeGreaterThan(0);
    expect(audit.nodalProjection?.maxDivergenceError).toBeLessThan(1e-7);
    expect(audit.nodalProjection?.cellMass).toBeCloseTo(audit.nodalProjection?.particleMass ?? 0, 12);
    expect(audit.nodalProjection?.excludedCellMass).toBeGreaterThan(0);
    expect(audit.nodalProjection?.momentumImpulse[0]).toBeCloseTo(0, 10);
    expect(audit.nodalProjection?.momentumImpulse[1]).toBeCloseTo(0, 10);
    expect(solver.densityRatios()[24]).toBeLessThan(before);
    expect(solver.densityRatios()[24]).toBeLessThan(baseline.densityRatios()[24]);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 10);
  });

  it('keeps 1000 compressed-patch steps bounded and bitwise repeatable', () => {
    const run = () => {
      const solver = new MpmReference(config, lattice(0.085));
      const initialArea = particleAreaProxy2d(solver.snapshot().particles, 0.005).area;
      let maximumResidual = 0, maximumDivergenceError = 0;
      let firstProjectionGain = 0;
      for (let step = 0; step < 1000; step++) {
        const audit = solver.step(0.001);
        maximumResidual = Math.max(maximumResidual, ...audit.momentumResidual.map(Math.abs));
        maximumDivergenceError = Math.max(maximumDivergenceError,
          audit.nodalProjection?.maxDivergenceError ?? 0);
        if (step === 0) firstProjectionGain = (audit.nodalProjection?.gridKineticAfter ?? 0)
          - (audit.nodalProjection?.gridKineticBefore ?? 0);
      }
      const state = solver.snapshot();
      const values = state.particles.flatMap(particle => [
        ...particle.position, ...particle.velocity, particle.mass,
        particle.restVolume, particle.J, ...particle.affine,
      ]);
      return { bytes: Array.from(new Uint8Array(Float64Array.from(values).buffer)),
        centerRatio: solver.densityRatios()[24], initialArea,
        finalArea: particleAreaProxy2d(state.particles, 0.005).area,
        maximumResidual, maximumDivergenceError, firstProjectionGain };
    };
    const first = run();
    expect(first.centerRatio).toBeLessThan(1.08);
    expect(first.centerRatio).toBeGreaterThan(0.95);
    expect(first.finalArea).toBeGreaterThan(first.initialArea * 1.05);
    expect(first.maximumResidual).toBeLessThan(1e-10);
    expect(first.maximumDivergenceError).toBeLessThan(1e-7);
    expect(first.firstProjectionGain).toBeGreaterThan(0);
    expect(run().bytes).toEqual(first.bytes);
  });

  it('distinguishes a consistent affine compression from a J=1 particle cluster', () => {
    const initial = lattice(0.085, 0.85);
    const eos = new MpmReference({ ...config, bulkModulus: 100,
      nodalProjection: undefined }, initial);
    const projected = new MpmReference({ ...config, bulkModulus: 100 }, initial);
    let maximumResidual = 0;
    for (let step = 0; step < 1000; step++) {
      for (const solver of [eos, projected]) {
        const audit = solver.step(0.001);
        maximumResidual = Math.max(maximumResidual, ...audit.momentumResidual.map(Math.abs));
      }
    }
    expect(maximumResidual).toBeLessThan(1e-10);
    expect(eos.densityRatios()[24]).toBeLessThan(1.1);
    expect(projected.densityRatios()[24]).toBeLessThan(1.1);
    const regularArea = particleAreaProxy2d(lattice(0.1), 0.005).area;
    const eosArea = particleAreaProxy2d(eos.snapshot().particles, 0.005).area;
    expect(Math.abs(eosArea / regularArea - 1)).toBeLessThan(0.03);
  });

  it('accounts for static-wall pressure reaction while preserving a tangent disturbance', () => {
    const dx = 1 / 16;
    const initial = Array.from({ length: 8 * 4 }, (_, index) => ({
      position: [(index % 8 + 0.5) * dx, (Math.floor(index / 8) + 0.5) * dx],
      velocity: [0.15 * (Math.floor(index / 8) / 3 - 0.5), 0],
      mass: 1000 * dx * dx, restVolume: dx * dx,
    }));
    const solver = new MpmReference({ dimension: 2, cells: [20, 20],
      origin: [-2 * dx, -2 * dx], dx, gravity: [0, -9.81],
      bulkModulus: 50_000, jBounds: [0.5, 1.5],
      walls: { min: [0, 0], max: [1, 1], openTop: true },
      nodalProjection: { relaxationFraction: 0,
        compressionThreshold: 0, fluidCellThreshold: 0.2 } }, initial);
    const first = solver.step(0.001);
    expect(first.nodalProjection?.fluidCells).toBeGreaterThan(0);
    expect(first.nodalProjection?.gridKineticAfter).toBeGreaterThan(0);
    expect(first.nodalProjection?.gridKineticAfter).toBeLessThanOrEqual(
      (first.nodalProjection?.gridKineticBefore ?? 0) + 1e-9);
    for (let step = 1; step < 200; step++) {
      let audit;
      try { audit = solver.step(0.001); }
      catch (error) { throw new Error(`Projection failed at dynamic step ${step + 1}: ${String(error)}`); }
      for (const residual of audit.momentumResidual) expect(Math.abs(residual)).toBeLessThan(1e-8);
    }
    expect(solver.snapshot().particles.some(particle => Math.abs(particle.velocity[0]) > 1e-4)).toBe(true);
  });

  it('lets a detached particle patch fall without inventing wall support', () => {
    const dx = 1 / 32;
    const initial = Array.from({ length: 16 }, (_, index) => ({
      position: [0.4 + index % 4 * dx, 0.55 + Math.floor(index / 4) * dx],
      velocity: [0, 0], mass: 1000 * dx * dx, restVolume: dx * dx,
    }));
    const solver = new MpmReference({ dimension: 2, cells: [36, 36],
      origin: [-2 * dx, -2 * dx], dx, gravity: [0, -9.81],
      bulkModulus: 50_000, jBounds: [0.5, 1.5],
      nodalProjection: { relaxationFraction: 0,
        compressionThreshold: 0, fluidCellThreshold: 0.2,
        surfaceMask: 'particle-field' } }, initial);
    const initialCenterY = initial.reduce((sum, particle) => sum + particle.position[1], 0) / 16;
    let maximumResidual = 0;
    for (let step = 0; step < 100; step++) {
      const audit = solver.step(0.001);
      maximumResidual = Math.max(maximumResidual, ...audit.momentumResidual.map(Math.abs));
      expect(audit.nodalProjection?.fluidCells).toBeGreaterThan(0);
    }
    const state = solver.snapshot();
    const finalCenterY = state.particles.reduce((sum, particle) => sum + particle.position[1], 0) / 16;
    expect(initialCenterY - finalCenterY).toBeCloseTo(0.5 * 9.81 * 0.1 ** 2, 3);
    expect(state.particles.every(particle => particle.J > 0.99 && particle.J < 1.01)).toBe(true);
    expect(maximumResidual).toBeLessThan(1e-9);
  });

  it('rejects unsupported 3D and double-correction combinations', () => {
    expect(() => new MpmReference({ ...config, dimension: 3, cells: [30, 30, 30],
      origin: [0, 0, 0], gravity: [0, 0, 0],
    }, lattice(0.1).map(particle => ({ ...particle,
      position: [...particle.position, 1], velocity: [0, 0, 0] })))).toThrow(/needs 2D/);
    expect(() => new MpmReference({ ...config, densityCorrection: {
      relaxationRate: 100, compressionThreshold: 0.03,
    } }, lattice(0.1))).toThrow(/without local density feedback/);
  });
});
