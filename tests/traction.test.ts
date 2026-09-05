import { describe, expect, it } from 'vitest';
import {
  TRACTION_PARTICLE_COUNT_3D,
  analyzeTractionState3D,
  createTractionLattice3D,
  summarizeTractionCurve3D,
} from '../src/traction';

describe('contrat de traction IPBF', () => {
  it('construit un cube 16³ étiré de 20 % et immobile', () => {
    const lattice = createTractionLattice3D();
    const diagnostics = analyzeTractionState3D(lattice.positions, lattice.velocities, {
      particleCount: lattice.particleCount,
      restSpacing: lattice.restSpacing,
      referenceSeparation: lattice.referenceSeparation,
    });
    expect(lattice.particleCount).toBe(TRACTION_PARTICLE_COUNT_3D);
    expect(diagnostics.axialStrain).toBeCloseTo(0.2, 5);
    expect(diagnostics.relativeVelocity).toBe(0);
    expect(diagnostics.kineticEnergy).toBe(0);
    expect(diagnostics.severeClumpRatio).toBe(0);
    expect(diagnostics.nearestNeighborP50).toBeCloseTo(16, 5);
    expect(diagnostics.interiorParticleCount).toBeGreaterThan(0);
    expect(diagnostics.underdenseInteriorRatio).toBe(1);
  });

  it('détecte une paire effondrée sans masquer la finitude', () => {
    const lattice = createTractionLattice3D(4);
    lattice.positions.set(lattice.positions.subarray(4, 8), 0);
    const diagnostics = analyzeTractionState3D(lattice.positions, lattice.velocities, {
      particleCount: lattice.particleCount,
      restSpacing: lattice.restSpacing,
      referenceSeparation: lattice.referenceSeparation,
    });
    expect(diagnostics.finitePositions).toBe(true);
    expect(diagnostics.nearestNeighborMinimum).toBe(0);
    expect(diagnostics.severeClumpRatio).toBeGreaterThan(0);
  });

  it('dérive réaction, raideur, énergie et récupération depuis la courbe', () => {
    const lattice = createTractionLattice3D(4);
    const initial = analyzeTractionState3D(lattice.positions, lattice.velocities, {
      particleCount: lattice.particleCount,
      restSpacing: lattice.restSpacing,
      referenceSeparation: lattice.referenceSeparation,
    });
    const movingVelocities = lattice.velocities.slice();
    for (let i = 0; i < lattice.particleCount; i++) {
      movingVelocities[i * 4] = lattice.positions[i * 4] < 0 ? 0.5 : -0.5;
    }
    const moving = analyzeTractionState3D(lattice.positions, movingVelocities, {
      particleCount: lattice.particleCount,
      restSpacing: lattice.restSpacing,
      referenceSeparation: lattice.referenceSeparation,
    });
    const curve = summarizeTractionCurve3D([
      { step: 0, diagnostics: initial },
      { step: 1, diagnostics: moving },
    ], 1);
    expect(curve.peakInwardReaction).toBeCloseTo(1, 6);
    expect(curve.effectiveSpecificStiffness).toBeGreaterThan(0);
    expect(curve.peakKineticEnergyPerParticle).toBeCloseTo(0.125, 6);
    expect(curve.finite).toBe(true);
    expect(curve.countConserved).toBe(true);
  });
});
