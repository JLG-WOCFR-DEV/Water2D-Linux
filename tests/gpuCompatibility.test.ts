import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GPU_COMPATIBILITY_GATE_IDS,
  GPU_COMPATIBILITY_REQUIREMENTS,
  createGpuCompatibilityMatrix,
  evaluateGpuCompatibilityRecord,
  normalizeGpuFamily,
} from '../scripts/gpuCompatibilityCore.mjs';
import { PRODUCT_PRESET_CONTRACT } from '../scripts/benchmarkCore.mjs';

const environment = {
  browser: '151.0.7922.173',
  executable: '/usr/bin/chromium',
  headed: true,
  software: false,
  adapter: { vendor: 'nvidia', architecture: 'pascal', features: ['timestamp-query'] },
};

const probe = {
  ...environment,
  adapter: { ...environment.adapter, limits: { maxBufferSize: 2_147_483_644 } },
};

const run = (extra: Record<string, any> = {}): Record<string, any> => ({ ok: true, error: null, ...extra });

function selftestReport() {
  return {
    environment,
    scenes: GPU_COMPATIBILITY_REQUIREMENTS.selftestSceneIds.map(id => ({
      id, succeeded: 1, failed: 0, runs: [run()],
    })),
  };
}

function presetReport() {
  return {
    environment,
    scenes: PRODUCT_PRESET_CONTRACT.map(expected => ({
      id: expected.id,
      mode: expected.mode,
      succeeded: 1,
      failed: 0,
      runs: [run({
        index: 0,
        preset: {
          id: expected.preset,
          controls: { ...expected.controls },
          effective: {
            particleCount: expected.effective.particleCount ?? expected.effective.maximumParticleCount,
            ...expected.effective,
          },
        },
      })],
    })),
  };
}

function visualReport(renderer = 'ssfr') {
  return {
    environment,
    renderer,
    environmentCompatible: true,
    decision: { passed: true, reasons: [] },
    scenes: GPU_COMPATIBILITY_REQUIREMENTS.visualSceneIds.map(id => ({
      id,
      passed: true,
      runs: Array.from({ length: 3 }, () => run({
        passed: true,
        result: { rendererKind: renderer },
      })),
    })),
  };
}

function rendererSwitchReport() {
  return {
    environment,
    scenes: [{
      id: GPU_COMPATIBILITY_REQUIREMENTS.rendererSwitchSceneId,
      succeeded: 1,
      failed: 0,
      runs: [run({
        index: 0,
        rendererKind: 'billboard',
        rendererTransition: {
          from: 'ssfr', to: 'billboard',
          sameSimulation: true, sameParticleBuffer: true,
          particleCountBefore: 6000, particleCountAfter: 6000, countConserved: true,
        },
        gpuPassTiming: { 'render.billboard': { count: 90, p50: 0.174, p95: 0.192 } },
      })],
    }],
  };
}

function heightfieldReport() {
  return {
    schemaVersion: 1,
    passed: true,
    failures: [],
    requirements: { resolution: 256, combinedGpuP95BudgetMs: 4 },
    evidence: {
      environment,
      runs: 1,
      capturePresent: true,
      capturePath: '/tmp/heightfield.png',
      maximumCombinedGpuP95Ms: 0.09,
      visual: { passed: true, scenes: 2, runs: 6, reportRenderer: 'heightfield' },
    },
  };
}

function scaleReport() {
  return {
    environment,
    scenes: [{
      id: GPU_COMPATIBILITY_REQUIREMENTS.scaleSceneId,
      succeeded: 3,
      failed: 0,
      frameTimeMs: { p95: 19.3 },
      runs: Array.from({ length: 3 }, () => run()),
    }],
  };
}

function longrunPayload(scene: string) {
  const physical = {
    particleCount: 6000,
    totalVolume: 24_576_000,
    finitePositions: true,
    finiteVelocities: true,
    finiteBodies: true,
    outsideDomain: 0,
    maxBodySpeed: 0,
  };
  const timing = { count: 20, p95: 0.1 };
  return {
    scene,
    steps: 10_000,
    countConserved: true,
    finite: true,
    failures: [],
    samples: [{ step: 10_000 }],
    initial: physical,
    final: physical,
    drift: { totalVolume: { relativeDelta: 0 } },
    motionObserved: true,
    densityPostProjectionMaximumRelativeError: timing,
    densityPostProjectionMeanAbsoluteRelativeError: timing,
    densityPostProjectionInteriorMaximumRelativeError: timing,
    densityPostProjectionInteriorMeanAbsoluteRelativeError: timing,
  };
}

function longrunReport() {
  return {
    environment,
    scenes: GPU_COMPATIBILITY_REQUIREMENTS.longrunScenes.map(scene => ({
      id: `gpu-longrun-${scene}-3d-pbf`,
      runs: [run({ gpuLongrun: longrunPayload(scene) })],
    })),
  };
}

function stressReport() {
  return {
    environment,
    decision: { passed: true, reasons: [] },
    scene: {
      id: GPU_COMPATIBILITY_REQUIREMENTS.stressSceneId,
      durationMs: GPU_COMPATIBILITY_REQUIREMENTS.minimumStressDurationMs,
      frames: 60_000,
      checkpoints: [{ elapsedMs: 0 }, { elapsedMs: GPU_COMPATIBILITY_REQUIREMENTS.minimumStressDurationMs }],
      deviceLosses: 0,
      pageErrors: [],
      consoleErrors: [],
      failedRequests: [],
      failures: [],
      finalHealth: {
        fatalGpuError: null,
        rendererError: null,
        simulationError: null,
      },
    },
  };
}

function solverIterationReport() {
  return {
    schemaVersion: 1,
    environment,
    evidence: {
      environment: { passed: true, metrics: {} },
      jeanControl: { passed: true, metrics: { deltaPct: 0.82 } },
      budget2: { passed: true, metrics: {} },
      budget3: { passed: true, metrics: {} },
      budget4: { passed: true, metrics: {} },
    },
    reference: { budget: 3, safe: true },
    candidates: {
      lower2: { accepted: false },
      higher4: { accepted: false },
    },
    budgets: {
      2: { metrics: { scale: { frameP95Ms: 17.8 } } },
      3: { metrics: { scale: { frameP95Ms: 19.9 } } },
      4: { metrics: { scale: { frameP95Ms: 22.2 } } },
    },
    decision: {
      passed: true,
      recommendation: 'keep-fixed-3',
      productDefaultIterations: 3,
    },
  };
}

const completeEvidence = () => ({
  selftest: selftestReport(),
  presets: presetReport(),
  visual: visualReport(),
  rendererSwitch: rendererSwitchReport(),
  billboardVisual: visualReport('billboard'),
  heightfield: heightfieldReport(),
  scale: scaleReport(),
  longrun: longrunReport(),
  stress: stressReport(),
  solverIterations: solverIterationReport(),
});

function relabelRecordFamily<T extends Record<string, any>>(
  record: T,
  family: 'nvidia' | 'amd' | 'intel' | 'apple',
): T & { family: 'nvidia' | 'amd' | 'intel' | 'apple' } {
  const adapter = { ...(record.adapter ?? record.probe?.adapter ?? {}), vendor: family };
  return {
    ...record,
    family,
    adapter,
    probe: { ...record.probe, adapter },
    gates: {
      ...record.gates,
      hardwareProbe: {
        ...record.gates.hardwareProbe,
        metrics: { ...record.gates.hardwareProbe.metrics, family, adapter },
      },
      environmentConsistency: {
        ...record.gates.environmentConsistency,
        metrics: {
          ...record.gates.environmentConsistency.metrics,
          environments: record.gates.environmentConsistency.metrics.environments
            .map((item: Record<string, any>) => ({ ...item, family })),
        },
      },
    },
  } as T & { family: 'nvidia' | 'amd' | 'intel' | 'apple' };
}

describe('matrice de compatibilité GPU', () => {
  it('normalise les principaux noms de constructeurs', () => {
    expect(normalizeGpuFamily('NVIDIA Corporation')).toBe('nvidia');
    expect(normalizeGpuFamily('Advanced Micro Devices / Radeon')).toBe('amd');
    expect(normalizeGpuFamily('Intel Arc')).toBe('intel');
    expect(normalizeGpuFamily('Apple M4')).toBe('apple');
    expect(normalizeGpuFamily('SwiftShader')).toBeNull();
  });

  it('qualifie une famille uniquement avec les douze gates V22 au vert', () => {
    const record = evaluateGpuCompatibilityRecord({
      family: 'nvidia', probe, evidence: completeEvidence(),
    });
    expect(record.status).toBe('qualified');
    expect(Object.values(record.gates).every(gate => gate.state === 'pass')).toBe(true);
    expect(record.gates.continuousStress20m.metrics.durationMs).toBe(1_200_000);
    expect(record.gates.solverIterationMatrix.metrics.recommendation).toBe('keep-fixed-3');
    expect(record.gates.rendererSwitchContinuity.metrics.particleCount).toBe(6000);
    expect(record.gates.billboardVisualRegression.metrics.runs).toBe(12);
    expect(record.gates.heightfieldCalmWater.metrics.combinedGpuP95Ms).toBe(0.09);
    expect(record.gates.productPresetSmoke.metrics).toMatchObject({ requiredScenes: 12, runs: 12 });
    expect(Object.keys(record.gates)).toEqual(GPU_COMPATIBILITY_GATE_IDS);
  });

  it('refuse un preset dont le contrôle affiché ou la valeur effective dérive', () => {
    const evidence = completeEvidence();
    evidence.presets.scenes[0].runs[0].preset.controls.o_pcount = '999';
    evidence.presets.scenes[1].runs[0].preset.effective.substeps = 4;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.productPresetSmoke.reason).toContain('o_pcount');
    expect(record.gates.productPresetSmoke.reason).toContain('substeps');
  });

  it('conserve un statut partiel quand seul le stress 20 minutes manque', () => {
    const evidence = completeEvidence();
    delete (evidence as Partial<typeof evidence>).stress;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('partial');
    expect(record.failures).toEqual([]);
    expect(record.gates.continuousStress20m.state).toBe('missing');
    expect(record.missing.join(' ')).toContain('20 minutes');
  });

  it('conserve un statut partiel quand seule la matrice Sol manque', () => {
    const evidence = completeEvidence();
    delete (evidence as Partial<typeof evidence>).solverIterations;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('partial');
    expect(record.gates.solverIterationMatrix.state).toBe('missing');
    expect(record.missing.join(' ')).toContain('2/3/4');
  });

  it('refuse un faux switch qui recrée le solveur ou change le buffer', () => {
    const evidence = completeEvidence();
    evidence.rendererSwitch.scenes[0].runs[0].rendererTransition.sameSimulation = false;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.rendererSwitchContinuity.reason).toContain('identité');
  });

  it('refuse une baseline étiquetée billboard dont les runs sont SSFR', () => {
    const evidence = completeEvidence();
    evidence.billboardVisual.scenes[0].runs[0].result.rendererKind = 'ssfr';
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.billboardVisualRegression.reason).toContain('non attesté');
  });

  it('refuse un heightfield au-dessus de 4 ms ou sans capture', () => {
    const evidence = completeEvidence();
    evidence.heightfield.evidence.maximumCombinedGpuP95Ms = 4.01;
    evidence.heightfield.evidence.capturePresent = false;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.heightfieldCalmWater.reason).toContain('capture');
    expect(record.gates.heightfieldCalmWater.reason).toContain('4 ms');
  });

  it('refuse une décision Sol rouge même si les mesures GPU historiques passent', () => {
    const evidence = completeEvidence();
    evidence.solverIterations.decision.passed = false;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.solverIterationMatrix.state).toBe('fail');
  });

  it('refuse une recommandation Sol incohérente avec le budget proposé', () => {
    const evidence = completeEvidence();
    evidence.solverIterations.decision.recommendation = 'adopt-fixed-4';
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.solverIterationMatrix.reason).toContain('incohérente');
  });

  it('distingue une preuve rouge d’une preuve matériellement indisponible', () => {
    const evidence = completeEvidence();
    evidence.visual.decision.passed = false;
    const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence });
    expect(record.status).toBe('failed');
    expect(record.gates.visualRegression.state).toBe('fail');

    const matrix = createGpuCompatibilityMatrix({ records: [record], generatedAt: '2026-09-01T00:00:00.000Z' });
    expect(matrix.totals).toEqual({ families: 4, qualified: 0, partial: 0, failed: 1, unavailable: 3 });
    expect(matrix.families.find(item => item.family === 'amd')?.status).toBe('unavailable');
    expect(matrix.decision.passed).toBe(false);
  });

  it('ne passe la décision globale qu’avec quatre familles qualifiées', () => {
    const base = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const records = (['nvidia', 'amd', 'intel', 'apple'] as const)
      .map(family => relabelRecordFamily(base, family));
    const matrix = createGpuCompatibilityMatrix({ records });
    expect(matrix.totals.qualified).toBe(4);
    expect(matrix.decision).toMatchObject({ passed: true, reasons: [] });
    expect(matrix.decision.solverIterationConsensus).toBe('keep-fixed-3');
  });

  it('refuse une qualification globale si les familles divergent sur le budget solveur', () => {
    const base = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const records = (['nvidia', 'amd', 'intel', 'apple'] as const).map(family => {
      const relabelled = relabelRecordFamily(base, family);
      return {
        ...relabelled,
        gates: {
          ...relabelled.gates,
          solverIterationMatrix: {
            ...relabelled.gates.solverIterationMatrix,
            metrics: {
              ...relabelled.gates.solverIterationMatrix.metrics,
              recommendation: family === 'amd' ? 'adopt-fixed-4' : 'keep-fixed-3',
            },
          },
        },
      };
    });
    const matrix = createGpuCompatibilityMatrix({ records });
    expect(matrix.totals.qualified).toBe(4);
    expect(matrix.decision.passed).toBe(false);
    expect(matrix.decision.solverIterationConsensus).toBeNull();
    expect(matrix.decision.reasons.join(' ')).toContain('incohérentes');
  });

  it('rétrograde une fiche V17 verte sans le nouveau gate Sol', () => {
    const current = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const { solverIterationMatrix: _obsolete, ...legacyGates } = current.gates;
    const legacy = { ...current, gates: legacyGates };
    const matrix = createGpuCompatibilityMatrix({ records: [legacy] });
    const record = matrix.families.find(item => item.family === 'nvidia');
    expect(record?.status).toBe('partial');
    expect(record?.missing.join(' ')).toContain('V19');
  });

  it('rétrograde une fiche V19 verte sans les deux gates renderer V20', () => {
    const current = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const { rendererSwitchContinuity: _switch, billboardVisualRegression: _visual, ...legacyGates } = current.gates;
    const legacy = { ...current, gates: legacyGates };
    const matrix = createGpuCompatibilityMatrix({ records: [legacy] });
    const record = matrix.families.find(item => item.family === 'nvidia');
    expect(record?.status).toBe('partial');
    expect(record?.missing.join(' ')).toContain('V20');
  });

  it('rétrograde une fiche V20 verte sans le gate heightfield V21', () => {
    const current = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const { heightfieldCalmWater: _heightfield, ...legacyGates } = current.gates;
    const legacy = { ...current, gates: legacyGates };
    const matrix = createGpuCompatibilityMatrix({ records: [legacy] });
    const record = matrix.families.find(item => item.family === 'nvidia');
    expect(record?.status).toBe('partial');
    expect(record?.missing.join(' ')).toContain('V21');
  });

  it('rétrograde une fiche V21 verte sans le gate presets V22', () => {
    const current = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const { productPresetSmoke: _presets, ...legacyGates } = current.gates;
    const legacy = { ...current, gates: legacyGates };
    const matrix = createGpuCompatibilityMatrix({ records: [legacy] });
    const record = matrix.families.find(item => item.family === 'nvidia');
    expect(record?.status).toBe('partial');
    expect(record?.missing.join(' ')).toContain('V22');
  });

  it('laisse une fiche récente rouge remplacer une ancienne fiche verte', () => {
    const green = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const red = { ...green, status: 'failed' as const, failures: ['régression récente'] };
    const matrix = createGpuCompatibilityMatrix({ records: [green, red] });
    expect(matrix.families.find(record => record.family === 'nvidia')).toMatchObject({
      status: 'failed',
      failures: ['régression récente'],
    });
  });

  it('refuse une fiche importée réétiquetée pour une autre famille', () => {
    const nvidia = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const forgedAmd = { ...nvidia, family: 'amd' as const, adapter: { vendor: 'amd' } };
    const matrix = createGpuCompatibilityMatrix({ records: [forgedAmd] });
    const amd = matrix.families.find(record => record.family === 'amd');
    expect(amd?.status).toBe('failed');
    expect(amd?.failures.join(' ')).toContain('provenance');
    expect(amd?.failures.join(' ')).toContain('nvidia');
  });

  it('recalcule le statut importé à partir des portes au lieu de croire `qualified`', () => {
    const green = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
    const inconsistent = {
      ...green,
      status: 'qualified' as const,
      gates: {
        ...green.gates,
        productSelftests: { ...green.gates.productSelftests, state: 'fail' as const, reason: 'régression injectée' },
      },
    };
    const matrix = createGpuCompatibilityMatrix({ records: [inconsistent] });
    const nvidia = matrix.families.find(record => record.family === 'nvidia');
    expect(nvidia?.status).toBe('failed');
    expect(nvidia?.failures.join(' ')).toContain('régression injectée');
  });

  it('fusionne réellement une fiche hors ligne avec --no-probe sans l’écraser', () => {
    const directory = mkdtempSync(join(tmpdir(), 'water2d-gpu-merge-'));
    try {
      const record = evaluateGpuCompatibilityRecord({ family: 'nvidia', probe, evidence: completeEvidence() });
      const input = join(directory, 'input.json');
      const output = join(directory, 'output.json');
      writeFileSync(input, `${JSON.stringify(createGpuCompatibilityMatrix({ records: [record] }))}\n`);
      const child = spawnSync(process.execPath, [
        join(process.cwd(), 'scripts/gpu-compatibility.mjs'),
        '--no-probe', '--record', input, '--output', output,
      ], { cwd: process.cwd(), encoding: 'utf8' });
      expect(child.status, child.stderr).toBe(0);
      const merged = JSON.parse(readFileSync(output, 'utf8'));
      expect(merged.families.find((item: Record<string, any>) => item.family === 'nvidia')?.status)
        .toBe('qualified');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
