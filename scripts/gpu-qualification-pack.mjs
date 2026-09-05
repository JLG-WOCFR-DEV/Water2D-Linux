#!/usr/bin/env node
import { spawn, execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import {
  GPU_QUALIFICATION_JEAN_COMMIT,
  createGpuQualificationPlan,
  gpuQualificationOptionsFromEnvironment,
  validateJeanQualificationProvenance,
} from './gpuQualificationPackCore.mjs';
import { GPU_COMPATIBILITY_GATE_IDS } from './gpuCompatibilityCore.mjs';

const execFileAsync = promisify(execFile);

function usage() {
  return `Usage: npm run bench:gpu-pack -- [options]

Produit de bout en bout une fiche V24 sur une machine GPU physique.

Options requises:
  --family ID       nvidia, amd, intel ou apple
  --chromium PATH   Chrome/Chromium système à lancer en mode headed
  --jean-root DIR   clone propre de jeantimex/fluid au commit homologué
  --output-dir DIR  dossier isolé recevant rapports, captures et manifeste

Options:
  --baseline-dir DIR          baseline visuelle propre à la machine
  --billboard-baseline-dir DIR baseline billboards propre à la machine
  --heightfield-baseline-dir DIR baseline heightfield propre à la machine
  --manifest FILE             manifeste d'exécution
  Commit Jean verrouillé: ${GPU_QUALIFICATION_JEAN_COMMIT}
  --stress-duration MS        minimum et défaut: 1200000
  --stress-checkpoint MS      défaut: 60000
  --dry-run                   afficher le plan sans lancer de navigateur
  Les options requises peuvent aussi venir de WATER2D_GPU_FAMILY,
  WATER2D_CHROMIUM_PATH, WATER2D_JEAN_ROOT et WATER2D_GPU_OUTPUT_DIR.
  --help                      afficher cette aide`;
}

function parseArgs(argv) {
  const options = { ...gpuQualificationOptionsFromEnvironment(process.env), dryRun: false };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--family') options.family = value(flag, index++);
    else if (flag === '--chromium') options.chromiumPath = value(flag, index++);
    else if (flag === '--jean-root') options.jeanRoot = value(flag, index++);
    else if (flag === '--output-dir') options.outputDir = value(flag, index++);
    else if (flag === '--baseline-dir') options.baselineDir = value(flag, index++);
    else if (flag === '--billboard-baseline-dir') options.billboardBaselineDir = value(flag, index++);
    else if (flag === '--heightfield-baseline-dir') options.heightfieldBaselineDir = value(flag, index++);
    else if (flag === '--manifest') options.manifestPath = value(flag, index++);
    else if (flag === '--stress-duration') options.stressDurationMs = Number(value(flag, index++));
    else if (flag === '--stress-checkpoint') options.stressCheckpointMs = Number(value(flag, index++));
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--help' || flag === '-h') options.help = true;
    else throw new Error(`option inconnue: ${flag}`);
  }
  return options;
}

async function inspectJeanRepository(root, expectedCommit) {
  await access(`${root}/package.json`, constants.R_OK);
  const [{ stdout: revision }, { stdout: status }] = await Promise.all([
    execFileAsync('git', ['-C', root, 'rev-parse', 'HEAD']),
    execFileAsync('git', ['-C', root, 'status', '--porcelain']),
  ]);
  if (expectedCommit !== GPU_QUALIFICATION_JEAN_COMMIT) throw new Error('commit Jean interne non canonique');
  return validateJeanQualificationProvenance({ commit: revision, status });
}

async function preflight(plan) {
  await access(plan.options.chromiumPath, constants.X_OK);
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error('Chromium headed exige DISPLAY ou WAYLAND_DISPLAY sur Linux');
  }
  return inspectJeanRepository(plan.options.jeanRoot, plan.options.expectedJeanCommit);
}

async function writeManifest(plan, manifest) {
  await mkdir(plan.options.outputDir, { recursive: true });
  await writeFile(plan.options.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

async function runStep(step) {
  const executable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return new Promise((resolve, reject) => {
    const child = spawn(executable, step.npmArgs, { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${step.id}: exit ${code ?? 'null'}${signal ? `, signal ${signal}` : ''}`));
    });
  });
}

async function validateFinalReport(plan) {
  const report = JSON.parse(await readFile(plan.reports.compatibility, 'utf8'));
  const record = report.families?.find(candidate => candidate.family === plan.options.family);
  if (!record) throw new Error(`fiche ${plan.options.family} absente du rapport final`);
  const failedGates = Object.entries(record.gates ?? {})
    .filter(([, gate]) => gate?.state !== 'pass')
    .map(([name, gate]) => `${name}:${gate?.state ?? 'absent'}`);
  if (record.status !== 'qualified' || failedGates.length > 0) {
    throw new Error(`qualification ${plan.options.family} refusée: ${record.status}; ${failedGates.join(', ')}`);
  }
  if (Object.keys(record.gates).length !== GPU_COMPATIBILITY_GATE_IDS.length
    || GPU_COMPATIBILITY_GATE_IDS.some(gate => !record.gates?.[gate])) {
    throw new Error('la fiche finale ne contient pas exactement les douze gates V23 attendus');
  }
  return {
    status: record.status,
    browser: record.browser,
    adapter: record.adapter,
    gates: Object.keys(record.gates),
    solverRecommendation: record.gates.solverIterationMatrix?.metrics?.recommendation ?? null,
  };
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) {
    console.log(usage());
    return;
  }
  const plan = createGpuQualificationPlan(parsed);
  if (parsed.dryRun) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  const jean = await preflight(plan);
  const manifest = {
    schemaVersion: plan.schemaVersion,
    kind: 'water2d-gpu-qualification-pack',
    family: plan.options.family,
    chromium: plan.options.chromiumPath,
    headed: true,
    runner: { platform: process.platform, arch: process.arch, node: process.version },
    jean,
    startedAt: new Date().toISOString(),
    completedAt: null,
    status: 'running',
    reports: plan.reports,
    steps: [],
    decision: null,
  };
  await writeManifest(plan, manifest);
  try {
    for (const planned of plan.steps) {
      const record = { id: planned.id, startedAt: new Date().toISOString(), completedAt: null, status: 'running' };
      manifest.steps.push(record);
      await writeManifest(plan, manifest);
      console.error(`[gpu-pack] ${planned.id} (${manifest.steps.length}/${plan.steps.length})`);
      await runStep(planned);
      record.completedAt = new Date().toISOString();
      record.status = 'passed';
      await writeManifest(plan, manifest);
    }
    manifest.decision = await validateFinalReport(plan);
    manifest.status = 'qualified';
    manifest.completedAt = new Date().toISOString();
    await writeManifest(plan, manifest);
    console.error(`[gpu-pack] ${plan.options.family}: QUALIFIED 12/12; ${plan.options.manifestPath}`);
  } catch (error) {
    const active = manifest.steps.at(-1);
    if (active?.status === 'running') {
      active.status = 'failed';
      active.completedAt = new Date().toISOString();
      active.error = error instanceof Error ? error.message : String(error);
    }
    manifest.status = 'failed';
    manifest.completedAt = new Date().toISOString();
    manifest.decision = { error: error instanceof Error ? error.message : String(error) };
    await writeManifest(plan, manifest);
    throw error;
  }
}

main().catch(error => {
  console.error(`[gpu-pack] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  console.error(usage());
  process.exitCode = 1;
});
