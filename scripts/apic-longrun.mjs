#!/usr/bin/env node
import { spawn, execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import {
  APIC_LONG_RUN_MODES,
  APIC_LONG_RUN_SCENE_CONTRACTS,
  createApicLongRunReport,
  createApicLongRunSceneCase,
} from './apicLongRunCore.mjs';
import {
  APIC_SCENE_IDS,
} from './apicSceneMatrixCore.mjs';
import { CROSS_PROJECT_VIEWPORT } from './crossProjectBenchmarkCore.mjs';

const execFile = promisify(execFileCallback);
const ROOT = resolve(new URL('..', import.meta.url).pathname);

function usage() {
  return `Usage: npm run bench:apic-longrun -- [options]

Options:
  --scene ID              all, rest, dam-break, rotation ou impact (défaut: all)
  --transfer MODE         all, apic, pic ou flip (défaut: all)
  --steps N               Pas continus par profil (défaut: 10000)
  --checkpoint-stride N   Intervalle des checkpoints (défaut: 250)
  --attempts N            Tentatives par profil (défaut: 2, max: 3)
  --output FILE           Rapport JSON
  --screenshots DIR       Captures finales
  --resume                Reprendre les profils verts du rapport existant
  --base URL              Réutiliser un serveur Water2D existant
  --jean-root DIR         Clone Jean Timex audité (défaut: /tmp/jeantimex-fluid)
  --chromium PATH         Chromium système (défaut: /usr/bin/chromium)
  --headed                Ouvrir une fenêtre réelle
  --timeout MS            Timeout de navigation (défaut: 600000)
  --help                   Afficher cette aide`;
}

function parseArgs(argv) {
  const date = new Date().toISOString().slice(0, 10);
  const options = {
    scene: 'all',
    transfer: 'all',
    steps: 10_000,
    checkpointStride: 250,
    attempts: 2,
    output: null,
    screenshots: null,
    resume: false,
    base: null,
    jeanRoot: '/tmp/jeantimex-fluid',
    chromiumPath: '/usr/bin/chromium',
    headed: false,
    timeoutMs: 600_000,
    help: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--scene') options.scene = value(arg, index++);
    else if (arg === '--transfer') options.transfer = value(arg, index++);
    else if (arg === '--steps') options.steps = Number(value(arg, index++));
    else if (arg === '--checkpoint-stride') options.checkpointStride = Number(value(arg, index++));
    else if (arg === '--attempts') options.attempts = Number(value(arg, index++));
    else if (arg === '--output') options.output = resolve(value(arg, index++));
    else if (arg === '--screenshots') options.screenshots = resolve(value(arg, index++));
    else if (arg === '--base') options.base = value(arg, index++).replace(/\/$/, '');
    else if (arg === '--jean-root') options.jeanRoot = resolve(value(arg, index++));
    else if (arg === '--chromium') options.chromiumPath = resolve(value(arg, index++));
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, index++));
    else if (arg === '--resume') options.resume = true;
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (options.scene !== 'all' && !APIC_SCENE_IDS.includes(options.scene)) {
    throw new Error(`--scene doit valoir all, ${APIC_SCENE_IDS.join(', ')}`);
  }
  if (options.transfer !== 'all' && !APIC_LONG_RUN_MODES.includes(options.transfer)) {
    throw new Error(`--transfer doit valoir all, ${APIC_LONG_RUN_MODES.join(', ')}`);
  }
  for (const [label, selected, minimum, maximum] of [
    ['--steps', options.steps, 1, 100_000],
    ['--checkpoint-stride', options.checkpointStride, 1, options.steps],
    ['--attempts', options.attempts, 1, 3],
    ['--timeout', options.timeoutMs, 1_000, 1_800_000],
  ]) {
    if (!Number.isSafeInteger(selected) || selected < minimum || selected > maximum) {
      throw new Error(`${label} doit être un entier entre ${minimum} et ${maximum}`);
    }
  }
  options.output ||= resolve(ROOT, `benchmarks/apic-pic-flip-longrun-${date}.json`);
  options.screenshots ||= options.output.replace(/\.json$/i, '');
  return options;
}

async function freePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4179;
  await new Promise(resolvePromise => server.close(resolvePromise));
  return port;
}

async function startVite() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let diagnostics = '';
  child.stdout.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite arrêté (${child.exitCode})\n${diagnostics}`);
    try {
      const response = await fetch(base);
      if (response.ok) return { base, close: () => child.kill('SIGTERM') };
    } catch { /* démarrage */ }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100));
  }
  child.kill('SIGTERM');
  throw new Error(`Vite ne répond pas\n${diagnostics}`);
}

async function gitMetadata(root) {
  const [{ stdout: commit }, { stdout: status }] = await Promise.all([
    execFile('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }),
    execFile('git', ['-C', root, 'status', '--porcelain=v1'], { encoding: 'utf8' }),
  ]);
  return { commit: commit.trim(), clean: status.trim().length === 0, status: status.trim() };
}

function adapterIsSoftware(adapter) {
  const fingerprint = Object.values(adapter ?? {}).join(' ').toLowerCase();
  return /swiftshader|llvmpipe|lavapipe|software raster|software adapter/.test(fingerprint);
}

const environmentSignature = environment => JSON.stringify({
  browser: environment?.browser,
  executable: environment?.executable,
  headed: environment?.headed,
  software: environment?.software,
  viewport: environment?.viewport,
  vendor: environment?.adapter?.vendor,
  architecture: environment?.adapter?.architecture,
});

async function drawParticles(page, particles, scene, transfer, steps) {
  return page.evaluate(({ state, commonScene, selectedTransfer, totalSteps }) => {
    document.getElementById('apic-longrun-canvas')?.remove();
    const canvas = document.createElement('canvas');
    canvas.id = 'apic-longrun-canvas';
    canvas.width = 1280;
    canvas.height = 720;
    canvas.style.width = '1280px';
    canvas.style.height = '720px';
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.zIndex = '999999';
    document.body.append(canvas);
    const context = canvas.getContext('2d');
    context.fillStyle = '#07111f';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const halfWidth = commonScene.bounds.width * 0.5;
    const halfHeight = commonScene.bounds.height * 0.5;
    const xs = state.positions.filter((_, index) => index % 2 === 0);
    const ys = state.positions.filter((_, index) => index % 2 === 1);
    const minX = Math.min(-halfWidth - 0.5, ...xs);
    const maxX = Math.max(halfWidth + 0.5, ...xs);
    const minY = Math.min(-halfHeight - 0.5, ...ys);
    const maxY = Math.max(halfHeight + 0.5, ...ys);
    const scale = Math.min((canvas.width - 80) / (maxX - minX), (canvas.height - 80) / (maxY - minY));
    const sx = x => 40 + (x - minX) * scale;
    const sy = y => canvas.height - 40 - (y - minY) * scale;
    context.strokeStyle = '#8aa1b8';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(sx(-halfWidth), sy(halfHeight));
    context.lineTo(sx(-halfWidth), sy(-halfHeight));
    context.lineTo(sx(halfWidth), sy(-halfHeight));
    context.lineTo(sx(halfWidth), sy(halfHeight));
    context.stroke();
    context.fillStyle = '#27b8e7';
    for (let particle = 0; particle < state.positions.length / 2; particle++) {
      context.beginPath();
      context.arc(sx(state.positions[particle * 2]), sy(state.positions[particle * 2 + 1]), 2.2, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = '#e6f3ff';
    context.font = '20px sans-serif';
    context.fillText(
      `Water2D — ${selectedTransfer.toUpperCase()} 2D continu ${totalSteps} pas, ${commonScene.scenario}`,
      28,
      30,
    );
  }, { state: particles, commonScene: scene, selectedTransfer: transfer, totalSteps: steps });
}

async function analyzeScreenshot(page, buffer) {
  const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`;
  return page.evaluate(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const width = Math.min(256, image.naturalWidth);
    const height = Math.max(1, Math.round(image.naturalHeight * width / image.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let nonBlack = 0, sum = 0, squareSum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const luma = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
      if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 24) nonBlack++;
      sum += luma;
      squareSum += luma * luma;
    }
    const count = pixels.length / 4;
    const mean = sum / count;
    return {
      sampledWidth: width,
      sampledHeight: height,
      nonBlackPct: +(100 * nonBlack / count).toFixed(3),
      meanLuma: +mean.toFixed(3),
      lumaStddev: +Math.sqrt(Math.max(0, squareSum / count - mean * mean)).toFixed(3),
    };
  }, dataUrl);
}

async function capture(page, path) {
  const buffer = await page.locator('#apic-longrun-canvas').screenshot({ path });
  return {
    ...(await analyzeScreenshot(page, buffer)),
    sha256: createHash('sha256').update(buffer).digest('hex'),
    bytes: buffer.length,
  };
}

const configurationFor = transfer => ({
  transfer,
  pressureIterations: 60,
  particleSeparationIterations: 2,
  overRelaxation: 1.7,
  driftCompensation: 0,
  flipRatio: 0.95,
  damping: 1,
});

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  await access(options.chromiumPath, constants.X_OK);
  await access(resolve(options.jeanRoot, 'src/flip/2d/apic/fluid/FlipFluid.ts'), constants.R_OK);
  await mkdir(dirname(options.output), { recursive: true });
  await mkdir(options.screenshots, { recursive: true });
  const [waterRevision, jeanRevision] = await Promise.all([gitMetadata(ROOT), gitMetadata(options.jeanRoot)]);
  const revisions = { water2d: waterRevision, jeanTimex: jeanRevision };
  const jeanAudit = {
    commit: jeanRevision.commit,
    clean: jeanRevision.clean,
    implementation: 'src/flip/2d/apic/fluid/FlipFluid.ts',
    defaults: { pressureIterations: 60, particleIterations: 3, overRelaxation: 1.7 },
    comparisonScope: 'structure et paramètres; aucun ratio runtime Jean APIC sans runner homologue',
  };
  const server = options.base ? null : await startVite();
  const base = options.base || server.base;
  const selectedScenes = options.scene === 'all' ? APIC_SCENE_IDS : [options.scene];
  const selectedTransfers = options.transfer === 'all' ? APIC_LONG_RUN_MODES : [options.transfer];
  const requiredProfiles = selectedScenes.flatMap(scene => selectedTransfers.map(transfer => ({ scene, transfer })));
  let runs = [];
  let resumedEnvironment = null;
  if (options.resume) {
    try {
      const previous = JSON.parse(await readFile(options.output, 'utf8'));
      resumedEnvironment = previous.environment ?? null;
      runs = (previous.runs ?? []).filter(run => run?.ok === true
        && run.totalSteps === options.steps
        && run.checkpointStride === options.checkpointStride
        && run.sceneContract?.id
          === APIC_LONG_RUN_SCENE_CONTRACTS[run.sceneContract?.scenario]?.id)
        .map(run => ({
          ...run,
          sceneContract: APIC_LONG_RUN_SCENE_CONTRACTS[run.sceneContract.scenario],
        }));
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  const lifecycleEvents = [];
  let browserLaunches = 0;
  let shuttingDown = false;
  const recordLifecycle = (event, details = {}) => {
    if (shuttingDown) return;
    const entry = { at: new Date().toISOString(), event, ...details };
    lifecycleEvents.push(entry);
    process.stderr.write(`[browser] ${event} ${JSON.stringify(details)}\n`);
  };
  const launchHarness = async () => {
    const launch = ++browserLaunches;
    const browser = await chromium.launch({
      executablePath: options.chromiumPath,
      headless: !options.headed,
      args: ['--enable-unsafe-webgpu', '--no-sandbox'],
    });
    const context = await browser.newContext({
      viewport: { width: CROSS_PROJECT_VIEWPORT.width, height: CROSS_PROJECT_VIEWPORT.height },
      deviceScaleFactor: CROSS_PROJECT_VIEWPORT.deviceScaleFactor,
    });
    const harness = { browser, context, launch, usable: true };
    browser.on('disconnected', () => recordLifecycle('browser-disconnected', { launch }));
    context.on('close', () => {
      harness.usable = false;
      recordLifecycle('context-closed', { launch });
    });
    return harness;
  };
  let harness = await launchHarness();
  let environment = resumedEnvironment;
  const makeReport = () => createApicLongRunReport({
    environment,
    revisions,
    jeanAudit,
    configuration: {
      steps: options.steps,
      checkpointStride: options.checkpointStride,
      ratios: { speed: null, throughput: null, quality: null },
      productIntegration: false,
    },
    runs,
    runnerDiagnostics: { browserLaunches, lifecycleEvents },
  });
  try {
    for (const profile of requiredProfiles) {
      const key = `${profile.scene}/${profile.transfer}`;
      if (runs.some(run => run?.ok === true
        && `${run.sceneContract?.scenario}/${run.transfer}` === key)) {
        process.stderr.write(`${key}: déjà présent, reprise\n`);
        continue;
      }
      const { scene, state } = createApicLongRunSceneCase(profile.scene);
      const configuration = configurationFor(profile.transfer);
      const attemptFailures = [];
      let completed = false;
      for (let attempt = 1; attempt <= options.attempts && !completed; attempt++) {
        let page = null;
        let closingPage = false;
        try {
          if (!harness.browser.isConnected() || !harness.usable) {
            await harness.context.close().catch(() => {});
            await harness.browser.close().catch(() => {});
            harness = await launchHarness();
          }
          page = await harness.context.newPage();
          const pageErrors = [];
          page.on('pageerror', error => pageErrors.push(error.message));
          page.on('crash', () => recordLifecycle('page-crashed', { key, attempt, launch: harness.launch }));
          page.on('close', () => {
            if (!closingPage) recordLifecycle('page-closed', { key, attempt, launch: harness.launch });
          });
          await page.goto(`${base}/?mode=2d&homologated&prof&iterations=3&legacyjacobiapply&fps=60`, {
            waitUntil: 'load',
            timeout: options.timeoutMs,
          });
          await page.waitForFunction(() => Boolean(window.__benchmark2D && window.__gpuAdapter), null, {
            timeout: options.timeoutMs,
          });
          const adapter = await page.evaluate(() => {
            window.__benchmark2D?.setPaused(true);
            const info = window.__gpuAdapter?.info;
            return info ? {
              vendor: info.vendor || '', architecture: info.architecture || '',
              device: info.device || '', description: info.description || '',
            } : null;
          });
          const detectedEnvironment = {
            browser: await harness.browser.version(),
            executable: options.chromiumPath,
            headed: options.headed,
            software: adapterIsSoftware(adapter),
            viewport: `${CROSS_PROJECT_VIEWPORT.width}x${CROSS_PROJECT_VIEWPORT.height}@${CROSS_PROJECT_VIEWPORT.deviceScaleFactor}`,
            adapter,
          };
          if (!environment) environment = detectedEnvironment;
          else if (environmentSignature(environment) !== environmentSignature(detectedEnvironment)) {
            throw new Error('environnement Chromium/GPU différent après reprise');
          }
          process.stderr.write(`${key}: ${options.steps} pas continus, tentative ${attempt}/${options.attempts}\n`);
          const result = await page.evaluate(async payload => {
            const module = await import('/src/apicBenchmark2d.ts');
            return module.runApicCommonSceneLongRun2D(
              payload.state,
              payload.scene,
              payload.steps,
              payload.checkpointStride,
              payload.configuration,
            );
          }, {
            state: {
              positions: Array.from(state.positions),
              velocities: Array.from(state.velocities),
              particleCount: state.particleCount,
            },
            scene,
            steps: options.steps,
            checkpointStride: options.checkpointStride,
            configuration,
          });
          const finalParticles = { positions: result.positions, velocities: result.velocities };
          await drawParticles(page, finalParticles, scene, profile.transfer, options.steps);
          const screenshot = resolve(options.screenshots, `${profile.scene}-${profile.transfer}.png`);
          const visual = await capture(page, screenshot);
          if (pageErrors.length > 0) throw new Error(`pageerror: ${pageErrors.join(' | ')}`);
          runs.push({
            ok: true,
            error: null,
            attempt,
            attemptFailures,
            sceneContract: APIC_LONG_RUN_SCENE_CONTRACTS[profile.scene],
            transfer: profile.transfer,
            totalSteps: result.totalSteps,
            checkpointStride: result.checkpointStride,
            dt: result.dt,
            solverWallMs: result.solverWallMs,
            checkpoints: result.checkpoints,
            screenshot,
            visual,
          });
          completed = true;
          const final = result.checkpoints.at(-1)?.physical;
          process.stderr.write(
            `${key}: OK ${(result.solverWallMs / 1000).toFixed(1)} s, `
            + `E=${final?.mechanicalEnergy.toFixed(3)}, `
            + `ωmax=${final?.gridVorticity.maximumAbsolute.toFixed(3)}, `
            + `bruit=${final?.particleVelocityNoise.relativeKineticEnergy.toExponential(3)}\n`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          attemptFailures.push({ attempt, error: message });
          process.stderr.write(`${key}: ${attempt < options.attempts ? 'REPRISE' : 'ÉCHEC'} — ${message}\n`);
        } finally {
          closingPage = true;
          await page?.close().catch(() => {});
        }
      }
      if (!completed) {
        runs.push({
          ok: false,
          error: attemptFailures.map(failure => failure.error).join(' | '),
          attempt: options.attempts,
          attemptFailures,
          sceneContract: APIC_LONG_RUN_SCENE_CONTRACTS[profile.scene],
          transfer: profile.transfer,
          totalSteps: options.steps,
          checkpointStride: options.checkpointStride,
          checkpoints: [],
        });
      }
      await writeFile(options.output, `${JSON.stringify(makeReport(), null, 2)}\n`);
    }
    const report = makeReport();
    await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      output: options.output,
      coverage: report.coverage,
      gates: report.gates,
      decision: report.decision,
    }, null, 2));
    if (!report.decision.passed) process.exitCode = 1;
  } finally {
    shuttingDown = true;
    await harness.context.close().catch(() => {});
    await harness.browser.close().catch(() => {});
    server?.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 2;
});
