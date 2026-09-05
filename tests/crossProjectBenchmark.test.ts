import { describe, expect, it } from 'vitest';
import {
  CROSS_PROJECT_COMMON_SCENE,
  CROSS_PROJECT_PARTICLE_COUNT,
  compareCommonSceneStates,
  createCommonSceneState,
  createCrossProjectReport,
  instrumentJeanTimexModule,
  summarizeCommonSceneState,
  summarizeCommonSceneWindowQuality,
  summarizeGpuPassSamples,
  summarizePresentationFrames,
  validateCrossProjectRun,
} from '../scripts/crossProjectBenchmarkCore.mjs';

const validRun = (project: string) => ({
  project,
  pageErrors: [],
  consoleErrors: [],
  deviceLost: null,
  canvas: { width: 1280, height: 720 },
  visual: { nonBlackPct: 95, lumaStddev: 18 },
  runtime: { particleCount: CROSS_PROJECT_PARTICLE_COUNT },
  adapter: { vendor: 'nvidia', architecture: 'pascal' },
  presentationFrameTiming: summarizePresentationFrames([16, 17, 18]),
});

describe('benchmark croisé Water2D / Jean Timex', () => {
  it('résume les intervalles de présentation sans inventer un ratio solveur', () => {
    const report = createCrossProjectReport({
      environment: {},
      revisions: {},
      water2d: validRun('water2d'),
      jeanTimex: validRun('jeantimex/fluid'),
    });
    expect(report.contract.passed).toBe(true);
    expect(report.comparison.speedRatio).toBeNull();
    expect(report.comparison.speedRatioReason).toContain('solveur');
    expect(report.comparison.physicsRatio).toBeNull();
  });

  it('échoue si les populations runtime diffèrent', () => {
    const jean = validRun('jeantimex/fluid');
    jean.runtime.particleCount = CROSS_PROJECT_PARTICLE_COUNT + 1;
    const report = createCrossProjectReport({
      environment: {}, revisions: {}, water2d: validRun('water2d'), jeanTimex: jean,
    });
    expect(report.contract.sameParticleCount).toBe(false);
    expect(report.contract.passed).toBe(false);
  });

  it('rejette une capture uniforme, une perte de device ou une erreur page', () => {
    expect(validateCrossProjectRun({
      ...validRun('bad'),
      visual: { nonBlackPct: 100, lumaStddev: 0 },
      deviceLost: { reason: 'destroyed' },
      pageErrors: ['boom'],
    }).reasons).toEqual(expect.arrayContaining([
      expect.stringContaining('erreurs page'),
      expect.stringContaining('device perdu'),
      expect.stringContaining('uniforme'),
    ]));
  });

  it('instrumente seulement les modules Jean nécessaires au readback et au profilage', () => {
    const main = instrumentJeanTimexModule(
      'http://local/fluid/src/sph/2d/webgpu/main.ts?t=1',
      'const guiState = { paused: false, };\nsimulation = new FluidSimulation(device, context, canvas, config, format);\nsimulation!.render();',
    );
    expect(main.instrumented).toBe(true);
    expect(main.body).toContain('window.__jeanSimulation = simulation');
    expect(main.body).toContain('paused: true');
    expect(main.body).toContain('if (!window.__jeanBenchmarkActive) simulation!.render()');

    const buffers = instrumentJeanTimexModule(
      'http://local/fluid/src/sph/2d/webgpu/simulation_buffers.ts',
      `this.positions = this.createBufferFromArray(
      spawn.positions,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    );`,
    );
    expect(buffers.body).toContain('GPUBufferUsage.COPY_SRC');
    const webgpuUtils = instrumentJeanTimexModule(
      'http://local/fluid/src/sph/2d/webgpu/webgpu_utils.ts',
      'const device = await adapter.requestDevice();',
    );
    expect(webgpuUtils.kind).toBe('timestamp-query');
    expect(webgpuUtils.body).toContain("adapter.features.has('timestamp-query')");
    expect(webgpuUtils.body).toContain('requiredFeatures: benchmarkFeatures');
    const integrate = instrumentJeanTimexModule(
      'http://local/fluid/src/sph/2d/webgpu/shaders/integrate.wgsl',
      `if (edgeDstY <= 0.0) {
    pos.y = halfBounds.y * sign(pos.y);
    vel.y = -vel.y * params.collisionDamping;
  }
  if (edgeDstX <= 0.0) {`,
    );
    expect(integrate.kind).toBe('open-top-boundary');
    expect(integrate.body).toContain('pos.y <= -halfBounds.y');
    expect(integrate.body).toContain('edgeDstX <= 0.0 && pos.y <= halfBounds.y');
    const viteRawIntegrate = instrumentJeanTimexModule(
      'http://local/fluid/src/sph/2d/webgpu/shaders/integrate.wgsl?raw',
      `export default ${JSON.stringify(`if (edgeDstY <= 0.0) {
    pos.y = halfBounds.y * sign(pos.y);
    vel.y = -vel.y * params.collisionDamping;
  }
  if (edgeDstX <= 0.0) {`)}\n//# sourceMappingURL=data:application/json;base64,e30=`,
    );
    const rawLiteral = viteRawIntegrate.body.match(/^export default ("(?:\\.|[^"\\])*")/)?.[1] || '""';
    expect(JSON.parse(rawLiteral)).toContain('pos.y <= -halfBounds.y');
    expect(viteRawIntegrate.body).toContain('sourceMappingURL');
    expect(instrumentJeanTimexModule('/unrelated.ts', 'x').instrumented).toBe(false);
  });

  it('agrège les timestamps GPU par passe sans mélanger les fenêtres non supportées', () => {
    const summary = summarizeGpuPassSamples([
      {
        gpuTimestampSupported: true,
        gpuPassTimings: [{ name: 'density', ms: 2 }, { name: 'pressure', ms: 3 }],
      },
      {
        gpuTimestampSupported: true,
        gpuPassTimings: [{ name: 'density', ms: 4 }, { name: 'pressure', ms: 5 }],
      },
      { gpuTimestampSupported: false, gpuPassTimings: [{ name: 'density', ms: 100 }] },
    ]);
    expect(summary).toMatchObject({
      supported: true,
      sampledWindows: 2,
      totalGpuMs: { count: 2, p50: 7 },
      passes: {
        density: { count: 2, p50: 3 },
        pressure: { count: 2, p50: 4 },
      },
    });
  });

  it('agrège la qualité de chaque fenêtre établie hors chronométrage', () => {
    const quality = summarizeCommonSceneWindowQuality([
      {
        finite: true, outsideDomain: 0, escapedOpenTop: 3,
        densityRelativeError: {
          core: { absoluteRelativeError: { p95: 0.08 } },
          surface: { absoluteRelativeError: { p95: 0.22 } },
        },
      },
      {
        finite: true, outsideDomain: 0, escapedOpenTop: 5,
        densityRelativeError: {
          core: { absoluteRelativeError: { p95: 0.1 } },
          surface: { absoluteRelativeError: { p95: 0.24 } },
        },
      },
    ]);
    expect(quality).toMatchObject({
      windowCount: 2,
      finiteAll: true,
      outsideDomain: { max: 0 },
      escapedOpenTop: { p50: 4 },
      coreAbsoluteRelativeErrorP95: { p50: 0.09, p95: 0.099 },
      surfaceAbsoluteRelativeErrorP95: { p50: 0.23, p95: 0.239 },
    });
  });

  it('génère la scène homologuée et calibre le cœur avec le noyau commun', () => {
    const state = createCommonSceneState();
    const summary = summarizeCommonSceneState(state);
    expect(state.particleCount).toBe(CROSS_PROJECT_PARTICLE_COUNT);
    expect(summary.particleCount).toBe(CROSS_PROJECT_PARTICLE_COUNT);
    expect(summary.finite).toBe(true);
    expect(summary.outsideDomain).toBe(0);
    expect(summary.maximumBoundaryOvershoot).toBe(0);
    expect(summary.densityRelativeError.core.particleCount).toBeGreaterThan(2_000);
    expect(Math.abs(summary.densityRelativeError.core.signedRelativeError.p50)).toBeLessThan(1e-5);
    expect(summary.densityDefinition).toBe(CROSS_PROJECT_COMMON_SCENE.densityKernel);
  });

  it('publie la profondeur d’un dépassement de paroi au lieu d’un simple booléen', () => {
    const state = createCommonSceneState();
    state.positions[0] = CROSS_PROJECT_COMMON_SCENE.bounds.width * 0.5 + 0.03;
    const summary = summarizeCommonSceneState(state);
    expect(summary.outsideDomain).toBe(1);
    expect(summary.maximumBoundaryOvershoot).toBeCloseTo(0.03, 5);
  });

  it('détecte une divergence de l’état initial commun', () => {
    const reference = createCommonSceneState();
    const same = createCommonSceneState();
    expect(compareCommonSceneStates(reference, same).passed).toBe(true);
    same.positions[17] += 1e-3;
    const comparison = compareCommonSceneStates(reference, same);
    expect(comparison.passed).toBe(false);
    expect(comparison.maxPositionDelta).toBeGreaterThan(1e-4);
  });

  it('exige l’identité initiale et le pas fixe en mode homologué', () => {
    const commonScene = {
      initialInjection: { passed: true },
      final: { finite: true, outsideDomain: 0 },
      timing: {
        dt: CROSS_PROJECT_COMMON_SCENE.timestep,
        steps: CROSS_PROJECT_COMMON_SCENE.measuredSteps,
        simulatedSeconds: CROSS_PROJECT_COMMON_SCENE.measuredSteps * CROSS_PROJECT_COMMON_SCENE.timestep,
        solverWallMs: 12,
        particleStepsPerSecond: 1_000,
      },
    };
    const water = { ...validRun('water2d'), runtime: { particleCount: CROSS_PROJECT_PARTICLE_COUNT, commonScene } };
    const jean = { ...validRun('jean'), runtime: { particleCount: CROSS_PROJECT_PARTICLE_COUNT, commonScene } };
    const report = createCrossProjectReport({ environment: {}, revisions: {}, water2d: water, jeanTimex: jean });
    expect(report.contract.commonScene).toBe(true);
    expect(report.contract.sameInitialState).toBe(true);
    expect(report.contract.sameFixedStep).toBe(true);
    expect(report.contract.passed).toBe(true);
    expect(report.comparison.commonScene.throughputRatio).toBeNull();
  });

  it('rejette une divergence du scheduling Water2D quand la parité est auditée', () => {
    const run: any = validRun('water2d');
    run.runtime.commonScene = {
      passSchedulingParity: { passed: false },
      initialInjection: { passed: true },
      final: { finite: true, outsideDomain: 0 },
      timing: {
        dt: CROSS_PROJECT_COMMON_SCENE.timestep,
        steps: CROSS_PROJECT_COMMON_SCENE.measuredSteps,
        solverWallMs: 12,
      },
    };
    expect(validateCrossProjectRun(run).reasons).toContain(
      'parité scheduling Water2D legacy/optimisé non respectée',
    );
  });
});
