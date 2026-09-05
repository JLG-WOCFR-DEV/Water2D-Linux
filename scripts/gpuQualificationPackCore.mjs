import { join } from 'node:path';

export const GPU_QUALIFICATION_PACK_SCHEMA_VERSION = 6;
export const GPU_QUALIFICATION_STRESS_DURATION_MS = 20 * 60 * 1000;
export const GPU_QUALIFICATION_JEAN_COMMIT = '9daf3ae2add7dedc3eadcc10da5e4a44ef1b771f';
export const GPU_QUALIFICATION_FAMILIES = Object.freeze(['nvidia', 'amd', 'intel', 'apple']);
export const GPU_QUALIFICATION_BUDGETS = Object.freeze([2, 3, 4]);

export function gpuQualificationOptionsFromEnvironment(environment = {}) {
  return {
    family: environment.WATER2D_GPU_FAMILY,
    chromiumPath: environment.WATER2D_CHROMIUM_PATH,
    jeanRoot: environment.WATER2D_JEAN_ROOT,
    outputDir: environment.WATER2D_GPU_OUTPUT_DIR,
  };
}

function requireText(value, name) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${name} est requis`);
  return text;
}

export function normalizeGpuQualificationOptions(options = {}) {
  const family = requireText(options.family, '--family').toLowerCase();
  if (!GPU_QUALIFICATION_FAMILIES.includes(family)) {
    throw new Error('--family doit valoir nvidia, amd, intel ou apple');
  }
  const stressDurationMs = Number(options.stressDurationMs ?? GPU_QUALIFICATION_STRESS_DURATION_MS);
  const stressCheckpointMs = Number(options.stressCheckpointMs ?? 60_000);
  if (!Number.isSafeInteger(stressDurationMs) || stressDurationMs < GPU_QUALIFICATION_STRESS_DURATION_MS) {
    throw new Error(`--stress-duration doit être >= ${GPU_QUALIFICATION_STRESS_DURATION_MS}`);
  }
  if (!Number.isSafeInteger(stressCheckpointMs) || stressCheckpointMs < 10_000
    || stressCheckpointMs > stressDurationMs) {
    throw new Error('--stress-checkpoint doit être compris entre 10000 et la durée du stress');
  }
  const outputDir = requireText(options.outputDir, '--output-dir');
  return {
    family,
    chromiumPath: requireText(options.chromiumPath, '--chromium'),
    jeanRoot: requireText(options.jeanRoot, '--jean-root'),
    expectedJeanCommit: GPU_QUALIFICATION_JEAN_COMMIT,
    outputDir,
    baselineDir: String(options.baselineDir ?? join(outputDir, 'visual-baseline')),
    billboardBaselineDir: String(options.billboardBaselineDir ?? join(outputDir, 'visual-baseline-billboard')),
    heightfieldBaselineDir: String(options.heightfieldBaselineDir ?? join(outputDir, 'visual-baseline-heightfield')),
    manifestPath: String(options.manifestPath ?? join(outputDir, 'qualification-manifest.json')),
    stressDurationMs,
    stressCheckpointMs,
  };
}

export function validateJeanQualificationProvenance({ commit, status = '' }) {
  const revision = String(commit ?? '').trim();
  if (revision !== GPU_QUALIFICATION_JEAN_COMMIT) {
    throw new Error(`Jean Timex: commit ${revision || 'absent'} != ${GPU_QUALIFICATION_JEAN_COMMIT}`);
  }
  if (String(status).trim()) throw new Error('Jean Timex: le clone doit être propre avant la qualification');
  return { commit: revision, clean: true };
}

const step = (id, script, args, outputs, requiresBrowser = true) => Object.freeze({
  id,
  npmArgs: Object.freeze(['run', script, '--', ...args]),
  outputs: Object.freeze(outputs),
  requiresBrowser,
});

export function createGpuQualificationPlan(input) {
  const options = normalizeGpuQualificationOptions(input);
  const file = name => join(options.outputDir, name);
  const directory = name => join(options.outputDir, name);
  const browser = ['--chromium', options.chromiumPath, '--headed'];
  const reports = {
    selftest: file('product-selftest.json'),
    presets: file('product-preset-smoke.json'),
    visualBaseline: file('visual-baseline-report.json'),
    visual: file('visual-regression.json'),
    rendererSwitch: file('renderer-switch.json'),
    rendererSwitchScreenshot: file('renderer-switch.png'),
    billboardVisualBaseline: file('billboard-visual-baseline-report.json'),
    billboardVisual: file('billboard-visual-regression.json'),
    heightfield: file('heightfield-calm.json'),
    heightfieldScreenshot: file('heightfield-calm.png'),
    heightfieldVisualBaseline: file('heightfield-visual-baseline-report.json'),
    heightfieldVisual: file('heightfield-visual-regression.json'),
    heightfieldGate: file('heightfield-gate.json'),
    stress: file('gpu-stress-20m.json'),
    stressScreenshot: file('gpu-stress-20m.png'),
    solverIterations: file('solver-iteration-matrix.json'),
    compatibility: file('gpu-compatibility-matrix.json'),
    budgets: {},
  };
  const steps = [
    step('product-selftest', 'bench', [
      '--scene', 'impact-2d-gpu',
      '--scene', 'rest-3d-pbf',
      '--scene', 'coupled-3d-flex',
      '--runs', '1', '--warmup', '120',
      ...browser, '--output', reports.selftest,
    ], [reports.selftest]),
    step('product-preset-smoke', 'bench:presets', [
      ...browser, '--output', reports.presets,
    ], [reports.presets]),
    step('visual-baseline', 'bench:visual', [
      '--update-baseline', '--runs', '3', '--baseline-dir', options.baselineDir,
      ...browser, '--output', reports.visualBaseline,
    ], [reports.visualBaseline, options.baselineDir]),
    step('visual-regression', 'bench:visual', [
      '--runs', '3', '--baseline-dir', options.baselineDir,
      '--artifacts-dir', directory('visual-runs'),
      ...browser, '--output', reports.visual,
    ], [reports.visual, directory('visual-runs')]),
    step('renderer-switch', 'bench', [
      '--scene', 'renderer-switch-3d-pbf', '--runs', '1', '--warmup', '30',
      ...browser, '--output', reports.rendererSwitch,
      '--screenshot', reports.rendererSwitchScreenshot,
    ], [reports.rendererSwitch, reports.rendererSwitchScreenshot]),
    step('billboard-visual-baseline', 'bench:visual', [
      '--renderer', 'billboard', '--update-baseline', '--runs', '3',
      '--baseline-dir', options.billboardBaselineDir,
      ...browser, '--output', reports.billboardVisualBaseline,
    ], [reports.billboardVisualBaseline, options.billboardBaselineDir]),
    step('billboard-visual-regression', 'bench:visual', [
      '--renderer', 'billboard', '--runs', '3',
      '--baseline-dir', options.billboardBaselineDir,
      '--artifacts-dir', directory('billboard-visual-runs'),
      ...browser, '--output', reports.billboardVisual,
    ], [reports.billboardVisual, directory('billboard-visual-runs')]),
    step('heightfield-calm', 'bench', [
      '--scene', 'heightfield-calm-3d-pbf', '--runs', '1', '--warmup', '60',
      ...browser, '--output', reports.heightfield,
      '--screenshot', reports.heightfieldScreenshot,
    ], [reports.heightfield, reports.heightfieldScreenshot]),
    step('heightfield-visual-baseline', 'bench:visual', [
      '--renderer', 'heightfield', '--update-baseline', '--runs', '3',
      '--baseline-dir', options.heightfieldBaselineDir,
      ...browser, '--output', reports.heightfieldVisualBaseline,
    ], [reports.heightfieldVisualBaseline, options.heightfieldBaselineDir]),
    step('heightfield-visual-regression', 'bench:visual', [
      '--renderer', 'heightfield', '--runs', '3',
      '--baseline-dir', options.heightfieldBaselineDir,
      '--artifacts-dir', directory('heightfield-visual-runs'),
      ...browser, '--output', reports.heightfieldVisual,
    ], [reports.heightfieldVisual, directory('heightfield-visual-runs')]),
    step('heightfield-gate', 'bench:heightfield-gate', [
      '--input', reports.heightfield, '--capture', reports.heightfieldScreenshot,
      '--visual', reports.heightfieldVisual,
      '--output', reports.heightfieldGate,
    ], [reports.heightfieldGate], false),
  ];

  for (const budget of GPU_QUALIFICATION_BUDGETS) {
    const budgetReports = {
      cross: file(`cross-iterations${budget}.json`),
      crossScreenshots: directory(`cross-iterations${budget}`),
      longrun: file(`longrun-iterations${budget}.json`),
      tractionPbf: file(`traction-pbf-iterations${budget}.json`),
      tractionClamped: file(`traction-clamped-iterations${budget}.json`),
      scale: file(`scale-100k-iterations${budget}.json`),
    };
    reports.budgets[budget] = budgetReports;
    steps.push(
      step(`cross-iterations${budget}`, 'bench:cross', [
        '--jean-root', options.jeanRoot, '--runs', '1', '--homologated',
        '--water-iterations', String(budget), '--settling-windows', '2',
        '--solver-windows', '30', ...browser, '--output', budgetReports.cross,
        '--screenshots', budgetReports.crossScreenshots,
      ], [budgetReports.cross, budgetReports.crossScreenshots]),
      step(`longrun-iterations${budget}`, 'bench', [
        '--scene', 'gpu-longrun-rest-3d-pbf',
        '--scene', 'gpu-longrun-dam-break-3d-pbf',
        '--scene', 'gpu-longrun-rotation-3d-pbf',
        '--scene', 'gpu-longrun-impact-3d-pbf',
        '--runs', '1', '--warmup', '0', '--iterations', String(budget),
        ...browser, '--output', budgetReports.longrun,
      ], [budgetReports.longrun]),
      step(`traction-pbf-iterations${budget}`, 'bench', [
        '--scene', 'gpu-traction-3d-pbf', '--runs', '3', '--warmup', '0',
        '--iterations', String(budget), ...browser, '--output', budgetReports.tractionPbf,
      ], [budgetReports.tractionPbf]),
      step(`traction-clamped-iterations${budget}`, 'bench', [
        '--scene', 'gpu-traction-3d-pbf', '--runs', '3', '--warmup', '0',
        '--iterations', String(budget), '--ipbf', ...browser,
        '--output', budgetReports.tractionClamped,
      ], [budgetReports.tractionClamped]),
      step(`scale-100k-iterations${budget}`, 'bench', [
        '--scene', 'scale-100k-3d-pbf', '--runs', '3', '--warmup', '120',
        '--iterations', String(budget), ...browser, '--output', budgetReports.scale,
      ], [budgetReports.scale]),
    );
  }

  const solverArgs = [];
  for (const [kind, property] of [
    ['cross', 'cross'],
    ['longrun', 'longrun'],
    ['traction-pbf', 'tractionPbf'],
    ['traction-clamped', 'tractionClamped'],
    ['scale', 'scale'],
  ]) {
    for (const budget of GPU_QUALIFICATION_BUDGETS) {
      solverArgs.push(`--${kind}-${budget}`, reports.budgets[budget][property]);
    }
  }
  solverArgs.push('--output', reports.solverIterations);
  steps.push(
    step('solver-iteration-matrix', 'bench:solver-iterations', solverArgs, [reports.solverIterations], false),
    step('continuous-stress-20m', 'bench:gpu-stress', [
      '--duration', String(options.stressDurationMs),
      '--checkpoint', String(options.stressCheckpointMs),
      '--particles', '12000', ...browser,
      '--output', reports.stress, '--screenshot', reports.stressScreenshot,
    ], [reports.stress, reports.stressScreenshot]),
    step('gpu-compatibility-matrix', 'bench:gpu-compat', [
      '--family', options.family,
      '--selftest', reports.selftest,
      '--presets', reports.presets,
      '--visual', reports.visual,
      '--renderer-switch', reports.rendererSwitch,
      '--billboard-visual', reports.billboardVisual,
      '--heightfield', reports.heightfieldGate,
      '--scale', reports.budgets[3].scale,
      '--longrun', reports.budgets[3].longrun,
      '--stress', reports.stress,
      '--solver-iterations', reports.solverIterations,
      ...browser, '--output', reports.compatibility,
    ], [reports.compatibility]),
  );

  return Object.freeze({
    schemaVersion: GPU_QUALIFICATION_PACK_SCHEMA_VERSION,
    options: Object.freeze(options),
    reports: Object.freeze(reports),
    steps: Object.freeze(steps),
  });
}
