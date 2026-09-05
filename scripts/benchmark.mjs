#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import { validateGpuSelftestResult } from './gpuSelftest.mjs';
import {
  BENCHMARK_SCENES,
  DEFAULT_WARMUP_FRAMES,
  DEFAULT_BENCHMARK_SCENE_IDS,
  benchmarkScenePath,
  benchmarkSeed,
  createBenchmarkReport,
} from './benchmarkCore.mjs';

function usage() {
  return `Usage: npm run bench -- [options]

Options:
  --scene ID       Scène à exécuter (répétable, ou "all")
  --runs N         Nombre de runs par scène (défaut: 3)
  --warmup N       Frames de chauffe non mesurées par run (défaut: ${DEFAULT_WARMUP_FRAMES}, max: 300)
  --render-stride N Forcer le LOD SSFR 1, 2, 4 ou 8 (défaut: adaptatif)
  --iterations N    Verrouiller le budget PBF à 1, 2, 3 ou 4 itérations
  --jacobi-ping-pong Activer le ping-pong Jacobi V8 expérimental
  --legacy-jacobi-apply Conserver la passe de recopie deltaApply après chaque correction PBF
  --rho-scale N     Échelle expérimentale de densité cible 3D (0,5 à 2)
  --ipbf            Activer le solveur IPBF implicite expérimental en 3D
  --ipbf-interior   IPBF V2 : conserver la contrainte signée dans le cœur
  --ipbf-damping    Activer l'amortissement artificiel IPBF des équations 16–18
  --ipbf-no-damping Désactiver l'amortissement IPBF pour un A/B de diagnostic
  --seed N         Graine de base u32 (défaut: 20260831)
  --base URL       Réutiliser un serveur existant; sinon Vite est lancé
  --output FILE    Écrire le JSON dans FILE (défaut: stdout)
  --screenshot PNG Capturer l'unique run visible dans un PNG
  --chromium PATH  Chromium système à piloter (défaut: auto-détection)
  --headed         Ouvrir une vraie fenêtre Chromium au lieu du mode headless
  --subgroups      Activer la variante de scan subgroup quand disponible
  --software       Autoriser et forcer SwiftShader
  --timeout MS     Timeout par run (défaut: 120000)
  --list           Lister les scènes
  --help           Afficher cette aide`;
}

function parseArgs(argv) {
  const options = {
    sceneIds: [], runs: 3, warmupFrames: DEFAULT_WARMUP_FRAMES, seed: 20260831, base: null,
    output: null, screenshot: null, chromiumPath: process.env.CHROMIUM_BIN || null,
    headed: false, software: false, timeoutMs: 120_000, renderStride: 0,
    iterations: 0, rhoScale: 0, ipbf: false, ipbfInterior: false, ipbfDamping: false, ipbfNoDamping: false,
    subgroups: false, jacobiPingPong: false, legacyJacobiApply: false, list: false, help: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let i = 0; i < argv.length; i++){
    const arg = argv[i];
    if (arg === '--scene') options.sceneIds.push(value(arg, i++));
    else if (arg === '--runs') options.runs = Number(value(arg, i++));
    else if (arg === '--warmup') options.warmupFrames = Number(value(arg, i++));
    else if (arg === '--render-stride') options.renderStride = Number(value(arg, i++));
    else if (arg === '--iterations') options.iterations = Number(value(arg, i++));
    else if (arg === '--jacobi-ping-pong') options.jacobiPingPong = true;
    else if (arg === '--legacy-jacobi-apply') options.legacyJacobiApply = true;
    else if (arg === '--rho-scale') options.rhoScale = Number(value(arg, i++));
    else if (arg === '--ipbf') options.ipbf = true;
    else if (arg === '--ipbf-interior') { options.ipbf = true; options.ipbfInterior = true; }
    else if (arg === '--ipbf-damping') { options.ipbf = true; options.ipbfDamping = true; }
    else if (arg === '--ipbf-no-damping') { options.ipbf = true; options.ipbfNoDamping = true; options.ipbfDamping = false; }
    else if (arg === '--seed') options.seed = Number(value(arg, i++));
    else if (arg === '--base') options.base = value(arg, i++).replace(/\/$/, '');
    else if (arg === '--output') options.output = value(arg, i++);
    else if (arg === '--screenshot') options.screenshot = value(arg, i++);
    else if (arg === '--chromium') options.chromiumPath = value(arg, i++);
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, i++));
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--subgroups') options.subgroups = true;
    else if (arg === '--no-subgroups') options.subgroups = false;
    else if (arg === '--software') options.software = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (!Number.isSafeInteger(options.runs) || options.runs < 1 || options.runs > 30){
    throw new Error('--runs doit être un entier entre 1 et 30');
  }
  if (!Number.isSafeInteger(options.warmupFrames) || options.warmupFrames < 0 || options.warmupFrames > 300){
    throw new Error('--warmup doit être un entier entre 0 et 300');
  }
  if (options.renderStride !== 0 && ![1, 2, 4, 8].includes(options.renderStride)){
    throw new Error('--render-stride doit valoir 1, 2, 4 ou 8');
  }
  if (options.iterations !== 0 && ![1, 2, 3, 4].includes(options.iterations)){
    throw new Error('--iterations doit valoir 1, 2, 3 ou 4');
  }
  if (options.rhoScale !== 0 && (!Number.isFinite(options.rhoScale) || options.rhoScale < 0.5 || options.rhoScale > 2)){
    throw new Error('--rho-scale doit être compris entre 0,5 et 2');
  }
  if (options.jacobiPingPong && options.legacyJacobiApply) {
    throw new Error('--jacobi-ping-pong et --legacy-jacobi-apply sont incompatibles');
  }
  if (!Number.isSafeInteger(options.seed) || options.seed < 0 || options.seed > 0xffff_ffff){
    throw new Error('--seed doit être un entier u32');
  }
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1_000 || options.timeoutMs > 600_000){
    throw new Error('--timeout doit être compris entre 1000 et 600000 ms');
  }
  if (options.ipbf && !options.ipbfNoDamping) options.ipbfDamping = true;
  return options;
}

async function resolveChromiumPath(requested) {
  const candidates = requested
    ? [requested]
    : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'];
  for (const candidate of candidates){
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch { /* candidat absent */ }
  }
  if (requested) throw new Error(`Chromium introuvable ou non exécutable: ${requested}`);
  return null;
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
  while (Date.now() < deadline){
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

function resolveScenes(ids) {
  const selected = ids.length === 0 ? DEFAULT_BENCHMARK_SCENE_IDS : ids;
  const expanded = selected.includes('all') ? BENCHMARK_SCENES.map(scene => scene.id) : selected;
  const unique = [...new Set(expanded)];
  return unique.map(id => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === id);
    if (!scene) throw new Error(`scène inconnue: ${id}`);
    return scene;
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help){ console.log(usage()); return; }
  if (options.list){
    for (const scene of BENCHMARK_SCENES) console.log(`${scene.id}\t${scene.label}\t${scene.frames} frames`);
    return;
  }
  const scenes = resolveScenes(options.sceneIds);
  if (options.screenshot && (scenes.length !== 1 || options.runs !== 1)){
    throw new Error('--screenshot exige exactement une scène et un run');
  }
  const server = options.base ? null : await startLocalServer();
  const base = options.base || server.base;
  const executablePath = await resolveChromiumPath(options.chromiumPath);
  const launchArgs = ['--enable-unsafe-webgpu', '--no-sandbox'];
  if (options.software){
    launchArgs.push('--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--enable-features=SkiaGraphite');
  }
  const browser = await chromium.launch({
    headless: !options.headed,
    args: launchArgs,
    ...(executablePath ? { executablePath } : {}),
  });
  const runs = [];
  let environment = {};
  try {
    for (const scene of scenes){
      for (let runIndex = 0; runIndex < options.runs; runIndex++){
        const seed = benchmarkSeed(options.seed, scene.id, runIndex);
        const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
        const pageErrors = [];
        const consoleErrors = [];
        page.on('pageerror', caught => pageErrors.push(String(caught)));
        page.on('console', message => {
          if (message.type() === 'error') consoleErrors.push(message.text());
        });
        await page.addInitScript(({ deterministicSeed }) => {
          let state = deterministicSeed >>> 0 || 1;
          Math.random = () => {
            state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
            return (state >>> 0) / 0x1_0000_0000;
          };
        }, { deterministicSeed: seed });
        const started = performance.now();
        let result = null;
        let error = null;
        try {
          const extraQuery = {
            ...(options.renderStride > 0 ? { renderstride: options.renderStride } : {}),
            ...(options.iterations > 0 ? { iterations: options.iterations } : {}),
            ...(options.jacobiPingPong ? { pingpongjacobi: '' } : {}),
            ...(options.legacyJacobiApply ? { legacyjacobiapply: '' } : {}),
            ...(options.rhoScale > 0 ? { rhoscale: options.rhoScale } : {}),
            ...(options.ipbf ? { ipbf: '' } : {}),
            ...(options.ipbfInterior ? { ipbfinterior: '' } : {}),
            ...(options.ipbfNoDamping ? { ipbfnodamping: '' } : {}),
            ...(options.subgroups ? { subgroups: '' } : {}),
            ...(options.screenshot ? { visible: '' } : {}),
          };
          const path = benchmarkScenePath(
            scene,
            options.software,
            options.warmupFrames,
            extraQuery,
          );
          await page.goto(base + path, { waitUntil: 'load', timeout: 30_000 });
          await page.waitForFunction(() => window.__done === true, null, { timeout: options.timeoutMs });
          const payload = await page.evaluate(() => {
            const info = window.__gpuAdapter?.info;
            return {
              result: window.__result ?? null,
              userAgent: navigator.userAgent,
              adapter: info ? {
                vendor: info.vendor || '',
                architecture: info.architecture || '',
                device: info.device || '',
                description: info.description || '',
                subgroupMinSize: info.subgroupMinSize ?? null,
                subgroupMaxSize: info.subgroupMaxSize ?? null,
                features: [...window.__gpuAdapter.features],
              } : null,
            };
          });
          result = payload.result;
          if (Object.keys(environment).length === 0){
            environment = {
              browser: await browser.version(),
              userAgent: payload.userAgent,
              adapter: payload.adapter,
              executable: executablePath || 'playwright-bundled-chromium',
              headed: options.headed,
              software: options.software,
              viewport: '960x540@1',
              renderStrideOverride: options.renderStride || null,
              constraintIterationsOverride: options.iterations || null,
              jacobiPingPongRequested: options.jacobiPingPong,
              densityTargetScaleOverride: options.rhoScale || null,
              ipbfRequested: options.ipbf,
              ipbfInteriorRequested: options.ipbfInterior,
              ipbfDampingRequested: options.ipbfDamping,
              subgroupRequested: options.subgroups,
            };
          }
          const validation = validateGpuSelftestResult(result);
          if (!validation.ok) error = validation.reasons.join(' | ');
          if (options.screenshot) {
            await page.evaluate(() => {
              for (const child of document.body.children){
                if (child.id !== 'c') child.style.visibility = 'hidden';
              }
            });
            await page.locator('#c').screenshot({ path: options.screenshot, animations: 'disabled' });
          }
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        const durationMs = performance.now() - started;
        runs.push({
          sceneId: scene.id, runIndex, seed, durationMs, result,
          ok: error === null && pageErrors.length === 0 && consoleErrors.length === 0,
          error: error ?? pageErrors[0] ?? consoleErrors[0] ?? null,
          pageErrors,
          consoleErrors,
        });
        console.error(`${scene.id} #${runIndex + 1}/${options.runs}: ${error === null ? 'OK' : 'ÉCHEC — ' + error}`);
        await page.close();
      }
    }
  } finally {
    await browser.close();
    server?.close();
  }

  const report = createBenchmarkReport({
    runs, environment, baseSeed: options.seed, runsPerScene: options.runs,
    warmupFrames: options.warmupFrames,
  });
  const json = JSON.stringify(report, null, 2) + '\n';
  if (options.output) await writeFile(options.output, json, 'utf8');
  else process.stdout.write(json);
  if (report.totals.failed > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
