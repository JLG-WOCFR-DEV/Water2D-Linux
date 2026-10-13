import { describe, expect, it } from 'vitest';
import { solidDiskG2p2d, solidDiskP2g2d } from '../src/next/mpm/solidDiskTransfer2d';
import { projectFluidAndDisk2d } from '../src/next/mpm/jointBodyProjection2d';

const dx = 0.05;
const input = () => ({ nodeWidth: 25, nodeHeight: 25,
  origin: [-0.6, -0.6] as const, dx,
  disk: { center: [0, 0] as const, radius: 0.15 },
  particles: Array.from({ length: 13 * 13 }, (_, index) => {
    const x = (index % 13 - 6) * dx;
    const y = (Math.floor(index / 13) - 6) * dx;
    return { position: [x, y] as const, velocity: [x < 0 ? 0.6 : -0.1, 0.08 * y] as const,
      mass: 0.25 };
  }).filter(particle => Math.hypot(...particle.position) >= 0.175),
});

describe('RF-24 solid-aware quadratic transfer', () => {
  it('keeps all water mass and both momentum components outside the disk', () => {
    const fixture = input();
    const transfer = solidDiskP2g2d(fixture);
    expect(transfer).toEqual(solidDiskP2g2d(fixture));
    expect(transfer.clippedParticles).toBeGreaterThan(0);
    expect(transfer.minimumStencilNodes).toBeGreaterThanOrEqual(3);
    expect(transfer.interiorNodalMass).toBe(0);
    expect(transfer.nodeMassTotal).toBeCloseTo(transfer.mass, 10);
    expect(transfer.momentumResidual.every(value => Math.abs(value) < 1e-12)).toBe(true);
    expect(transfer.maximumFirstMomentErrorMetres).toBeLessThan(1e-12);
    expect(transfer.maximumWeightChange).toBeGreaterThan(0);
    const clippedIndex = transfer.stencils.findIndex(stencil => stencil.length < 9);
    const particle = fixture.particles[clippedIndex];
    const isolated = solidDiskP2g2d({ ...fixture, particles: [{ ...particle,
      velocity: [1, -0.4] }] });
    expect(Math.abs(isolated.orbitalAngularMomentumResidual)).toBeLessThan(1e-12);
    expect(transfer.nodeMass.every(value => value >= 0)).toBe(true);
    for (const [index, stencil] of transfer.stencils.entries()) {
      expect(stencil.reduce((sum, entry) => sum + entry.weight, 0)).toBeCloseTo(1, 12);
      const centroid = stencil.reduce((sum, entry) => [
        sum[0] + entry.weight * (fixture.origin[0] + entry.node % fixture.nodeWidth * dx),
        sum[1] + entry.weight * (fixture.origin[1]
          + Math.floor(entry.node / fixture.nodeWidth) * dx),
      ] as const, [0, 0] as readonly [number, number]);
      expect(centroid[0]).toBeCloseTo(fixture.particles[index].position[0], 12);
      expect(centroid[1]).toBeCloseTo(fixture.particles[index].position[1], 12);
      expect(stencil.every(entry => entry.weight >= 0)).toBe(true);
    }
  });

  it('retains particle + body linear momentum after joint projection and PIC gather', () => {
    const fixture = input();
    const transfer = solidDiskP2g2d(fixture);
    const fluidCells = new Uint8Array((fixture.nodeWidth - 1) * (fixture.nodeHeight - 1));
    for (let y = 0; y < fixture.nodeHeight - 1; y++) for (let x = 0; x < fixture.nodeWidth - 1; x++) {
      const corners = [y * fixture.nodeWidth + x, y * fixture.nodeWidth + x + 1,
        (y + 1) * fixture.nodeWidth + x, (y + 1) * fixture.nodeWidth + x + 1];
      const cx = fixture.origin[0] + (x + 0.5) * dx;
      const cy = fixture.origin[1] + (y + 0.5) * dx;
      if (Math.hypot(cx, cy) >= fixture.disk.radius
        && Math.max(Math.abs(cx), Math.abs(cy)) < 0.35
        && corners.every(node => transfer.nodeMass[node] > 0)) {
        fluidCells[y * (fixture.nodeWidth - 1) + x] = 1;
      }
    }
    const body = { center: fixture.disk.center, radius: fixture.disk.radius,
      mass: 2, velocity: [0, 0] as const };
    const result = projectFluidAndDisk2d({ ...fixture, nodeMass: transfer.nodeMass,
      nodeVelocity: transfer.nodeVelocity, fluidCells, body,
      contactBand: dx, tolerance: 1e-9 });
    const gathered = solidDiskG2p2d(fixture, transfer, result.nodeVelocity);
    expect(result.fluidCells).toBeGreaterThan(20);
    expect(result.contactNodes).toBeGreaterThan(8);
    expect(result.maximumDivergence).toBeLessThan(1e-8);
    expect(result.maximumNormalSlip).toBeLessThan(1e-8);
    expect(gathered.momentumResidual.every(value => Math.abs(value) < 1e-12)).toBe(true);
    for (let axis = 0; axis < 2; axis++) {
      const before = fixture.particles.reduce((sum, particle) =>
        sum + particle.mass * particle.velocity[axis], 0);
      const after = fixture.particles.reduce((sum, particle, index) =>
        sum + particle.mass * gathered.velocities[index][axis], body.mass * result.bodyVelocity[axis]);
      expect(after).toBeCloseTo(before, 9);
    }
  });

  it('rejects a particle center inside the body rather than silently transferring it', () => {
    const fixture = input();
    expect(() => solidDiskP2g2d({ ...fixture, particles: [...fixture.particles,
      { position: [0, 0], velocity: [0, 0], mass: 0.25 }] }))
      .toThrow(/occupies the rigid disk/);
  });

  it('rejects a near-solid boundary when positive grid weights cannot span it', () => {
    const fixture = input();
    expect(() => solidDiskP2g2d({ ...fixture, particles: [{
      position: [0.149, 0.02], velocity: [1, -0.4], mass: 0.25,
    }] })).toThrow(/no positive stencil/);
  });

  it('uses a feasible triangle near a half-cell instead of declaring a false geometric refusal', () => {
    const fixture = input();
    for (const x of [0.12499999, 0.1249999, 0.125]) {
      const transfer = solidDiskP2g2d({ ...fixture, particles: [{
        position: [x, 0.1], velocity: [1, -0.4], mass: 0.25,
      }] });
      expect(transfer.nodeMassTotal).toBeCloseTo(0.25, 12);
      expect(transfer.interiorNodalMass).toBe(0);
      expect(transfer.maximumFirstMomentErrorMetres).toBeLessThan(1e-10);
      expect(Math.abs(transfer.orbitalAngularMomentumResidual)).toBeLessThan(1e-10);
      expect(transfer.stencils[0].every(entry => entry.weight >= 0)).toBe(true);
      if (x < 0.125) expect(transfer.triangleFallbackCorrections).toBe(1);
    }
  });

  it('preserves uniform translation and energy through P2G, joint projection and PIC', () => {
    const fixture = input();
    const particles = fixture.particles.map(particle => ({ ...particle,
      velocity: [1, 0] as const }));
    const moving = { ...fixture, particles };
    const transfer = solidDiskP2g2d(moving);
    const fluidCells = new Uint8Array((fixture.nodeWidth - 1) * (fixture.nodeHeight - 1));
    for (let y = 0; y < fixture.nodeHeight - 1; y++) for (let x = 0; x < fixture.nodeWidth - 1; x++) {
      const corners = [y * fixture.nodeWidth + x, y * fixture.nodeWidth + x + 1,
        (y + 1) * fixture.nodeWidth + x, (y + 1) * fixture.nodeWidth + x + 1];
      const cx = fixture.origin[0] + (x + 0.5) * dx;
      const cy = fixture.origin[1] + (y + 0.5) * dx;
      if (Math.hypot(cx, cy) >= fixture.disk.radius
        && Math.max(Math.abs(cx), Math.abs(cy)) < 0.35
        && corners.every(node => transfer.nodeMass[node] > 0)) {
        fluidCells[y * (fixture.nodeWidth - 1) + x] = 1;
      }
    }
    const body = { center: fixture.disk.center, radius: fixture.disk.radius,
      mass: 2, velocity: [1, 0] as const };
    const projected = projectFluidAndDisk2d({ ...fixture,
      nodeMass: transfer.nodeMass, nodeVelocity: transfer.nodeVelocity,
      fluidCells, body, contactBand: dx, tolerance: 1e-9 });
    const gathered = solidDiskG2p2d(moving, transfer, projected.nodeVelocity);
    expect(projected.contactNodes).toBeGreaterThan(8);
    expect(projected.iterations).toBe(0);
    expect(projected.bodyVelocity[0]).toBeCloseTo(1, 12);
    expect(projected.bodyVelocity[1]).toBeCloseTo(0, 12);
    for (const velocity of gathered.velocities) {
      expect(velocity[0]).toBeCloseTo(1, 12);
      expect(velocity[1]).toBeCloseTo(0, 12);
    }
    const energy = 0.5 * body.mass * (projected.bodyVelocity[0] ** 2
      + projected.bodyVelocity[1] ** 2)
      + particles.reduce((sum, particle, index) => sum + 0.5 * particle.mass
        * (gathered.velocities[index][0] ** 2 + gathered.velocities[index][1] ** 2), 0);
    expect(energy).toBeCloseTo(0.5 * (transfer.mass + body.mass), 10);
  });
});
