import { describe, expect, it } from 'vitest';
import { CROSS_PROJECT_COMMON_SCENE, createCommonSceneState } from '../scripts/crossProjectBenchmarkCore.mjs';
import {
  APIC_BENCHMARK_DEFAULTS_2D,
  runApicCommonSceneLongRun2D,
  runApicCommonSceneWindow2D,
  runApicTransferAudit2D,
  type ApicCommonScene2D,
} from '../src/apicBenchmark2d';

const scene = CROSS_PROJECT_COMMON_SCENE as unknown as ApicCommonScene2D;

describe('contrat benchmark APIC 2D', () => {
  it('verrouille la configuration inspirée de la scène APIC Jean Timex', () => {
    expect(APIC_BENCHMARK_DEFAULTS_2D).toEqual({
      transfer: 'apic',
      pressureIterations: 60,
      particleSeparationIterations: 2,
      overRelaxation: 1.7,
      driftCompensation: 0,
      flipRatio: 0.95,
      damping: 1,
    });
  });

  it('conserve les moments sur le transfert affine de la scène commune complète', () => {
    const state = createCommonSceneState();
    const audit = runApicTransferAudit2D(state, scene);
    expect(audit).toMatchObject({
      reference: 'interior-affine-lattice-v1',
      transfer: 'apic',
    });
    expect(audit.finite).toBe(true);
    expect(audit.particleCount).toBe(scene.particleCount);
    expect(audit.relativeLinearMomentumError).toBeLessThan(1e-10);
    expect(audit.relativeAngularMomentumError).toBeLessThan(1e-10);
    expect(Math.abs(audit.relativeKineticEnergyChange)).toBeLessThan(1e-10);
  });

  it('exécute la scène commune sans perte de masse ni sortie latérale/basse', () => {
    const state = createCommonSceneState();
    const result = runApicCommonSceneWindow2D(state, scene, 2, 8, {
      pressureIterations: 20,
      particleSeparationIterations: 1,
    });
    expect(result.initial.particleCount).toBe(scene.particleCount);
    expect(result.final).toMatchObject({
      particleCount: scene.particleCount,
      totalMass: scene.particleCount,
      finite: true,
      outsideDomain: 0,
    });
    expect(result.positions).toHaveLength(scene.particleCount * 2);
    expect(result.velocities).toHaveLength(scene.particleCount * 2);
    expect(result.solverWallMs).toBeGreaterThan(0);
  });

  it('échantillonne une trajectoire continue sans réinitialiser entre checkpoints', () => {
    const state = createCommonSceneState();
    const result = runApicCommonSceneLongRun2D(state, scene, 20, 6, {
      pressureIterations: 10,
      particleSeparationIterations: 1,
    });
    expect(result.totalSteps).toBe(20);
    expect(result.checkpoints.map(checkpoint => checkpoint.step)).toEqual([0, 6, 12, 18, 20]);
    expect(result.checkpoints.every((checkpoint, index, checkpoints) => (
      index === 0 || checkpoint.cumulativeWallMs >= checkpoints[index - 1].cumulativeWallMs
    ))).toBe(true);
    expect(result.checkpoints.every(checkpoint => checkpoint.physical.finite)).toBe(true);
    expect(result.checkpoints.at(-1)?.physical.particleCount).toBe(scene.particleCount);
    expect(result.positions).toHaveLength(scene.particleCount * 2);
    expect(result.velocities).toHaveLength(scene.particleCount * 2);
  });
});
