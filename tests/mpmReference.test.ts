import { describe, expect, it } from 'vitest';
import { MpmReference, type MpmReferenceConfig } from './oracles/mpmReference';
import { params } from '../src/next/params';
import { validateSceneDoc4, type GravityField, type SceneDoc4 } from '../src/next/scene-v2';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const config = (dimension: 2 | 3, overrides: Partial<MpmReferenceConfig> = {}): MpmReferenceConfig => ({
  dimension, cells: Array(dimension).fill(20), origin: Array(dimension).fill(0),
  dx: 0.1, gravity: Array(dimension).fill(0), bulkModulus: 1000,
  jBounds: [0.5, 1.5], ...overrides,
});

describe('RF-20 f64 MLS-MPM reference transfers', () => {
  it('supports determinant-consistent 3D volume while retaining the historical linear mode', () => {
    const source = [{ position: [1, 1, 1], velocity: [0, 0, 0], mass: 1,
      restVolume: 0.001, J: 1, affine: [0.2, 0, 0, 0, 0.1, 0, 0, 0, 0.05] }];
    const historical = new MpmReference(config(3, { bulkModulus: 0 }), source);
    const explicitLinear = new MpmReference(config(3,
      { bulkModulus: 0, volumeUpdate: 'linear-trace' }), source);
    const consistent = new MpmReference(config(3,
      { bulkModulus: 0, volumeUpdate: 'determinant' }), source);
    historical.step(0.01); explicitLinear.step(0.01); consistent.step(0.01);
    expect(historical.snapshot()).toEqual(explicitLinear.snapshot());
    const particle = consistent.snapshot().particles[0], f = particle.deformation;
    const determinant = f[0] * (f[4] * f[8] - f[5] * f[7])
      - f[1] * (f[3] * f[8] - f[5] * f[6])
      + f[2] * (f[3] * f[7] - f[4] * f[6]);
    expect(particle.J).toBeCloseTo(determinant, 12);
    expect(Math.abs(particle.J - historical.snapshot().particles[0].J)).toBeGreaterThan(1e-7);
  });
  it('can leave the exact open-rim node free of horizontal wall projection', () => {
    const walls = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5], openTop: true };
    const source = [{ position: [1.499, 1.55, 1], velocity: [8, 0, 0],
      mass: 0.216, restVolume: 0.000216 }];
    const old = new MpmReference(config(3, { cells: [24, 24, 24],
      bulkModulus: 0, walls }), source);
    const open = new MpmReference(config(3, { cells: [24, 24, 24],
      bulkModulus: 0, walls, openRimNode: true }), source);
    const oldStep = old.step(0.003), openStep = open.step(0.003);
    expect(Math.abs(openStep.wallImpulse[0])).toBeLessThan(Math.abs(oldStep.wallImpulse[0]));
  });
  it.each([2, 3] as const)('advects a uniform interior flow in %iD and closes mass/momentum', dimension => {
    const velocity = dimension === 2 ? [0.3, -0.2] : [0.3, -0.2, 0.1];
    const solver = new MpmReference(config(dimension, { bulkModulus: 0 }), [{
      position: Array(dimension).fill(1), velocity, mass: 2, restVolume: 0.002,
    }]);
    const audit = solver.step(0.01), state = solver.snapshot();
    expect(audit.gridMass).toBeCloseTo(2, 12);
    expect(audit.massBefore).toBe(2);
    expect(audit.massAfter).toBe(2);
    for (let axis = 0; axis < dimension; axis++) {
      expect(state.particles[0].velocity[axis]).toBeCloseTo(velocity[axis], 12);
      expect(state.particles[0].position[axis]).toBeCloseTo(1 + 0.01 * velocity[axis], 12);
      expect(audit.gridMomentumBeforeForce[axis]).toBeCloseTo(2 * velocity[axis], 12);
      expect(audit.momentumResidual[axis]).toBeCloseTo(0, 12);
    }
    expect(state.particles[0].J).toBeCloseTo(1, 12);
  });

  it('accounts for gravity as external impulse in 3D', () => {
    const solver = new MpmReference(config(3, { gravity: [0, -9.81, 0] }), [{
      position: [1, 1, 1], velocity: [0.1, 0.2, 0.3], mass: 2,
      restVolume: 0.002,
    }]);
    const audit = solver.step(0.01), particle = solver.snapshot().particles[0];
    expect(audit.gravityImpulse[1]).toBeCloseTo(-0.1962, 12);
    expect(particle.velocity[1]).toBeCloseTo(0.1019, 12);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
  });

  it('exposes the current 3D P2G mass lattice without changing simulation state', () => {
    const solver = new MpmReference(config(3, { bulkModulus: 0 }), [{
      position: [1, 1, 1], velocity: [0.1, 0, 0], mass: 2, restVolume: 0.002,
    }]);
    const before = solver.snapshot();
    const nodes = solver.nodeMassSnapshot();
    expect(nodes.dimensions).toEqual([21, 21, 21]);
    expect(nodes.channels).toBe(1);
    expect(nodes.mass.reduce((sum, value) => sum + value, 0)).toBeCloseTo(2, 12);
    expect(solver.snapshot()).toEqual(before);
  });

  it('exposes kinematic P2G mass and momentum on the same stencils', () => {
    const solver = new MpmReference(config(2, { bulkModulus: 0 }), [
      { position: [0.95, 1], velocity: [0.6, -0.2], mass: 2, restVolume: 0.002 },
      { position: [1.05, 1], velocity: [-0.1, 0.3], mass: 3, restVolume: 0.003 },
    ]);
    const before = solver.snapshot();
    const massOnly = solver.nodeMassSnapshot();
    const kinematics = solver.nodeKinematicSnapshot();
    expect(kinematics.mass).toEqual(massOnly.mass);
    let px = 0, py = 0;
    for (let node = 0; node < kinematics.mass.length; node++) {
      px += kinematics.mass[node] * kinematics.velocity[2 * node];
      py += kinematics.mass[node] * kinematics.velocity[2 * node + 1];
    }
    expect(px).toBeCloseTo(2 * 0.6 - 3 * 0.1, 12);
    expect(py).toBeCloseTo(-2 * 0.2 + 3 * 0.3, 12);
    expect(solver.snapshot()).toEqual(before);
  });

  it('keeps basin and exterior mass in separate snapshot channels', () => {
    const solver = new MpmReference(config(2, { bulkModulus: 0,
      walls: { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true },
    }), [0.9, 1.6].map(x => ({ position: [x, 1], velocity: [0, 0],
      mass: 1, restVolume: 0.001 })));
    const nodes = solver.nodeMassSnapshot();
    expect(nodes.channels).toBe(2);
    const channelTotals = [0, 0];
    for (let index = 0; index < nodes.mass.length; index++) {
      channelTotals[index % 2] += nodes.mass[index];
    }
    expect(channelTotals[0]).toBeCloseTo(1, 12);
    expect(channelTotals[1]).toBeCloseTo(1, 12);
  });

  it.each([2, 3] as const)('applies compressive J pressure without net impulse in %iD', dimension => {
    const solver = new MpmReference(config(dimension), [0.9, 1.1].map(x => ({
      position: [x, ...Array(dimension - 1).fill(1)],
      velocity: Array(dimension).fill(0), mass: 1,
      restVolume: dimension === 2 ? 0.001 : 0.0001, J: 0.9,
    })));
    const audit = solver.step(0.001), [left, right] = solver.snapshot().particles;
    expect(left.velocity[0]).toBeLessThan(0);
    expect(right.velocity[0]).toBeGreaterThan(0);
    expect(left.velocity[0]).toBeCloseTo(-right.velocity[0], 10);
    expect(left.J).toBeGreaterThan(0.9);
    expect(right.J).toBeGreaterThan(0.9);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
  });

  it('is bitwise repeatable for identical f64 inputs and fixed iteration order', () => {
    const run = () => {
      const solver = new MpmReference(config(2, { gravity: [0, -1] }), [{
        position: [0.9, 1], velocity: [0.25, 0], mass: 1,
        restVolume: 0.001, J: 1.02,
      }, {
        position: [1.1, 1], velocity: [-0.1, 0], mass: 1.5,
        restVolume: 0.0015, J: 0.98,
      }]);
      const audits = Array.from({ length: 20 }, () => solver.step(0.001));
      const state = solver.snapshot();
      const values = state.particles.flatMap(particle => [
        ...particle.position, ...particle.velocity, particle.mass,
        particle.restVolume, particle.J, ...particle.affine,
      ]);
      return { audits, bytes: Array.from(new Uint8Array(new Float64Array(values).buffer)) };
    };
    expect(run()).toEqual(run());
  });

  it('tracks area-preserving material shear separately from scalar J', () => {
    const initial = Array.from({ length: 49 }, (_, index) => {
      const y = 1.2 + (Math.floor(index / 7) - 3) * 0.1;
      return { position: [1.2 + (index % 7 - 3) * 0.1, y],
        velocity: [2 * (y - 1.2), 0], affine: [0, 2, 0, 0],
        mass: 0.01, restVolume: 0.01 };
    });
    const solver = new MpmReference(config(2, { cells: [30, 30], bulkModulus: 0 }), initial);
    const audit = solver.step(0.001), center = solver.snapshot().particles[24];
    expect(center.deformation[1]).toBeGreaterThan(0.001);
    expect(center.deformation[0] * center.deformation[3]
      - center.deformation[1] * center.deformation[2]).toBeCloseTo(center.J, 4);
    expect(audit.maximumDeformationJRelativeError).toBeLessThan(1e-4);
  });

  it('tracks 3D material shear without inventing a volume change', () => {
    const initial = Array.from({ length: 125 }, (_, index) => {
      const y = 1.2 + (Math.floor(index / 5) % 5 - 2) * 0.1;
      return { position: [1.2 + (index % 5 - 2) * 0.1, y,
        1.2 + (Math.floor(index / 25) - 2) * 0.1],
      velocity: [2 * (y - 1.2), 0, 0],
      affine: [0, 2, 0, 0, 0, 0, 0, 0, 0],
      mass: 0.001, restVolume: 0.001 };
    });
    const solver = new MpmReference(config(3, { cells: [30, 30, 30], bulkModulus: 0 }), initial);
    const audit = solver.step(0.001), center = solver.snapshot().particles[62];
    expect(center.deformation[1]).toBeGreaterThan(0.001);
    const f = center.deformation;
    const determinant = f[0] * (f[4] * f[8] - f[5] * f[7])
      - f[1] * (f[3] * f[8] - f[5] * f[6])
      + f[2] * (f[3] * f[7] - f[4] * f[6]);
    expect(determinant).toBeCloseTo(center.J, 4);
    expect(audit.maximumDeformationJRelativeError).toBeLessThan(1e-4);
  });

  it('rejects an initial deformation inconsistent with material volume', () => {
    expect(() => new MpmReference(config(2), [{ position: [1, 1], velocity: [0, 0],
      mass: 1, restVolume: 0.01, J: 1,
      deformation: [0.85, 0, 0, 1],
    }])).toThrow(/deformation\/J mismatch/);
  });

  it.each([2, 3] as const)('accounts for a static side-wall impulse in %iD', dimension => {
    const solver = new MpmReference(config(dimension, {
      bulkModulus: 0, jBounds: [0.1, 3],
      walls: { min: Array(dimension).fill(0.5), max: Array(dimension).fill(1.5), openTop: true },
    }), [{
      position: [0.52, ...Array(dimension - 1).fill(1)],
      velocity: [-2, ...Array(dimension - 1).fill(0)],
      mass: 2, restVolume: 0.002,
    }]);
    const audit = solver.step(0.01), state = solver.snapshot();
    expect(state.particles[0].position[0]).toBeGreaterThanOrEqual(0.5);
    expect(audit.wallImpulse[0]).toBeGreaterThan(0);
    expect(audit.massAfter).toBe(2);
    expect(state.tankMass).toMatchObject({ inside: 2, outside: 0 });
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
  });

  it('lets a particle cross the open rim and classifies its mass outside the tank', () => {
    const walls = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true };
    const solver = new MpmReference(config(2, { bulkModulus: 0, walls }), [{
      position: [1, 1.4], velocity: [0, 2], mass: 1, restVolume: 0.001,
    }]);
    const audit = solver.step(0.1), state = solver.snapshot();
    expect(state.particles[0].position[1]).toBeCloseTo(1.6, 12);
    expect(state.tankMass).toEqual({ inside: 0, outside: 1, aboveRim: 1 });
    expect(audit.wallImpulse[1]).toBeCloseTo(0, 12);
    expect(audit.momentumResidual[1]).toBeCloseTo(0, 12);
  });

  it('allows sideways travel above the rim but blocks re-entry through a side wall below it', () => {
    const walls = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true };
    const above = new MpmReference(config(2, { bulkModulus: 0, walls }), [{
      position: [1.4, 1.8], velocity: [2, 0], mass: 1, restVolume: 0.001,
    }]);
    const aboveAudit = above.step(0.1), aboveState = above.snapshot();
    expect(aboveState.particles[0].position[0]).toBeCloseTo(1.6, 12);
    expect(aboveState.tankMass).toEqual({ inside: 0, outside: 1, aboveRim: 1 });
    expect(aboveAudit.wallImpulse[0]).toBeCloseTo(0, 12);

    const outside = new MpmReference(config(2, { bulkModulus: 0,
      jBounds: [0.1, 3], walls,
    }), [{ position: [1.51, 1], velocity: [-2, 0], mass: 1, restVolume: 0.001 }]);
    const outsideAudit = outside.step(0.01), outsideState = outside.snapshot();
    expect(outsideState.particles[0].position[0]).toBeGreaterThan(1.5);
    expect(outsideState.tankMass).toMatchObject({ inside: 0, outside: 1 });
    expect(outsideAudit.wallImpulse[0]).toBeGreaterThan(0);
    expect(outsideAudit.momentumResidual[0]).toBeCloseTo(0, 12);
  });

  it.each([2, 3] as const)('does not mix tangential momentum through a side wall in %iD', dimension => {
    const walls = { min: Array(dimension).fill(0.5), max: Array(dimension).fill(1.5), openTop: true };
    const options = config(dimension, { bulkModulus: 0, walls });
    const particle = (x: number, vy: number) => ({
      position: [x, 1, ...Array(dimension - 2).fill(1)],
      velocity: [0, vy, ...Array(dimension - 2).fill(0)],
      mass: 1, restVolume: 0.001,
    });
    const inside = particle(1.48, 1), outside = particle(1.52, -1);
    const singleInside = new MpmReference(options, [inside]); singleInside.step(0.001);
    const singleOutside = new MpmReference(options, [outside]); singleOutside.step(0.001);
    const together = new MpmReference(options, [inside, outside]);
    const audit = together.step(0.001), state = together.snapshot();
    expect(audit.gridMassByChannel[0]).toBeCloseTo(1, 12);
    expect(audit.gridMassByChannel[1]).toBeCloseTo(1, 12);
    expect(state.particles[0]).toEqual(singleInside.snapshot().particles[0]);
    expect(state.particles[1]).toEqual(singleOutside.snapshot().particles[0]);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
  });

  it('allows momentum mixing once both particles are above the open rim', () => {
    const walls = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true };
    const solver = new MpmReference(config(2, { bulkModulus: 0, walls }), [
      { position: [1.48, 1.8], velocity: [0, 1], mass: 1, restVolume: 0.001 },
      { position: [1.52, 1.8], velocity: [0, -1], mass: 1, restVolume: 0.001 },
    ]);
    const audit = solver.step(0.001), state = solver.snapshot();
    expect(audit.gridMassByChannel[0]).toBeCloseTo(2, 12);
    expect(audit.gridMassByChannel[1]).toBe(0);
    expect(Math.abs(state.particles[0].velocity[1])).toBeLessThan(1);
    expect(Math.abs(state.particles[1].velocity[1])).toBeLessThan(1);
    expect(audit.momentumResidual[1]).toBeCloseTo(0, 12);
  });

  it('keeps the same upward motion inside a closed top and records its reaction', () => {
    const solver = new MpmReference(config(2, { bulkModulus: 0,
      walls: { min: [0.5, 0.5], max: [1.5, 1.5], openTop: false },
    }), [{ position: [1, 1.49], velocity: [0, 2], mass: 1, restVolume: 0.001 }]);
    const audit = solver.step(0.01), state = solver.snapshot();
    expect(state.particles[0].position[1]).toBeLessThanOrEqual(1.5);
    expect(state.tankMass).toMatchObject({ inside: 1, outside: 0, aboveRim: 0 });
    expect(audit.wallImpulse[1]).toBeLessThan(0);
    expect(audit.momentumResidual[1]).toBeCloseTo(0, 12);
  });

  it('rejects incomplete stencils and leaves state unchanged after a failed step', () => {
    expect(() => new MpmReference(config(2), [{
      position: [0.01, 1], velocity: [0, 0], mass: 1, restVolume: 0.001,
    }])).toThrow(/full grid stencil/);
    const solver = new MpmReference(config(2), [{
      position: [1, 1], velocity: [100, 0], mass: 1, restVolume: 0.001,
    }]);
    const before = solver.snapshot();
    expect(() => solver.step(0.1)).toThrow(/full grid stencil/);
    expect(solver.snapshot()).toEqual(before);
  });
});

describe('RF-21 bounded density-feedback prototype', () => {
  const lattice = (spacing: number) => Array.from({ length: 7 * 7 }, (_, index) => {
    const column = index % 7, row = Math.floor(index / 7);
    return {
      position: [1.2 + (column - 3) * spacing, 1.2 + (row - 3) * 0.1],
      velocity: [0, 0], mass: 0.01, restVolume: 0.01,
    };
  });
  const options = config(2, { cells: [30, 30], bulkModulus: 100,
    jBounds: [0.6, 1.5], densityCorrection: {
      relaxationRate: 1000, compressionThreshold: 0.03,
    },
  });

  it('does not invent compression in a regular interior lattice or its free edge', () => {
    const solver = new MpmReference(options, lattice(0.1));
    const ratios = solver.densityRatios();
    expect(ratios[24]).toBeCloseTo(1, 12);
    expect(ratios[0]).toBeLessThan(1);
    const audit = solver.step(0.001);
    expect(audit.densityCorrections).toBe(0);
    expect(solver.snapshot().particles.every(particle => particle.J === 1)).toBe(true);
  });

  it('responds to spatial compression while preserving total momentum', () => {
    const initial = lattice(0.085);
    const corrected = new MpmReference(options, initial);
    const uncorrected = new MpmReference({ ...options, densityCorrection: undefined }, initial);
    const before = corrected.densityRatios();
    expect(before[24]).toBeGreaterThan(1.03);
    expect(before[0]).toBeLessThan(1);
    const audit = corrected.step(0.001);
    uncorrected.step(0.001);
    const after = corrected.densityRatios();
    expect(audit.densityCorrections).toBeGreaterThan(0);
    expect(audit.densityCorrections).toBeLessThan(initial.length);
    expect(after[24]).toBeLessThan(before[24]);
    expect(after[24]).toBeLessThan(uncorrected.densityRatios()[24]);
    // Edge particles have no direct feedback but can deform under interior pressure.
    expect(corrected.snapshot().particles[0].J).toBeGreaterThan(0.99);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 10);
  });

  it('rejects density correction beyond the J bound without mutating state', () => {
    const solver = new MpmReference(options, Array.from({ length: 6 }, () => ({
      position: [1.2, 1.2], velocity: [0, 0], mass: 0.01, restVolume: 0.01,
    })));
    const before = solver.snapshot();
    expect(() => solver.step(0.001)).toThrow(/density target outside J bounds/);
    expect(solver.snapshot()).toEqual(before);
  });

  it('keeps density estimates separate across a wall and joins them above the rim', () => {
    const walls = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true };
    const side = { ...options, walls };
    const particle = (x: number, y: number) => ({
      position: [x, y], velocity: [0, 0], mass: 0.01, restVolume: 0.01,
    });
    const inside = particle(1.48, 1), outside = particle(1.52, 1);
    const separate = new MpmReference(side, [inside, outside]).densityRatios();
    expect(separate[0]).toBeCloseTo(new MpmReference(side, [inside]).densityRatios()[0], 12);
    expect(separate[1]).toBeCloseTo(new MpmReference(side, [outside]).densityRatios()[0], 12);
    const above = new MpmReference(side, [particle(1.48, 1.8), particle(1.52, 1.8)]);
    expect(above.densityRatios()[0]).toBeGreaterThan(
      new MpmReference(side, [particle(1.48, 1.8)]).densityRatios()[0],
    );
  });
});


describe('RF-20/23 3D radial force and spill oracle', () => {
  const tank = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] } as const;
  const field: GravityField = { id: 'outward', kind: 'repulsor', centerMetres: [1.25, 1, 1],
    rangeMetres: 0.8, softeningMetres: 0.1, maxAccelerationMPerSecond2: 4,
    profile: 'softened-quadratic-v1', contribution: 'external', affectOutsideTank: true,
    affectFluid: true, affectBodies: false, enabled: true };
  function scene(gravityFields: readonly GravityField[]): SceneDoc4 {
    const source = freshPreviewGravityScene();
    const candidate: SceneDoc4 = { ...source, gravityMPerSecond2: [0, 0, 0],
      tank: { ...source.tank, bounds: tank },
      world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] },
        boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] }, gravityFields };
    const validated = validateSceneDoc4(candidate, params);
    if (!validated.ok) throw Error(validated.detail);
    return validated.value;
  }
  const settings = { cells: [24, 24, 24], bulkModulus: 0, gravity: [0, 0, 0],
    walls: { min: tank.min, max: tank.max, openTop: true } };
  const particle = (position: readonly number[], velocity: readonly number[] = [0, 0, 0]) =>
    ({ position, velocity, mass: 2, restVolume: 0.002 });

  it('counts the applied force as external impulse and work after a particle has crossed the rim', () => {
    const source = particle([1.7, 1, 1]);
    const solver = new MpmReference(config(3, { ...settings, radialScene: scene([field]) }), [source]);
    const before = solver.snapshot(), audit = solver.step(0.01), after = solver.snapshot();
    expect(before.tankMass).toEqual({ inside: 0, outside: 2, aboveRim: 0 });
    expect(after.tankMass).toEqual(before.tankMass);
    expect(audit.gridMassByChannel[1]).toBeCloseTo(2, 12);
    expect(audit.radialFieldImpulse[0]).toBeGreaterThan(0);
    expect(audit.radialFieldWorkJoules).toBeGreaterThan(0);
    expect(audit.wallImpulse).toEqual([0, 0, 0]);
    expect(after.momentum[0] - before.momentum[0]).toBeCloseTo(audit.radialFieldImpulse[0], 12);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
    expect(after.mass).toBe(before.mass);
  });

  it('keeps tank-only, disabled and body-only fields off exterior fluid slots', () => {
    for (const patch of [{ affectOutsideTank: false }, { enabled: false }, { affectFluid: false, affectBodies: true }]) {
      const solver = new MpmReference(config(3, { ...settings, radialScene: scene([{ ...field, ...patch }]) }),
        [particle([1.55, 1, 1])]);
      const audit = solver.step(0.01);
      expect(audit.radialFieldImpulse).toEqual([0, 0, 0]);
      expect(audit.radialFieldWorkJoules).toBe(0);
      for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 12);
    }
  });

  it('preserves world mass as a particle passes over the open rim under radial acceleration', () => {
    const solver = new MpmReference(config(3, { ...settings, radialScene: scene([field]) }),
      [particle([1.46, 1.49, 1], [2, 2, 0])]);
    const before = solver.snapshot(), audit = solver.step(0.02), after = solver.snapshot();
    expect(before.tankMass?.inside).toBe(2);
    expect(after.tankMass?.inside).toBe(0);
    expect(after.tankMass?.outside).toBe(2);
    expect(after.tankMass?.aboveRim).toBe(2);
    expect(after.mass).toBe(before.mass);
    expect(audit.massAfter - audit.massBefore).toBe(0);
    for (const residual of audit.momentumResidual) expect(residual).toBeCloseTo(0, 11);
  });

  it('keeps a bounded 3D rim-crossing trajectory and external-force ledger closed', () => {
    const solver = new MpmReference(config(3, { ...settings, radialScene: scene([field]) }),
      [particle([1.46, 1.49, 1], [2, 2, 0])]);
    const start = solver.snapshot();
    const totalImpulse = [0, 0, 0], totalWall = [0, 0, 0];
    let maximumResidual = 0;
    let wasOutside = false;
    for (let step = 0; step < 8; step++) {
      const audit = solver.step(0.005), state = solver.snapshot();
      for (let axis = 0; axis < 3; axis++) {
        totalImpulse[axis] += audit.radialFieldImpulse[axis];
        totalWall[axis] += audit.wallImpulse[axis];
        maximumResidual = Math.max(maximumResidual, Math.abs(audit.momentumResidual[axis]));
      }
      expect(state.mass).toBe(start.mass);
      expect((state.tankMass?.inside ?? 0) + (state.tankMass?.outside ?? 0)).toBe(start.mass);
      wasOutside ||= (state.tankMass?.outside ?? 0) > 0;
    }
    const end = solver.snapshot();
    expect(wasOutside).toBe(true);
    expect(end.tankMass?.outside).toBe(2);
    expect(end.tankMass?.aboveRim).toBe(2);
    for (let axis = 0; axis < 3; axis++) {
      expect(end.momentum[axis] - start.momentum[axis]).toBeCloseTo(totalImpulse[axis] + totalWall[axis], 9);
    }
    expect(maximumResidual).toBeLessThan(1e-10);
  });

  it('refuses dimension or global-gravity mismatch before stepping', () => {
    expect(() => new MpmReference(config(2, { radialScene: scene([field]) }),
      [particle([1, 1], [0, 0])])).toThrow(/dimension/);
    expect(() => new MpmReference(config(3, { ...settings, gravity: [0, -9.81, 0],
      radialScene: scene([field]) }), [particle([1, 1, 1])])).toThrow(/gravity/);
  });
});
