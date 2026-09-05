import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GPU_QUALIFICATION_JEAN_COMMIT,
  GPU_QUALIFICATION_STRESS_DURATION_MS,
  createGpuQualificationPlan,
  gpuQualificationOptionsFromEnvironment,
  normalizeGpuQualificationOptions,
  validateJeanQualificationProvenance,
} from '../scripts/gpuQualificationPackCore.mjs';

const options = {
  family: 'nvidia',
  chromiumPath: '/usr/bin/chromium',
  jeanRoot: '/tmp/jeantimex-fluid',
  outputDir: '/tmp/water2d-gpu-pack',
};

describe('pack de qualification GPU V24', () => {
  it('construit les 29 étapes, le smoke presets, les preuves renderer/heightfield et les quinze preuves Sol 2/3/4', () => {
    const plan = createGpuQualificationPlan(options);
    expect(plan.schemaVersion).toBe(6);
    expect(plan.steps).toHaveLength(29);
    expect(plan.steps.map(step => step.id)).toEqual([
      'product-selftest', 'product-preset-smoke', 'visual-baseline', 'visual-regression',
      'renderer-switch', 'billboard-visual-baseline', 'billboard-visual-regression',
      'heightfield-calm', 'heightfield-visual-baseline', 'heightfield-visual-regression', 'heightfield-gate',
      'cross-iterations2', 'longrun-iterations2', 'traction-pbf-iterations2',
      'traction-clamped-iterations2', 'scale-100k-iterations2',
      'cross-iterations3', 'longrun-iterations3', 'traction-pbf-iterations3',
      'traction-clamped-iterations3', 'scale-100k-iterations3',
      'cross-iterations4', 'longrun-iterations4', 'traction-pbf-iterations4',
      'traction-clamped-iterations4', 'scale-100k-iterations4',
      'solver-iteration-matrix', 'continuous-stress-20m', 'gpu-compatibility-matrix',
    ]);
    expect(Object.keys(plan.reports.budgets)).toEqual(['2', '3', '4']);
    const budgetReports = plan.reports.budgets as Record<string, Record<string, string>>;
    expect(Object.values(budgetReports).flatMap(report => Object.values(report))).toHaveLength(18);
  });

  it('impose le Chromium système headed à chaque étape navigateur', () => {
    const plan = createGpuQualificationPlan(options);
    for (const step of plan.steps.filter(step => step.requiresBrowser)) {
      expect(step.npmArgs).toContain('--headed');
      const chromiumIndex = step.npmArgs.indexOf('--chromium');
      expect(chromiumIndex).toBeGreaterThan(-1);
      expect(step.npmArgs[chromiumIndex + 1]).toBe('/usr/bin/chromium');
    }
    expect(plan.steps.find(step => step.id === 'solver-iteration-matrix')?.requiresBrowser).toBe(false);
    expect(plan.steps.find(step => step.id === 'heightfield-gate')?.requiresBrowser).toBe(false);
  });

  it('branche la fiche finale exclusivement sur les preuves produites par le pack', () => {
    const plan = createGpuQualificationPlan(options);
    const final = plan.steps.at(-1);
    expect(final?.npmArgs).toEqual(expect.arrayContaining([
      '--family', 'nvidia',
      '--selftest', plan.reports.selftest,
      '--presets', plan.reports.presets,
      '--visual', plan.reports.visual,
      '--renderer-switch', plan.reports.rendererSwitch,
      '--billboard-visual', plan.reports.billboardVisual,
      '--heightfield', plan.reports.heightfieldGate,
      '--scale', plan.reports.budgets[3].scale,
      '--longrun', plan.reports.budgets[3].longrun,
      '--stress', plan.reports.stress,
      '--solver-iterations', plan.reports.solverIterations,
    ]));
  });

  it('conserve les chemins Chromium contenant des espaces sans shell intermédiaire', () => {
    const chromiumPath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const plan = createGpuQualificationPlan({ ...options, family: 'apple', chromiumPath });
    const probe = plan.steps.at(-1);
    expect(probe?.npmArgs[probe.npmArgs.indexOf('--chromium') + 1]).toBe(chromiumPath);
  });

  it('lit sans réinterprétation shell les chemins Windows et macOS fournis par environnement', () => {
    const windows = gpuQualificationOptionsFromEnvironment({
      WATER2D_GPU_FAMILY: 'intel',
      WATER2D_CHROMIUM_PATH: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      WATER2D_JEAN_ROOT: 'D:\\Actions Runner\\work\\Water2D\\jean-fluid',
      WATER2D_GPU_OUTPUT_DIR: 'D:\\Actions Runner\\work\\Water2D\\qualification output\\intel',
    });
    const mac = gpuQualificationOptionsFromEnvironment({
      WATER2D_GPU_FAMILY: 'apple',
      WATER2D_CHROMIUM_PATH: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      WATER2D_JEAN_ROOT: '/Users/runner/Actions Work/jean-fluid',
      WATER2D_GPU_OUTPUT_DIR: '/Users/runner/Actions Work/qualification output/apple',
    });
    expect(normalizeGpuQualificationOptions(windows)).toMatchObject(windows);
    expect(normalizeGpuQualificationOptions(mac)).toMatchObject(mac);
  });

  it('garde les inputs du workflow hors de la commande shell', () => {
    const workflow = readFileSync(join(process.cwd(), '.github/workflows/gpu-qualification.yml'), 'utf8');
    expect(workflow).toContain('run: node scripts/gpu-qualification-pack.mjs');
    expect(workflow).toContain('WATER2D_CHROMIUM_PATH: ${{ inputs.chromium_path }}');
    expect(workflow).not.toContain('--chromium "${{ inputs.chromium_path }}"');
    expect(workflow).not.toContain('--family "${{ inputs.family }}"');
  });

  it('refuse une famille inconnue et un stress plus court que vingt minutes', () => {
    expect(() => normalizeGpuQualificationOptions({ ...options, family: 'swiftshader' })).toThrow('nvidia');
    expect(() => normalizeGpuQualificationOptions({
      ...options,
      stressDurationMs: GPU_QUALIFICATION_STRESS_DURATION_MS - 1,
    })).toThrow(String(GPU_QUALIFICATION_STRESS_DURATION_MS));
  });

  it('verrouille par défaut le commit Jean Timex audité', () => {
    const normalized = normalizeGpuQualificationOptions(options);
    expect(normalized.expectedJeanCommit).toBe(GPU_QUALIFICATION_JEAN_COMMIT);
    expect(normalized.stressDurationMs).toBe(1_200_000);
    expect(normalized.manifestPath).toBe('/tmp/water2d-gpu-pack/qualification-manifest.json');
    expect(normalized.billboardBaselineDir).toBe('/tmp/water2d-gpu-pack/visual-baseline-billboard');
    expect(normalized.heightfieldBaselineDir).toBe('/tmp/water2d-gpu-pack/visual-baseline-heightfield');
  });

  it('refuse un autre commit Jean Timex ou un clone modifié', () => {
    expect(validateJeanQualificationProvenance({
      commit: GPU_QUALIFICATION_JEAN_COMMIT,
      status: '',
    })).toEqual({ commit: GPU_QUALIFICATION_JEAN_COMMIT, clean: true });
    expect(() => validateJeanQualificationProvenance({ commit: 'deadbeef' })).toThrow('commit');
    expect(() => validateJeanQualificationProvenance({
      commit: GPU_QUALIFICATION_JEAN_COMMIT,
      status: ' M src/main.ts',
    })).toThrow('propre');
  });
});
