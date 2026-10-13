import { describe, expect, it } from 'vitest';
import { projectParticlesAndDisk2d, type ParticleDiskProjection2dInput } from '../src/next/mpm/particleDiskProjection2d';

const dx = 0.05, radius = 0.15;
const body = { center: [0, 0] as const, radius, mass: 2,
  velocity: [0, 0] as const };

function single(position: readonly [number, number],
  velocity: readonly [number, number] = [-1, 0]): ParticleDiskProjection2dInput {
  return { dx, particles: [{ position, mass: 0.25, velocity }], body,
    pressureSamples: [], supportRadius: 0.15, contactBand: dx, tolerance: 1e-10 };
}

function cloud(): ParticleDiskProjection2dInput {
  const particles = [];
  for (let iy = -6; iy <= 6; iy++) for (let ix = -6; ix <= 6; ix++) {
    const x = ix * dx, y = iy * dx;
    if (Math.hypot(x, y) < radius + dx / 2) continue;
    particles.push({ position: [x, y] as const, mass: 0.25,
      velocity: [x < 0 ? 0.6 : -0.1, 0.08 * y] as const });
  }
  const point = [0.22, 0] as const;
  const particleIndices = particles.flatMap((particle, index) =>
    particle.position[0] > radius
      && Math.hypot(particle.position[0] - point[0], particle.position[1]) < 0.12
      ? [index] : []);
  return { dx, particles, body, pressureSamples: [{ point, particleIndices }],
    supportRadius: 0.15, contactBand: dx, tolerance: 1e-9 };
}

describe('RF-24 particle–disk mass-weighted oracle', () => {
  it('couples a particle outside the old grid convex hull without double mass', () => {
    const input = single([0.149, 0.02]);
    const result = projectParticlesAndDisk2d(input);
    expect(result.contactParticles).toEqual([0]);
    expect(result.pressureRows).toBe(0);
    expect(result.maximumNormalSlip).toBeLessThan(1e-10);
    expect(result.momentumResidual.every(value => Math.abs(value) < 1e-12)).toBe(true);
    expect(Math.abs(result.angularResidualAtBody)).toBeLessThan(1e-12);
    expect(Math.abs(result.angularResidualAtShiftedOrigin)).toBeLessThan(1e-12);
    expect(result.energyIdentityResidual).toBeCloseTo(0, 12);
    expect(result.bodyVelocity[0]).toBeLessThan(0);
    expect(result.kineticAfter).toBeLessThanOrEqual(result.kineticBefore);
  });

  it('admits contact for all 360 prior positions, including the 88 grid-refused cases', () => {
    const offsets = [0.001, 0.005, 0.0125, 0.025, 0.05];
    let contacts = 0;
    for (const offset of offsets) for (let angleIndex = 0; angleIndex < 72; angleIndex++) {
      const angle = 2 * Math.PI * angleIndex / 72;
      const position = [(radius + offset) * Math.cos(angle),
        (radius + offset) * Math.sin(angle)] as const;
      const result = projectParticlesAndDisk2d(single(position));
      contacts += result.contactParticles.length;
      expect(result.maximumNormalSlip).toBeLessThan(1e-9);
      expect(Math.abs(result.angularResidualAtBody)).toBeLessThan(1e-11);
    }
    expect(contacts).toBe(360);
  });

  it('lets a pressure row influence the disk through shared contact constraints', () => {
    const input = cloud();
    const joint = projectParticlesAndDisk2d(input);
    const contactOnly = projectParticlesAndDisk2d({ ...input, pressureSamples: [] });
    expect(input.particles.length).toBe(132);
    expect(joint.contactParticles.length).toBeGreaterThan(8);
    expect(joint.maximumGradientReproductionError).toBeLessThan(1e-10);
    expect(joint.maximumDivergence).toBeLessThan(1e-8);
    expect(joint.maximumNormalSlip).toBeLessThan(1e-8);
    expect(Math.abs(joint.bodyVelocity[0] - contactOnly.bodyVelocity[0]))
      .toBeGreaterThan(1e-6);
    expect(joint.momentumResidual.every(value => Math.abs(value) < 1e-9)).toBe(true);
    expect(Math.abs(joint.angularResidualAtBody)).toBeLessThan(1e-9);
    expect(Math.abs(joint.angularResidualAtShiftedOrigin)).toBeLessThan(1e-9);
    expect(Math.abs(joint.energyIdentityResidual)).toBeLessThan(1e-9);
  });

  it('does not let a satisfied high-gradient pressure row hide independent contact', () => {
    const h = 2 ** -30;
    const particles = [
      { position: [0.18, 0] as const, mass: 0.25, velocity: [1e-4, 0] as const },
      ...[-1, 1].flatMap(signX => [-1, 1].map(signY => ({
        position: [0.25 + signX * h, signY * h] as const,
        mass: 0.25, velocity: [1, 0] as const }))),
    ];
    const input: ParticleDiskProjection2dInput = { dx, particles, body,
      pressureSamples: [{ point: [0.25, 0], particleIndices: [1, 2, 3, 4] }],
      supportRadius: 0.15, contactBand: dx, tolerance: 1e-9 };
    const result = projectParticlesAndDisk2d(input);
    const contactOnly = projectParticlesAndDisk2d({ ...input, pressureSamples: [] });
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.bodyVelocity[0]).toBeCloseTo(1e-4 / 9, 12);
    expect(result.bodyVelocity[0]).toBeCloseTo(contactOnly.bodyVelocity[0], 12);
    expect(result.maximumNormalSlip).toBeLessThan(1e-9);
    expect(result.maximumRowResidualRatio).toBeLessThanOrEqual(1);
  });

  it('resolves a real slip after a very large common velocity boost', () => {
    const boost = 1e13;
    const input = { ...single([0.18, 0], [boost + 1, 0]),
      body: { ...body, velocity: [boost, 0] as const } };
    const result = projectParticlesAndDisk2d(input);
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.maximumNormalSlip).toBeLessThan(1e-10);
    expect(result.maximumRowResidualRatio).toBeLessThanOrEqual(1);
    expect(result.bodyVelocity[0] - boost).toBeCloseTo(1 / 9, 2);
  });

  it('leaves common translation and rigid rotation unchanged', () => {
    const input = cloud();
    const translated = projectParticlesAndDisk2d({ ...input,
      particles: input.particles.map(particle => ({ ...particle,
        velocity: [1, -0.3] as const })),
      body: { ...body, velocity: [1, -0.3] } });
    expect(translated.iterations).toBe(0);
    expect(translated.bodyVelocity[0]).toBeCloseTo(1, 12);
    expect(translated.bodyVelocity[1]).toBeCloseTo(-0.3, 12);
    expect(translated.energyIdentityResidual).toBeCloseTo(0, 12);
    for (const velocity of translated.particleVelocity) {
      expect(velocity[0]).toBeCloseTo(1, 12);
      expect(velocity[1]).toBeCloseTo(-0.3, 12);
    }
    const rotating = projectParticlesAndDisk2d({ ...input,
      particles: input.particles.map(particle => ({ ...particle,
        velocity: [-particle.position[1], particle.position[0]] as const })) });
    expect(rotating.iterations).toBe(0);
    expect(rotating.maximumDivergence).toBeLessThan(1e-10);
    expect(rotating.maximumNormalSlip).toBeLessThan(1e-10);
    expect(Math.abs(rotating.angularResidualAtBody)).toBeLessThan(1e-10);
  });

  it('counts body and particle external impulses exactly once', () => {
    const input = { ...single([0.18, 0.02]),
      particles: [{ position: [0.18, 0.02] as const, mass: 0.25,
        velocity: [-1, 0] as const, externalImpulse: [0.4, 0.2] as const }],
      externalBodyImpulse: [0.3, -0.1] as const };
    const result = projectParticlesAndDisk2d(input);
    const totalX = 0.25 * (result.particleVelocity[0][0] + 1)
      + body.mass * result.bodyVelocity[0];
    const totalY = 0.25 * result.particleVelocity[0][1]
      + body.mass * result.bodyVelocity[1];
    expect(totalX).toBeCloseTo(0.7, 12);
    expect(totalY).toBeCloseTo(0.1, 12);
    expect(Math.abs(result.angularResidualAtBody)).toBeLessThan(1e-12);
    expect(Math.abs(result.energyIdentityResidual)).toBeLessThan(1e-12);
  });

  it('is equivariant under a common velocity and coordinate-frame shift', () => {
    const input = cloud();
    const baseline = projectParticlesAndDisk2d(input);
    const boost = [0.7, -0.25] as const;
    const boosted = projectParticlesAndDisk2d({ ...input,
      particles: input.particles.map(particle => ({ ...particle,
        velocity: [particle.velocity[0] + boost[0],
          particle.velocity[1] + boost[1]] as const })),
      body: { ...input.body, velocity: boost } });
    const shifted = projectParticlesAndDisk2d({ ...input,
      particles: input.particles.map(particle => ({ ...particle,
        position: [particle.position[0] + 1, particle.position[1] - 1] as const })),
      body: { ...input.body, center: [1, -1] },
      pressureSamples: input.pressureSamples.map(sample => ({ ...sample,
        point: [sample.point[0] + 1, sample.point[1] - 1] as const })) });
    expect(boosted.contactParticles).toEqual(baseline.contactParticles);
    expect(shifted.contactParticles).toEqual(baseline.contactParticles);
    for (let axis = 0; axis < 2; axis++) {
      expect(boosted.bodyVelocity[axis] - baseline.bodyVelocity[axis])
        .toBeCloseTo(boost[axis], 10);
      expect(shifted.bodyVelocity[axis]).toBeCloseTo(baseline.bodyVelocity[axis], 10);
      for (let index = 0; index < input.particles.length; index++) {
        expect(boosted.particleVelocity[index][axis] - baseline.particleVelocity[index][axis])
          .toBeCloseTo(boost[axis], 10);
        expect(shifted.particleVelocity[index][axis])
          .toBeCloseTo(baseline.particleVelocity[index][axis], 10);
      }
    }
    expect(boosted.orthogonalEnergyLoss)
      .toBeCloseTo(baseline.orthogonalEnergyLoss, 10);
    expect(shifted.orthogonalEnergyLoss)
      .toBeCloseTo(baseline.orthogonalEnergyLoss, 10);
  });

  it('refuses collinear, crossed, redundant and interior supports explicitly', () => {
    const input = cloud();
    const row = input.pressureSamples[0];
    expect(() => projectParticlesAndDisk2d({ ...input,
      pressureSamples: [row, row] })).toThrow(/redundant constraints/);
    expect(() => projectParticlesAndDisk2d({ ...input,
      pressureSamples: [{ point: [0.25, 0], particleIndices: [0, 1, 2] }] }))
      .toThrow(/crosses or exceeds|rank-deficient/);
    expect(() => projectParticlesAndDisk2d({ ...input,
      particles: [{ position: [0.12, -0.1], mass: 0.25, velocity: [0, 0] },
        { position: [0.18, 0.1], mass: 0.25, velocity: [0, 0] },
        { position: [0.2, 0], mass: 0.25, velocity: [0, 0] }],
      pressureSamples: [{ point: [0.12, 0.1], particleIndices: [0, 1, 2] }],
      supportRadius: 0.2 })).toThrow(/crosses or exceeds/);
    expect(() => projectParticlesAndDisk2d({ ...single([0, 0]) }))
      .toThrow(/inside the rigid disk/);
  });
});
