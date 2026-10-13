import { describe, expect, it } from 'vitest';
import { stepParticlesAndDisk2d, type ParticleDiskState2d } from '../src/next/mpm/particleDiskStep2d';

const common = { dtSeconds: 1 / 240, dx: 0.05, contactBand: 0.05,
  supportRadius: 0.15, tolerance: 1e-9 } as const;
const body = { center: [0, 0] as const, radius: 0.15, mass: 2,
  velocity: [0, 0] as const };
const particle = (x: number, velocityX: number) => ({
  position: [x, 0] as const, mass: 0.25,
  velocity: [velocityX, 0] as const });

describe('RF-24 moving particle–disk trajectory oracle', () => {
  it('transfers one impact, then preserves co-motion without lost momentum', () => {
    let state: ParticleDiskState2d = { body, particles: [particle(0.25, -1)] };
    let firstCandidate = -1, firstReaction = -1, candidateSteps = 0, reactionSteps = 0;
    let maximumMomentumResidual = 0, maximumEnergyResidual = 0;
    let minimumClearance = Infinity;
    for (let step = 0; step < 120; step++) {
      const result = stepParticlesAndDisk2d({ ...common, state });
      state = result.state;
      if (result.projection?.contactParticles.length) {
        firstCandidate = firstCandidate < 0 ? step : firstCandidate;
        candidateSteps++;
      }
      if ((result.projection?.contactImpulse[0] ?? 0) > 1e-12) {
        firstReaction = firstReaction < 0 ? step : firstReaction;
        reactionSteps++;
      }
      maximumMomentumResidual = Math.max(maximumMomentumResidual,
        ...result.ledger.momentumResidual.map(Math.abs));
      maximumEnergyResidual = Math.max(maximumEnergyResidual,
        Math.abs(result.ledger.energyResidualJoules));
      minimumClearance = Math.min(minimumClearance,
        result.ledger.minimumSweptClearanceMetres);
      expect(result.ledger.massKg).toBe(2.25);
      expect(Math.abs(result.ledger.angularResidual)).toBeLessThan(1e-12);
    }
    expect(firstCandidate).toBeGreaterThan(0);
    expect(firstReaction).toBeGreaterThan(firstCandidate);
    expect(firstReaction * common.dtSeconds).toBeCloseTo(0.1, 2);
    expect(candidateSteps).toBeGreaterThan(reactionSteps);
    expect(reactionSteps).toBe(1);
    expect(state.body.center[0]).toBeLessThan(-0.04);
    expect(state.body.velocity[0]).toBeCloseTo(-1 / 9, 12);
    expect(state.particles[0].velocity[0]).toBeCloseTo(-1 / 9, 12);
    expect(minimumClearance).toBeGreaterThanOrEqual(-1e-12);
    expect(maximumMomentumResidual).toBeLessThan(1e-12);
    expect(maximumEnergyResidual).toBeLessThan(1e-12);
  });

  it('accounts for continuous external forcing and reciprocal internal impulses', () => {
    let state: ParticleDiskState2d = { body, particles: [particle(0.150001, 0)] };
    let maximumMomentumResidual = 0, maximumEnergyResidual = 0;
    let totalBodyReaction = 0, totalParticleReaction = 0;
    for (let step = 0; step < 240; step++) {
      const result = stepParticlesAndDisk2d({ ...common, state,
        bodyExternalForce: [0.1, 0], particleExternalForces: [[-0.2, 0]] });
      state = result.state;
      expect(result.projection).not.toBeNull();
      const projection = result.projection!;
      totalBodyReaction += projection.bodyInternalImpulse[0];
      totalParticleReaction += projection.fluidInternalImpulse[0];
      expect(result.ledger.externalImpulse[0]).toBeCloseTo(-0.1 / 240, 14);
      expect(result.ledger.minimumSweptClearanceMetres).toBeGreaterThanOrEqual(-1e-12);
      maximumMomentumResidual = Math.max(maximumMomentumResidual,
        ...result.ledger.momentumResidual.map(Math.abs));
      maximumEnergyResidual = Math.max(maximumEnergyResidual,
        Math.abs(result.ledger.energyResidualJoules));
    }
    expect(totalBodyReaction).toBeLessThan(0);
    expect(totalParticleReaction).toBeCloseTo(-totalBodyReaction, 12);
    expect(Math.abs(state.particles[0].position[0]
      - state.body.center[0] - body.radius)).toBeLessThan(1e-12);
    expect(maximumMomentumResidual).toBeLessThan(1e-12);
    expect(maximumEnergyResidual).toBeLessThan(1e-12);
  });

  it('keeps the impact trajectory equivariant under a moderate Galilean boost', () => {
    let reference: ParticleDiskState2d = { body, particles: [particle(0.25, -1)] };
    let boosted: ParticleDiskState2d = { body: { ...body,
      center: [1, -1], velocity: [0.7, -0.25] },
    particles: [{ ...particle(1.25, -0.3), position: [1.25, -1],
      velocity: [-0.3, -0.25] }] };
    for (let step = 0; step < 120; step++) {
      reference = stepParticlesAndDisk2d({ ...common, state: reference }).state;
      boosted = stepParticlesAndDisk2d({ ...common, state: boosted }).state;
    }
    const seconds = 120 * common.dtSeconds;
    expect(boosted.body.center[0] - reference.body.center[0])
      .toBeCloseTo(1 + 0.7 * seconds, 10);
    expect(boosted.body.center[1] - reference.body.center[1])
      .toBeCloseTo(-1 - 0.25 * seconds, 10);
    expect(boosted.particles[0].position[0] - reference.particles[0].position[0])
      .toBeCloseTo(1 + 0.7 * seconds, 10);
    expect(boosted.particles[0].velocity[0] - reference.particles[0].velocity[0])
      .toBeCloseTo(0.7, 10);
  });

  it('rejects a step that could tunnel through the band without mutating input', () => {
    const state: ParticleDiskState2d = { body, particles: [particle(0.25, -20)] };
    const snapshot = JSON.stringify(state);
    expect(() => stepParticlesAndDisk2d({ ...common, state }))
      .toThrow(/skip the contact band/);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('does not pull a freely separating particle back toward the disk', () => {
    const state: ParticleDiskState2d = { body,
      particles: [particle(0.150001, 1)] };
    const result = stepParticlesAndDisk2d({ ...common, state });
    expect(result.projection?.contactParticles).toEqual([0]);
    expect(result.projection?.activeContactParticles).toEqual([]);
    expect(result.state.body.velocity).toEqual([0, 0]);
    expect(result.state.particles[0].velocity).toEqual([1, 0]);
    expect(result.ledger.internalDissipationJoules).toBe(0);
  });

  it('records swept-contact work as real kinetic dissipation', () => {
    const state: ParticleDiskState2d = { body,
      particles: [particle(0.151, -1)] };
    const result = stepParticlesAndDisk2d({ ...common, state });
    const initialEnergy = 0.5 * state.particles[0].mass;
    const finalEnergy = 0.5 * state.body.mass * result.state.body.velocity[0] ** 2
      + 0.5 * state.particles[0].mass * result.state.particles[0].velocity[0] ** 2;
    expect(result.projection?.constraintWork).toBeLessThan(0);
    expect(result.ledger.internalDissipationJoules).toBeCloseTo(
      initialEnergy - finalEnergy, 12);
    expect(result.ledger.internalDissipationJoules).toBeGreaterThan(
      result.projection!.orthogonalEnergyLoss);
    expect(Math.abs(result.ledger.energyResidualJoules)).toBeLessThan(1e-12);
  });

  it('keeps two unilateral contacts admissible when all masses rescale', () => {
    const run = (mass: number) => stepParticlesAndDisk2d({ ...common,
      state: { body: { ...body, mass: mass, velocity: [0, 0] },
        particles: [
          { position: [0.15, 0], mass, velocity: [-1, 0] },
          { position: [0.1625, 0], mass, velocity: [-5.5, 0] },
        ] },
    });
    const light = run(1e-12), ordinary = run(1);
    for (const result of [light, ordinary]) {
      expect(result.projection?.activeContactParticles).toEqual([1]);
      expect(result.projection!.contactImpulse[0]).toBe(0);
      expect(result.projection!.contactImpulse[1]).toBeGreaterThan(0);
      expect(result.state.body.velocity[0]).toBeCloseTo(-1.25, 12);
      expect(result.state.particles[0].velocity[0]).toBeCloseTo(-1, 12);
      expect(result.state.particles[1].velocity[0]).toBeCloseTo(-4.25, 12);
      expect(result.projection!.maximumContactViolation).toBeLessThan(1e-9);
    }
  });

  it('keeps local pressure and unilateral contact coupled as the disk moves', () => {
    const particles = [];
    for (let iy = -6; iy <= 6; iy++) for (let ix = -6; ix <= 6; ix++) {
      const x = ix * common.dx, y = iy * common.dx;
      if (Math.hypot(x, y) < body.radius + common.dx / 2) continue;
      particles.push({ position: [x, y] as const, mass: 0.25,
        velocity: [0, 0] as const });
    }
    particles.push({ position: [body.radius + 0.000001, 0] as const, mass: 0.25,
      velocity: [0, 0] as const });
    let state: ParticleDiskState2d = { body, particles };
    let pressureInfluencedBody = false;
    for (let step = 0; step < 12; step++) {
      const point = [state.body.center[0] + 0.22, state.body.center[1]] as const;
      const particleIndices = state.particles.flatMap((candidate, index) =>
        candidate.position[0] - state.body.center[0] > body.radius
          && Math.hypot(candidate.position[0] - point[0],
            candidate.position[1] - point[1]) < 0.12 ? [index] : []);
      const pressureSamples = [{ point, particleIndices }];
      const result = stepParticlesAndDisk2d({ ...common, state, pressureSamples, bodyExternalForce: [1, 0] });
      const contactOnly = stepParticlesAndDisk2d({ ...common, state, bodyExternalForce: [1, 0] });
      if (Math.abs(result.state.body.velocity[0]
        - contactOnly.state.body.velocity[0]) > 1e-6) pressureInfluencedBody = true;
      expect(result.projection?.pressureRows).toBe(1);
      expect(result.projection?.maximumDivergence).toBeLessThan(1e-8);
      expect(result.projection?.maximumContactViolation).toBeLessThan(1e-8);
      expect(result.ledger.minimumSweptClearanceMetres).toBeGreaterThanOrEqual(-1e-10);
      expect(Math.abs(result.ledger.angularResidual)).toBeLessThan(1e-9);
      expect(Math.abs(result.ledger.energyResidualJoules)).toBeLessThan(1e-9);
      state = result.state;
    }
    expect(pressureInfluencedBody).toBe(true);
  });
});
