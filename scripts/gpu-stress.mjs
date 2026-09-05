#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import {
  GPU_STRESS_MINIMUM_DURATION_MS,
  GPU_STRESS_SCENE_ID,
  createGpuStressReport,
} from './gpuStressCore.mjs';

function usage() {
  return `Usage: npm run bench:gpu-stress -- [options]

Options:
  --duration MS    Durée continue (défaut: ${GPU_STRESS_MINIMUM_DURATION_MS})
  --checkpoint MS Intervalle de télémétrie (défaut: 60000)
  --particles N   Particules de la scène stress (défaut: 12000)
  --chromium PATH Chromium système (défaut: auto-détection)
  --headed         Ouvrir une vraie fenêtre Chromium (requis pour qualifier)
  --base URL       Réutiliser un serveur Water2D existant
  --output FILE    Rapport JSON (défaut: stdout)
  --screenshot PNG Capture finale
  --allow-incomplete Code 0 pour un aperçu plus court que 20 minutes
  --help           Afficher cette aide`;
}

function parseArgs(argv) {
  const options = {
    durationMs: GPU_STRESS_MINIMUM_DURATION_MS,
    checkpointMs: 60_000,
    particles: 12_000,
    chromiumPath: process.env.CHROMIUM_BIN || null,
    headed: false,
    base: null,
    output: null,
    screenshot: null,
    allowIncomplete: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--duration') options.durationMs = Number(value(arg, i++));
    else if (arg === '--checkpoint') options.checkpointMs = Number(value(arg, i++));
    else if (arg === '--particles') options.particles = Number(value(arg, i++));
    else if (arg === '--chromium') options.chromiumPath = value(arg, i++);
    else if (arg === '--base') options.base = value(arg, i++).replace(/\/$/, '');
    else if (arg === '--output') options.output = value(arg, i++);
    else if (arg === '--screenshot') options.screenshot = value(arg, i++);
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--allow-incomplete') options.allowIncomplete = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (!Number.isSafeInteger(options.durationMs) || options.durationMs < 1_000 || options.durationMs > 3_600_000) {
    throw new Error('--duration doit être un entier entre 1000 et 3600000 ms');
  }
  if (!Number.isSafeInteger(options.checkpointMs) || options.checkpointMs < 1_000 || options.checkpointMs > 300_000) {
    throw new Error('--checkpoint doit être un entier entre 1000 et 300000 ms');
  }
  if (!Number.isSafeInteger(options.particles) || options.particles < 1_000 || options.particles > 100_000) {
    throw new Error('--particles doit être un entier entre 1000 et 100000');
  }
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

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readHealth(page) {
  return page.evaluate(() => window.__gpuHealth?.() ?? null);
}

async function adapterPayload(page) {
  return page.evaluate(() => {
    const adapter = window.__gpuAdapter;
    const info = adapter?.info ?? {};
    return {
      userAgent: navigator.userAgent,
      adapter: adapter ? {
        vendor: info.vendor || '',
        architecture: info.architecture || '',
        device: info.device || '',
        description: info.description || '',
        subgroupMinSize: info.subgroupMinSize ?? null,
        subgroupMaxSize: info.subgroupMaxSize ?? null,
        features: [...adapter.features].sort(),
      } : null,
    };
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  const chromiumPath = await resolveChromiumPath(options.chromiumPath);
  const server = options.base ? null : await startLocalServer();
  const base = options.base || server.base;
  const browser = await chromium.launch({
    headless: !options.headed,
    executablePath: chromiumPath,
    args: [
      '--enable-unsafe-webgpu', '--no-sandbox', '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const pageCrashes = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(`${request.url()}: ${request.failure()?.errorText || 'échec'}`));
  page.on('crash', () => pageCrashes.push('renderer process crashed'));
  let report = null;
  const checkpoints = [];
  let startedAt = null;
  const writeReport = async (endedAt, environment, screenshot = null) => {
    if (startedAt === null) throw new Error('horloge de stress non initialisée');
    report = createGpuStressReport({
      startedAt,
      endedAt,
      targetDurationMs: options.durationMs,
      environment,
      particleCount: options.particles,
      checkpoints,
      pageErrors,
      consoleErrors,
      failedRequests,
      pageCrashes,
      screenshot,
    });
    if (options.output) {
      await mkdir(dirname(options.output), { recursive: true });
      await writeFile(options.output, JSON.stringify(report, null, 2) + '\n');
    }
  };
  let environment = null;
  try {
    const url = `${base}/?mode=3d&pcount=${options.particles}&fast=&benchmark=${GPU_STRESS_SCENE_ID}`;
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await page.bringToFront();
    await page.waitForFunction(() => window.__gpuHealth?.().ready === true, null, { timeout: 90_000 });
    const payload = await adapterPayload(page);
    if (!payload.adapter) throw new Error('GPUAdapter absent après le démarrage de la scène');
    environment = {
      browser: await browser.version(),
      userAgent: payload.userAgent,
      adapter: payload.adapter,
      executable: chromiumPath,
      headed: options.headed,
      software: false,
      viewport: '960x540@1',
    };
    const initialHealth = await readHealth(page);
    startedAt = performance.now();
    checkpoints.push({ elapsedMs: 0, capturedAt: new Date().toISOString(), health: initialHealth });
    await writeReport(performance.now(), environment);
    console.error(`[gpu-stress] ${GPU_STRESS_SCENE_ID}: 0/${Math.round(options.durationMs / 1000)} s`);
    let nextCheckpoint = Math.min(options.checkpointMs, options.durationMs);
    while (performance.now() - startedAt < options.durationMs) {
      const remaining = options.durationMs - (performance.now() - startedAt);
      await delay(Math.min(1000, Math.max(50, remaining)));
      const elapsed = performance.now() - startedAt;
      if (elapsed + 1 < nextCheckpoint && elapsed < options.durationMs) continue;
      const health = await readHealth(page);
      checkpoints.push({ elapsedMs: +elapsed.toFixed(3), capturedAt: new Date().toISOString(), health });
      await writeReport(performance.now(), environment);
      console.error(
        `[gpu-stress] ${Math.round(elapsed / 1000)}/${Math.round(options.durationMs / 1000)} s`
        + ` • ${health?.frameCount ?? 0} frames • ${health?.particleCount ?? 0} particules`,
      );
      if (!health || health.fatalGpuError || health.rendererError || health.simulationError) break;
      nextCheckpoint += options.checkpointMs;
    }
    const elapsed = performance.now() - startedAt;
    if ((checkpoints.at(-1)?.elapsedMs ?? -1) + 1000 < elapsed) {
      checkpoints.push({ elapsedMs: +elapsed.toFixed(3), capturedAt: new Date().toISOString(), health: await readHealth(page) });
    }
    let screenshot = null;
    if (options.screenshot) {
      await mkdir(dirname(options.screenshot), { recursive: true });
      const bytes = await page.screenshot({ path: options.screenshot });
      screenshot = { path: options.screenshot, bytes: bytes.length };
    }
    await writeReport(performance.now(), environment, screenshot);
    console.error(`[gpu-stress] décision: ${report.decision.passed ? 'PASS' : 'FAIL'}`);
    if (options.output) console.error(`[gpu-stress] rapport: ${options.output}`);
    if (!report.decision.passed && !options.allowIncomplete) process.exitCode = 1;
    if (!options.output) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    server?.close();
  }
}

main().catch(error => {
  console.error(`[gpu-stress] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 2;
});
