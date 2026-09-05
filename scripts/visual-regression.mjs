#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { BENCHMARK_SCENES, benchmarkScenePath, benchmarkSeed } from './benchmarkCore.mjs';
import { validateGpuSelftestResult } from './gpuSelftest.mjs';
import {
  VISUAL_SAMPLE_WIDTH,
  analyzeRealismArtifactMasks,
  analyzeRgba,
  analyzeTemporalRgba,
  chooseVisualMedoid,
  compareRgba,
  deriveVisualThresholds,
  evaluateVisualComparison,
  summarizeMetricRepeatability,
} from './visualRegressionCore.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DEFAULT_SCENE_IDS = Object.freeze([
  'rest-3d-pbf',
  'impact-3d-pbf',
  'coupled-3d-flex',
  'scale-100k-3d-pbf',
]);
const HEIGHTFIELD_SCENE_IDS = Object.freeze([
  'heightfield-calm-3d-pbf',
  'heightfield-optics-3d-pbf',
]);
const REALISM_SCENE_IDS = Object.freeze([
  'realism-rest-3d-pbf',
  'realism-wall-impact-3d-pbf',
  'realism-duck-wake-3d-pbf',
  'realism-ball-waterline-3d-pbf',
  'realism-cutaway-splash-3d-pbf',
]);
const REALISM_ANGLES = Object.freeze(['front', 'oblique']);
const REALISM_DIAGNOSTIC_VIEWS = Object.freeze([
  'waterMask',
  'opaqueDepth',
  'foamEdge',
  'foamSilhouette',
  'foamCrest',
  'foamWake',
  'foamMeniscus',
  'foamCutPlane',
  'foamTap',
  'wallSheet',
  'opaqueOverlap',
]);
const REALISM_ARTIFACT_SAMPLE_VIEWS = Object.freeze([
  'waterMask',
  'foamEdge',
  'wallSheet',
  'opaqueOverlap',
]);
const REALISM_ARTIFACT_KEYS = Object.freeze([
  'waterPixelRatio',
  'wallSheetRatio',
  'overbrightFoamRatio',
  'opaqueOverlapRatio',
  'silhouetteHoleRatio',
]);
const REALISM_TEMPORAL_KEYS = Object.freeze([
  'meanLumaDelta',
  'meanLumaDeltaP95',
  'changedPixelRatio',
  'changedPixelRatioP95',
]);
// Les artefacts rares proches de zéro gardent leur ratio brut, mais leur gate de
// répétabilité utilise un plancher. Sans lui, un écart de quelques pixels produit
// un CV trompeur de plusieurs dizaines de pourcents.
const REALISM_ARTIFACT_FLOORS = Object.freeze({
  waterPixelRatio: 0.05,
  wallSheetRatio: 0.05,
  overbrightFoamRatio: 0.10,
  opaqueOverlapRatio: 0.20,
  // 5 % de ce plancher = 0,125 point absolu, sous le budget V26 de +0,5 point.
  silhouetteHoleRatio: 0.025,
});
const REALISM_TEMPORAL_FLOORS = Object.freeze({
  // Gates absolus de répétabilité; les valeurs brutes restent la baseline V26.
  meanLumaDelta: 0.02,
  meanLumaDeltaP95: 0.03,
  changedPixelRatio: 0.10,
  changedPixelRatioP95: 0.20,
});
const VIEWPORT = Object.freeze({ width: 960, height: 540, deviceScaleFactor: 1 });

function usage() {
  return `Usage: npm run bench:visual -- [options]

Options:
  --update-baseline  Calibrer et écrire les références (3 runs minimum)
  --baseline-dir DIR Dossier manifest + PNG de référence
  --artifacts-dir DIR Captures candidates lors d'une vérification
  --output FILE      Rapport JSON
  --scene ID         Scène 3D (répétable; défaut: 4 scènes canoniques)
  --renderer KIND    Renderer 3D: ssfr, billboard ou heightfield (défaut: ssfr)
  --realism-audit    V25: 5 scènes × 2 angles, diagnostics SSFR et séquence temporelle
  --temporal-frames N Nombre de frames consécutives V25 (défaut audit: 64, max: 64)
  --angle ID         Angle V25: front ou oblique (répétable; défaut: les deux)
  --runs N           Captures par scène (défaut: 3, max: 10)
  --seed N           Graine u32 (défaut: 20260901)
  --base URL         Réutiliser un serveur Vite
  --chromium PATH    Chromium système (défaut: /usr/bin/chromium)
  --headed           Fenêtre réelle (défaut canonique)
  --headless         Exécution non canonique pour diagnostic
  --timeout MS       Timeout par capture (défaut: 180000)
  --help             Afficher cette aide`;
}

function parseArgs(argv) {
  const date = new Date().toISOString().slice(0, 10);
  let baselineDirExplicit = false;
  let artifactsDirExplicit = false;
  const options = {
    updateBaseline: false,
    baselineDir: resolve(ROOT, 'benchmarks/visual-baselines/gtx1070-chromium151-ssfr-v26'),
    artifactsDir: null,
    output: null,
    sceneIds: [],
    renderer: 'ssfr',
    realismAudit: false,
    temporalFrames: 0,
    angles: [],
    runs: 3,
    seed: 20_260_901,
    base: null,
    chromiumPath: process.env.CHROMIUM_BIN || '/usr/bin/chromium',
    headed: true,
    timeoutMs: 180_000,
    help: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--update-baseline') options.updateBaseline = true;
    else if (arg === '--baseline-dir') { options.baselineDir = resolve(value(arg, i++)); baselineDirExplicit = true; }
    else if (arg === '--artifacts-dir') { options.artifactsDir = resolve(value(arg, i++)); artifactsDirExplicit = true; }
    else if (arg === '--output') options.output = resolve(value(arg, i++));
    else if (arg === '--scene') options.sceneIds.push(value(arg, i++));
    else if (arg === '--renderer') options.renderer = value(arg, i++).toLowerCase();
    else if (arg === '--realism-audit') options.realismAudit = true;
    else if (arg === '--temporal-frames') options.temporalFrames = Number(value(arg, i++));
    else if (arg === '--angle') options.angles.push(value(arg, i++).toLowerCase());
    else if (arg === '--runs') options.runs = Number(value(arg, i++));
    else if (arg === '--seed') options.seed = Number(value(arg, i++));
    else if (arg === '--base') options.base = value(arg, i++).replace(/\/$/, '');
    else if (arg === '--chromium') options.chromiumPath = resolve(value(arg, i++));
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, i++));
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--headless') options.headed = false;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  if (!Number.isSafeInteger(options.runs) || options.runs < 1 || options.runs > 10) {
    throw new Error('--runs doit être un entier entre 1 et 10');
  }
  if (!['ssfr', 'billboard', 'heightfield'].includes(options.renderer)) {
    throw new Error('--renderer doit valoir ssfr, billboard ou heightfield');
  }
  if (!Number.isSafeInteger(options.temporalFrames) || options.temporalFrames < 0 || options.temporalFrames > 64) {
    throw new Error('--temporal-frames doit être un entier entre 0 et 64');
  }
  if (options.angles.some(angle => !REALISM_ANGLES.includes(angle))) {
    throw new Error('--angle doit valoir front ou oblique');
  }
  options.angles = [...new Set(options.angles)];
  if (options.realismAudit) {
    if (options.renderer !== 'ssfr') throw new Error('--realism-audit requiert --renderer ssfr');
    if (options.temporalFrames === 0) options.temporalFrames = 64;
    if (options.angles.length === 0) options.angles = [...REALISM_ANGLES];
    if (!baselineDirExplicit) {
      options.baselineDir = resolve(ROOT, 'benchmarks/visual-baselines/gtx1070-chromium151-ssfr-realism-v26');
    }
  }
  if (options.updateBaseline && options.runs < 3) {
    throw new Error('--update-baseline requiert au moins 3 runs par scène');
  }
  if (!Number.isSafeInteger(options.seed) || options.seed < 0 || options.seed > 0xffff_ffff) {
    throw new Error('--seed doit être un entier u32');
  }
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 10_000 || options.timeoutMs > 600_000) {
    throw new Error('--timeout doit être compris entre 10000 et 600000 ms');
  }
  if (options.renderer === 'billboard' && !baselineDirExplicit) {
    options.baselineDir = resolve(ROOT, 'benchmarks/visual-baselines/gtx1070-chromium151-billboard-v1');
  }
  if (options.renderer === 'heightfield' && !baselineDirExplicit) {
    options.baselineDir = resolve(ROOT, 'benchmarks/visual-baselines/gtx1070-chromium151-heightfield-v32');
  }
  if (!artifactsDirExplicit) {
    options.artifactsDir = resolve(
      ROOT,
      `benchmarks/visual-runs/${date}-${options.renderer}-${options.realismAudit ? 'realism-v26' : 'v26'}`,
    );
  }
  options.output ||= resolve(
    ROOT,
    `benchmarks/gtx1070-chromium151-${options.renderer}-${options.updateBaseline ? 'visual-baseline' : 'visual-regression'}-${options.realismAudit ? 'realism-v26' : 'v26'}-${date}.json`,
  );
  return options;
}

function resolveScenes(ids, renderer, realismAudit = false, angles = []) {
  const selected = ids.length > 0
    ? [...new Set(ids)]
    : realismAudit ? REALISM_SCENE_IDS
      : renderer === 'heightfield' ? HEIGHTFIELD_SCENE_IDS : DEFAULT_SCENE_IDS;
  const scenes = selected.map(id => {
    const scene = BENCHMARK_SCENES.find(candidate => candidate.id === id);
    if (!scene) throw new Error(`scène inconnue: ${id}`);
    if (!scene.mode.startsWith('3d-')) throw new Error(`scène non 3D: ${id}`);
    return scene;
  });
  if (!realismAudit) return scenes;
  return scenes.flatMap(scene => angles.map(cameraAngle => ({
    ...scene,
    sourceSceneId: scene.id,
    id: `${scene.id}--${cameraAngle}`,
    label: `${scene.label} — ${cameraAngle}`,
    cameraAngle,
  })));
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

async function waitForServer(base, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite s'est arrêté avec le code ${child.exitCode}`);
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch { /* démarrage en cours */ }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100));
  }
  throw new Error(`Vite ne répond pas sur ${base}`);
}

async function startLocalServer() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npm, ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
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

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const browserMajor = version => String(version || '').split('.')[0] || null;

async function decodePng(page, buffer, targetWidth = VISUAL_SAMPLE_WIDTH) {
  const source = `data:image/png;base64,${buffer.toString('base64')}`;
  const decoded = await page.evaluate(async ({ source: imageSource, targetWidth: requestedWidth }) => {
    const image = new Image();
    image.src = imageSource;
    await image.decode();
    const width = Math.min(requestedWidth, image.naturalWidth);
    const height = Math.max(1, Math.round(image.naturalHeight * width / image.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let binary = '';
    for (let offset = 0; offset < pixels.length; offset += 0x8000) {
      binary += String.fromCharCode(...pixels.subarray(offset, offset + 0x8000));
    }
    return {
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      sampledWidth: width,
      sampledHeight: height,
      rgbaBase64: btoa(binary),
    };
  }, { source, targetWidth });
  return { ...decoded, pixels: Buffer.from(decoded.rgbaBase64, 'base64') };
}

async function analyzeRealismCapture(decoder, capture) {
  const temporalPixels = [];
  for (const screenshot of capture.temporalScreenshots ?? []) {
    temporalPixels.push((await decodePng(decoder, screenshot)).pixels);
  }
  capture.temporalAnalysis = temporalPixels.length >= 2 ? analyzeTemporalRgba(temporalPixels) : null;
  const decodedDiagnostics = {};
  capture.diagnostics = {};
  for (const [view, screenshot] of Object.entries(capture.diagnosticScreenshots ?? {})) {
    const decoded = await decodePng(decoder, screenshot);
    decodedDiagnostics[view] = decoded;
    capture.diagnostics[view] = {
      sha256: sha256(screenshot),
      bytes: screenshot.length,
      analysis: analyzeRgba(decoded.pixels),
    };
  }
  const water = decodedDiagnostics.waterMask;
  const wall = decodedDiagnostics.wallSheet;
  const foam = decodedDiagnostics.foamEdge;
  const overlap = decodedDiagnostics.opaqueOverlap;
  if (!water || !wall || !foam || !overlap) throw new Error('diagnostics V25 incomplets');
  for (const diagnostic of [wall, foam, overlap]) {
    if (diagnostic.sampledWidth !== water.sampledWidth || diagnostic.sampledHeight !== water.sampledHeight) {
      throw new Error('dimensions des diagnostics V25 incohérentes');
    }
  }
  capture.finalArtifactAnalysis = analyzeRealismArtifactMasks({
    width: water.sampledWidth,
    height: water.sampledHeight,
    waterMask: water.pixels,
    wallSheetMask: wall.pixels,
    foamCompositeMask: foam.pixels,
    opaqueOverlapMask: overlap.pixels,
  });
  const artifactSampleAnalysis = [];
  for (const sample of capture.artifactSampleScreenshots ?? []) {
    const decodedSample = {};
    for (const [view, screenshot] of Object.entries(sample)) {
      decodedSample[view] = await decodePng(decoder, screenshot);
    }
    const sampleWater = decodedSample.waterMask;
    const sampleWall = decodedSample.wallSheet;
    const sampleFoam = decodedSample.foamEdge;
    const sampleOverlap = decodedSample.opaqueOverlap;
    if (!sampleWater || !sampleWall || !sampleFoam || !sampleOverlap) {
      throw new Error('échantillon temporel de diagnostics V25 incomplet');
    }
    artifactSampleAnalysis.push(analyzeRealismArtifactMasks({
      width: sampleWater.sampledWidth,
      height: sampleWater.sampledHeight,
      waterMask: sampleWater.pixels,
      wallSheetMask: sampleWall.pixels,
      foamCompositeMask: sampleFoam.pixels,
      opaqueOverlapMask: sampleOverlap.pixels,
    }));
  }
  capture.artifactSampleAnalysis = artifactSampleAnalysis;
  const source = artifactSampleAnalysis.length > 0 ? artifactSampleAnalysis : [capture.finalArtifactAnalysis];
  capture.artifactAnalysis = Object.fromEntries(Object.keys(source[0]).map(key => {
    const values = source.map(sample => sample[key]).filter(Number.isFinite);
    return [key, values.length > 0
      ? +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(6)
      : null];
  }));
  capture.temporalScreenshots = undefined;
  capture.diagnosticScreenshots = undefined;
  capture.artifactSampleScreenshots = undefined;
}

async function captureScene(
  context,
  base,
  scene,
  seed,
  timeoutMs,
  renderer,
  { temporalFrames = 0, diagnosticViews = [], artifactSampleCount = 0 } = {},
) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(`${request.url()}: ${request.failure()?.errorText || 'échec'}`));
  await page.addInitScript(({ deterministicSeed }) => {
    let state = deterministicSeed >>> 0 || 1;
    Math.random = () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 0x1_0000_0000;
    };
  }, { deterministicSeed: seed });
  try {
    const path = benchmarkScenePath(scene, false, 0, {
      visible: '', visualregression: '', renderer,
      ...(scene.cameraAngle ? { cameraangle: scene.cameraAngle } : {}),
      ...(temporalFrames > 0 ? { visualsequence: temporalFrames } : {}),
      ...(renderer === 'billboard' && scene.id === 'scale-100k-3d-pbf'
        ? { renderstride: 1, selftest: 1 }
        : {}),
    });
    await page.goto(base + path, { waitUntil: 'load', timeout: 30_000 });
    const canvas = page.locator('#c');
    const temporalScreenshots = [];
    const artifactSampleScreenshots = [];
    const artifactSampleFrames = new Set(Array.from(
      { length: Math.min(artifactSampleCount, temporalFrames) },
      (_, index) => Math.max(1, Math.round((index + 1) * temporalFrames / Math.min(artifactSampleCount, temporalFrames))),
    ));
    for (let frame = 1; frame <= temporalFrames; frame++) {
      await page.waitForFunction(expected => (window.__visualFrame ?? 0) >= expected, frame, { timeout: timeoutMs });
      temporalScreenshots.push(await canvas.screenshot({ animations: 'disabled' }));
      if (artifactSampleFrames.has(frame)) {
        const sample = {};
        for (const view of REALISM_ARTIFACT_SAMPLE_VIEWS) {
          await page.evaluate(async requestedView => {
            if (!window.__renderSsfrDiagnostic) throw new Error('rendu diagnostic SSFR indisponible');
            await window.__renderSsfrDiagnostic(requestedView);
          }, view);
          sample[view] = await canvas.screenshot({ animations: 'disabled' });
        }
        await page.evaluate(async () => { await window.__renderSsfrDiagnostic?.('final'); });
        artifactSampleScreenshots.push(sample);
      }
      await page.evaluate(ack => { window.__visualFrameAck = ack; }, frame);
    }
    await page.waitForFunction(() => window.__done === true, null, { timeout: timeoutMs });
    const payload = await page.evaluate(async () => {
      const simulation = window.__simRef?.();
      await simulation?.device?.queue?.onSubmittedWorkDone?.();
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
          features: [...window.__gpuAdapter.features].sort(),
        } : null,
      };
    });
    const validation = validateGpuSelftestResult(payload.result);
    const canvasState = await canvas.evaluate(element => ({
      width: element.width,
      height: element.height,
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
    }));
    await page.evaluate(() => {
      const target = document.getElementById('c');
      for (const child of document.body.children) {
        if (child !== target) child.style.visibility = 'hidden';
      }
    });
    const screenshot = await canvas.screenshot({ animations: 'disabled' });
    const diagnosticScreenshots = {};
    for (const view of diagnosticViews) {
      const rendered = await page.evaluate(async requestedView => {
        if (!window.__renderSsfrDiagnostic) throw new Error('rendu diagnostic SSFR indisponible');
        return window.__renderSsfrDiagnostic(requestedView);
      }, view);
      if (rendered.view !== view) throw new Error(`vue diagnostic inattendue: ${rendered.view}`);
      diagnosticScreenshots[view] = await canvas.screenshot({ animations: 'disabled' });
    }
    const reasons = [...validation.reasons];
    if (pageErrors.length > 0) reasons.push(`erreurs page: ${pageErrors.join(' | ')}`);
    if (consoleErrors.length > 0) reasons.push(`erreurs console: ${consoleErrors.join(' | ')}`);
    if (failedRequests.length > 0) reasons.push(`requêtes échouées: ${failedRequests.join(' | ')}`);
    if (!payload.adapter?.vendor || !payload.adapter?.architecture) reasons.push('adaptateur GPU non identifié');
    return {
      ok: reasons.length === 0,
      reasons,
      path,
      screenshot,
      screenshotSha256: sha256(screenshot),
      screenshotBytes: screenshot.length,
      temporalScreenshots,
      artifactSampleScreenshots,
      diagnosticScreenshots,
      canvas: canvasState,
      result: {
        ok: payload.result?.ok === true,
        solver: payload.result?.solver ?? null,
        rendererKind: payload.result?.rendererKind ?? null,
        particleCount: payload.result?.N ?? null,
        constraintIterations: payload.result?.constraintIterations ?? null,
        jacobiPingPong: payload.result?.jacobiPingPong ?? null,
        renderParticleLod: payload.result?.renderParticleLod ?? null,
        heightfieldResolution: payload.result?.heightfield?.final?.resolution ?? null,
        heightfieldWaveObserved: payload.result?.heightfield?.waveObserved ?? null,
        heightfieldObjectDisplacementObserved: payload.result?.heightfield?.objectDisplacementObserved ?? null,
      },
      adapter: payload.adapter,
      userAgent: payload.userAgent,
      pageErrors,
      consoleErrors,
      failedRequests,
    };
  } finally {
    await page.close();
  }
}

const compactCapture = capture => ({
  ok: capture.ok,
  reasons: capture.reasons,
  path: capture.path,
  screenshotSha256: capture.screenshotSha256,
  screenshotBytes: capture.screenshotBytes,
  canvas: capture.canvas,
  result: capture.result,
  analysis: capture.analysis,
  artifactAnalysis: capture.artifactAnalysis ?? null,
  finalArtifactAnalysis: capture.finalArtifactAnalysis ?? null,
  artifactSampleAnalysis: capture.artifactSampleAnalysis ?? null,
  temporalAnalysis: capture.temporalAnalysis ?? null,
  diagnostics: capture.diagnostics ?? null,
  pageErrors: capture.pageErrors,
  consoleErrors: capture.consoleErrors,
  failedRequests: capture.failedRequests,
});

const numericEnvelope = (values, minimumMargin = 0) => {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return null;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const margin = max === min ? 0 : Math.max(minimumMargin, (max - min) * 2);
  return { min: Math.max(0, Math.floor(min - margin)), max: Math.ceil(max + margin) };
};

const deriveRuntimeEnvelope = captures => ({
  rendererKind: [...new Set(captures.map(capture => capture.result.rendererKind).filter(Boolean))],
  particleCount: numericEnvelope(captures.map(capture => capture.result.particleCount)),
  constraintIterations: [...new Set(captures.map(capture => capture.result.constraintIterations))],
  jacobiPingPong: [...new Set(captures.map(capture => capture.result.jacobiPingPong))],
  renderLodMode: [...new Set(captures.map(capture => capture.result.renderParticleLod?.mode).filter(Boolean))],
  renderSourceCount: numericEnvelope(captures.map(capture => capture.result.renderParticleLod?.sourceCount)),
  renderedCount: numericEnvelope(captures.map(capture => capture.result.renderParticleLod?.renderedCount), 100),
  surfaceCount: numericEnvelope(captures.map(capture => capture.result.renderParticleLod?.surfaceCount), 100),
  heightfieldResolution: [...new Set(captures.map(capture => capture.result.heightfieldResolution))],
  heightfieldWaveObserved: [...new Set(captures.map(capture => capture.result.heightfieldWaveObserved))],
  heightfieldObjectDisplacementObserved: [...new Set(
    captures.map(capture => capture.result.heightfieldObjectDisplacementObserved),
  )],
});

const inEnvelope = (value, envelope) => envelope === null
  || (Number.isFinite(value) && value >= envelope.min && value <= envelope.max);
const inEnumEnvelope = (value, envelope) => !Array.isArray(envelope)
  || envelope.length === 0
  || envelope.includes(value);

const evaluateRuntimeEnvelope = (result, envelope) => ({
  rendererKind: envelope.rendererKind?.length > 0
    ? envelope.rendererKind.includes(result.rendererKind)
    : true,
  particleCount: inEnvelope(result.particleCount, envelope.particleCount),
  constraintIterations: envelope.constraintIterations.includes(result.constraintIterations),
  jacobiPingPong: envelope.jacobiPingPong.includes(result.jacobiPingPong),
  renderLodMode: envelope.renderLodMode.length === 0
    || envelope.renderLodMode.includes(result.renderParticleLod?.mode),
  renderSourceCount: inEnvelope(result.renderParticleLod?.sourceCount, envelope.renderSourceCount),
  renderedCount: inEnvelope(result.renderParticleLod?.renderedCount, envelope.renderedCount),
  surfaceCount: inEnvelope(result.renderParticleLod?.surfaceCount, envelope.surfaceCount),
  heightfieldResolution: inEnumEnvelope(result.heightfieldResolution, envelope.heightfieldResolution),
  heightfieldWaveObserved: inEnumEnvelope(result.heightfieldWaveObserved, envelope.heightfieldWaveObserved),
  heightfieldObjectDisplacementObserved: inEnumEnvelope(
    result.heightfieldObjectDisplacementObserved,
    envelope.heightfieldObjectDisplacementObserved,
  ),
});

function sameEnvironment(baseline, candidate) {
  return Boolean(
    baseline
    && candidate
    && baseline.browserMajor === candidate.browserMajor
    && baseline.adapter?.vendor === candidate.adapter?.vendor
    && baseline.adapter?.architecture === candidate.adapter?.architecture
    && baseline.viewport === candidate.viewport,
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  const scenes = resolveScenes(options.sceneIds, options.renderer, options.realismAudit, options.angles);
  const captureOptions = options.realismAudit
    ? {
      temporalFrames: options.temporalFrames,
      diagnosticViews: REALISM_DIAGNOSTIC_VIEWS,
      artifactSampleCount: 8,
    }
    : {};
  await access(options.chromiumPath, constants.X_OK);
  await mkdir(dirname(options.output), { recursive: true });
  if (options.updateBaseline) await mkdir(options.baselineDir, { recursive: true });
  else await mkdir(options.artifactsDir, { recursive: true });
  const server = options.base ? null : await startLocalServer();
  const base = options.base || server.base;
  const browser = await chromium.launch({
    executablePath: options.chromiumPath,
    headless: !options.headed,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: VIEWPORT.deviceScaleFactor });
  const decoder = await context.newPage();
  await decoder.setContent('<!doctype html><title>visual decoder</title>');
  const browserVersion = await browser.version();
  let environment = null;
  let report;
  try {
    if (options.updateBaseline) {
      const sceneResults = [];
      const manifestScenes = {};
      const stagedReferences = [];
      for (const scene of scenes) {
        const captures = [];
        const pixels = [];
        const seed = benchmarkSeed(options.seed, scene.id, 0);
        for (let runIndex = 0; runIndex < options.runs; runIndex++) {
          try {
            const capture = await captureScene(
              context, base, scene, seed, options.timeoutMs, options.renderer, captureOptions,
            );
            const decoded = await decodePng(decoder, capture.screenshot);
            capture.analysis = {
              dimensions: {
                naturalWidth: decoded.naturalWidth,
                naturalHeight: decoded.naturalHeight,
                sampledWidth: decoded.sampledWidth,
                sampledHeight: decoded.sampledHeight,
              },
              ...analyzeRgba(decoded.pixels),
            };
            if (options.realismAudit) await analyzeRealismCapture(decoder, capture);
            const realismComplete = !options.realismAudit || (
              capture.temporalAnalysis?.frameCount === options.temporalFrames
              && capture.artifactAnalysis?.waterPixels > 0
              && capture.artifactSampleAnalysis?.length === Math.min(8, options.temporalFrames)
              && Object.keys(capture.diagnostics ?? {}).length === REALISM_DIAGNOSTIC_VIEWS.length
            );
            capture.ok = capture.ok && realismComplete
              && capture.analysis.nonBlackPct > 1 && capture.analysis.lumaStddev > 0.01;
            if (!capture.ok && capture.reasons.length === 0) capture.reasons.push('capture vide ou uniforme');
            captures.push(capture);
            pixels.push(decoded.pixels);
            environment ||= {
              browser: browserVersion,
              browserMajor: browserMajor(browserVersion),
              userAgent: capture.userAgent,
              executable: options.chromiumPath,
              headed: options.headed,
              software: false,
              viewport: `${VIEWPORT.width}x${VIEWPORT.height}@${VIEWPORT.deviceScaleFactor}`,
              adapter: capture.adapter,
            };
            console.error(`${scene.id} baseline #${runIndex + 1}/${options.runs}: ${capture.ok ? 'OK' : 'ÉCHEC'}`);
          } catch (error) {
            captures.push({ ok: false, reasons: [error instanceof Error ? error.message : String(error)] });
            console.error(`${scene.id} baseline #${runIndex + 1}/${options.runs}: ÉCHEC`);
          }
        }
        if (pixels.length !== options.runs || captures.some(capture => !capture.ok)) {
          sceneResults.push({ id: scene.id, passed: false, captures: captures.map(compactCapture) });
          continue;
        }
        const medoid = chooseVisualMedoid(pixels);
        const referencePixels = pixels[medoid.index];
        const repeatability = pixels.map(candidate => compareRgba(referencePixels, candidate));
        const calibration = deriveVisualThresholds(repeatability);
        const artifactRepeatability = options.realismAudit
          ? summarizeMetricRepeatability(
            captures.map(capture => capture.artifactAnalysis),
            REALISM_ARTIFACT_KEYS,
            5,
            REALISM_ARTIFACT_FLOORS,
          )
          : null;
        const temporalRepeatability = options.realismAudit
          ? summarizeMetricRepeatability(
            captures.map(capture => capture.temporalAnalysis),
            REALISM_TEMPORAL_KEYS,
            5,
            REALISM_TEMPORAL_FLOORS,
          )
          : null;
        const realismCalibrationPassed = !options.realismAudit || [artifactRepeatability, temporalRepeatability]
          .every(summary => Object.values(summary).every(metric => metric.stable));
        const referenceFile = `${scene.id}.png`;
        stagedReferences.push({
          path: resolve(options.baselineDir, referenceFile),
          screenshot: captures[medoid.index].screenshot,
        });
        const sceneManifest = {
          id: scene.id,
          sourceSceneId: scene.sourceSceneId ?? scene.id,
          cameraAngle: scene.cameraAngle ?? null,
          label: scene.label,
          seed,
          path: captures[medoid.index].path,
          referenceFile,
          referenceSha256: captures[medoid.index].screenshotSha256,
          referenceDimensions: captures[medoid.index].analysis.dimensions,
          referenceAnalysis: captures[medoid.index].analysis,
          runtimeEnvelope: deriveRuntimeEnvelope(captures),
          medoid,
          repeatability,
          observedRepeatability: calibration.observed,
          referenceArtifactAnalysis: captures[medoid.index].artifactAnalysis ?? null,
          referenceTemporalAnalysis: captures[medoid.index].temporalAnalysis ?? null,
          artifactRepeatability,
          temporalRepeatability,
          thresholds: calibration.thresholds,
          calibrationPassed: calibration.calibrationPassed && realismCalibrationPassed,
        };
        manifestScenes[scene.id] = sceneManifest;
        sceneResults.push({
          ...sceneManifest,
          passed: calibration.calibrationPassed && realismCalibrationPassed,
          captures: captures.map(compactCapture),
        });
      }
      const canonicalEnvironment = options.headed && options.chromiumPath === '/usr/bin/chromium'
        && environment?.adapter?.vendor === 'nvidia' && environment?.adapter?.architecture === 'pascal';
      const passed = canonicalEnvironment && sceneResults.length === scenes.length
        && sceneResults.every(scene => scene.passed);
      const manifest = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        baseSeed: options.seed,
        runsPerScene: options.runs,
        sampleWidth: VISUAL_SAMPLE_WIDTH,
        environment,
        renderer: options.renderer,
        realismAudit: options.realismAudit,
        temporalFrames: options.temporalFrames,
        angles: options.angles,
        scenes: manifestScenes,
      };
      if (passed) {
        await Promise.all(stagedReferences.map(reference => writeFile(reference.path, reference.screenshot)));
        await writeFile(resolve(options.baselineDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      }
      report = {
        schemaVersion: 1,
        mode: 'baseline-calibration',
        generatedAt: new Date().toISOString(),
        baselineDir: options.baselineDir,
        environment,
        renderer: options.renderer,
        realismAudit: options.realismAudit,
        temporalFrames: options.temporalFrames,
        angles: options.angles,
        canonicalEnvironment,
        scenes: sceneResults,
        decision: {
          passed,
          reasons: [
            ...(!canonicalEnvironment ? ['baseline hors Chromium système visible / GTX 1070 Pascal'] : []),
            ...sceneResults.filter(scene => !scene.passed).map(scene => `calibration instable: ${scene.id}`),
          ],
        },
      };
    } else {
      const manifest = JSON.parse(await readFile(resolve(options.baselineDir, 'manifest.json'), 'utf8'));
      const sceneResults = [];
      for (const scene of scenes) {
        const baseline = manifest.scenes?.[scene.id];
        if (!baseline) {
          sceneResults.push({ id: scene.id, passed: false, reasons: ['baseline absente'] });
          continue;
        }
        const referenceBuffer = await readFile(resolve(options.baselineDir, baseline.referenceFile));
        const referenceHashValid = sha256(referenceBuffer) === baseline.referenceSha256;
        const reference = await decodePng(decoder, referenceBuffer);
        const runs = [];
        const seed = baseline.seed;
        for (let runIndex = 0; runIndex < options.runs; runIndex++) {
          try {
            const capture = await captureScene(
              context, base, scene, seed, options.timeoutMs, options.renderer, captureOptions,
            );
            const decoded = await decodePng(decoder, capture.screenshot);
            capture.analysis = {
              dimensions: {
                naturalWidth: decoded.naturalWidth,
                naturalHeight: decoded.naturalHeight,
                sampledWidth: decoded.sampledWidth,
                sampledHeight: decoded.sampledHeight,
              },
              ...analyzeRgba(decoded.pixels),
            };
            if (options.realismAudit) await analyzeRealismCapture(decoder, capture);
            const metrics = compareRgba(reference.pixels, decoded.pixels);
            const evaluation = evaluateVisualComparison(metrics, baseline.thresholds);
            const runtimeGates = evaluateRuntimeEnvelope(capture.result, baseline.runtimeEnvelope);
            const artifact = resolve(options.artifactsDir, `${scene.id}-run${runIndex + 1}.png`);
            await writeFile(artifact, capture.screenshot);
            const realismComplete = !options.realismAudit || (
              capture.temporalAnalysis?.frameCount === options.temporalFrames
              && capture.artifactAnalysis?.waterPixels > 0
              && capture.artifactSampleAnalysis?.length === Math.min(8, options.temporalFrames)
              && Object.keys(capture.diagnostics ?? {}).length === REALISM_DIAGNOSTIC_VIEWS.length
            );
            capture.ok = capture.ok && realismComplete && referenceHashValid && evaluation.passed
              && Object.values(runtimeGates).every(Boolean)
              && capture.analysis.nonBlackPct > 1 && capture.analysis.lumaStddev > 0.01;
            runs.push({
              ...compactCapture(capture),
              artifact,
              comparison: metrics,
              gates: evaluation.gates,
              runtimeGates,
              passed: capture.ok,
            });
            environment ||= {
              browser: browserVersion,
              browserMajor: browserMajor(browserVersion),
              userAgent: capture.userAgent,
              executable: options.chromiumPath,
              headed: options.headed,
              software: false,
              viewport: `${VIEWPORT.width}x${VIEWPORT.height}@${VIEWPORT.deviceScaleFactor}`,
              adapter: capture.adapter,
            };
            console.error(`${scene.id} vérification #${runIndex + 1}/${options.runs}: ${capture.ok ? 'OK' : 'ÉCHEC'}`);
          } catch (error) {
            runs.push({ passed: false, reasons: [error instanceof Error ? error.message : String(error)] });
            console.error(`${scene.id} vérification #${runIndex + 1}/${options.runs}: ÉCHEC`);
          }
        }
        sceneResults.push({
          id: scene.id,
          label: scene.label,
          referenceFile: baseline.referenceFile,
          referenceSha256: baseline.referenceSha256,
          referenceHashValid,
          thresholds: baseline.thresholds,
          runs,
          passed: referenceHashValid && runs.length === options.runs && runs.every(run => run.passed),
        });
      }
      const environmentCompatible = sameEnvironment(manifest.environment, environment);
      const canonicalEnvironment = options.headed && options.chromiumPath === '/usr/bin/chromium'
        && environment?.adapter?.vendor === 'nvidia' && environment?.adapter?.architecture === 'pascal';
      const passed = environmentCompatible && canonicalEnvironment
        && sceneResults.length === scenes.length && sceneResults.every(scene => scene.passed);
      report = {
        schemaVersion: 1,
        mode: 'visual-regression',
        generatedAt: new Date().toISOString(),
        baselineDir: options.baselineDir,
        artifactsDir: options.artifactsDir,
        runsPerScene: options.runs,
        environment,
        renderer: options.renderer,
        realismAudit: options.realismAudit,
        temporalFrames: options.temporalFrames,
        angles: options.angles,
        baselineEnvironment: manifest.environment,
        environmentCompatible,
        canonicalEnvironment,
        scenes: sceneResults,
        decision: {
          passed,
          reasons: [
            ...(!environmentCompatible ? ['environnement différent de la baseline'] : []),
            ...(!canonicalEnvironment ? ['campagne hors Chromium système visible / GTX 1070 Pascal'] : []),
            ...sceneResults.filter(scene => !scene.passed).map(scene => `régression: ${scene.id}`),
          ],
        },
      };
    }
  } finally {
    await decoder.close();
    await context.close();
    await browser.close();
    server?.close();
  }
  await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ output: options.output, mode: report.mode, decision: report.decision }, null, 2));
  if (!report.decision.passed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
