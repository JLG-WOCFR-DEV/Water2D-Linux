#!/usr/bin/env node
import { spawn, execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { summarizeVariation } from './benchmarkCore.mjs';
import {
  CROSS_PROJECT_VIEWPORT,
  compareCommonSceneStates,
  summarizeCommonSceneState,
} from './crossProjectBenchmarkCore.mjs';
import { createApicBenchmarkReport } from './apicBenchmarkCore.mjs';
import { APIC_SCENE_IDS, createApicSceneCase } from './apicSceneMatrixCore.mjs';

const execFile = promisify(execFileCallback);
const ROOT = resolve(new URL('..', import.meta.url).pathname);

function usage() {
  return `Usage: npm run bench:apic -- [options]

Options:
  --scene ID              rest, dam-break, rotation ou impact (défaut: dam-break)
  --runs N                 Runs par variante (défaut: 3, max: 10)
  --attempts-per-run N     Tentatives par run logique (défaut: 2, max: 3)
  --solver-windows N       Fenêtres établies par run (défaut: 30)
  --settling-windows N     Fenêtres écartées par run (défaut: 2)
  --transfer MODE          apic, pic ou flip (défaut: apic)
  --pressure-iterations N  Itérations de projection MAC (défaut: 60)
  --separation-iterations N Séparations particulaires (défaut: 2)
  --drift-compensation N   Compensation de dérive 0..4 (défaut: 0)
  --flip-ratio N           Mélange FLIP 0..1 (défaut: 0.95)
  --output FILE            Rapport JSON
  --screenshots DIR        Captures PBF/APIC
  --base URL               Réutiliser un serveur Water2D existant
  --jean-root DIR          Clone Jean Timex audité (défaut: /tmp/jeantimex-fluid)
  --chromium PATH          Chromium système (défaut: /usr/bin/chromium)
  --headed                 Ouvrir une fenêtre réelle
  --timeout MS             Timeout par opération (défaut: 600000)
  --help                   Afficher cette aide`;
}

function parseArgs(argv) {
  const date = new Date().toISOString().slice(0, 10);
  const options = {
    scene: 'dam-break',
    runs: 3,
    attemptsPerRun: 2,
    solverWindows: 30,
    settlingWindows: 2,
    transfer: 'apic',
    pressureIterations: 60,
    separationIterations: 2,
    driftCompensation: 0,
    flipRatio: 0.95,
    output: null,
    screenshots: null,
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
    else if (arg === '--runs') options.runs = Number(value(arg, index++));
    else if (arg === '--attempts-per-run') options.attemptsPerRun = Number(value(arg, index++));
    else if (arg === '--solver-windows') options.solverWindows = Number(value(arg, index++));
    else if (arg === '--settling-windows') options.settlingWindows = Number(value(arg, index++));
    else if (arg === '--transfer') options.transfer = value(arg, index++);
    else if (arg === '--pressure-iterations') options.pressureIterations = Number(value(arg, index++));
    else if (arg === '--separation-iterations') options.separationIterations = Number(value(arg, index++));
    else if (arg === '--drift-compensation') options.driftCompensation = Number(value(arg, index++));
    else if (arg === '--flip-ratio') options.flipRatio = Number(value(arg, index++));
    else if (arg === '--output') options.output = resolve(value(arg, index++));
    else if (arg === '--screenshots') options.screenshots = resolve(value(arg, index++));
    else if (arg === '--base') options.base = value(arg, index++).replace(/\/$/, '');
    else if (arg === '--jean-root') options.jeanRoot = resolve(value(arg, index++));
    else if (arg === '--chromium') options.chromiumPath = resolve(value(arg, index++));
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, index++));
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (!APIC_SCENE_IDS.includes(options.scene)) {
    throw new Error(`--scene doit valoir ${APIC_SCENE_IDS.join(', ')}`);
  }
  for (const [label, selected, minimum, maximum] of [
    ['--runs', options.runs, 1, 10],
    ['--attempts-per-run', options.attemptsPerRun, 1, 3],
    ['--solver-windows', options.solverWindows, 1, 30],
    ['--settling-windows', options.settlingWindows, 0, 10],
    ['--pressure-iterations', options.pressureIterations, 1, 240],
    ['--separation-iterations', options.separationIterations, 0, 8],
    ['--timeout', options.timeoutMs, 1_000, 1_800_000],
  ]) {
    if (!Number.isSafeInteger(selected) || selected < minimum || selected > maximum) {
      throw new Error(`${label} doit être un entier entre ${minimum} et ${maximum}`);
    }
  }
  if (!['apic', 'pic', 'flip'].includes(options.transfer)) throw new Error('--transfer doit valoir apic, pic ou flip');
  if (!Number.isFinite(options.driftCompensation) || options.driftCompensation < 0 || options.driftCompensation > 4) {
    throw new Error('--drift-compensation doit être compris entre 0 et 4');
  }
  if (!Number.isFinite(options.flipRatio) || options.flipRatio < 0 || options.flipRatio > 1) {
    throw new Error('--flip-ratio doit être compris entre 0 et 1');
  }
  options.output ||= resolve(ROOT, `benchmarks/apic-pbf-${options.scene}-${options.transfer}-${date}.json`);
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

async function configurePbf(page, state, scene) {
  return page.evaluate(async ({ commonState, commonScene }) => {
    const benchmark = window.__benchmark2D;
    const simulation = window.__simRef?.();
    if (!benchmark || !simulation?.device || !simulation?.pvBuf) throw new Error('adapter PBF Water2D absent');
    benchmark.setPaused(true);
    await simulation.device.queue.onSubmittedWorkDone();
    const { TUNE } = await import('/src/sim.ts');
    TUNE.grav = commonScene.gravity * commonScene.waterUnitsPerWorldUnit;
    TUNE.vortEps = 0;
    TUNE.cohK = 0;
    const count = commonState.particleCount;
    const packed = new Float32Array(count * 4);
    const alive = new Uint32Array(count);
    alive.fill(1);
    const scale = commonScene.waterUnitsPerWorldUnit;
    for (let particle = 0; particle < count; particle++) {
      packed[particle * 4] = commonScene.waterOrigin.x + commonState.positions[particle * 2] * scale;
      packed[particle * 4 + 1] = commonScene.waterOrigin.y - commonState.positions[particle * 2 + 1] * scale;
      packed[particle * 4 + 2] = commonState.velocities[particle * 2] * scale;
      packed[particle * 4 + 3] = -commonState.velocities[particle * 2 + 1] * scale;
    }
    const halfWidth = commonScene.bounds.width * scale * 0.5;
    const halfHeight = commonScene.bounds.height * scale * 0.5;
    simulation.tank = {
      L: commonScene.waterOrigin.x - halfWidth - 4,
      R: commonScene.waterOrigin.x + halfWidth + 4,
      top: commonScene.waterOrigin.y - halfHeight,
      floor: commonScene.waterOrigin.y + halfHeight + 4,
    };
    simulation.N = count;
    simulation.maxN = count;
    simulation.iters = 3;
    simulation.adaptiveIterations = false;
    simulation.optimizeJacobiPingPong = false;
    simulation._errStreak = 0;
    simulation.lamScale = 1e-6;
    simulation.curlScale = 1e-6;
    simulation.tap.on = false;
    simulation.hole.w = 0;
    simulation.mouse.active = false;
    simulation.obstN = 0;
    simulation.obst.fill(0);
    simulation.bodies.length = 0;
    simulation.wwScale = 0;
    simulation.clearWhitewater();
    simulation._bodyDirty = true;
    simulation._solid2Dirty = true;
    simulation._rockDirty = true;
    simulation._gen += 1;
    simulation.device.queue.writeBuffer(simulation.pvBuf, 0, packed);
    simulation.device.queue.writeBuffer(simulation.aliveBuf, 0, alive);
    await simulation.device.queue.onSubmittedWorkDone();
    return { particleCount: simulation.N, iterations: simulation.iters };
  }, {
    commonState: {
      positions: Array.from(state.positions),
      velocities: Array.from(state.velocities),
      particleCount: state.particleCount,
    },
    commonScene: scene,
  });
}

async function readPbf(page, scene) {
  return page.evaluate(async commonScene => {
    const simulation = window.__simRef?.();
    const count = simulation?.N ?? 0;
    if (!simulation?.device || !simulation?.pvBuf || count < 1) throw new Error('état PBF absent');
    const byteLength = count * 16;
    const staging = simulation.device.createBuffer({
      size: byteLength,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    await simulation.device.queue.onSubmittedWorkDone();
    const encoder = simulation.device.createCommandEncoder();
    encoder.copyBufferToBuffer(simulation.pvBuf, 0, staging, 0, byteLength);
    simulation.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ, 0, byteLength);
    const values = new Float32Array(staging.getMappedRange(0, byteLength));
    const positions = new Array(count * 2), velocities = new Array(count * 2);
    const scale = commonScene.waterUnitsPerWorldUnit;
    for (let particle = 0; particle < count; particle++) {
      positions[particle * 2] = (values[particle * 4] - commonScene.waterOrigin.x) / scale;
      positions[particle * 2 + 1] = (commonScene.waterOrigin.y - values[particle * 4 + 1]) / scale;
      velocities[particle * 2] = values[particle * 4 + 2] / scale;
      velocities[particle * 2 + 1] = -values[particle * 4 + 3] / scale;
    }
    staging.unmap();
    staging.destroy();
    return { particleCount: count, positions, velocities };
  }, scene);
}

function physicalFromQuality(quality) {
  return {
    particleCount: quality.particleCount,
    totalMass: quality.particleCount,
    finite: quality.finite,
    outsideDomain: quality.outsideDomain,
    escapedOpenTop: quality.escapedOpenTop,
    maximumBoundaryOvershoot: quality.maximumBoundaryOvershoot,
    maximumSpeed: quality.speed.max,
    gridDivergence: { meanAbsolute: 0, maximumAbsolute: 0, unavailableForPbf: true },
  };
}

async function runPbf(page, initialState, scene, options) {
  await configurePbf(page, initialState, scene);
  const initial = await readPbf(page, scene);
  const initialInjection = compareCommonSceneStates(initialState, initial);
  const prime = await page.evaluate(async selected => (
    window.__benchmark2D.solveExact(selected.timestep, selected.devicePrimeSteps)
  ), scene);
  const settlingWindows = [], windows = [];
  for (let index = -options.settlingWindows; index < options.solverWindows; index++) {
    await configurePbf(page, initialState, scene);
    const warmup = await page.evaluate(async selected => (
      window.__benchmark2D.solveExact(selected.timestep, selected.warmupSteps)
    ), scene);
    const measured = await page.evaluate(async selected => (
      window.__benchmark2D.solveExact(selected.timestep, selected.measuredSteps)
    ), scene);
    const final = await readPbf(page, scene);
    const quality = summarizeCommonSceneState(final, scene);
    const window = {
      index: Math.max(index, 0),
      warmupWallMs: warmup.wallMs,
      solverWallMs: measured.wallMs,
      quality,
      physical: physicalFromQuality(quality),
    };
    if (index < 0) settlingWindows.push(window);
    else windows.push(window);
  }
  await page.evaluate(() => window.__benchmark2D.renderCurrent());
  return { initialInjection, primeWallMs: prime.wallMs, settlingWindows, windows };
}

const apicPayload = (initialState, scene) => ({
  state: {
    positions: Array.from(initialState.positions),
    velocities: Array.from(initialState.velocities),
    particleCount: initialState.particleCount,
  },
  scene,
});

async function runApic(page, initialState, scene, options) {
  const configuration = {
    transfer: options.transfer,
    pressureIterations: options.pressureIterations,
    particleSeparationIterations: options.separationIterations,
    overRelaxation: 1.7,
    driftCompensation: options.driftCompensation,
    flipRatio: options.flipRatio,
    damping: 1,
  };
  const payload = apicPayload(initialState, scene);
  const initial = await page.evaluate(async ({ state, scene, selected }) => {
    const module = await import('/src/apicBenchmark2d.ts');
    const solver = module.createApicCommonSceneSolver2D(state, scene, selected);
    const particles = solver.exportParticles();
    return { particleCount: particles.particleCount, positions: [...particles.positions], velocities: [...particles.velocities] };
  }, { ...payload, selected: configuration });
  const initialInjection = compareCommonSceneStates(initialState, initial);
  const transferAudit = await page.evaluate(async ({ state, scene, transfer }) => {
    const module = await import('/src/apicBenchmark2d.ts');
    return module.runApicTransferAudit2D(state, scene, transfer);
  }, { ...payload, transfer: configuration.transfer });
  const primeWallMs = await page.evaluate(async ({ state, scene, selected }) => {
    const module = await import('/src/apicBenchmark2d.ts');
    return module.runApicCommonSceneWindow2D(state, scene, 0, scene.devicePrimeSteps, selected).solverWallMs;
  }, { ...payload, selected: configuration });
  const settlingWindows = [], windows = [];
  let finalParticles = null;
  for (let index = -options.settlingWindows; index < options.solverWindows; index++) {
    const result = await page.evaluate(async ({ state, scene, selected }) => {
      const module = await import('/src/apicBenchmark2d.ts');
      return module.runApicCommonSceneWindow2D(state, scene, scene.warmupSteps, scene.measuredSteps, selected);
    }, { ...payload, selected: configuration });
    const quality = summarizeCommonSceneState(
      { positions: result.positions, velocities: result.velocities }, scene,
    );
    const window = {
      index: Math.max(index, 0),
      warmupWallMs: result.warmupWallMs,
      solverWallMs: result.solverWallMs,
      quality,
      physical: {
        ...result.final,
        outsideDomain: quality.outsideDomain,
        escapedOpenTop: quality.escapedOpenTop,
        maximumBoundaryOvershoot: quality.maximumBoundaryOvershoot,
      },
    };
    if (index < 0) settlingWindows.push(window);
    else {
      windows.push(window);
      finalParticles = { positions: result.positions, velocities: result.velocities };
    }
  }
  return { configuration, initialInjection, transferAudit, primeWallMs, settlingWindows, windows, finalParticles };
}

async function drawApic(page, particles, scene, transfer) {
  return page.evaluate(({ state, commonScene, selectedTransfer }) => {
    document.getElementById('apic-benchmark-canvas')?.remove();
    const canvas = document.createElement('canvas');
    canvas.id = 'apic-benchmark-canvas';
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
    const minX = Math.min(-halfWidth - 0.5, ...state.positions.filter((_, index) => index % 2 === 0));
    const maxX = Math.max(halfWidth + 0.5, ...state.positions.filter((_, index) => index % 2 === 0));
    const minY = Math.min(-halfHeight - 0.5, ...state.positions.filter((_, index) => index % 2 === 1));
    const maxY = Math.max(halfHeight + 0.5, ...state.positions.filter((_, index) => index % 2 === 1));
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
      `Water2D — oracle ${selectedTransfer.toUpperCase()} 2D isolé, ${commonScene.scenario}`,
      28,
      30,
    );
    return { width: canvas.width, height: canvas.height };
  }, { state: particles, commonScene: scene, selectedTransfer: transfer });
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
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let nonBlack = 0, sum = 0, squareSum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const luma = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
      if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 24) nonBlack++;
      sum += luma; squareSum += luma * luma;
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

async function capture(page, selector, path) {
  const buffer = await page.locator(selector).screenshot({ path });
  return {
    ...(await analyzeScreenshot(page, buffer)),
    sha256: createHash('sha256').update(buffer).digest('hex'),
    bytes: buffer.length,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  await access(options.chromiumPath, constants.X_OK);
  await access(resolve(options.jeanRoot, 'src/flip/2d/apic/fluid/FlipFluid.ts'), constants.R_OK);
  await mkdir(dirname(options.output), { recursive: true });
  await mkdir(options.screenshots, { recursive: true });
  const [waterRevision, jeanRevision] = await Promise.all([gitMetadata(ROOT), gitMetadata(options.jeanRoot)]);
  const server = options.base ? null : await startVite();
  const base = options.base || server.base;
  const { scene, state: initialState } = createApicSceneCase(options.scene);
  const pbfRuns = [], apicRuns = [];
  const lifecycleEvents = [];
  let shuttingDown = false;
  let browserLaunches = 0;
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
  let environment = null;
  try {
    for (let runIndex = 0; runIndex < options.runs; runIndex++) {
      const attemptFailures = [];
      let completed = false;
      for (let attemptIndex = 0; attemptIndex < options.attemptsPerRun && !completed; attemptIndex++) {
        let page = null;
        const pageErrors = [];
        let phase = 'initial-navigation';
        let closingPage = false;
        let relaunch = false;
        try {
          page = await harness.context.newPage();
          page.on('pageerror', error => pageErrors.push(error.message));
          page.on('crash', () => recordLifecycle('page-crashed', {
            launch: harness.launch, run: runIndex + 1, attempt: attemptIndex + 1, phase, url: page.url(),
          }));
          page.on('close', () => {
            if (!closingPage) recordLifecycle('page-closed', {
              launch: harness.launch, run: runIndex + 1, attempt: attemptIndex + 1, phase, url: page.url(),
            });
          });
          page.on('framenavigated', frame => {
            if (frame === page.mainFrame() && phase !== 'initial-navigation') recordLifecycle('main-frame-navigated', {
              launch: harness.launch, run: runIndex + 1, attempt: attemptIndex + 1, phase, url: frame.url(),
            });
          });
          await page.goto(`${base}/?mode=2d&homologated&prof&iterations=3&legacyjacobiapply&fps=60`, {
            waitUntil: 'load', timeout: 30_000,
          });
          await page.waitForFunction(() => Boolean(window.__benchmark2D && window.__simRef?.() && window.__gpuAdapter), null, {
            timeout: options.timeoutMs,
          });
          phase = 'environment';
          const adapter = await page.evaluate(() => {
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
            sameBrowserContext: true,
            adapter,
          };
          if (!environment) environment = detectedEnvironment;
          else if (detectedEnvironment.browser !== environment.browser
            || detectedEnvironment.software !== environment.software
            || detectedEnvironment.adapter?.vendor !== environment.adapter?.vendor
            || detectedEnvironment.adapter?.architecture !== environment.adapter?.architecture) {
            throw new Error('environnement Chromium/GPU différent après reprise');
          }
          phase = 'pbf';
          const pbf = await runPbf(page, initialState, scene, options);
          phase = 'pbf-capture';
          const pbfScreenshot = resolve(options.screenshots, `pbf-run${runIndex + 1}.png`);
          const pbfVisual = await capture(page, '#c', pbfScreenshot);

          phase = options.transfer;
          const apic = await runApic(page, initialState, scene, options);
          phase = `${options.transfer}-draw`;
          await drawApic(page, apic.finalParticles, scene, options.transfer);
          const apicScreenshot = resolve(options.screenshots, `apic-run${runIndex + 1}.png`);
          const apicVisual = await capture(page, '#apic-benchmark-canvas', apicScreenshot);
          if (pageErrors.length > 0) throw new Error(`pageerror: ${pageErrors.join(' | ')}`);
          const attempt = attemptIndex + 1;
          pbfRuns.push({
            index: runIndex, attempt, attemptFailures, ok: true, error: null,
            ...pbf, visual: pbfVisual, screenshot: pbfScreenshot,
          });
          apicRuns.push({
            index: runIndex, attempt, attemptFailures, ok: true, error: null,
            ...apic, visual: apicVisual, screenshot: apicScreenshot,
          });
          completed = true;
          process.stderr.write(
            `${options.transfer.toUpperCase()}/PBF ${options.scene} run ${runIndex + 1}/${options.runs}: `
            + `OK — ${options.solverWindows} fenêtres (tentative ${attempt}/${options.attemptsPerRun})\n`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          attemptFailures.push({ attempt: attemptIndex + 1, error: message });
          const retrying = attemptIndex + 1 < options.attemptsPerRun;
          relaunch = retrying && (!harness.browser.isConnected() || !harness.usable);
          process.stderr.write(
            `${options.transfer.toUpperCase()}/PBF ${options.scene} run ${runIndex + 1}/${options.runs} `
            + `tentative ${attemptIndex + 1}/${options.attemptsPerRun}: ${retrying ? 'REPRISE' : 'ÉCHEC'} — ${message}\n`,
          );
        } finally {
          closingPage = true;
          await page?.close().catch(() => {});
        }
        if (relaunch) {
          await harness.context.close().catch(() => {});
          await harness.browser.close().catch(() => {});
          harness = await launchHarness();
        }
      }
      if (!completed) {
        const error = attemptFailures.map(failure => failure.error).join(' | ');
        const failed = {
          index: runIndex,
          attempt: options.attemptsPerRun,
          attemptFailures,
          ok: false,
          error,
          windows: [],
          settlingWindows: [],
        };
        pbfRuns.push(failed);
        apicRuns.push({ ...failed });
      }
    }
    const configuration = {
      transfer: options.transfer,
      pressureIterations: options.pressureIterations,
      particleSeparationIterations: options.separationIterations,
      overRelaxation: 1.7,
      driftCompensation: options.driftCompensation,
      flipRatio: options.flipRatio,
      damping: 1,
      pbfIterations: 3,
      pbfLegacyDeltaApply: true,
      scene: options.scene,
      warmupSteps: scene.warmupSteps,
      measuredSteps: scene.measuredSteps,
      solverWindows: options.solverWindows,
      settlingWindows: options.settlingWindows,
      attemptsPerRun: options.attemptsPerRun,
    };
    const report = createApicBenchmarkReport({
      environment,
      revisions: { water2d: waterRevision, jeanTimex: jeanRevision },
      jeanAudit: {
        commit: jeanRevision.commit,
        clean: jeanRevision.clean,
        implementation: 'src/flip/2d/apic/fluid/FlipFluid.ts',
        defaults: { pressureIterations: 60, particleIterations: 3, overRelaxation: 1.7 },
        comparisonScope: 'audit de structure et paramètres; aucun ratio de vitesse faute de runner homologue Jean APIC',
      },
      scene,
      configuration,
      pbfRuns,
      apicRuns,
    });
    report.preview = options.runs < 3 || options.solverWindows < 30;
    if (environment) environment.browserLaunches = browserLaunches;
    report.runnerDiagnostics = { browserLaunches, lifecycleEvents };
    report.observedTimingVariation = {
      pbf: summarizeVariation(pbfRuns.flatMap(run => run.windows?.map(window => window.solverWallMs) ?? [])),
      apic: summarizeVariation(apicRuns.flatMap(run => run.windows?.map(window => window.solverWallMs) ?? [])),
    };
    await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      output: options.output,
      preview: report.preview,
      decision: report.decision,
      gates: report.gates,
      pbf: { succeeded: report.variants.pbf.succeeded, windows: report.variants.pbf.measuredWindows },
      apic: { succeeded: report.variants.apic.succeeded, windows: report.variants.apic.measuredWindows },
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
