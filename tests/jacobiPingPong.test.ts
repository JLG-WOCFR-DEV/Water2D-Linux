import { describe, expect, it } from 'vitest';
import { evaluateJacobiPingPongCandidate } from '../scripts/jacobiPingPongCore.mjs';

const environment = {
  browser: '151', executable: '/usr/bin/chromium', headed: true, software: false,
  adapter: { vendor: 'nvidia', architecture: 'pascal' },
};

const passes = (pingPong: boolean) => Object.fromEntries([
  'lambda', 'lambda#2', 'lambda#3', 'deltaCalc', 'deltaCalc#2', 'deltaCalc#3',
  ...(pingPong ? [] : ['deltaApply', 'deltaApply#2', 'deltaApply#3']),
].map(name => [name, { p50: 0.1 }]));

const cross = (pingPong: boolean, p95: number, core = 0.3, surface = 0.2) => ({
  environment,
  contract: { passed: true },
  implementations: {
    water2d: {
      adapter: environment.adapter,
      runtime: {
        jacobiPingPong: pingPong,
        constraintIterations: 3,
        adaptiveIterations: false,
        commonScene: { jacobiPingPongParity: pingPong ? { passed: true } : null },
      },
    },
  },
  comparison: { commonScene: { steadyState: {
    windowCount: 30,
    water2dSolverWallMs: { p50: p95 - 2, p95 },
    water2dGpuPassTiming: { totalGpuMs: { p50: p95 / 100 }, passes: passes(pingPong) },
    jeanTimexSolverWallMs: { p50: 486 },
    water2dQuality: {
      coreAbsoluteRelativeErrorP95: { p95: core },
      surfaceAbsoluteRelativeErrorP95: { p95: surface },
    },
  } } },
});

const longrun = (pingPong: boolean, density = 0.22) => ({
  environment: { ...environment, jacobiPingPongRequested: pingPong },
  scenes: ['rest', 'dam-break', 'rotation', 'impact'].map(name => ({
    id: `gpu-longrun-${name}-3d-pbf`, succeeded: 1, failed: 0,
    runs: [{ ok: true, jacobiPingPong: pingPong, constraintIterations: 3, adaptiveIterations: false, gpuLongrun: {
      jacobiPingPong: pingPong, constraintIterations: 3, adaptiveIterations: false,
      steps: 10_000, particles: 6_000, runtimeMs: pingPong ? 9_800 : 10_000,
      finite: true, countConserved: true, failures: [],
      densityPostProjectionInteriorMeanAbsoluteRelativeError: { p95: density },
    } }],
  })),
});

describe('gate A/B du ping-pong Jacobi', () => {
  it('accepte une réduction p95 de 8 % avec parité, trois corrections et long-runs conservatifs', () => {
    const result = evaluateJacobiPingPongCandidate({
      baselineCross: cross(false, 100),
      candidateCross: cross(true, 90, 0.31, 0.21),
      baselineLongrun: longrun(false),
      candidateLongrun: longrun(true, 0.23),
    });
    expect(result.decision).toMatchObject({ passed: true, recommendation: 'accept-jacobi-ping-pong' });
    expect(result.gates).toMatchObject({ dispatchGraph: true, candidateParity: true, wallP95Gain: true });
  });

  it('rejette une variante équivalente dont le gain p95 reste sous 8 %', () => {
    const result = evaluateJacobiPingPongCandidate({
      baselineCross: cross(false, 100),
      candidateCross: cross(true, 98),
      baselineLongrun: longrun(false),
      candidateLongrun: longrun(true),
    });
    expect(result.decision.recommendation).toBe('keep-legacy-delta-apply');
    expect(result.gates).toMatchObject({ dispatchGraph: true, wallP95Gain: false });
    expect(result.decision.reasons).toContain('gain p95 mur inférieur à 8 %');
  });
});
