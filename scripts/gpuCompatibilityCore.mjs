import { validateGpuSelftestResult } from './gpuSelftest.mjs';
import { PRODUCT_PRESET_CONTRACT, PRODUCT_PRESET_SCENE_IDS } from './benchmarkCore.mjs';

export const GPU_COMPATIBILITY_SCHEMA_VERSION = 6;

export const GPU_FAMILIES = Object.freeze([
  Object.freeze({ id: 'nvidia', label: 'NVIDIA' }),
  Object.freeze({ id: 'amd', label: 'AMD' }),
  Object.freeze({ id: 'intel', label: 'Intel' }),
  Object.freeze({ id: 'apple', label: 'Apple' }),
]);

export const GPU_COMPATIBILITY_REQUIREMENTS = Object.freeze({
  selftestSceneIds: Object.freeze(['impact-2d-gpu', 'rest-3d-pbf', 'coupled-3d-flex']),
  presetSceneIds: PRODUCT_PRESET_SCENE_IDS,
  visualSceneIds: Object.freeze([
    'rest-3d-pbf', 'impact-3d-pbf', 'coupled-3d-flex', 'scale-100k-3d-pbf',
  ]),
  minimumVisualRunsPerScene: 3,
  scaleSceneId: 'scale-100k-3d-pbf',
  minimumScaleRuns: 3,
  maximumScaleFrameP95Ms: 20,
  longrunScenes: Object.freeze(['rest', 'dam-break', 'rotation', 'impact']),
  minimumLongrunSteps: 10_000,
  stressSceneId: 'stress-3d-pbf',
  minimumStressDurationMs: 20 * 60 * 1000,
  minimumStressFrames: 600,
  solverIterationBudgets: Object.freeze([2, 3, 4]),
  rendererSwitchSceneId: 'renderer-switch-3d-pbf',
  rendererSwitchFrom: 'ssfr',
  rendererSwitchTo: 'billboard',
  heightfieldResolution: 256,
  maximumHeightfieldCombinedGpuP95Ms: 4,
});

export const GPU_COMPATIBILITY_GATE_IDS = Object.freeze([
  'hardwareProbe',
  'environmentConsistency',
  'productSelftests',
  'productPresetSmoke',
  'visualRegression',
  'rendererSwitchContinuity',
  'billboardVisualRegression',
  'heightfieldCalmWater',
  'scale100k',
  'pbfLongrun',
  'continuousStress20m',
  'solverIterationMatrix',
]);

const pass = (reason, metrics = {}) => ({ state: 'pass', reason, metrics });
const fail = (reason, metrics = {}) => ({ state: 'fail', reason, metrics });
const missing = (reason, metrics = {}) => ({ state: 'missing', reason, metrics });

const major = version => {
  const value = Number.parseInt(String(version ?? '').split('.')[0], 10);
  return Number.isSafeInteger(value) ? value : null;
};

export function normalizeGpuFamily(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (/nvidia|geforce|quadro|tesla/.test(text)) return 'nvidia';
  if (/amd|ati|radeon|advanced micro devices/.test(text)) return 'amd';
  if (/intel/.test(text)) return 'intel';
  if (/apple/.test(text)) return 'apple';
  return null;
}

export function familyFromEnvironment(environment) {
  const adapter = environment?.adapter ?? environment?.probe?.adapter ?? {};
  return normalizeGpuFamily([
    adapter.vendor, adapter.description, adapter.device, environment?.systemGpu,
  ].filter(Boolean).join(' '));
}

const evidenceEnvironment = evidence => evidence?.environment
  ?? evidence?.probe
  ?? evidence?.evidence?.environment
  ?? null;

function evaluateProbe(probe, expectedFamily) {
  if (!probe) return missing('sonde Chromium matérielle absente');
  const family = familyFromEnvironment(probe);
  const executable = String(probe.executable ?? '');
  const metrics = {
    family,
    browser: probe.browser ?? null,
    executable: executable || null,
    headed: probe.headed === true,
    software: probe.software === true,
    adapter: probe.adapter ?? null,
  };
  if (!family) return fail('famille GPU non identifiable', metrics);
  if (expectedFamily && family !== expectedFamily) {
    return fail(`famille détectée ${family}, famille attendue ${expectedFamily}`, metrics);
  }
  if (probe.software !== false) return fail('statut matériel non attesté', metrics);
  if (probe.headed !== true) return fail('Chromium doit être lancé en mode headed', metrics);
  if (!/(chromium|chrome)/i.test(executable)) return fail('exécutable Chromium réel non attesté', metrics);
  if (!probe.adapter || !String(probe.adapter.vendor ?? '').trim()) {
    return fail('GPUAdapterInfo matériel incomplet', metrics);
  }
  const probeRuntimeErrors = [...(probe.pageErrors ?? []), ...(probe.consoleErrors ?? [])];
  if (probeRuntimeErrors.length > 0) return fail('erreur runtime pendant la sonde produit', {
    ...metrics,
    runtimeErrors: probeRuntimeErrors,
  });
  if (probe.productSmoke) {
    const validation = validateGpuSelftestResult(probe.productSmoke);
    if (!validation.ok) return fail(`smoke produit invalide: ${validation.reasons.join(' | ')}`, metrics);
  }
  return pass('Chromium matériel headed identifié', metrics);
}

function evaluateEnvironmentConsistency(evidence, probe, expectedFamily) {
  const supplied = Object.entries(evidence).filter(([, value]) => value);
  if (supplied.length === 0) return missing('aucune preuve de benchmark fournie');
  const mismatches = [];
  const environments = [];
  const probeMajor = major(probe?.browser);
  for (const [kind, value] of supplied) {
    const environment = evidenceEnvironment(value);
    if (!environment) {
      mismatches.push(`${kind}: environnement absent`);
      continue;
    }
    const family = familyFromEnvironment(environment);
    const browserMajor = major(environment.browser);
    environments.push({ kind, family, browserMajor, headed: environment.headed, software: environment.software });
    if (family !== expectedFamily) mismatches.push(`${kind}: famille ${family ?? 'inconnue'}`);
    if (environment.software !== false) mismatches.push(`${kind}: statut matériel non attesté`);
    if (environment.headed !== true) mismatches.push(`${kind}: Chromium non headed`);
    if (!/(chromium|chrome)/i.test(String(environment.executable ?? ''))) {
      mismatches.push(`${kind}: exécutable non Chromium`);
    }
    if (probeMajor !== null && browserMajor !== null && browserMajor !== probeMajor) {
      mismatches.push(`${kind}: Chromium ${browserMajor} != sonde ${probeMajor}`);
    }
  }
  return mismatches.length === 0
    ? pass('toutes les preuves proviennent du même profil matériel', { environments })
    : fail(mismatches.join(' | '), { environments });
}

function evaluateSelftest(report) {
  if (!report) return missing('rapport self-test 2D/3D absent');
  const required = GPU_COMPATIBILITY_REQUIREMENTS.selftestSceneIds;
  const scenes = new Map((report.scenes ?? []).map(scene => [scene.id, scene]));
  const failures = [];
  let runs = 0;
  for (const id of required) {
    const scene = scenes.get(id);
    if (!scene) {
      failures.push(`${id}: absent`);
      continue;
    }
    const sceneRuns = scene.runs ?? [];
    runs += sceneRuns.length;
    if (sceneRuns.length < 1 || sceneRuns.some(run => run.ok !== true)) failures.push(`${id}: run invalide`);
    if (Number(scene.failed ?? 0) > 0 || Number(scene.succeeded ?? 0) < 1) failures.push(`${id}: échec agrégé`);
  }
  const metrics = { requiredScenes: required.length, coveredScenes: required.filter(id => scenes.has(id)).length, runs };
  return failures.length === 0 ? pass('self-tests produit 2D GPU, 3D PBF et 3D Flex valides', metrics)
    : fail(failures.join(' | '), metrics);
}

export function evaluatePresetSmoke(report) {
  if (!report) return missing('smoke des presets produit absent');
  const scenes = new Map((report.scenes ?? []).map(scene => [scene.id, scene]));
  const failures = [];
  let runs = 0;
  const populations = new Map();
  for (const expected of PRODUCT_PRESET_CONTRACT) {
    const scene = scenes.get(expected.id);
    if (!scene) {
      failures.push(`${expected.id}: absent`);
      continue;
    }
    const sceneRuns = scene.runs ?? [];
    runs += sceneRuns.length;
    if (scene.mode !== expected.mode) failures.push(`${expected.id}: mode ${String(scene.mode)} != ${expected.mode}`);
    if (sceneRuns.length < 1 || Number(scene.succeeded ?? 0) < 1 || Number(scene.failed ?? 0) > 0) {
      failures.push(`${expected.id}: aucun run réussi`);
    }
    for (const run of sceneRuns) {
      const preset = run.preset;
      if (run.ok !== true) failures.push(`${expected.id}#${run.index ?? '?'}: run invalide`);
      if (preset?.id !== expected.preset) {
        failures.push(`${expected.id}#${run.index ?? '?'}: preset ${String(preset?.id ?? 'absent')}`);
      }
      for (const [control, value] of Object.entries(expected.controls)) {
        if (String(preset?.controls?.[control] ?? '') !== String(value)) {
          failures.push(`${expected.id}#${run.index ?? '?'}: ${control}=${String(preset?.controls?.[control] ?? 'absent')} != ${value}`);
        }
      }
      for (const [metric, value] of Object.entries(expected.effective)) {
        const actual = Number(preset?.effective?.[metric]);
        if (!Number.isFinite(actual) || Math.abs(actual - Number(value)) > 1e-6) {
          failures.push(`${expected.id}#${run.index ?? '?'}: effectif ${metric}=${Number.isFinite(actual) ? actual : 'absent'} != ${value}`);
        }
      }
      const particleCount = Number(preset?.effective?.particleCount);
      const maximumParticleCount = Number(expected.controls.o_pcount);
      if (!Number.isSafeInteger(particleCount) || particleCount < 1 || particleCount > maximumParticleCount) {
        failures.push(`${expected.id}#${run.index ?? '?'}: population ${Number.isFinite(particleCount) ? particleCount : 'absente'} hors [1, ${maximumParticleCount}]`);
      }
      populations.set(expected.id, Number.isFinite(particleCount) ? particleCount : null);
    }
  }
  for (const mode of ['2d-gpu', '3d-pbf', '3d-flex']) {
    const counts = PRODUCT_PRESET_CONTRACT
      .filter(expected => expected.mode === mode)
      .map(expected => populations.get(expected.id));
    if (counts.some((count, index) => index > 0 && Number(count) < Number(counts[index - 1]))) {
      failures.push(`${mode}: population non monotone selon la qualité (${counts.join(' → ')})`);
    }
  }
  const metrics = {
    requiredScenes: PRODUCT_PRESET_CONTRACT.length,
    coveredScenes: PRODUCT_PRESET_CONTRACT.filter(expected => scenes.has(expected.id)).length,
    runs,
    modes: [...new Set(PRODUCT_PRESET_CONTRACT.map(expected => expected.mode))],
    presets: [...new Set(PRODUCT_PRESET_CONTRACT.map(expected => expected.preset))],
    particleCounts: Object.fromEntries(populations),
  };
  return failures.length === 0
    ? pass('quatre presets lancés avec leurs réglages effectifs dans les trois modes', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateVisual(report, expectedRenderer = 'ssfr') {
  if (!report) return missing(`régression visuelle ${expectedRenderer} absente`);
  const required = GPU_COMPATIBILITY_REQUIREMENTS.visualSceneIds;
  const scenes = new Map((report.scenes ?? []).map(scene => [scene.id, scene]));
  const failures = [];
  let runs = 0;
  for (const id of required) {
    const scene = scenes.get(id);
    if (!scene) {
      failures.push(`${id}: absent`);
      continue;
    }
    const sceneRuns = scene.runs ?? [];
    runs += sceneRuns.length;
    if (scene.passed !== true) failures.push(`${id}: scène refusée`);
    if (sceneRuns.length < GPU_COMPATIBILITY_REQUIREMENTS.minimumVisualRunsPerScene) {
      failures.push(`${id}: moins de ${GPU_COMPATIBILITY_REQUIREMENTS.minimumVisualRunsPerScene} runs`);
    }
    if (sceneRuns.some(run => run.ok !== true || run.passed !== true)) failures.push(`${id}: run refusé`);
    if (expectedRenderer !== 'ssfr'
      && sceneRuns.some(run => run.result?.rendererKind !== expectedRenderer)) {
      failures.push(`${id}: renderer ${expectedRenderer} non attesté`);
    }
  }
  if (expectedRenderer !== 'ssfr' && report.renderer !== expectedRenderer) {
    failures.push(`rapport renderer ${String(report.renderer ?? 'absent')} != ${expectedRenderer}`);
  }
  if (report.environmentCompatible !== true) failures.push('baseline incompatible avec l’environnement');
  if (report.decision?.passed !== true) failures.push('décision visuelle rouge');
  const metrics = { requiredScenes: required.length, coveredScenes: required.filter(id => scenes.has(id)).length, runs };
  return failures.length === 0 ? pass(`baseline ${expectedRenderer} répétable et conforme`, metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateRendererSwitch(report) {
  if (!report) return missing('preuve de basculement SSFR vers billboards absente');
  const expectedId = GPU_COMPATIBILITY_REQUIREMENTS.rendererSwitchSceneId;
  const scene = (report.scenes ?? []).find(candidate => candidate.id === expectedId);
  if (!scene) return fail(`${expectedId}: scène absente`);
  const runs = scene.runs ?? [];
  const failures = [];
  if (Number(scene.failed ?? 0) > 0 || Number(scene.succeeded ?? 0) < 1 || runs.length < 1) {
    failures.push('aucun run réussi');
  }
  for (const run of runs) {
    const transition = run.rendererTransition;
    if (run.ok !== true) failures.push(`run ${run.index ?? '?'}: échec`);
    if (run.rendererKind !== GPU_COMPATIBILITY_REQUIREMENTS.rendererSwitchTo) {
      failures.push(`run ${run.index ?? '?'}: renderer final invalide`);
    }
    if (transition?.from !== GPU_COMPATIBILITY_REQUIREMENTS.rendererSwitchFrom
      || transition?.to !== GPU_COMPATIBILITY_REQUIREMENTS.rendererSwitchTo) {
      failures.push(`run ${run.index ?? '?'}: transition SSFR/billboards absente`);
    }
    if (transition?.sameSimulation !== true || transition?.sameParticleBuffer !== true) {
      failures.push(`run ${run.index ?? '?'}: identité simulation/buffer perdue`);
    }
    if (transition?.countConserved !== true
      || transition?.particleCountBefore !== transition?.particleCountAfter) {
      failures.push(`run ${run.index ?? '?'}: population non conservée`);
    }
    if (Number(run.gpuPassTiming?.['render.billboard']?.count) < 1) {
      failures.push(`run ${run.index ?? '?'}: passe billboards non mesurée`);
    }
  }
  const metrics = {
    runs: runs.length,
    particleCount: runs[0]?.rendererTransition?.particleCountAfter ?? null,
    billboardP50Ms: runs[0]?.gpuPassTiming?.['render.billboard']?.p50 ?? null,
    billboardP95Ms: runs[0]?.gpuPassTiming?.['render.billboard']?.p95 ?? null,
  };
  return failures.length === 0
    ? pass('switch SSFR vers billboards sans reset de Sim3D ni changement de buffer', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateHeightfield(report) {
  if (!report) return missing('qualification heightfield V21 absente');
  const requirement = GPU_COMPATIBILITY_REQUIREMENTS;
  const failures = [];
  const combinedP95 = Number(report.evidence?.maximumCombinedGpuP95Ms);
  if (report.passed !== true || (report.failures ?? []).length > 0) failures.push('décision heightfield rouge');
  if (report.requirements?.resolution !== requirement.heightfieldResolution) {
    failures.push(`résolution ${String(report.requirements?.resolution ?? 'absente')} != ${requirement.heightfieldResolution}`);
  }
  if (report.requirements?.combinedGpuP95BudgetMs !== requirement.maximumHeightfieldCombinedGpuP95Ms) {
    failures.push('budget heightfield non conforme');
  }
  if (!Number.isFinite(combinedP95) || combinedP95 > requirement.maximumHeightfieldCombinedGpuP95Ms) {
    failures.push(`p95 combiné ${Number.isFinite(combinedP95) ? combinedP95 : 'absent'} ms > ${requirement.maximumHeightfieldCombinedGpuP95Ms} ms`);
  }
  if (report.evidence?.capturePresent !== true) failures.push('capture heightfield absente');
  if (Number(report.evidence?.runs) < 1) failures.push('aucun run heightfield');
  if (report.evidence?.visual?.passed !== true
      || Number(report.evidence?.visual?.scenes) < 2
      || Number(report.evidence?.visual?.runs) < 6
      || report.evidence?.visual?.reportRenderer !== 'heightfield'){
    failures.push('régression visuelle heightfield 2×3 non attestée');
  }
  const environment = evidenceEnvironment(report);
  if (!environment || environment.software !== false || environment.headed !== true) {
    failures.push('preuve heightfield matérielle headed non attestée');
  }
  const metrics = {
    resolution: report.requirements?.resolution ?? null,
    runs: report.evidence?.runs ?? 0,
    combinedGpuP95Ms: Number.isFinite(combinedP95) ? combinedP95 : null,
    budgetMs: requirement.maximumHeightfieldCombinedGpuP95Ms,
    headroomMs: Number.isFinite(combinedP95)
      ? requirement.maximumHeightfieldCombinedGpuP95Ms - combinedP95
      : null,
    capturePath: report.evidence?.capturePath ?? null,
    visualScenes: report.evidence?.visual?.scenes ?? 0,
    visualRuns: report.evidence?.visual?.runs ?? 0,
  };
  return failures.length === 0
    ? pass('heightfield 256² fini, interactif et sous le budget GPU', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateScale(report) {
  if (!report) return missing('preuve 100 k absente');
  const requirement = GPU_COMPATIBILITY_REQUIREMENTS;
  const scene = (report.scenes ?? []).find(candidate => candidate.id === requirement.scaleSceneId);
  if (!scene) return fail(`${requirement.scaleSceneId}: scène absente`);
  const runs = scene.runs ?? [];
  const p95 = Number(scene.frameTimeMs?.p95);
  const failures = [];
  if (runs.length < requirement.minimumScaleRuns || Number(scene.succeeded ?? 0) < requirement.minimumScaleRuns) {
    failures.push(`moins de ${requirement.minimumScaleRuns} runs réussis`);
  }
  if (Number(scene.failed ?? 0) > 0 || runs.some(run => run.ok !== true)) failures.push('au moins un run a échoué');
  if (!Number.isFinite(p95) || p95 > requirement.maximumScaleFrameP95Ms) {
    failures.push(`p95 ${Number.isFinite(p95) ? p95 : 'absent'} ms > ${requirement.maximumScaleFrameP95Ms} ms`);
  }
  const metrics = { runs: runs.length, succeeded: scene.succeeded ?? 0, frameP95Ms: Number.isFinite(p95) ? p95 : null };
  return failures.length === 0 ? pass('jalon 100 k stable sous le budget p95', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateLongrun(report) {
  if (!report) return missing('oracle GPU PBF 4 × 10 000 pas absent');
  const required = GPU_COMPATIBILITY_REQUIREMENTS.longrunScenes;
  const scenes = new Map((report.scenes ?? []).map(scene => [scene.runs?.[0]?.gpuLongrun?.scene, scene]));
  const failures = [];
  let steps = 0;
  let checkpoints = 0;
  for (const name of required) {
    const scene = scenes.get(name);
    if (!scene) {
      failures.push(`${name}: absent`);
      continue;
    }
    const runs = scene.runs ?? [];
    if (runs.length < 1) failures.push(`${name}: aucun run`);
    for (const run of runs) {
      const validation = validateGpuSelftestResult({
        ok: run.ok,
        error: run.error,
        gpuLongrun: run.gpuLongrun,
      });
      if (!validation.ok) failures.push(`${name}: ${validation.reasons.join(', ')}`);
      const runSteps = Number(run.gpuLongrun?.steps);
      if (!Number.isSafeInteger(runSteps) || runSteps < GPU_COMPATIBILITY_REQUIREMENTS.minimumLongrunSteps) {
        failures.push(`${name}: horizon < ${GPU_COMPATIBILITY_REQUIREMENTS.minimumLongrunSteps}`);
      } else steps += runSteps;
      checkpoints += Array.isArray(run.gpuLongrun?.samples) ? run.gpuLongrun.samples.length : 0;
    }
  }
  const metrics = { requiredScenes: required.length, coveredScenes: required.filter(name => scenes.has(name)).length, steps, checkpoints };
  return failures.length === 0 ? pass('quatre scènes PBF finies et conservatrices sur 10 000 pas', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateStress(report) {
  if (!report) return missing('stress produit continu de 20 minutes absent', {
    requiredScene: GPU_COMPATIBILITY_REQUIREMENTS.stressSceneId,
    minimumDurationMs: GPU_COMPATIBILITY_REQUIREMENTS.minimumStressDurationMs,
  });
  const scene = report.scene ?? (report.scenes ?? []).find(candidate => (
    candidate.id === GPU_COMPATIBILITY_REQUIREMENTS.stressSceneId
  ));
  if (!scene) return fail(`${GPU_COMPATIBILITY_REQUIREMENTS.stressSceneId}: scène absente`);
  const durationMs = Number(scene.durationMs ?? scene.wallTimeMs?.max);
  const frames = Number(scene.frames ?? scene.finalHealth?.frameCount);
  const failures = [];
  if (scene.id !== GPU_COMPATIBILITY_REQUIREMENTS.stressSceneId) failures.push(`scène inattendue ${scene.id}`);
  if (!Number.isFinite(durationMs) || durationMs < GPU_COMPATIBILITY_REQUIREMENTS.minimumStressDurationMs) {
    failures.push(`durée ${Number.isFinite(durationMs) ? durationMs : 'absente'} ms < ${GPU_COMPATIBILITY_REQUIREMENTS.minimumStressDurationMs} ms`);
  }
  if (!Number.isFinite(frames) || frames < GPU_COMPATIBILITY_REQUIREMENTS.minimumStressFrames) {
    failures.push(`frames ${Number.isFinite(frames) ? frames : 'absentes'} < ${GPU_COMPATIBILITY_REQUIREMENTS.minimumStressFrames}`);
  }
  const deviceLosses = Number(scene.deviceLosses ?? report.deviceLosses ?? 0);
  const errors = [
    ...(scene.pageErrors ?? []), ...(scene.consoleErrors ?? []), ...(scene.failedRequests ?? []),
    ...(scene.failures ?? []),
  ];
  if (deviceLosses !== 0) failures.push(`${deviceLosses} device loss`);
  if (errors.length > 0) failures.push(`${errors.length} erreur(s) runtime`);
  if (scene.finalHealth?.fatalGpuError || scene.finalHealth?.rendererError || scene.finalHealth?.simulationError) {
    failures.push('état GPU final invalide');
  }
  if (report.decision?.passed !== true) failures.push('décision de stress rouge');
  const metrics = {
    durationMs: Number.isFinite(durationMs) ? durationMs : null,
    frames: Number.isFinite(frames) ? frames : null,
    checkpoints: Array.isArray(scene.checkpoints) ? scene.checkpoints.length : 0,
    deviceLosses,
    runtimeErrors: errors.length,
  };
  return failures.length === 0 ? pass('stress produit continu 20 min sans device loss', metrics)
    : fail(failures.join(' | '), metrics);
}

function evaluateSolverIterations(report) {
  if (!report) return missing('matrice Sol 2/3/4 absente');
  const requiredBudgets = GPU_COMPATIBILITY_REQUIREMENTS.solverIterationBudgets;
  const failures = [];
  if (Number(report.schemaVersion) < 1) failures.push('version de schéma absente');
  if (report.decision?.passed !== true) failures.push('décision Sol rouge');
  if (report.reference?.safe !== true || report.reference?.budget !== 3) {
    failures.push('référence fixe trois non sûre');
  }
  for (const budget of requiredBudgets) {
    if (!report.budgets?.[budget]) failures.push(`budget ${budget}: absent`);
    if (report.evidence?.[`budget${budget}`]?.passed !== true) failures.push(`budget ${budget}: preuve incomplète`);
  }
  if (report.evidence?.environment?.passed !== true) failures.push('cohérence matérielle Sol non attestée');
  if (report.evidence?.jeanControl?.passed !== true) failures.push('contrôle Jean Timex non attesté');
  const recommendation = report.decision?.recommendation ?? null;
  const allowedRecommendations = ['keep-fixed-3', 'adopt-fixed-2', 'adopt-fixed-4'];
  if (!allowedRecommendations.includes(recommendation)) failures.push(`recommandation inconnue: ${recommendation}`);
  const productDefaultIterations = Number(report.decision?.productDefaultIterations);
  if (![2, 3, 4].includes(productDefaultIterations)) failures.push('budget produit recommandé absent');
  const expectedDefault = {
    'keep-fixed-3': 3,
    'adopt-fixed-2': 2,
    'adopt-fixed-4': 4,
  }[recommendation];
  if (expectedDefault && productDefaultIterations !== expectedDefault) {
    failures.push(`recommandation ${recommendation} incohérente avec le défaut ${productDefaultIterations}`);
  }
  if (recommendation === 'keep-fixed-3'
    && (report.candidates?.lower2?.accepted !== false || report.candidates?.higher4?.accepted !== false)) {
    failures.push('candidat accepté malgré la conservation du défaut trois');
  }
  if (recommendation === 'adopt-fixed-2' && report.candidates?.lower2?.accepted !== true) {
    failures.push('budget deux recommandé sans candidat accepté');
  }
  if (recommendation === 'adopt-fixed-4' && report.candidates?.higher4?.accepted !== true) {
    failures.push('budget quatre recommandé sans candidat accepté');
  }
  const metrics = {
    recommendation,
    productDefaultIterations: Number.isFinite(productDefaultIterations) ? productDefaultIterations : null,
    referenceSafe: report.reference?.safe === true,
    lower2Accepted: report.candidates?.lower2?.accepted === true,
    higher4Accepted: report.candidates?.higher4?.accepted === true,
    jeanControlDeltaPct: report.evidence?.jeanControl?.metrics?.deltaPct ?? null,
    scaleFrameP95Ms: Object.fromEntries(requiredBudgets.map(budget => [
      budget,
      report.budgets?.[budget]?.metrics?.scale?.frameP95Ms ?? null,
    ])),
  };
  return failures.length === 0
    ? pass('budget solveur 2/3/4 qualifié avec contrôle Jean Timex', metrics)
    : fail(failures.join(' | '), metrics);
}

export function evaluateGpuCompatibilityRecord({ family, probe = null, evidence = {}, sources = {} }) {
  const normalizedFamily = normalizeGpuFamily(family) ?? familyFromEnvironment(probe);
  if (!GPU_FAMILIES.some(candidate => candidate.id === normalizedFamily)) {
    throw new Error(`famille GPU inconnue: ${String(family ?? normalizedFamily)}`);
  }
  const hasEvidence = probe || Object.values(evidence).some(Boolean);
  if (!hasEvidence) {
    return {
      family: normalizedFamily,
      status: 'unavailable',
      probe: null,
      adapter: null,
      browser: null,
      sources,
      gates: {},
      missing: ['aucune machine ni preuve fournie'],
      failures: [],
    };
  }
  const gates = {
    hardwareProbe: evaluateProbe(probe, normalizedFamily),
    environmentConsistency: evaluateEnvironmentConsistency(evidence, probe, normalizedFamily),
    productSelftests: evaluateSelftest(evidence.selftest),
    productPresetSmoke: evaluatePresetSmoke(evidence.presets),
    visualRegression: evaluateVisual(evidence.visual),
    rendererSwitchContinuity: evaluateRendererSwitch(evidence.rendererSwitch),
    billboardVisualRegression: evaluateVisual(evidence.billboardVisual, 'billboard'),
    heightfieldCalmWater: evaluateHeightfield(evidence.heightfield),
    scale100k: evaluateScale(evidence.scale),
    pbfLongrun: evaluateLongrun(evidence.longrun),
    continuousStress20m: evaluateStress(evidence.stress),
    solverIterationMatrix: evaluateSolverIterations(evidence.solverIterations),
  };
  const entries = Object.entries(gates);
  const failures = entries.filter(([, gate]) => gate.state === 'fail').map(([name, gate]) => `${name}: ${gate.reason}`);
  const missingGates = entries.filter(([, gate]) => gate.state === 'missing').map(([name, gate]) => `${name}: ${gate.reason}`);
  const status = failures.length > 0 ? 'failed' : missingGates.length > 0 ? 'partial' : 'qualified';
  return {
    family: normalizedFamily,
    status,
    probe,
    adapter: probe?.adapter ?? null,
    browser: probe?.browser ?? null,
    sources,
    gates,
    missing: missingGates,
    failures,
  };
}

const LEGACY_GATE_MESSAGES = Object.freeze({
  solverIterationMatrix: 'solverIterationMatrix: matrice Sol 2/3/4 absente (fiche antérieure à V19)',
  rendererSwitchContinuity: 'rendererSwitchContinuity: switch SSFR/billboards absent (fiche antérieure à V20)',
  billboardVisualRegression: 'billboardVisualRegression: régression visuelle billboards absente (fiche antérieure à V20)',
  heightfieldCalmWater: 'heightfieldCalmWater: qualification heightfield absente (fiche antérieure à V21)',
  productPresetSmoke: 'productPresetSmoke: lancement des presets absent (fiche antérieure à V22)',
});

function importedRecordProvenanceFailures(record) {
  const expectedFamily = normalizeGpuFamily(record?.family);
  const failures = [];
  const sources = [
    ['adapter fiche', familyFromEnvironment({ adapter: record?.adapter })],
    ['adapter sonde', familyFromEnvironment(record?.probe)],
    ['adapter gate matériel', familyFromEnvironment({
      adapter: record?.gates?.hardwareProbe?.metrics?.adapter,
    })],
    ['famille gate matériel', normalizeGpuFamily(record?.gates?.hardwareProbe?.metrics?.family)],
  ];
  const environmentFamilies = record?.gates?.environmentConsistency?.metrics?.environments;
  if (Array.isArray(environmentFamilies)) {
    for (const [index, environment] of environmentFamilies.entries()) {
      sources.push([`environnement ${index + 1}`, normalizeGpuFamily(environment?.family)]);
    }
  }
  const identified = sources.filter(([, family]) => family !== null);
  if (identified.length === 0) return ['provenance constructeur absente de la fiche importée'];
  for (const [source, family] of identified) {
    if (family !== expectedFamily) {
      failures.push(`${source}: famille ${family}, fiche ${expectedFamily ?? 'inconnue'}`);
    }
  }
  return failures;
}

/** Revalide une fiche importée au lieu de faire confiance à son champ `status`. */
export function normalizeImportedGpuCompatibilityRecord(record) {
  if (!record || record.status === 'unavailable') return record;
  const gates = record.gates ?? {};
  const missing = [...(record.missing ?? [])];
  const failures = [...(record.failures ?? [])];

  for (const gateId of GPU_COMPATIBILITY_GATE_IDS) {
    const gate = gates[gateId];
    if (!gate) {
      missing.push(LEGACY_GATE_MESSAGES[gateId] ?? `${gateId}: porte absente de la fiche importée`);
    } else if (gate.state === 'missing') {
      missing.push(`${gateId}: ${gate.reason || 'preuve manquante'}`);
    } else if (gate.state === 'fail') {
      failures.push(`${gateId}: ${gate.reason || 'porte rouge'}`);
    } else if (gate.state !== 'pass') {
      failures.push(`${gateId}: état de porte invalide (${String(gate.state)})`);
    }
  }
  failures.push(...importedRecordProvenanceFailures(record).map(reason => `provenance: ${reason}`));

  if (record.status === 'failed' && failures.length === 0) {
    failures.push('fiche déclarée en échec par la machine source');
  } else if (record.status === 'partial' && missing.length === 0) {
    missing.push('fiche déclarée partielle par la machine source');
  } else if (!['qualified', 'partial', 'failed'].includes(record.status)) {
    failures.push(`statut importé invalide (${String(record.status)})`);
  }

  const uniqueFailures = [...new Set(failures)];
  const uniqueMissing = [...new Set(missing)];
  return {
    ...record,
    status: uniqueFailures.length > 0 ? 'failed' : uniqueMissing.length > 0 ? 'partial' : 'qualified',
    missing: uniqueMissing,
    failures: uniqueFailures,
  };
}

export function createGpuCompatibilityMatrix({ records = [], generatedAt = new Date().toISOString() } = {}) {
  const selected = new Map();
  for (const record of records) {
    if (!record || !GPU_FAMILIES.some(family => family.id === record.family)) continue;
    // Le dernier rapport gagne : une ancienne fiche verte ne doit jamais masquer
    // une régression plus récente de la même famille.
    selected.set(record.family, record);
  }
  const families = GPU_FAMILIES.map(({ id, label }) => normalizeImportedGpuCompatibilityRecord(selected.get(id)) ?? {
    family: id,
    label,
    status: 'unavailable',
    probe: null,
    adapter: null,
    browser: null,
    sources: {},
    gates: {},
    missing: ['aucune machine ni preuve fournie'],
    failures: [],
  }).map(record => ({
    ...record,
    label: GPU_FAMILIES.find(family => family.id === record.family)?.label ?? record.family,
  }));
  const qualified = families.filter(record => record.status === 'qualified').map(record => record.family);
  const partial = families.filter(record => record.status === 'partial').map(record => record.family);
  const failed = families.filter(record => record.status === 'failed').map(record => record.family);
  const unavailable = families.filter(record => record.status === 'unavailable').map(record => record.family);
  const solverIterationRecommendations = Object.fromEntries(families
    .filter(record => record.status === 'qualified')
    .map(record => [record.family, record.gates?.solverIterationMatrix?.metrics?.recommendation ?? null]));
  const recommendations = Object.values(solverIterationRecommendations).filter(Boolean);
  const solverIterationConsensus = recommendations.length === GPU_FAMILIES.length
    && new Set(recommendations).size === 1
    ? recommendations[0]
    : null;
  const passed = qualified.length === GPU_FAMILIES.length && solverIterationConsensus !== null;
  const reasons = passed ? [] : [
    ...(partial.length ? [`qualification partielle: ${partial.join(', ')}`] : []),
    ...(failed.length ? [`échec: ${failed.join(', ')}`] : []),
    ...(unavailable.length ? [`matériel/preuves indisponibles: ${unavailable.join(', ')}`] : []),
    ...(qualified.length === GPU_FAMILIES.length && solverIterationConsensus === null
      ? ['recommandations solveur 2/3/4 incohérentes entre familles'] : []),
  ];
  return {
    schemaVersion: GPU_COMPATIBILITY_SCHEMA_VERSION,
    kind: 'water2d-gpu-compatibility-matrix',
    generatedAt,
    requirements: GPU_COMPATIBILITY_REQUIREMENTS,
    families,
    totals: {
      families: GPU_FAMILIES.length,
      qualified: qualified.length,
      partial: partial.length,
      failed: failed.length,
      unavailable: unavailable.length,
    },
    decision: {
      passed,
      reasons,
      qualified,
      partial,
      failed,
      unavailable,
      solverIterationRecommendations,
      solverIterationConsensus,
    },
  };
}
