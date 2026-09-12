#!/usr/bin/env node
/** Suite manuelle G14 : le pack officiel s'arrête à visual-baseline (gate GTX 1070). */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createGpuQualificationPlan } from '../../../scripts/gpuQualificationPackCore.mjs';

const outputDir = 'docs/reviews/2026-09-08-g14/qualification/apple';
const already = new Set(['product-selftest', 'product-preset-smoke', 'visual-baseline']);
const plan = createGpuQualificationPlan({
  family: 'apple',
  chromiumPath: '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  jeanRoot: '/tmp/jeantimex-fluid',
  outputDir,
});

const logPath = `${outputDir}/continuation-manifest.json`;
const log = {
  kind: 'water2d-g14-apple-continuation',
  reason: 'Le pack V24 s’arrête si visual-baseline n’est pas l’environnement GTX 1070 / /usr/bin/chromium. Suite jouée telle quelle, sans changer les seuils.',
  startedAt: new Date().toISOString(),
  steps: [],
};

async function save() {
  await mkdir(outputDir, { recursive: true });
  await writeFile(logPath, `${JSON.stringify(log, null, 2)}\n`);
}

function runStep(step) {
  const executable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return new Promise(resolve => {
    const child = spawn(executable, step.npmArgs, { stdio: 'inherit' });
    child.once('error', error => resolve({ code: 1, error: error.message }));
    child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal }));
  });
}

await save();
for (const planned of plan.steps) {
  if (already.has(planned.id)) continue;
  const record = { id: planned.id, startedAt: new Date().toISOString(), status: 'running' };
  log.steps.push(record);
  await save();
  console.error(`[g14-continue] ${planned.id} (${log.steps.length} restantes lancées)`);
  const result = await runStep(planned);
  record.completedAt = new Date().toISOString();
  record.exitCode = result.code;
  record.signal = result.signal ?? null;
  record.status = result.code === 0 ? 'passed' : 'failed';
  if (result.error) record.error = result.error;
  await save();
}
log.completedAt = new Date().toISOString();
log.passed = log.steps.filter(s => s.status === 'passed').length;
log.failed = log.steps.filter(s => s.status === 'failed').length;
await save();
console.error(`[g14-continue] done passed=${log.passed} failed=${log.failed} ${logPath}`);
try {
  const pack = JSON.parse(await readFile(`${outputDir}/qualification-manifest.json`, 'utf8'));
  pack.continuation = { path: logPath, passed: log.passed, failed: log.failed };
  await writeFile(`${outputDir}/qualification-manifest.json`, `${JSON.stringify(pack, null, 2)}\n`);
} catch { /* pack déjà archivé */ }
process.exit(log.failed > 0 ? 1 : 0);
