#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import {
  createGpuCompatibilityMatrix,
  evaluateGpuCompatibilityRecord,
  familyFromEnvironment,
  normalizeGpuFamily,
} from './gpuCompatibilityCore.mjs';
import { validateGpuSelftestResult } from './gpuSelftest.mjs';

const DEFAULT_EVIDENCE = Object.freeze({
  selftest: 'benchmarks/gtx1070-chromium151-p0-final-smoke-2026-08-31.json',
  presets: 'benchmarks/gtx1070-chromium151-preset-smoke-v22-2026-09-01.json',
  visual: 'benchmarks/gtx1070-chromium151-visual-regression-v1-2026-09-01.json',
  rendererSwitch: 'benchmarks/gtx1070-chromium151-renderer-switch-v20-2026-09-01.json',
  billboardVisual: 'benchmarks/gtx1070-chromium151-billboard-visual-regression-v20-2026-09-01.json',
  heightfield: 'benchmarks/gtx1070-chromium151-heightfield-gate-v21-2026-09-01.json',
  scale: 'benchmarks/gtx1070-chromium151-100k-surface-final-2026-09-01.json',
  longrun: 'benchmarks/gtx1070-chromium151-gpu-longrun-final-2026-09-01.json',
  solverIterations: 'benchmarks/gtx1070-chromium151-solver-iteration-matrix-v18-2026-09-01.json',
});

function usage() {
  return `Usage: npm run bench:gpu-compat -- [options]

Construit une matrice NVIDIA / AMD / Intel / Apple à partir de preuves réelles.

Options:
  --selftest FILE  Rapport produit 2D/3D (défaut: preuve GTX 1070 locale)
  --presets FILE   Smoke des quatre presets dans les trois modes
  --visual FILE    Rapport de régression visuelle SSFR
  --renderer-switch FILE  Rapport de continuité SSFR vers billboards
  --billboard-visual FILE Régression visuelle billboards sur quatre scènes
  --heightfield FILE Gate heightfield V21 (256², objet, capture, p95 ≤4 ms)
  --scale FILE     Rapport 100 k, 3 runs
  --longrun FILE   Rapport PBF rest/dam-break/rotation/impact, 10 000 pas
  --stress FILE    Rapport de stress produit continu de 20 minutes
  --solver-iterations FILE  Matrice Sol 2/3/4 avec contrôle Jean Timex
  --record FILE    Importer une matrice/fiche produite sur une autre famille (répétable)
  --family ID      Famille attendue: nvidia, amd, intel ou apple (sinon auto-détection)
  --chromium PATH  Chromium système (défaut: auto-détection)
  --headed         Lancer une vraie fenêtre Chromium (requis pour qualifier)
  --base URL       Réutiliser un serveur Water2D existant
  --no-probe       Fusion hors ligne; n'injecte aucune preuve locale par défaut
  --output FILE    Écrire le JSON dans FILE (défaut: stdout)
  --strict         Code 1 tant que les quatre familles ne sont pas qualifiées
  --help           Afficher cette aide`;
}

function parseArgs(argv) {
  let explicitEvidence = false;
  const options = {
    evidence: { ...DEFAULT_EVIDENCE },
    records: [],
    family: null,
    chromiumPath: process.env.CHROMIUM_BIN || null,
    headed: false,
    base: null,
    probe: true,
    output: null,
    strict: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  const evidenceValue = (kind, flag, index) => {
    explicitEvidence = true;
    options.evidence[kind] = value(flag, index);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--selftest') evidenceValue('selftest', arg, i++);
    else if (arg === '--presets') evidenceValue('presets', arg, i++);
    else if (arg === '--visual') evidenceValue('visual', arg, i++);
    else if (arg === '--renderer-switch') evidenceValue('rendererSwitch', arg, i++);
    else if (arg === '--billboard-visual') evidenceValue('billboardVisual', arg, i++);
    else if (arg === '--heightfield') evidenceValue('heightfield', arg, i++);
    else if (arg === '--scale') evidenceValue('scale', arg, i++);
    else if (arg === '--longrun') evidenceValue('longrun', arg, i++);
    else if (arg === '--stress') evidenceValue('stress', arg, i++);
    else if (arg === '--solver-iterations') evidenceValue('solverIterations', arg, i++);
    else if (arg === '--record') options.records.push(value(arg, i++));
    else if (arg === '--family') options.family = value(arg, i++);
    else if (arg === '--chromium') options.chromiumPath = value(arg, i++);
    else if (arg === '--base') options.base = value(arg, i++).replace(/\/$/, '');
    else if (arg === '--output') options.output = value(arg, i++);
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--no-probe') options.probe = false;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (options.family && !normalizeGpuFamily(options.family)) {
    throw new Error('--family doit valoir nvidia, amd, intel ou apple');
  }
  if (!options.probe && !explicitEvidence) options.evidence = {};
  return options;
}

async function resolveChromiumPath(requested) {
  const platformCandidates = process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      ]
    : process.platform === 'win32'
      ? [
          process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
          process.env['PROGRAMFILES(X86)'] && `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
          process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
        ].filter(Boolean)
      : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'];
  const candidates = requested
    ? [requested]
    : platformCandidates;
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch { /* candidat absent */ }
  }
  throw new Error(requested
    ? `Chromium introuvable ou non exécutable: ${requested}`
    : 'aucun Chromium système exécutable trouvé');
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4179;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitForServer(base, child) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite s'est arrêté avec le code ${child.exitCode}`);
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch { /* démarrage en cours */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Vite ne répond pas sur ${base}`);
}

async function startLocalServer() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npm, ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let diagnostics = '';
  child.stdout.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  try {
    await waitForServer(base, child);
  } catch (error) {
    child.kill('SIGTERM');
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${diagnostics}`);
  }
  return { base, close: () => child.kill('SIGTERM') };
}

async function probeChromium({ base, chromiumPath, headed }) {
  const browser = await chromium.launch({
    headless: !headed,
    executablePath: chromiumPath,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  try {
    const url = `${base}/?mode=3d&selftest=1&pcount=1000&fast=&benchmark=gpu-compatibility-probe`;
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForFunction(() => window.__done === true, null, { timeout: 90_000 });
    const payload = await page.evaluate(() => {
      const adapter = window.__gpuAdapter;
      if (!adapter) return { adapter: null, result: window.__result ?? null, userAgent: navigator.userAgent };
      const info = adapter.info ?? {};
      const limitNames = new Set([
        ...Object.keys(adapter.limits),
        ...Object.getOwnPropertyNames(Object.getPrototypeOf(adapter.limits) ?? {}),
      ]);
      const limits = {};
      for (const name of limitNames) {
        if (name === 'constructor') continue;
        const value = adapter.limits[name];
        if (typeof value === 'number') limits[name] = value;
      }
      return {
        adapter: {
          vendor: info.vendor || '',
          architecture: info.architecture || '',
          device: info.device || '',
          description: info.description || '',
          subgroupMinSize: info.subgroupMinSize ?? null,
          subgroupMaxSize: info.subgroupMaxSize ?? null,
          features: [...adapter.features].sort(),
          limits,
        },
        result: window.__result ?? null,
        userAgent: navigator.userAgent,
        wgslLanguageFeatures: navigator.gpu?.wgslLanguageFeatures
          ? [...navigator.gpu.wgslLanguageFeatures].sort()
          : [],
      };
    });
    const validation = validateGpuSelftestResult(payload.result);
    if (!validation.ok) throw new Error(`sonde produit invalide: ${validation.reasons.join(' | ')}`);
    if (!payload.adapter) throw new Error('GPUAdapter absent après le démarrage produit');
    return {
      browser: await browser.version(),
      userAgent: payload.userAgent,
      adapter: payload.adapter,
      wgslLanguageFeatures: payload.wgslLanguageFeatures,
      executable: chromiumPath,
      headed,
      software: false,
      viewport: '960x540@1',
      productSmoke: payload.result,
      pageErrors,
      consoleErrors,
    };
  } finally {
    await page.close();
    await browser.close();
  }
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function recordsFromImport(report) {
  if (Array.isArray(report?.families)) return report.families.filter(record => record.status !== 'unavailable');
  if (report?.family && report?.status) return [report];
  throw new Error('la fiche importée ne contient ni `families` ni une fiche `family/status`');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  const evidence = {};
  const sources = {};
  for (const [kind, path] of Object.entries(options.evidence)) {
    if (!path) continue;
    evidence[kind] = await readJson(path);
    sources[kind] = path;
  }
  const importedRecords = [];
  for (const path of options.records) importedRecords.push(...recordsFromImport(await readJson(path)));
  let server = null;
  let probe = null;
  try {
    if (options.probe) {
      const chromiumPath = await resolveChromiumPath(options.chromiumPath);
      server = options.base ? null : await startLocalServer();
      probe = await probeChromium({ base: options.base || server.base, chromiumPath, headed: options.headed });
    }
    const hasLocalEvidence = Object.values(evidence).some(Boolean);
    const hasCurrentMachine = Boolean(probe || hasLocalEvidence);
    const family = hasCurrentMachine
      ? normalizeGpuFamily(options.family) ?? familyFromEnvironment(probe)
        ?? familyFromEnvironment(evidence.selftest?.environment)
      : null;
    if (hasCurrentMachine && !family) throw new Error('famille GPU impossible à déduire; utilisez --family');
    const current = hasCurrentMachine
      ? evaluateGpuCompatibilityRecord({ family, probe, evidence, sources })
      : null;
    const records = current ? [...importedRecords, current] : importedRecords;
    if (records.length === 0) throw new Error('aucune fiche à fusionner et aucune preuve locale fournie');
    const report = createGpuCompatibilityMatrix({ records });
    const json = JSON.stringify(report, null, 2) + '\n';
    if (options.output) await writeFile(options.output, json);
    else process.stdout.write(json);
    if (family) {
      const record = report.families.find(candidate => candidate.family === family);
      console.error(
        `[gpu-compat] ${family}: ${record.status}; matrice ${report.totals.qualified}/${report.totals.families} qualifiée`,
      );
    } else {
      console.error(`[gpu-compat] fusion hors ligne: matrice ${report.totals.qualified}/${report.totals.families} qualifiée`);
    }
    if (options.output) console.error(`[gpu-compat] rapport: ${options.output}`);
    if (options.strict && !report.decision.passed) process.exitCode = 1;
  } finally {
    server?.close();
  }
}

main().catch(error => {
  console.error(`[gpu-compat] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 2;
});
