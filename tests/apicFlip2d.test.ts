import { describe, expect, it } from 'vitest';
import { ApicFlip2D, type ParticleGridTransfer2D } from '../src/apicFlip2d';

const makeSolver = (transfer: ParticleGridTransfer2D = 'apic') => new ApicFlip2D({
  container: { minX: -5, maxX: 5, minY: -4, openTopY: 4, paddingCellsX: 4, paddingCellsTop: 8 },
  cellSize: 0.5,
  particleRadius: 0.15,
  particleCapacity: 1024,
  transfer,
  pressureIterations: 30,
  particleSeparationIterations: 1,
  gravityY: -9.81,
});

const lattice = (columns: number, rows: number, spacing: number) => {
  const positions = new Float64Array(columns * rows * 2);
  const velocities = new Float64Array(positions.length);
  let particle = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++, particle++) {
      positions[particle * 2] = -2 + column * spacing;
      positions[particle * 2 + 1] = -1.5 + row * spacing;
    }
  }
  return { positions, velocities, particleCount: columns * rows };
};

describe('oracle APIC/PIC/FLIP 2D', () => {
  it('conserve quantité de mouvement et moment angulaire sur un aller-retour APIC affine', () => {
    const solver = makeSolver('apic');
    solver.loadParticles(lattice(12, 10, 0.3));
    solver.setRigidRotation(2.5, -0.35, -0.15);
    const result = solver.measureTransferRoundTrip();

    expect(result.finite).toBe(true);
    expect(result.transfer).toBe('apic');
    expect(result.particleCount).toBe(120);
    expect(result.relativeLinearMomentumError).toBeLessThan(1e-10);
    expect(result.relativeAngularMomentumError).toBeLessThan(1e-10);
    expect(Math.abs(result.relativeKineticEnergyChange)).toBeLessThan(1e-10);
  });

  it.each<ParticleGridTransfer2D>(['apic', 'pic', 'flip'])(
    'attribue l’audit de transfert au mode %s réellement exécuté',
    transfer => {
      const solver = makeSolver(transfer);
      solver.loadParticles(lattice(12, 10, 0.3));
      solver.setRigidRotation(2.5, -0.35, -0.15);
      const result = solver.measureTransferRoundTrip();
      expect(result).toMatchObject({ transfer, particleCount: 120, finite: true });
    },
  );

  it.each<ParticleGridTransfer2D>(['apic', 'pic', 'flip'])('reste fini et conservatif en mode %s', transfer => {
    const solver = makeSolver(transfer);
    solver.loadParticles(lattice(20, 12, 0.3));
    solver.run(80, 1 / 120);
    const state = solver.getPhysicalState();

    expect(state.particleCount).toBe(240);
    expect(state.totalMass).toBe(240);
    expect(state.finite).toBe(true);
    expect(state.outsideDomain).toBe(0);
    expect(state.gridDivergence.fluidCellCount).toBeGreaterThan(0);
    expect(state.gridDivergence.meanAbsolute).toBeLessThan(1);
    expect(state.maximumBoundaryOvershoot).toBe(0);
    expect(state.mechanicalEnergy).toBe(state.kineticEnergy + state.potentialEnergy);
    expect(state.gridVorticity.fluidCellCount).toBeGreaterThan(0);
    expect(state.gridVorticity.rms).toBeGreaterThanOrEqual(0);
    expect(state.particleVelocityNoise.particleCount).toBe(240);
    expect(state.particleVelocityNoise.relativeKineticEnergy).toBeGreaterThanOrEqual(0);
  });

  it('est déterministe à état et paramètres identiques', () => {
    const run = () => {
      const solver = makeSolver('apic');
      solver.loadParticles(lattice(16, 10, 0.3));
      solver.run(40, 1 / 120);
      return solver.exportParticles();
    };
    const first = run();
    const second = run();
    expect(Array.from(first.positions)).toEqual(Array.from(second.positions));
    expect(Array.from(first.velocities)).toEqual(Array.from(second.velocities));
    expect(Array.from(first.affine)).toEqual(Array.from(second.affine));
  });

  it('laisse une particule éjectée voler au-delà de la grille auxiliaire sans mur caché', () => {
    const solver = new ApicFlip2D({
      container: { minX: -2, maxX: 2, minY: -2, openTopY: 2, paddingCellsX: 2, paddingCellsTop: 2 },
      cellSize: 0.5,
      particleRadius: 0.1,
      particleCapacity: 1,
      gravityX: 0,
      gravityY: 0,
      particleSeparationIterations: 0,
    });
    const initialY = solver.maximumY + 1;
    solver.loadParticles({ positions: [0, initialY], velocities: [1, 2], particleCount: 1 });
    solver.step(0.25);
    const particles = solver.exportParticles();
    const state = solver.getPhysicalState();

    expect(particles.positions[0]).toBeCloseTo(0.25, 12);
    expect(particles.positions[1]).toBeCloseTo(initialY + 0.5, 12);
    expect(state).toMatchObject({
      particleCount: 1,
      totalMass: 1,
      finite: true,
      outsideDomain: 0,
      escapedOpenTop: 1,
    });
  });

  it('ferme explicitement le plafond seulement lorsque le contrat le demande', () => {
    const solver = new ApicFlip2D({
      container: {
        minX: -2,
        maxX: 2,
        minY: -2,
        openTopY: 2,
        closedTop: true,
        paddingCellsX: 2,
        paddingCellsTop: 2,
      },
      cellSize: 0.5,
      particleRadius: 0.1,
      particleCapacity: 1,
      gravityX: 0,
      gravityY: 0,
      particleSeparationIterations: 0,
    });
    solver.loadParticles({ positions: [0, 1.85], velocities: [0, 2], particleCount: 1 });
    solver.step(0.25);
    const particles = solver.exportParticles();
    const state = solver.getPhysicalState();

    expect(particles.positions[1]).toBeCloseTo(1.9, 12);
    expect(particles.velocities[1]).toBe(0);
    expect(state).toMatchObject({ outsideDomain: 0, escapedOpenTop: 0, maximumBoundaryOvershoot: 0 });
  });
});
