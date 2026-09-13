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
  CROSS_PROJECT_COMMON_SCENE,
  CROSS_PROJECT_PARTICLE_COUNT,
  CROSS_PROJECT_SAMPLE_FRAMES,
  CROSS_PROJECT_VIEWPORT,
  CROSS_PROJECT_WARMUP_FRAMES,
  compareCommonSceneStates,
  createCommonSceneState,
  createCrossProjectReport,
  instrumentJeanTimexModule,
  summarizeCommonSceneState,
  summarizeCommonSceneWindowQuality,
  summarizeGpuPassSamples,
  summarizePresentationFrames,
  validateCrossProjectRun,
} from './crossProjectBenchmarkCore.mjs';

const execFile = promisify(execFileCallback);
const WATER_ROOT = resolve(new URL('..', import.meta.url).pathname);
const JEAN_DEMO_PATH = '/fluid/src/sph/2d/webgpu/index.html';

function usage() {
  return `Usage: npm run bench:cross -- [options]

Options:
  --jean-root DIR      Clone local de jeantimex/fluid (défaut: /tmp/jeantimex-fluid)
  --runs N             Paires de runs (défaut: 3, max: 10)
  --warmup N           Frames requestAnimationFrame écartées (défaut: ${CROSS_PROJECT_WARMUP_FRAMES})
  --frames N           Frames requestAnimationFrame mesurées (défaut: ${CROSS_PROJECT_SAMPLE_FRAMES})
  --output FILE        Rapport JSON (défaut: benchmarks/cross-jean-timex-YYYY-MM-DD.json)
  --screenshots DIR    Captures canvas (défaut: dossier du rapport)
  --chromium PATH      Chromium système (défaut: /usr/bin/chromium)
  --headed             Ouvrir une vraie fenêtre Chromium (recommandé)
  --physics-readback   Instrumenter éphémèrement Jean pour lire état/densité GPU
  --homologated        Scène commune déterministe, pas fixes et solveur séparé du rendu
  --solver-windows N   Fenêtres solveur déterministes par run homologué (défaut: 1, max: 30)
  --settling-windows N Fenêtres complètes écartées avant le régime établi (défaut: 2, max: 10)
  --water-iterations N Verrouiller Water2D à 1, 2, 3 ou 4 itérations (défaut: 3)
  --water-legacy-passes Désactiver le scheduling conditionnel Water2D pour un A/B
  --water-pass-parity Vérifier legacy/optimisé sur un pas depuis le même état
  --water-legacy-jacobi Conserver les passes deltaApply historiques pour l’A/B
  --water-jacobi-parity Vérifier deltaApply/ping-pong sur un pas depuis le même état
  --timeout MS         Timeout par run (défaut: 120000)
  --help                Afficher cette aide`;
}

function parseArgs(argv) {
  const date = new Date().toISOString().slice(0, 10);
  const options = {
    jeanRoot: process.env.JEAN_TIMEX_ROOT || '/tmp/jeantimex-fluid',
    runs: 3,
    warmupFrames: CROSS_PROJECT_WARMUP_FRAMES,
    sampleFrames: CROSS_PROJECT_SAMPLE_FRAMES,
    output: resolve(WATER_ROOT, `benchmarks/cross-jean-timex-${date}.json`),
    screenshots: null,
    chromiumPath: process.env.CHROMIUM_BIN || '/usr/bin/chromium',
    headed: false,
    physicsReadback: false,
    homologated: false,
    solverWindows: 1,
    settlingWindows: 2,
    waterIterations: 3,
    waterLegacyPasses: false,
    waterPassParity: false,
    waterLegacyJacobi: false,
    waterJacobiParity: false,
    timeoutMs: 120_000,
    help: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--jean-root') options.jeanRoot = resolve(value(arg, i++));
    else if (arg === '--runs') options.runs = Number(value(arg, i++));
    else if (arg === '--warmup') options.warmupFrames = Number(value(arg, i++));
    else if (arg === '--frames') options.sampleFrames = Number(value(arg, i++));
    else if (arg === '--output') options.output = resolve(value(arg, i++));
    else if (arg === '--screenshots') options.screenshots = resolve(value(arg, i++));
    else if (arg === '--chromium') options.chromiumPath = resolve(value(arg, i++));
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, i++));
    else if (arg === '--solver-windows') options.solverWindows = Number(value(arg, i++));
    else if (arg === '--settling-windows') options.settlingWindows = Number(value(arg, i++));
    else if (arg === '--water-iterations') options.waterIterations = Number(value(arg, i++));
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--physics-readback') options.physicsReadback = true;
    else if (arg === '--homologated') options.homologated = true;
    else if (arg === '--water-legacy-passes') options.waterLegacyPasses = true;
    else if (arg === '--water-pass-parity') options.waterPassParity = true;
    else if (arg === '--water-legacy-jacobi') options.waterLegacyJacobi = true;
    else if (arg === '--water-jacobi-parity') options.waterJacobiParity = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  for (const [name, value, min, max] of [
    ['--runs', options.runs, 1, 10],
    ['--warmup', options.warmupFrames, 0, 600],
    ['--frames', options.sampleFrames, 10, 1200],
    ['--timeout', options.timeoutMs, 1_000, 600_000],
    ['--solver-windows', options.solverWindows, 1, 30],
    ['--settling-windows', options.settlingWindows, 0, 10],
    ['--water-iterations', options.waterIterations, 1, 4],
  ]) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error(`${name} doit être un entier entre ${min} et ${max}`);
    }
  }
  options.screenshots ||= dirname(options.output);
  if (options.homologated) options.physicsReadback = true;
  if (!options.homologated && options.solverWindows !== 1) {
    throw new Error('--solver-windows requiert --homologated');
  }
  if (!options.homologated && options.waterLegacyPasses) {
    throw new Error('--water-legacy-passes requiert --homologated');
  }
  if (!options.homologated && options.waterIterations !== 3) {
    throw new Error('--water-iterations requiert --homologated');
  }
  if (!options.homologated && options.waterPassParity) {
    throw new Error('--water-pass-parity requiert --homologated');
  }
  if (!options.homologated && options.waterLegacyJacobi) {
    throw new Error('--water-legacy-jacobi requiert --homologated');
  }
  if (!options.homologated && options.waterJacobiParity) {
    throw new Error('--water-jacobi-parity requiert --homologated');
  }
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

async function waitForServer(url, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite s'est arrêté avec le code ${child.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* démarrage en cours */ }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100));
  }
  throw new Error(`Vite ne répond pas sur ${url}`);
}

async function startVite(root, readinessPath) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npm, [
    'run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let diagnostics = '';
  child.stdout.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-6000); });
  child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-6000); });
  try {
    await waitForServer(base + readinessPath, child);
  } catch (error) {
    child.kill('SIGTERM');
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${diagnostics}`);
  }
  return { base, close: () => child.kill('SIGTERM') };
}

async function gitMetadata(root) {
  const read = async args => (await execFile('git', args, { cwd: root })).stdout.trim();
  let remote = null;
  try { remote = await read(['config', '--get', 'remote.origin.url']); } catch { /* sans remote */ }
  return {
    root,
    commit: await read(['rev-parse', 'HEAD']),
    remote,
    dirty: (await read(['status', '--porcelain'])).length > 0,
  };
}

async function addBrowserProbe(page, deterministicSeed) {
  await page.addInitScript(({ seed }) => {
    let randomState = seed >>> 0 || 1;
    Math.random = () => {
      randomState ^= randomState << 13;
      randomState ^= randomState >>> 17;
      randomState ^= randomState << 5;
      return (randomState >>> 0) / 0x1_0000_0000;
    };
    const state = {
      enabled: false,
      lastTimestamp: null,
      frameTimes: [],
      totalCallbacks: 0,
      firstCallbackAtMs: null,
      queueSubmissions: 0,
      submittedCommandBuffers: 0,
      adapter: null,
      deviceFeatures: [],
      gpuErrors: [],
      deviceLost: null,
    };
    const serializeAdapter = adapter => {
      if (!adapter) return null;
      const info = adapter.info || {};
      return {
        vendor: info.vendor || '',
        architecture: info.architecture || '',
        device: info.device || '',
        description: info.description || '',
        subgroupMinSize: info.subgroupMinSize ?? null,
        subgroupMaxSize: info.subgroupMaxSize ?? null,
        features: [...adapter.features].sort(),
      };
    };
    const nativeRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => nativeRaf(timestamp => {
      state.totalCallbacks += 1;
      if (state.firstCallbackAtMs === null) state.firstCallbackAtMs = performance.now();
      if (state.enabled) {
        if (state.lastTimestamp === null) state.lastTimestamp = timestamp;
        else if (timestamp > state.lastTimestamp) {
          state.frameTimes.push(timestamp - state.lastTimestamp);
          state.lastTimestamp = timestamp;
        }
      }
      return callback(timestamp);
    });
    try {
      const requestAdapter = GPU.prototype.requestAdapter;
      GPU.prototype.requestAdapter = async function (...args) {
        const adapter = await requestAdapter.apply(this, args);
        state.adapter = serializeAdapter(adapter);
        return adapter;
      };
      const requestDevice = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await requestDevice.apply(this, args);
        state.deviceFeatures = [...device.features].sort();
        device.addEventListener?.('uncapturederror', event => {
          state.gpuErrors.push(event.error?.message || String(event.error || event));
        });
        device.lost.then(info => {
          state.deviceLost = { reason: info.reason || '', message: info.message || '' };
        });
        return device;
      };
      const submit = GPUQueue.prototype.submit;
      GPUQueue.prototype.submit = function (commandBuffers) {
        if (state.enabled) {
          state.queueSubmissions += 1;
          state.submittedCommandBuffers += commandBuffers?.length || 0;
        }
        return submit.call(this, commandBuffers);
      };
    } catch (error) {
      state.gpuErrors.push(`instrumentation WebGPU: ${error instanceof Error ? error.message : String(error)}`);
    }
    window.__crossProbe = {
      begin() {
        state.enabled = true;
        state.lastTimestamp = null;
        state.frameTimes = [];
        state.queueSubmissions = 0;
        state.submittedCommandBuffers = 0;
      },
      snapshot() {
        return {
          ...state,
          frameTimes: [...state.frameTimes],
          deviceFeatures: [...state.deviceFeatures],
          gpuErrors: [...state.gpuErrors],
        };
      },
    };
  }, { seed: deterministicSeed });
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
    let nonBlack = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;
    const count = pixels.length / 4;
    for (let i = 0; i < pixels.length; i += 4) {
      const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 24) nonBlack += 1;
      lumaSum += luma;
      lumaSqSum += luma * luma;
    }
    const mean = lumaSum / count;
    return {
      sampledWidth: width,
      sampledHeight: height,
      nonBlackPct: +(100 * nonBlack / count).toFixed(3),
      meanLuma: +mean.toFixed(3),
      lumaStddev: +Math.sqrt(Math.max(0, lumaSqSum / count - mean * mean)).toFixed(3),
    };
  }, dataUrl);
}

async function actualAdapter(page) {
  return page.evaluate(async () => {
    const snapshot = window.__crossProbe?.snapshot();
    if (snapshot?.adapter) return snapshot.adapter;
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return null;
    const info = adapter.info || {};
    return {
      vendor: info.vendor || '', architecture: info.architecture || '', device: info.device || '',
      description: info.description || '', subgroupMinSize: info.subgroupMinSize ?? null,
      subgroupMaxSize: info.subgroupMaxSize ?? null, features: [...adapter.features].sort(),
    };
  });
}

async function installJeanPhysicsInstrumentation(page) {
  for (const suffix of [
    '/fluid/src/sph/2d/webgpu/main.ts',
    '/fluid/src/sph/2d/webgpu/simulation_buffers.ts',
    '/fluid/src/sph/2d/webgpu/webgpu_utils.ts',
    '/fluid/src/sph/2d/webgpu/shaders/integrate.wgsl',
  ]) {
    await page.route(`**${suffix}*`, async route => {
      const response = await route.fetch();
      const transformed = instrumentJeanTimexModule(route.request().url(), await response.text());
      await route.fulfill({ response, body: transformed.body });
    });
  }
}

async function readJeanPhysicalState(page) {
  return page.evaluate(async () => {
    const simulation = window.__jeanSimulation;
    const config = window.__jeanConfig;
    if (!simulation || !config) throw new Error('instrumentation Jean absente');
    const device = simulation.device;
    const buffers = simulation.buffers;
    const count = simulation.particleCount;
    const readFloats = async (source, floatCount) => {
      const byteLength = floatCount * 4;
      const staging = device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, staging, 0, byteLength);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ, 0, byteLength);
      const values = new Float32Array(staging.getMappedRange(0, byteLength)).slice();
      staging.unmap();
      staging.destroy();
      return values;
    };
    const summarize = values => {
      const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
      const quantile = q => {
        if (!sorted.length) return null;
        const rank = (sorted.length - 1) * q;
        const lo = Math.floor(rank), hi = Math.ceil(rank);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
      };
      const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;
      return {
        count: sorted.length,
        min: round(sorted[0]),
        p50: round(quantile(0.5)),
        p95: round(quantile(0.95)),
        max: round(sorted[sorted.length - 1]),
        mean: round(sorted.reduce((sum, value) => sum + value, 0) / Math.max(sorted.length, 1)),
      };
    };
    await device.queue.onSubmittedWorkDone();
    const [positions, velocities, densities] = await Promise.all([
      readFloats(buffers.positions, count * 2),
      readFloats(buffers.velocities, count * 2),
      readFloats(buffers.densities, count * 2),
    ]);
    const speeds = [];
    const absoluteDensityErrors = [];
    const signedDensityErrors = [];
    let kineticEnergy = 0;
    let finite = true;
    let outsideDomain = 0;
    const halfX = config.boundsSize.x * 0.5;
    const halfY = config.boundsSize.y * 0.5;
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let i = 0; i < count; i++) {
      const x = positions[i * 2], y = positions[i * 2 + 1];
      const vx = velocities[i * 2], vy = velocities[i * 2 + 1];
      const density = densities[i * 2];
      if (![x, y, vx, vy, density].every(Number.isFinite)) finite = false;
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
      if (Math.abs(x) > halfX + 1e-4 || Math.abs(y) > halfY + 1e-4) outsideDomain += 1;
      const speed = Math.hypot(vx, vy);
      speeds.push(speed);
      kineticEnergy += 0.5 * speed * speed;
      const signed = (density - config.targetDensity) / config.targetDensity;
      signedDensityErrors.push(signed);
      absoluteDensityErrors.push(Math.abs(signed));
    }
    return {
      particleCount: count,
      finite,
      outsideDomain,
      bounds: Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, +value.toFixed(6)])),
      kineticEnergy: +kineticEnergy.toFixed(6),
      speed: summarize(speeds),
      densityRelativeError: summarize(absoluteDensityErrors),
      densitySignedRelativeError: summarize(signedDensityErrors),
      densityDefinition: 'densité SPH brute / targetDensity; surface et cœur non séparés',
    };
  });
}

async function readJeanCommonState(page) {
  return page.evaluate(async () => {
    const simulation = window.__jeanSimulation;
    if (!simulation) throw new Error('instrumentation Jean absente');
    const { device, buffers, particleCount: count } = simulation;
    const read = async source => {
      const byteLength = count * 2 * 4;
      const staging = device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, staging, 0, byteLength);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ, 0, byteLength);
      const values = Array.from(new Float32Array(staging.getMappedRange(0, byteLength)));
      staging.unmap();
      staging.destroy();
      return values;
    };
    await device.queue.onSubmittedWorkDone();
    return {
      particleCount: count,
      positions: await read(buffers.positions),
      velocities: await read(buffers.velocities),
    };
  });
}

async function readWaterCommonState(page, scene = CROSS_PROJECT_COMMON_SCENE) {
  return page.evaluate(async commonScene => {
    const simulation = window.__simRef?.();
    if (!simulation?.device || !simulation?.pvBuf) throw new Error('solveur Water2D GPU absent');
    const count = simulation.N;
    const byteLength = count * 4 * 4;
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
    const positions = new Array(count * 2);
    const velocities = new Array(count * 2);
    const scale = commonScene.waterUnitsPerWorldUnit;
    for (let i = 0; i < count; i++) {
      positions[i * 2] = (values[i * 4] - commonScene.waterOrigin.x) / scale;
      positions[i * 2 + 1] = (commonScene.waterOrigin.y - values[i * 4 + 1]) / scale;
      velocities[i * 2] = values[i * 4 + 2] / scale;
      velocities[i * 2 + 1] = -values[i * 4 + 3] / scale;
    }
    staging.unmap();
    staging.destroy();
    return { particleCount: count, positions, velocities };
  }, scene);
}

async function configureWaterCommonScene(page, state, scene = CROSS_PROJECT_COMMON_SCENE, iterations = 3) {
  const payload = {
    scene,
    positions: Array.from(state.positions),
    velocities: Array.from(state.velocities),
  };
  return page.evaluate(async ({ scene: commonScene, positions, velocities, iterations: fixedIterations }) => {
    const benchmark = window.__benchmark2D;
    const simulation = window.__simRef?.();
    if (!benchmark || !simulation?.device || !simulation?.pvBuf) throw new Error('adapter benchmark Water2D absent');
    benchmark.setPaused(true);
    await simulation.device.queue.onSubmittedWorkDone();
    const { TUNE } = await import('/src/sim.ts');
    TUNE.grav = commonScene.gravity * commonScene.waterUnitsPerWorldUnit;
    TUNE.vortEps = 0;
    TUNE.cohK = 0;
    const count = positions.length / 2;
    const packed = new Float32Array(count * 4);
    const alive = new Uint32Array(count);
    alive.fill(1);
    const scale = commonScene.waterUnitsPerWorldUnit;
    for (let i = 0; i < count; i++) {
      packed[i * 4] = commonScene.waterOrigin.x + positions[i * 2] * scale;
      packed[i * 4 + 1] = commonScene.waterOrigin.y - positions[i * 2 + 1] * scale;
      packed[i * 4 + 2] = velocities[i * 2] * scale;
      packed[i * 4 + 3] = -velocities[i * 2 + 1] * scale;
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
    simulation.iters = fixedIterations;
    simulation.adaptiveIterations = false;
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
    const particleInput = document.getElementById('o_pcount');
    const particleLabel = document.getElementById('v_pcount');
    const substepsInput = document.getElementById('o_sub');
    const substepsLabel = document.getElementById('v_sub');
    if (particleInput) particleInput.value = String(count);
    if (particleLabel) particleLabel.textContent = String(count);
    if (substepsInput) substepsInput.value = '1';
    if (substepsLabel) substepsLabel.textContent = '1';
    await simulation.device.queue.onSubmittedWorkDone();
    return {
      requestedParticleCount: count,
      configuredParticleCount: simulation.N,
      sceneId: commonScene.id,
      timestep: commonScene.timestep,
      iterations: simulation.iters,
      adaptiveIterations: simulation.adaptiveIterations,
      gravity: TUNE.grav / scale,
      smoothingRadius: 26 / scale,
      optimizeInactivePasses: simulation.optimizeInactivePasses,
      jacobiPingPong: simulation.optimizeJacobiPingPong,
    };
  }, { ...payload, iterations });
}

async function configureJeanCommonScene(page, state, scene = CROSS_PROJECT_COMMON_SCENE) {
  const payload = {
    scene,
    positions: Array.from(state.positions),
    velocities: Array.from(state.velocities),
  };
  return page.evaluate(async ({ scene: commonScene, positions, velocities }) => {
    const simulation = window.__jeanSimulation;
    const config = window.__jeanConfig;
    if (!simulation || !config) throw new Error('adapter benchmark Jean absent');
    window.__jeanSetPaused(true);
    window.__jeanBenchmarkActive = true;
    await simulation.device.queue.onSubmittedWorkDone();
    const paddingPixels = Math.max(1, Math.round(config.particleRadius));
    const canvasWidth = Math.max(1, simulation.canvas.width);
    const boundsWidth = commonScene.bounds.width / (1 - 2 * paddingPixels / canvasWidth);
    const paddingWorld = paddingPixels * boundsWidth / canvasWidth;
    config.boundsSize = {
      x: boundsWidth,
      y: commonScene.bounds.height + 2 * paddingWorld,
    };
    // Keep the homologated 65×44 dam (2860 particles). Reset uses spawnRegions
    // × spawnDensity; leaving Jean's live GUI regions yields 8624.
    config.spawnDensity = 100;
    config.spawnRegions = [{ position: { x: 0, y: 0.66 }, size: { x: 6.42, y: 4.39 } }];
    config.timeScale = 1;
    config.maxTimestepFPS = Math.round(1 / commonScene.timestep);
    config.iterationsPerFrame = 1;
    config.gravity = commonScene.gravity;
    config.collisionDamping = 0;
    config.smoothingRadius = commonScene.smoothingRadius;
    config.targetDensity = commonScene.targetDensity;
    config.obstacleSize = { x: 0, y: 0 };
    simulation.reset();
    if (simulation.particleCount !== positions.length / 2) {
      throw new Error(`population Jean ${simulation.particleCount} != ${positions.length / 2}`);
    }
    const pos = new Float32Array(positions);
    const vel = new Float32Array(velocities);
    simulation.device.queue.writeBuffer(simulation.buffers.positions, 0, pos);
    simulation.device.queue.writeBuffer(simulation.buffers.predicted, 0, pos);
    simulation.device.queue.writeBuffer(simulation.buffers.velocities, 0, vel);
    await simulation.device.queue.onSubmittedWorkDone();
    return {
      particleCount: simulation.particleCount,
      sceneId: commonScene.id,
      timestep: commonScene.timestep,
      iterationsPerFrame: config.iterationsPerFrame,
      timeScale: config.timeScale,
      maxTimestepFPS: config.maxTimestepFPS,
      smoothingRadius: config.smoothingRadius,
      targetDensity: config.targetDensity,
      gravity: config.gravity,
      effectiveBounds: {
        width: config.boundsSize.x - 2 * paddingWorld,
        height: config.boundsSize.y - 2 * paddingWorld,
      },
    };
  }, payload);
}

async function solveJeanExact(page, dt, steps, profileLastStep = false) {
  return page.evaluate(async ({ fixedDt, stepCount, profile }) => {
    const simulation = window.__jeanSimulation;
    if (!simulation?.device) throw new Error('solveur Jean instrumenté absent');
    const device = simulation.device;
    const gpuTimestampSupported = profile && device.features.has('timestamp-query');
    const maxPasses = 16;
    let querySet = null;
    let resolveBuffer = null;
    let readBuffer = null;
    let profileNextEncoder = false;
    let profiledPassCount = 0;
    let profiledPassNames = [];
    const prototype = GPUDevice.prototype;
    const nativeCreateCommandEncoder = prototype.createCommandEncoder;

    const passNames = () => {
      const options = simulation.options || {};
      const names = ['externalForces'];
      if (options.useGpuDensity) {
        if (!options.useCpuSpatialDataForGpuDensity && options.useGpuSpatialHash) {
          names.push('spatialHash.hash', 'spatialHash.clear', 'spatialHash.count', 'spatialHash.scatter', 'spatialHash.offsets');
        }
        names.push('density');
      }
      if (options.useGpuPressure) names.push('pressure');
      if (options.useGpuViscosity) names.push('viscosity');
      names.push('integrate');
      return names;
    };

    try {
      if (gpuTimestampSupported) {
        querySet = device.createQuerySet({ type: 'timestamp', count: maxPasses * 2 });
        resolveBuffer = device.createBuffer({
          size: maxPasses * 2 * 8,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        });
        readBuffer = device.createBuffer({
          size: maxPasses * 2 * 8,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        profiledPassNames = passNames();
        prototype.createCommandEncoder = function (descriptor) {
          const encoder = nativeCreateCommandEncoder.call(this, descriptor);
          if (this !== device || !profileNextEncoder) return encoder;
          profileNextEncoder = false;
          let passIndex = 0;
          return new Proxy(encoder, {
            get(target, property) {
              if (property === 'beginComputePass') {
                return passDescriptor => {
                  if (passIndex >= maxPasses) return target.beginComputePass(passDescriptor);
                  const queryIndex = passIndex * 2;
                  passIndex += 1;
                  return target.beginComputePass({
                    ...(passDescriptor || {}),
                    timestampWrites: {
                      querySet,
                      beginningOfPassWriteIndex: queryIndex,
                      endOfPassWriteIndex: queryIndex + 1,
                    },
                  });
                };
              }
              if (property === 'finish') {
                return finishDescriptor => {
                  profiledPassCount = passIndex;
                  if (passIndex > 0) {
                    const bytes = passIndex * 2 * 8;
                    target.resolveQuerySet(querySet, 0, passIndex * 2, resolveBuffer, 0);
                    target.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, bytes);
                  }
                  return target.finish(finishDescriptor);
                };
              }
              const value = Reflect.get(target, property, target);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
        };
      }

      const started = performance.now();
      for (let i = 0; i < stepCount; i++) {
        if (gpuTimestampSupported && i === stepCount - 1) profileNextEncoder = true;
        await simulation.step(fixedDt);
      }
      await device.queue.onSubmittedWorkDone();
      const wallMs = performance.now() - started;
      const gpuPassTimings = [];
      if (gpuTimestampSupported && profiledPassCount > 0) {
        const bytes = profiledPassCount * 2 * 8;
        await readBuffer.mapAsync(GPUMapMode.READ, 0, bytes);
        const timestamps = new BigUint64Array(readBuffer.getMappedRange(0, bytes));
        for (let i = 0; i < profiledPassCount; i++) {
          const begin = timestamps[i * 2], end = timestamps[i * 2 + 1];
          if (end < begin) continue;
          gpuPassTimings.push({
            name: profiledPassNames[i] || `computePass#${i + 1}`,
            ms: Number(end - begin) / 1_000_000,
          });
        }
        readBuffer.unmap();
      }
      return { wallMs, steps: stepCount, gpuTimestampSupported, gpuPassTimings };
    } finally {
      prototype.createCommandEncoder = nativeCreateCommandEncoder;
      try { if (readBuffer?.mapState === 'mapped') readBuffer.unmap(); } catch { /* nettoyage best effort */ }
      querySet?.destroy();
      resolveBuffer?.destroy();
      readBuffer?.destroy();
    }
  }, { fixedDt: dt, stepCount: steps, profile: profileLastStep });
}

function commonScenarioResult(
  initialReference,
  initial,
  final,
  primeTiming,
  settlingWindows,
  windows,
  passSchedulingParity,
  jacobiPingPongParity,
  scene = CROSS_PROJECT_COMMON_SCENE,
) {
  const wallMsSamples = windows.map(window => window.wallMs);
  const particleSteps = scene.particleCount * scene.measuredSteps;
  const throughputSamples = wallMsSamples.map(wallMs => particleSteps / (wallMs / 1000));
  const wallSummary = summarizePresentationFrames(wallMsSamples);
  const throughputSummary = summarizePresentationFrames(throughputSamples);
  const solverWallMs = wallSummary.p50;
  const steadyQuality = summarizeCommonSceneWindowQuality(windows.map(window => window.finalQuality));
  return {
    specification: scene,
    passSchedulingParity,
    jacobiPingPongParity,
    initialInjection: compareCommonSceneStates(initialReference, initial),
    initial: summarizeCommonSceneState(initial, scene),
    final: summarizeCommonSceneState(final, scene),
    timing: {
      dt: scene.timestep,
      devicePrimeSteps: scene.devicePrimeSteps,
      warmupSteps: scene.warmupSteps,
      steps: scene.measuredSteps,
      simulatedSeconds: scene.measuredSteps * scene.timestep,
      solverWallMs: +solverWallMs.toFixed(6),
      particleSteps,
      particleStepsPerSecond: +throughputSummary.p50.toFixed(6),
      excludesRenderer: true,
      firstScenePrime: {
        steps: primeTiming.steps,
        wallMs: +primeTiming.wallMs.toFixed(6),
        particleStepsPerSecond: +(scene.particleCount * primeTiming.steps / (primeTiming.wallMs / 1000)).toFixed(6),
      },
      discardedSettlingWindows: settlingWindows.map((window, index) => ({
        index,
        warmupWallMs: +window.warmupWallMs.toFixed(6),
        solverWallMs: +window.wallMs.toFixed(6),
      })),
      steadyState: {
        windowCount: windows.length,
        resetToCommonInitialState: true,
        warmupStepsPerWindow: scene.warmupSteps,
        measuredStepsPerWindow: scene.measuredSteps,
        solverWallMs: wallSummary,
        solverWallMsVariation: summarizeVariation(wallMsSamples),
        particleStepsPerSecond: throughputSummary,
        gpuPassTiming: summarizeGpuPassSamples(windows),
        qualityReadbackExcludedFromTiming: true,
        quality: steadyQuality,
      },
      windows: windows.map((window, index) => ({
        index,
        warmupWallMs: +window.warmupWallMs.toFixed(6),
        solverWallMs: +window.wallMs.toFixed(6),
        particleStepsPerSecond: +(particleSteps / (window.wallMs / 1000)).toFixed(6),
        gpuTimestampSupported: window.gpuTimestampSupported,
        gpuPassTimings: (window.gpuPassTimings || []).map(timing => ({
          name: timing.name,
          ms: +timing.ms.toFixed(6),
        })),
        finalQuality: window.finalQuality ? {
          finite: window.finalQuality.finite,
          outsideDomain: window.finalQuality.outsideDomain,
          escapedOpenTop: window.finalQuality.escapedOpenTop,
          coreParticleCount: window.finalQuality.densityRelativeError.core.particleCount,
          surfaceParticleCount: window.finalQuality.densityRelativeError.surface.particleCount,
          coreAbsoluteRelativeErrorP95:
            window.finalQuality.densityRelativeError.core.absoluteRelativeError.p95,
          surfaceAbsoluteRelativeErrorP95:
            window.finalQuality.densityRelativeError.surface.absoluteRelativeError.p95,
        } : null,
      })),
    },
  };
}

async function verifyWaterPassSchedulingParity(page, initialReference, scene = CROSS_PROJECT_COMMON_SCENE, iterations = 3) {
  const selectedOptimization = await page.evaluate(() => window.__simRef().optimizeInactivePasses);
  const solveVariant = async optimize => {
    await configureWaterCommonScene(page, initialReference, scene, iterations);
    await page.evaluate(value => { window.__simRef().optimizeInactivePasses = value; }, optimize);
    await page.evaluate(async ({ dt }) => window.__benchmark2D.solveExact(dt, 1), { dt: scene.timestep });
    return readWaterCommonState(page, scene);
  };
  try {
    const legacy = await solveVariant(false);
    const legacyRepeat = await solveVariant(false);
    const optimized = await solveVariant(true);
    const repeatability = compareCommonSceneStates(legacy, legacyRepeat, 1e-4);
    const comparison = compareCommonSceneStates(legacy, optimized, 1e-4);
    const positionTolerance = Math.max(1e-5, repeatability.maxPositionDelta * 2);
    const velocityTolerance = Math.max(1e-4, repeatability.maxVelocityDelta * 2);
    return {
      steps: 1,
      repeatability,
      positionTolerance,
      velocityTolerance,
      sameShape: comparison.sameShape,
      maxPositionDelta: comparison.maxPositionDelta,
      maxVelocityDelta: comparison.maxVelocityDelta,
      passed: comparison.sameShape
        && comparison.maxPositionDelta <= positionTolerance
        && comparison.maxVelocityDelta <= velocityTolerance,
    };
  } finally {
    await page.evaluate(value => { window.__simRef().optimizeInactivePasses = value; }, selectedOptimization);
    await configureWaterCommonScene(page, initialReference, scene, iterations);
  }
}

async function verifyWaterJacobiPingPongParity(page, initialReference, scene = CROSS_PROJECT_COMMON_SCENE, iterations = 3) {
  const selectedOptimization = await page.evaluate(() => window.__simRef().optimizeJacobiPingPong);
  const solveVariant = async optimize => {
    await configureWaterCommonScene(page, initialReference, scene, iterations);
    await page.evaluate(value => { window.__simRef().optimizeJacobiPingPong = value; }, optimize);
    await page.evaluate(async ({ dt }) => window.__benchmark2D.solveExact(dt, 1), { dt: scene.timestep });
    return readWaterCommonState(page, scene);
  };
  try {
    const legacy = await solveVariant(false);
    const legacyRepeat = await solveVariant(false);
    const optimized = await solveVariant(true);
    const repeatability = compareCommonSceneStates(legacy, legacyRepeat, 1e-4);
    const comparison = compareCommonSceneStates(legacy, optimized, 1e-4);
    const positionTolerance = Math.max(1e-5, repeatability.maxPositionDelta * 2);
    const velocityTolerance = Math.max(1e-4, repeatability.maxVelocityDelta * 2);
    return {
      steps: 1,
      correctionIterations: iterations,
      legacyDeltaApplyPasses: iterations,
      optimizedDeltaApplyPasses: 0,
      repeatability,
      positionTolerance,
      velocityTolerance,
      sameShape: comparison.sameShape,
      maxPositionDelta: comparison.maxPositionDelta,
      maxVelocityDelta: comparison.maxVelocityDelta,
      passed: comparison.sameShape
        && comparison.maxPositionDelta <= positionTolerance
        && comparison.maxVelocityDelta <= velocityTolerance,
    };
  } finally {
    await page.evaluate(value => { window.__simRef().optimizeJacobiPingPong = value; }, selectedOptimization);
    await configureWaterCommonScene(page, initialReference, scene, iterations);
  }
}

async function runWaterCommonScene(
  page,
  initialReference,
  windowCount = 1,
  settlingWindowCount = 2,
  verifyPassParity = false,
  verifyJacobiParity = false,
  iterations = 3,
  scene = CROSS_PROJECT_COMMON_SCENE,
) {
  const passSchedulingParity = verifyPassParity
    ? await verifyWaterPassSchedulingParity(page, initialReference, scene, iterations)
    : null;
  const jacobiPingPongParity = verifyJacobiParity
    ? await verifyWaterJacobiPingPongParity(page, initialReference, scene, iterations)
    : null;
  const primeTiming = await page.evaluate(async ({ dt, steps }) => window.__benchmark2D.solveExact(dt, steps), {
    dt: scene.timestep, steps: scene.devicePrimeSteps,
  });
  let initial = null;
  const settlingWindows = [];
  const windows = [];
  let final = null;
  for (let windowIndex = -settlingWindowCount; windowIndex < windowCount; windowIndex++) {
    await configureWaterCommonScene(page, initialReference, scene, iterations);
    if (!initial) initial = await readWaterCommonState(page, scene);
    const warmupTiming = await page.evaluate(async ({ dt, steps }) => window.__benchmark2D.solveExact(dt, steps), {
      dt: scene.timestep, steps: scene.warmupSteps,
    });
    const timing = await page.evaluate(async ({ dt, steps }) => window.__benchmark2D.solveExact(dt, steps), {
      dt: scene.timestep, steps: scene.measuredSteps,
    });
    const window = { ...timing, warmupWallMs: warmupTiming.wallMs };
    if (windowIndex < 0) settlingWindows.push(window);
    else {
      final = await readWaterCommonState(page, scene);
      window.finalQuality = summarizeCommonSceneState(final, scene);
      windows.push(window);
    }
  }
  await page.evaluate(() => window.__benchmark2D.renderCurrent());
  return commonScenarioResult(
    initialReference,
    initial,
    final,
    primeTiming,
    settlingWindows,
    windows,
    passSchedulingParity,
    jacobiPingPongParity,
    scene,
  );
}

async function runJeanCommonScene(page, initialReference, windowCount = 1, settlingWindowCount = 2, scene = CROSS_PROJECT_COMMON_SCENE) {
  const primeTiming = await solveJeanExact(page, scene.timestep, scene.devicePrimeSteps);
  let initial = null;
  const settlingWindows = [];
  const windows = [];
  let final = null;
  for (let windowIndex = -settlingWindowCount; windowIndex < windowCount; windowIndex++) {
    await configureJeanCommonScene(page, initialReference, scene);
    if (!initial) initial = await readJeanCommonState(page);
    const warmupTiming = await solveJeanExact(page, scene.timestep, scene.warmupSteps);
    const timing = await solveJeanExact(page, scene.timestep, scene.measuredSteps, true);
    const window = { ...timing, warmupWallMs: warmupTiming.wallMs };
    if (windowIndex < 0) settlingWindows.push(window);
    else {
      final = await readJeanCommonState(page);
      window.finalQuality = summarizeCommonSceneState(final, scene);
      windows.push(window);
    }
  }
  await page.evaluate(async () => {
    window.__jeanBenchmarkActive = false;
    window.__jeanSimulation.render();
    await window.__jeanSimulation.device.queue.onSubmittedWorkDone();
  });
  return commonScenarioResult(initialReference, initial, final, primeTiming, settlingWindows, windows, null, null, scene);
}

function physicalDrift(initial, final) {
  const relative = (before, after) => Number.isFinite(before) && Number.isFinite(after)
    ? +((after - before) / Math.max(Math.abs(before), 1e-12)).toFixed(6)
    : null;
  return {
    particleCountDelta: Number.isFinite(initial?.particleCount) && Number.isFinite(final?.particleCount)
      ? final.particleCount - initial.particleCount
      : null,
    kineticEnergyRelativeDelta: relative(initial?.kineticEnergy, final?.kineticEnergy),
    outsideDomainDelta: Number.isFinite(initial?.outsideDomain) && Number.isFinite(final?.outsideDomain)
      ? final.outsideDomain - initial.outsideDomain
      : null,
  };
}

async function measureImplementation({
  context,
  project,
  url,
  runIndex,
  warmupFrames,
  sampleFrames,
  timeoutMs,
  ready,
  configure,
  runScenario,
  runtime,
  instrument,
  afterWarmup,
  screenshotPath,
  algorithm,
}) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('requestfailed', request => failedRequests.push(`${request.url()}: ${request.failure()?.errorText || 'échec'}`));
  if (instrument) await instrument(page);
  await addBrowserProbe(page, 20_260_901 + runIndex);
  const started = performance.now();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    const loadMs = performance.now() - started;
    await ready(page, timeoutMs);
    const readyMs = performance.now() - started;
    const configured = await configure(page);
    const scenarioState = runScenario ? await runScenario(page, configured) : null;
    await page.evaluate(() => window.__crossProbe.begin());
    if (warmupFrames > 0) {
      await page.waitForFunction(required => window.__crossProbe?.snapshot().frameTimes.length >= required, warmupFrames, {
        timeout: timeoutMs,
      });
    }
    const warmupState = afterWarmup ? await afterWarmup(page, configured) : null;
    await page.evaluate(() => window.__crossProbe.begin());
    await page.waitForFunction(required => window.__crossProbe?.snapshot().frameTimes.length >= required, sampleFrames, {
      timeout: timeoutMs,
    });
    const probe = await page.evaluate(() => window.__crossProbe.snapshot());
    const frameTimes = probe.frameTimes.slice(0, sampleFrames);
    const runtimeState = await runtime(page, configured, warmupState, scenarioState);
    const canvas = await page.locator('#sim-canvas, #c').first();
    const canvasBox = await canvas.boundingBox();
    const canvasState = await canvas.evaluate(element => ({
      width: element.width,
      height: element.height,
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
    }));
    const screenshot = await canvas.screenshot({ path: screenshotPath });
    const visual = await analyzeScreenshot(page, screenshot);
    const adapter = await actualAdapter(page);
    const result = {
      project,
      runIndex,
      url,
      startup: {
        navigationToLoadMs: +loadMs.toFixed(3),
        navigationToReadyMs: +readyMs.toFixed(3),
        navigationToFirstAnimationFrameMs: probe.firstCallbackAtMs === null ? null : +probe.firstCallbackAtMs.toFixed(3),
      },
      presentationFrameTiming: summarizePresentationFrames(frameTimes),
      presentationFrameSamples: frameTimes.map(value => +value.toFixed(3)),
      gpuActivity: {
        queueSubmissions: probe.queueSubmissions,
        submittedCommandBuffers: probe.submittedCommandBuffers,
        deviceFeatures: probe.deviceFeatures,
      },
      canvas: { ...canvasState, boundingBox: canvasBox },
      visual: {
        ...visual,
        screenshot: screenshotPath,
        sha256: createHash('sha256').update(screenshot).digest('hex'),
        bytes: screenshot.length,
      },
      adapter,
      deviceLost: probe.deviceLost,
      gpuErrors: probe.gpuErrors,
      pageErrors,
      consoleErrors,
      failedRequests,
      runtime: runtimeState,
      algorithm,
    };
    result.validation = validateCrossProjectRun(result);
    return result;
  } catch (error) {
    return {
      project,
      runIndex,
      url,
      error: error instanceof Error ? error.message : String(error),
      pageErrors,
      consoleErrors,
      failedRequests,
      deviceLost: null,
      gpuErrors: [],
      runtime: { particleCount: 0 },
      presentationFrameTiming: summarizePresentationFrames([]),
      validation: { ok: false, reasons: [error instanceof Error ? error.message : String(error)] },
    };
  } finally {
    await page.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  await access(options.chromiumPath, constants.X_OK);
  await access(resolve(options.jeanRoot, 'package.json'), constants.R_OK);
  await access(resolve(options.jeanRoot, 'node_modules/.bin/vite'), constants.X_OK);
  await mkdir(dirname(options.output), { recursive: true });
  await mkdir(options.screenshots, { recursive: true });

  const [waterRevision, jeanRevision] = await Promise.all([
    gitMetadata(WATER_ROOT),
    gitMetadata(options.jeanRoot),
  ]);
  const waterServer = await startVite(WATER_ROOT, '/?mode=2d');
  const jeanServer = await startVite(options.jeanRoot, JEAN_DEMO_PATH);
  const browser = await chromium.launch({
    executablePath: options.chromiumPath,
    headless: !options.headed,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  const context = await browser.newContext({
    viewport: { width: CROSS_PROJECT_VIEWPORT.width, height: CROSS_PROJECT_VIEWPORT.height },
    deviceScaleFactor: CROSS_PROJECT_VIEWPORT.deviceScaleFactor,
  });
  const waterRuns = [];
  const jeanRuns = [];
  const commonInitial = options.homologated ? createCommonSceneState() : null;
  try {
    for (let runIndex = 0; runIndex < options.runs; runIndex++) {
      const waterScreenshot = resolve(options.screenshots, `cross-water2d-run${runIndex + 1}.png`);
      const jeanScreenshot = resolve(options.screenshots, `cross-jean-timex-run${runIndex + 1}.png`);
      const water = await measureImplementation({
        context,
        project: 'Water2D',
        url: `${waterServer.base}/?mode=2d&fps=60${options.homologated ? `&homologated&prof&iterations=${options.waterIterations}${options.waterLegacyJacobi ? '&legacyjacobiapply' : '&pingpongjacobi'}` : ''}${options.waterLegacyPasses ? '&legacy2dpasses' : ''}`,
        runIndex,
        warmupFrames: options.warmupFrames,
        sampleFrames: options.sampleFrames,
        timeoutMs: options.timeoutMs,
        screenshotPath: waterScreenshot,
        ready: async (page, timeoutMs) => {
          await page.waitForFunction(() => (
            typeof window.__simRef === 'function' && window.__simIsGpu === true &&
            (!new URLSearchParams(location.search).has('homologated') || Boolean(window.__benchmark2D)) &&
            window.__crossProbe?.snapshot().totalCallbacks >= 2
          ), null, { timeout: timeoutMs });
        },
        configure: options.homologated
          ? page => configureWaterCommonScene(page, commonInitial, CROSS_PROJECT_COMMON_SCENE, options.waterIterations)
          : page => page.evaluate(async target => {
          const set = (id, value) => {
            const element = document.getElementById(id);
            if (!element) throw new Error(`${id} absent`);
            element.value = String(value);
            element.dispatchEvent(new Event('input', { bubbles: true }));
            element.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const pause = document.getElementById('o_pause');
          if (pause?.textContent?.trim() === 'Pause') pause.click();
          const simulation = window.__simRef();
          await simulation.device?.queue?.onSubmittedWorkDone?.();
          await new Promise(resolvePromise => setTimeout(resolvePromise, 100));
          set('o_sub', 2);
          document.getElementById('o_water').value = '100';
          document.getElementById('v_water').textContent = '100';
          document.getElementById('o_pcount').step = '1';
          simulation.maxN = target;
          simulation.spawn(1);
          document.getElementById('o_pcount').value = String(target);
          document.getElementById('v_pcount').textContent = String(target);
          if (simulation.N !== target) throw new Error(`population Water2D ${simulation.N} ≠ ${target}`);
          if (pause?.textContent?.trim() === 'Reprendre') pause.click();
          return { requestedParticleCount: target, configuredParticleCount: simulation.N };
          }, CROSS_PROJECT_PARTICLE_COUNT),
        runScenario: options.homologated
          ? page => runWaterCommonScene(
            page,
            commonInitial,
            options.solverWindows,
            options.settlingWindows,
            options.waterPassParity,
            options.waterJacobiParity,
            options.waterIterations,
          )
          : null,
        afterWarmup: options.homologated ? null : page => page.evaluate(async () => {
          const pause = document.getElementById('o_pause');
          if (pause?.textContent?.trim() === 'Pause') pause.click();
          const simulation = window.__simRef();
          await simulation.device?.queue?.onSubmittedWorkDone?.();
          const physical = await Promise.resolve(simulation.getPhysicalState());
          if (pause?.textContent?.trim() === 'Reprendre') pause.click();
          return physical;
        }),
        runtime: async (page, configured, initialPhysical, commonScene) => {
          if (options.homologated) {
            return {
              requestedParticleCount: configured.requestedParticleCount,
              particleCount: configured.configuredParticleCount,
              constraintIterations: configured.iterations,
              adaptiveIterations: configured.adaptiveIterations,
              gpu: true,
              optimizeInactivePasses: configured.optimizeInactivePasses,
              jacobiPingPong: configured.jacobiPingPong,
              commonScene,
              particleCountEvidence: 'état commun injecté puis relu depuis pvBuf Water2D',
            };
          }
          const finalState = await page.evaluate(async () => {
            const pause = document.getElementById('o_pause');
            if (pause?.textContent?.trim() === 'Pause') pause.click();
            const simulation = window.__simRef();
            await simulation.device?.queue?.onSubmittedWorkDone?.();
            return {
              particleCount: simulation.N,
              constraintIterations: simulation.iters,
              gpu: window.__simIsGpu === true,
              physical: await Promise.resolve(simulation.getPhysicalState()),
            };
          });
          return {
            requestedParticleCount: configured.requestedParticleCount,
            particleCount: finalState.particleCount,
            constraintIterations: finalState.constraintIterations,
            gpu: finalState.gpu,
            physical: {
              initial: initialPhysical,
              final: finalState.physical,
              drift: physicalDrift(initialPhysical, finalState.physical),
            },
            particleCountEvidence: 'instance Water2D exposée par __simRef',
          };
        },
        algorithm: {
          dimension: '2D',
          solver: 'Position Based Fluids (PBF)',
          pressureModel: 'contraintes de densité positionnelles, Jacobi',
          neighborSearch: 'grille régulière + counting sort WebGPU',
          renderer: 'screen-space fluid WebGPU',
          configuredSubstepsPerPresentationFrame: options.homologated ? null : 2,
          homologatedFixedStep: options.homologated,
          conditionalPassScheduling: options.homologated ? !options.waterLegacyPasses : null,
          jacobiPingPong: options.homologated ? !options.waterLegacyJacobi : null,
          constraintIterations: options.homologated ? options.waterIterations : null,
        },
      });
      waterRuns.push(water);

      const jean = await measureImplementation({
        context,
        project: 'jeantimex/fluid',
        url: jeanServer.base + JEAN_DEMO_PATH,
        runIndex,
        warmupFrames: options.warmupFrames,
        sampleFrames: options.sampleFrames,
        timeoutMs: options.timeoutMs,
        screenshotPath: jeanScreenshot,
        instrument: options.physicsReadback ? installJeanPhysicsInstrumentation : null,
        ready: async (page, timeoutMs) => {
          await page.waitForFunction(() => (
            document.querySelector('#sim-canvas')?.width > 0 &&
            window.__crossProbe?.snapshot().totalCallbacks >= 2
          ), null, { timeout: timeoutMs });
        },
        configure: options.homologated ? page => configureJeanCommonScene(page, commonInitial) : async page => {
          const configured = await page.evaluate(async () => {
            const [{ createConfig }, { createSpawnData }] = await Promise.all([
              import('/fluid/src/sph/2d/common/config.ts'),
              import('/fluid/src/sph/2d/common/spawn.ts'),
            ]);
            const config = createConfig();
            config.spawnDensity = 100;
            const spawn = createSpawnData(config);
            return {
              config: {
                spawnDensity: config.spawnDensity,
                iterationsPerFrame: config.iterationsPerFrame,
                timeScale: config.timeScale,
                maxTimestepFPS: config.maxTimestepFPS,
                smoothingRadius: config.smoothingRadius,
                targetDensity: config.targetDensity,
              },
              particleCount: spawn.count,
            };
          });
          if (options.physicsReadback) {
            await page.evaluate(() => window.__jeanSetPaused(false));
          }
          return configured;
        },
        runScenario: options.homologated
          ? page => runJeanCommonScene(page, commonInitial, options.solverWindows, options.settlingWindows)
          : null,
        afterWarmup: options.physicsReadback && !options.homologated ? async page => {
          await page.evaluate(() => window.__jeanSetPaused(true));
          const physical = await readJeanPhysicalState(page);
          await page.evaluate(() => window.__jeanSetPaused(false));
          return physical;
        } : null,
        runtime: async (page, configured, initialPhysical, commonScene) => {
          if (options.homologated) {
            return {
              particleCount: configured.particleCount,
              ...configured,
              commonScene,
              physical: null,
              particleCountEvidence: 'état commun injecté puis relu depuis les buffers Jean instrumentés',
            };
          }
          let physical = null;
          if (options.physicsReadback) {
            await page.evaluate(() => window.__jeanSetPaused(true));
            const finalPhysical = await readJeanPhysicalState(page);
            physical = {
              initial: initialPhysical,
              final: finalPhysical,
              drift: physicalDrift(initialPhysical, finalPhysical),
            };
          }
          return {
            particleCount: configured.particleCount,
            ...configured.config,
            physical,
            particleCountEvidence: 'createSpawnData(createConfig()) exécuté dans le même module Vite que la démo',
          };
        },
        algorithm: {
          dimension: '2D',
          solver: 'Smoothed Particle Hydrodynamics (SPH) explicite',
          pressureModel: 'densité + pression + near-pressure',
          neighborSearch: 'grille régulière + bitonic sort WebGPU',
          renderer: 'billboards/particules WebGPU avec gradient de vitesse',
          configuredSubstepsPerPresentationFrame: options.homologated ? null : 2,
          homologatedFixedStep: options.homologated,
        },
      });
      jeanRuns.push(jean);
    }

    // Conserver les échantillons agrégés sans alourdir les objets de run publiés.
    const aggregate = (project, runs) => {
      const successful = runs.filter(run => run.validation?.ok === true);
      const reference = successful[successful.length - 1] || runs[runs.length - 1] || {};
      const runtimeCounts = successful.map(run => run.runtime?.particleCount).filter(Number.isSafeInteger);
      const adapterKeys = successful.map(run => `${run.adapter?.vendor || ''}/${run.adapter?.architecture || ''}`);
      const commonScenes = successful.map(run => run.runtime?.commonScene).filter(Boolean);
      const commonReference = reference.runtime?.commonScene;
      const steadyWindows = commonScenes.flatMap(scene => scene.timing?.windows || []);
      const steadyWallMs = steadyWindows.map(window => window.solverWallMs).filter(Number.isFinite);
      const steadyThroughput = steadyWindows.map(window => window.particleStepsPerSecond).filter(Number.isFinite);
      const steadyQualities = steadyWindows.map(window => window.finalQuality).filter(Boolean);
      const commonAcrossRuns = commonReference ? {
        solverWallMs: summarizePresentationFrames(commonScenes.map(scene => scene.timing.solverWallMs)),
        solverWallMsVariation: summarizeVariation(commonScenes.map(scene => scene.timing.solverWallMs)),
        particleStepsPerSecond: summarizePresentationFrames(
          commonScenes.map(scene => scene.timing.particleStepsPerSecond),
        ),
        finalCoreDensityAbsoluteP95: summarizePresentationFrames(commonScenes.map(
          scene => scene.final.densityRelativeError.core.absoluteRelativeError.p95,
        )),
        finalSurfaceDensityAbsoluteP95: summarizePresentationFrames(commonScenes.map(
          scene => scene.final.densityRelativeError.surface.absoluteRelativeError.p95,
        )),
        escapedOpenTop: summarizePresentationFrames(commonScenes.map(scene => scene.final.escapedOpenTop)),
        steadyState: {
          windowCount: steadyWindows.length,
          solverWallMs: summarizePresentationFrames(steadyWallMs),
          solverWallMsVariation: summarizeVariation(steadyWallMs),
          particleStepsPerSecond: summarizePresentationFrames(steadyThroughput),
          gpuPassTiming: summarizeGpuPassSamples(steadyWindows),
          quality: summarizeCommonSceneWindowQuality(steadyQualities),
        },
      } : null;
      return {
        project,
        runsRequested: runs.length,
        succeeded: successful.length,
        failed: runs.length - successful.length,
        runs,
        startup: {
          navigationToLoadMs: summarizePresentationFrames(successful.map(run => run.startup.navigationToLoadMs)),
          navigationToReadyMs: summarizePresentationFrames(successful.map(run => run.startup.navigationToReadyMs)),
          navigationToFirstAnimationFrameMs: summarizePresentationFrames(
            successful.map(run => run.startup.navigationToFirstAnimationFrameMs),
          ),
        },
        presentationFrameTiming: summarizePresentationFrames(
          successful.flatMap(run => run.presentationFrameSamples || []),
        ),
        runtime: {
          ...reference.runtime,
          particleCount: new Set(runtimeCounts).size === 1 ? runtimeCounts[0] : null,
          consistentAcrossRuns: runtimeCounts.length === successful.length && new Set(runtimeCounts).size === 1,
          commonScene: commonReference ? { ...commonReference, acrossRuns: commonAcrossRuns } : null,
        },
        adapter: new Set(adapterKeys).size === 1 ? reference.adapter : null,
        canvas: reference.canvas,
        visual: reference.visual,
        algorithm: reference.algorithm,
        deviceLost: runs.find(run => run.deviceLost)?.deviceLost || null,
        gpuErrors: runs.flatMap(run => run.gpuErrors || []),
        pageErrors: runs.flatMap(run => run.pageErrors || []),
        consoleErrors: runs.flatMap(run => run.consoleErrors || []),
        failedRequests: runs.flatMap(run => run.failedRequests || []),
      };
    };

    const water2d = aggregate('Water2D', waterRuns);
    const jeanTimex = aggregate('jeantimex/fluid', jeanRuns);
    const report = createCrossProjectReport({
      environment: {
        browser: await browser.version(),
        executable: options.chromiumPath,
        headed: options.headed,
        software: false,
        viewport: `${CROSS_PROJECT_VIEWPORT.width}x${CROSS_PROJECT_VIEWPORT.height}@${CROSS_PROJECT_VIEWPORT.deviceScaleFactor}`,
        sameBrowserContext: true,
        localViteServers: true,
        jeanEphemeralPhysicsInstrumentation: options.physicsReadback,
        homologatedSolverWindows: options.homologated ? options.solverWindows : null,
        homologatedSettlingWindows: options.homologated ? options.settlingWindows : null,
        waterLegacyPasses: options.homologated ? options.waterLegacyPasses : null,
        waterPassParity: options.homologated ? options.waterPassParity : null,
        waterLegacyJacobi: options.homologated ? options.waterLegacyJacobi : null,
        waterJacobiParity: options.homologated ? options.waterJacobiParity : null,
        waterConstraintIterations: options.homologated ? options.waterIterations : null,
      },
      revisions: { water2d: waterRevision, jeanTimex: jeanRevision },
      water2d,
      jeanTimex,
      warmupFrames: options.warmupFrames,
      sampleFrames: options.sampleFrames,
    });
    await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      output: options.output,
      contract: report.contract,
      comparison: report.comparison,
      water2d: { succeeded: water2d.succeeded, failed: water2d.failed },
      jeanTimex: { succeeded: jeanTimex.succeeded, failed: jeanTimex.failed },
    }, null, 2));
    if (!report.contract.passed) process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
    waterServer.close();
    jeanServer.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 2;
});
