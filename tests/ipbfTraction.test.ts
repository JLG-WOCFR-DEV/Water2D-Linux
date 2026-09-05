import { describe, expect, it } from 'vitest';
import { evaluateIpbfTractionCandidate } from '../scripts/ipbfTractionCore.mjs';

const environment = {
  browser: '151.0.0', executable: '/usr/bin/chromium', headed: true, software: false,
  viewport: '960x540@1', adapter: { vendor: 'nvidia', architecture: 'pascal' },
};

interface VariantOptions {
  solver: 'pbf' | 'ipbf';
  interior: boolean;
  damping: boolean;
  clump?: number;
  compressed?: number;
  nearest?: number;
  spatialCv?: number;
  energy?: number;
  speed?: number;
  stiffness?: number;
  strainRecovery?: number;
  strainExcursion?: number;
  density?: number;
  domain?: boolean;
}

const report = (options: VariantOptions) => ({
  environment,
  scenes: [{
    id: 'gpu-traction-3d-pbf', succeeded: options.domain === false ? 0 : 3, failed: options.domain === false ? 3 : 0,
    runs: Array.from({ length: 3 }, (_, index) => ({
      index,
      ok: options.domain !== false,
      solver: options.solver,
      constraintIterations: 3,
      adaptiveIterations: false,
      jacobiPingPong: false,
      ipbfInteriorTension: options.interior,
      ipbfDamping: options.damping,
      gpuTraction: {
        steps: 240, particles: 4096, dt: 1 / 120, imposedAxialStrain: 0.2,
        isolatedForces: { gravity: 0, vorticity: 0, cohesion: 0, initialVelocity: 0 },
        initial: { particleCount: 4096, axialStrain: 0.2, interiorMeanDensityRatio: 0.825 },
        final: { particleCount: 4096, interiorMeanDensityRatio: options.density ?? 0.825 },
        samples: Array.from({ length: 20 }, () => ({})),
        failures: options.domain === false ? ['hors domaine'] : [],
        curve: {
          points: [{ axialStrain: 0.2 }, { axialStrain: 0.2 + (options.strainExcursion ?? 0) }],
          finalAxialStrain: 0.2 - (options.strainRecovery ?? 0),
          strainRecovery: options.strainRecovery ?? 0,
          effectiveSpecificStiffness: options.stiffness ?? 0,
          peakKineticEnergyPerParticle: options.energy ?? 0,
          maximumSevereClumpRatio: options.clump ?? 0,
          maximumCompressedPairRatio: options.compressed ?? 0,
          minimumNearestNeighborP05: options.nearest ?? 16,
          maximumNearestNeighborCv: options.spatialCv ?? 0,
          maximumParticleSpeed: options.speed ?? 0,
          finite: true,
          countConserved: true,
          domainConserved: options.domain !== false,
        },
      },
    })),
  }],
});

const pbf = () => report({
  solver: 'pbf', interior: false, damping: false, clump: 0.05, compressed: 0.1,
  nearest: 10, spatialCv: 0.1, energy: 100, speed: 50, stiffness: 2, density: 1.02,
});
const clamped = () => report({ solver: 'ipbf', interior: false, damping: true });

describe('gate de traction IPBF', () => {
  it('accepte un cœur signé qui améliore la densité sans traction instable', () => {
    const result = evaluateIpbfTractionCandidate({
      pbfReport: pbf(),
      clampedReport: clamped(),
      interiorReport: report({
        solver: 'ipbf', interior: true, damping: true, clump: 0.05, compressed: 0.1,
        nearest: 12, spatialCv: 0.1, energy: 150, speed: 80, stiffness: 1,
        strainRecovery: 0.01, strainExcursion: 0.02, density: 0.98,
      }),
    });
    expect(result.decision).toMatchObject({ passed: true, recommendation: 'accept-ipbf-interior-tension' });
    expect(result.gates).toMatchObject({ candidateDensityBenefit: true, candidatePhysicalIntegrity: true });
  });

  it('rejette agrégation, énergie et sortie de domaine malgré le gain de densité', () => {
    const result = evaluateIpbfTractionCandidate({
      pbfReport: pbf(),
      clampedReport: clamped(),
      interiorReport: report({
        solver: 'ipbf', interior: true, damping: true, clump: 0.48, compressed: 0.74,
        nearest: 1.8, spatialCv: 0.62, energy: 12_000, speed: 2_000, stiffness: 8,
        strainRecovery: -0.09, strainExcursion: 0.12, density: 1.03, domain: false,
      }),
    });
    expect(result.decision.recommendation).toBe('keep-density-clamp');
    expect(result.gates).toMatchObject({
      candidateDensityBenefit: true,
      candidatePhysicalIntegrity: false,
      candidateSevereClumping: false,
      candidateEnergyBoundedVsPbf: false,
    });
    expect(result.variants.interior.summaries.strainRecovery).toMatchObject({
      count: 3,
      p50: -0.09,
    });
  });
});
