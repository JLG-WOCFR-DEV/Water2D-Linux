#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { analyzeWaterFrame, analyzeWaterlineMask, waterRuntimeFailures } from './waterRealismAuditCore.mjs';
import { buildPlaneContactOracle, comparePlaneContactOracle, planeContactOverlaySvg } from './waterContactOracle.mjs';

import { loadContactOracleAsset } from './contactOracleAssets.mjs';
import { buildScreenContactOracle, compareScreenContactOracle } from './screenContactOracle.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const VIEWPORT = Object.freeze({ width: 1280, height: 720, deviceScaleFactor: 1 });
const DEFAULT_RENDERERS = Object.freeze(['ssfr', 'heightfield']);
const SUPPORTED_RENDERERS = Object.freeze([...DEFAULT_RENDERERS, 'hybrid']);
const DEFAULT_ANGLES = Object.freeze(['close', 'far', 'outside', 'underwater']);
const SUPPORTED_ANGLES = Object.freeze([...DEFAULT_ANGLES, 'medium', 'grazing']);

function usage() {
  return `Usage: npm run bench:water-realism -- [options]

Options:
  --base URL        Réutiliser un serveur Vite (sinon le script en lance un)
  --preview         Servir le build dist figé (lancer npm run build avant)
  --output-dir DIR  Dossier des PNG et du report.json
  --renderer KIND   ssfr, heightfield ou hybrid (répétable)
  --angle NAME      close, medium, grazing, far, outside ou underwater (répétable)
  --objects SET     none, duck, ball ou both (bodyContact : un seul flotteur)
  --object-speed N  Vitesse X initiale injectée pour auditer sillage/TAA
  --ssfr-view NAME  Vue à capturer (bodyContact commun aux deux moteurs)
  --waterline-matrix  Gate canard/balle × close/far/outside × repos/30 frames mobiles
  --motion-frames N Frames de mouvement après injection de vitesse (défaut: 1)
  --companion-views Capturer aussi final/profondeur sur le même état physique
  --sequence-frames N Vérifier chaque frame du contact (1–300, défaut: 1)
  --profile         Mesurer les passes GPU pendant le self-test
  --plane-contact-oracle Ajouter un contrôle plan/mesh indépendant (heightfield seul)
  --screen-contact-oracle Contrôle profondeur d'eau / mesh visible (SSFR/hybride)
  --chromium PATH   Chromium système (défaut: /usr/bin/chromium)
  --headed          Fenêtre réelle, mode canonique (défaut)
  --headless        Diagnostic non canonique
  --timeout MS      Timeout par vue (défaut: 120000)
  --help            Afficher cette aide`;
}

function parseArgs(argv) {
  const date = new Date().toISOString().slice(0, 10);
  const options = {
    base: null,
    preview: false,
    outputDir: resolve(ROOT, `benchmarks/water-realism-audit-${date}`),
    renderers: [],
    angles: [],
    objects: 'none',
    objectSpeed: 0,
    ssfrView: 'final',
    waterlineMatrix: false,
    motionFrames: 1,
    companionViews: false,
    sequenceFrames: 1,
    profile: false,
    planeContactOracle: false,
    screenContactOracle: false,
    chromiumPath: process.env.CHROMIUM_BIN || '/usr/bin/chromium',
    headed: true,
    timeoutMs: 120_000,
    help: false,
  };
  const value = (flag, index) => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`valeur manquante pour ${flag}`);
    return next;
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--base') options.base = value(arg, index++).replace(/\/$/, '');
    else if (arg === '--preview') options.preview = true;
    else if (arg === '--output-dir') options.outputDir = resolve(value(arg, index++));
    else if (arg === '--renderer') options.renderers.push(value(arg, index++).toLowerCase());
    else if (arg === '--angle') options.angles.push(value(arg, index++).toLowerCase());
    else if (arg === '--objects') options.objects = value(arg, index++).toLowerCase();
    else if (arg === '--object-speed') options.objectSpeed = Number(value(arg, index++));
    else if (arg === '--ssfr-view') options.ssfrView = value(arg, index++);
    else if (arg === '--waterline-matrix') options.waterlineMatrix = true;
    else if (arg === '--motion-frames') options.motionFrames = Number(value(arg, index++));
    else if (arg === '--companion-views') options.companionViews = true;
    else if (arg === '--sequence-frames') options.sequenceFrames = Number(value(arg, index++));
    else if (arg === '--profile') options.profile = true;
    else if (arg === '--plane-contact-oracle') options.planeContactOracle = true;
    else if (arg === '--screen-contact-oracle') options.screenContactOracle = true;
    else if (arg === '--chromium') options.chromiumPath = resolve(value(arg, index++));
    else if (arg === '--timeout') options.timeoutMs = Number(value(arg, index++));
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--headless') options.headed = false;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`option inconnue: ${arg}`);
  }
  options.renderers = [...new Set(options.renderers.length > 0 ? options.renderers : options.planeContactOracle ? ['heightfield'] : DEFAULT_RENDERERS)];
  options.angles = [...new Set(options.angles.length > 0 ? options.angles
    : options.waterlineMatrix ? ['close', 'far', 'outside'] : DEFAULT_ANGLES)];
  if (options.waterlineMatrix) {
    options.ssfrView = 'bodyContact';
    options.objects = 'duck';
    options.motionFrames = 30;
  }
  if (options.planeContactOracle && (options.renderers.some(r => r !== 'heightfield')
      || options.ssfrView !== 'bodyContact' || !['duck', 'ball'].includes(options.objects)
      || options.angles.includes('underwater'))) {
    throw new Error('--plane-contact-oracle nécessite heightfield, bodyContact, un flotteur et des angles émergés explicites');
  }
  if (options.renderers.some(renderer => !SUPPORTED_RENDERERS.includes(renderer))) {
    throw new Error('--renderer doit valoir ssfr, heightfield ou hybrid');
  }
  if (options.screenContactOracle && (options.planeContactOracle || options.renderers.includes('heightfield')
      || options.ssfrView !== 'bodyContact' || !['duck', 'ball'].includes(options.objects)
      || options.angles.includes('underwater'))) {
    throw new Error('--screen-contact-oracle nécessite SSFR/hybride, bodyContact et un flotteur émergé');
  }
  if (options.angles.some(angle => !SUPPORTED_ANGLES.includes(angle))) {
    throw new Error('--angle doit valoir close, medium, grazing, far, outside ou underwater');
  }
  if (!['none', 'duck', 'ball', 'both'].includes(options.objects)) {
    throw new Error('--objects doit valoir none, duck, ball ou both');
  }
  if (!Number.isFinite(options.objectSpeed) || Math.abs(options.objectSpeed) > 300) {
    throw new Error('--object-speed doit être un nombre compris entre -300 et 300');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(options.ssfrView)) {
    throw new Error('--ssfr-view contient un nom invalide');
  }
  if (options.ssfrView === 'bodyContact' && options.objects === 'none') {
    throw new Error('--ssfr-view bodyContact nécessite --objects duck ou ball');
  }
  if (options.ssfrView === 'bodyContact' && options.objects === 'both') {
    throw new Error('--ssfr-view bodyContact mesure un flotteur à la fois : utiliser --objects duck puis --objects ball');
  }
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 10_000 || options.timeoutMs > 600_000) {
    throw new Error('--timeout doit être compris entre 10000 et 600000 ms');
  }
  if (!Number.isSafeInteger(options.motionFrames) || options.motionFrames < 1 || options.motionFrames > 3600) {
    throw new Error('--motion-frames doit être compris entre 1 et 3600');
  }
  if (!Number.isSafeInteger(options.sequenceFrames) || options.sequenceFrames < 1 || options.sequenceFrames > 300) {
    throw new Error('--sequence-frames doit être compris entre 1 et 300');
  }
  if (options.sequenceFrames > 1 && options.ssfrView !== 'bodyContact') {
    throw new Error('--sequence-frames nécessite --ssfr-view bodyContact ou --waterline-matrix');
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

async function startLocalServer(preview) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npm, ['run', preview ? 'preview' : 'dev', '--', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(base, child);
  return { base, close: () => child.kill('SIGTERM') };
}

async function decodePng(page, buffer, targetWidth = 320) {
  const source = `data:image/png;base64,${buffer.toString('base64')}`;
  const decoded = await page.evaluate(async ({ imageSource, requestedWidth }) => {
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
      width,
      height,
      rgbaBase64: btoa(binary),
    };
  }, { imageSource: source, requestedWidth: targetWidth });
  return { ...decoded, pixels: Buffer.from(decoded.rgbaBase64, 'base64') };
}

async function captureView(
  context, decoder, base, outputDir, renderer, cameraAngle, objects, objectSpeed, ssfrView, timeoutMs, motionFrames, companionViews, sequenceFrames, profile, planeContactOracle, screenContactOracle,
) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.addInitScript(() => {
    let state = 0x20260904;
    Math.random = () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 0x1_0000_0000;
    };
  });
  const url = new URL(base);
  url.searchParams.set('mode', '3d');
  url.searchParams.set('preset', 'med');
  url.searchParams.set('pcount', '6000');
  url.searchParams.set('renderer', renderer);
  url.searchParams.set('cameraangle', cameraAngle);
  url.searchParams.set('visible', '');
  url.searchParams.set('selftest', '120');
  url.searchParams.set('warmup', '60');
  if (profile) url.searchParams.set('prof', '');
  if (renderer === 'heightfield') url.searchParams.set('heightfieldimpact', '');
  if (ssfrView !== 'final') url.searchParams.set('ssfrview', ssfrView);
  if (objects === 'duck' || objects === 'both') url.searchParams.set('duck', '');
  if (objects === 'ball' || objects === 'both') url.searchParams.set('ball', '');
  try {
    await page.goto(url.href, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForFunction(() => window.__done === true, null, { timeout: timeoutMs });
    if (objectSpeed !== 0 && objects !== 'none') {
      await page.evaluate(async ({ speed, frames, timeout }) => {
        const simulation = window.__simRef?.();
        const body = simulation?.bodies?.[0];
        if (!simulation || !body) throw new Error('aucun flotteur disponible pour --object-speed');
        body.vx = speed;
        body.vz = 0;
        simulation._bodyDirty = true;
        simulation._writeBodies();
        // Le renderer lit le tampon packé bOut, pas directement bState. Un pas
        // produit crée en plus le déplacement précédent/courant requis pour
        // auditer le rejet TAA autour du corps.
        let timer;
        try {
          window.__waterAuditDynamics = await Promise.race([
            window.__advanceWaterAudit(frames),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout audit mouvement')), timeout); }),
          ]);
        } finally { clearTimeout(timer); }
        await simulation.device?.queue?.onSubmittedWorkDone?.();
        const readback = simulation.device.createBuffer({
          size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = simulation.device.createCommandEncoder();
        encoder.copyBufferToBuffer(simulation.bOutBuf, 0, readback, 0, 64);
        simulation.device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ, 0, 64);
        window.__waterAuditBodyPack = Array.from(new Float32Array(readback.getMappedRange(0, 64).slice(0)));
        readback.unmap();
        readback.destroy();
        const view = new URL(location.href).searchParams.get('ssfrview') || 'final';
        await window.__renderSsfrDiagnostic?.(view);
        await simulation.device?.queue?.onSubmittedWorkDone?.();
      }, { speed: objectSpeed, frames: motionFrames, timeout: timeoutMs });
    }
    const payload = await page.evaluate(async () => {
      const simulation = window.__simRef?.();
      await simulation?.device?.queue?.onSubmittedWorkDone?.();
      const info = window.__gpuAdapter?.info;
      return {
        debug: document.getElementById('debug')?.textContent || '',
        result: window.__result ?? null,
        health: window.__gpuHealth?.() ?? null,
        loadedAssets: performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name).pathname).filter(path => path.endsWith('.js')).sort(),
        injectedBodyPack: window.__waterAuditBodyPack ?? null,
        dynamics: window.__waterAuditDynamics ?? null,
        adapter: info ? {
          vendor: info.vendor || '', architecture: info.architecture || '',
          device: info.device || '', description: info.description || '',
        } : null,
      };
    });
    const canvas = page.locator('#c');
    const canvasState = await canvas.evaluate(element => ({
      width: element.width, height: element.height,
      clientWidth: element.clientWidth, clientHeight: element.clientHeight,
    }));
    await page.evaluate(() => {
      const target = document.getElementById('c');
      for (const child of document.body.children) if (child !== target) child.style.visibility = 'hidden';
    });
    const screenshot = await canvas.screenshot({ animations: 'disabled' });
    const speedSuffix = objectSpeed === 0 ? '' : `-speed${objectSpeed}`;
    const viewSuffix = ssfrView !== 'final' ? `-${ssfrView}` : '';
    const file = `${renderer}-${cameraAngle}${objects === 'none' ? '' : `-${objects}`}${speedSuffix}${viewSuffix}.png`;
    await writeFile(resolve(outputDir, file), screenshot);
    const decoded = await decodePng(decoder, screenshot);
    const metrics = analyzeWaterFrame(decoded.pixels, decoded.width, decoded.height, cameraAngle);
    if (ssfrView === 'bodyContact') {
      // Le gate travaille à la résolution native : réduire le masque pourrait
      // combler un trou d'un pixel ou effacer une ligne étroite.
      const mask = await decodePng(decoder, screenshot, decoded.naturalWidth);
      metrics.waterline = {
        ...analyzeWaterlineMask(mask.pixels, mask.width, mask.height),
        sampled: { width: mask.width, height: mask.height },
      };
    }
    const reasons = waterRuntimeFailures(payload.result, payload.health);
    if (pageErrors.length > 0) reasons.push(`erreurs page: ${pageErrors.join(' | ')}`);
    if (consoleErrors.length > 0) reasons.push(`erreurs console: ${consoleErrors.join(' | ')}`);
    if (payload.injectedBodyPack?.some(value => !Number.isFinite(value))) {
      reasons.push('état du flotteur non fini après mouvement');
    }
    if (ssfrView === 'final' && metrics.overall.nearBlackRatio > 0.98) reasons.push('capture quasi noire');
    if (!screenContactOracle && metrics.waterline && !metrics.waterline.passed) {
      reasons.push(`ligne d’eau discontinue ou absente : couverture ${(metrics.waterline.projectedContourCoverage * 100).toFixed(2)} %, composante principale ${(metrics.waterline.largestComponentRatio * 100).toFixed(2)} % (minimum 95 % chacune)`);
    }
    const companions = [];
    const planeOracle = [];
    const screenOracle = [];
    const captureScreenOracle = async (frame, pixels) => {
      if (!screenContactOracle) return;
      const input = await page.evaluate(async () => window.__readWaterContactProbe(true));
      const reference = await buildScreenContactOracle(input);
      const compared = compareScreenContactOracle(reference, pixels, canvasState.width, canvasState.height);
      const name = file.replace(/\.png$/, `-screen-frame${String(frame).padStart(3, '0')}.json`);
      await writeFile(resolve(outputDir, name), JSON.stringify({ input, compared }) + '\n');
      const { samples, ...summary } = compared;
      screenOracle.push({ frame, file: name, ...summary });
      if (!compared.passed) reasons.push(`oracle écran frame ${frame} : rappel ${(compared.visibleCoverage * 100).toFixed(2)} %, précision ${(compared.precision * 100).toFixed(2)} %, indéterminé ${compared.unresolvedLength.toFixed(2)} px`);
    };
    if (screenContactOracle) {
      const native = await decodePng(decoder, screenshot, decoded.naturalWidth);
      await captureScreenOracle(0, native.pixels);
    }
    const capturePlaneOracle = async (frame = 0) => {
      if (!planeContactOracle) return;
      const before = await page.evaluate(() => window.__gpuHealth());
      try {
        const scene = await page.evaluate(async () => {
          if (!window.__renderPlaneContactAudit) throw new Error('hook oracle absent');
          return window.__renderPlaneContactAudit();
        });
        const after = await page.evaluate(() => window.__gpuHealth());
        if (after.simulationElapsedTime !== before.simulationElapsedTime || after.particleCount !== before.particleCount) {
          throw new Error('oracle plan : le diagnostic a fait avancer ou altéré la simulation');
        }
        const bytes = await canvas.screenshot({ animations: 'disabled' });
        const sample = await decodePng(decoder, bytes, decoded.naturalWidth);
        const mesh = scene.body.type === 'duck' ? (await loadContactOracleAsset()).mesh : undefined;
        if (mesh) {
          const served = await page.request.get(new URL(mesh.id, base).href);
          if (!served.ok() || createHash('sha256').update(await served.body()).digest('hex') !== mesh.sha256) {
            throw new Error('oracle plan : GLB servi différent de la référence CPU');
          }
        }
        const reference = buildPlaneContactOracle({ ...scene, mesh });
        const compared = comparePlaneContactOracle(reference, sample.pixels, sample.width, sample.height);
        const baseName = file.replace(/\.png$/, `-plane-frame${String(frame).padStart(3, '0')}`);
        await writeFile(resolve(outputDir, `${baseName}.png`), bytes);
        await writeFile(resolve(outputDir, `${baseName}.svg`), planeContactOverlaySvg(compared, sample.width, sample.height, bytes.toString('base64')));
        const { samples, ...summary } = compared;
        const report = { frame, scene, diagnosticState: { before, after }, qualification: 'diagnostic-only: external basin occluders not supplied', ...summary, samples,
          originalGateOnFlat: analyzeWaterlineMask(sample.pixels, sample.width, sample.height) };
        await writeFile(resolve(outputDir, `${baseName}.json`), JSON.stringify(report, null, 2) + '\n');
        planeOracle.push({ frame, qualification: report.qualification, diagnosticState: report.diagnosticState, file: `${baseName}.json`, overlay: `${baseName}.svg`, ...summary,
          originalGateOnFlat: report.originalGateOnFlat });
        if (!compared.passed) reasons.push(`oracle plan frame ${frame} : couverture visible ${(compared.visibleCoverage * 100).toFixed(2)} %, précision ${(compared.precision * 100).toFixed(2)} %, indéterminé ${compared.unresolvedLength.toFixed(2)} px`);
      } finally {
        // Le hook a déjà restauré les ondes ; restaurer aussi l'image d'origine.
        await page.evaluate(async name => { await window.__renderSsfrDiagnostic(name); }, ssfrView);
      }
    };
    await capturePlaneOracle();
    const contactProbe = companionViews ? await page.evaluate(async () => window.__readWaterContactProbe?.()) : null;
    const captureCompanions = async (frame = 0) => {
      for (const view of renderer !== 'heightfield' ? ['final', 'rawDepth', 'filteredDepth', 'bodyContactSources'] : ['final']) {
        if (view === ssfrView) continue;
        await page.evaluate(async name => { await window.__renderSsfrDiagnostic(name); }, view);
        const frameSuffix = frame > 0 ? `-frame${String(frame).padStart(3, '0')}` : '';
        const companion = `${renderer}-${cameraAngle}-${objects}${speedSuffix}${frameSuffix}-companion-${view}.png`;
        const bytes = await canvas.screenshot({ animations: 'disabled' });
        await writeFile(resolve(outputDir, companion), bytes);
        companions.push({ frame, view, file: companion, sha256: createHash('sha256').update(bytes).digest('hex') });
      }
      await page.evaluate(async name => { await window.__renderSsfrDiagnostic(name); }, ssfrView);
      if (pageErrors.length || consoleErrors.length) reasons.push('erreur pendant les vues complémentaires');
    };
    if (companionViews) await captureCompanions();
    const sequence = [];
    let capturedFailure = metrics.waterline?.passed === false;
    if (sequenceFrames > 1) {
      sequence.push({ frame: 0, file, metrics: metrics.waterline });
      for (let frame = 1; frame < sequenceFrames; frame++) {
        await page.evaluate(async () => { await window.__advanceWaterAudit(1); });
        const bytes = await canvas.screenshot({ animations: 'disabled' });
        const sample = await decodePng(decoder, bytes, decoded.naturalWidth);
        const frameFile = file.replace(/\.png$/, `-frame${String(frame).padStart(3, '0')}.png`);
        await writeFile(resolve(outputDir, frameFile), bytes);
        const frameMetrics = analyzeWaterlineMask(sample.pixels, sample.width, sample.height);
        sequence.push({ frame, file: frameFile, metrics: frameMetrics });
        await captureScreenOracle(frame, sample.pixels);
        await capturePlaneOracle(frame);
        if (companionViews && !frameMetrics.passed && !capturedFailure) {
          await captureCompanions(frame);
          capturedFailure = true;
        }
      }
      const failedFrames = sequence.filter(sample => !sample.metrics.passed).map(sample => sample.frame);
      if (!screenContactOracle && failedFrames.length) reasons.push(`contact temporel : ${failedFrames.length}/${sequence.length} frames hors seuil (${failedFrames.join(', ')})`);
      if (pageErrors.length || consoleErrors.length) reasons.push('erreur pendant la séquence de contact');
    }
    return {
      renderer,
      cameraAngle,
      objects,
      objectSpeed,
      motionFrames: objectSpeed === 0 ? 0 : motionFrames,
      ok: reasons.length === 0,
      reasons,
      path: url.pathname + url.search,
      file,
      sha256: createHash('sha256').update(screenshot).digest('hex'),
      bytes: screenshot.length,
      canvas: canvasState,
      sampled: { width: decoded.width, height: decoded.height },
      metrics,
      companions,
      contactProbe,
      planeOracle,
      screenOracle,
      sequence,
      result: {
        ok: payload.result?.ok === true,
        particleCount: payload.result?.N ?? null,
        rendererKind: payload.result?.rendererKind ?? null,
        frameTiming: payload.result?.frameTiming ?? null,
        gpuPassTiming: payload.result?.gpuPassTiming ?? null,
        bodyStates: payload.result?.bodyStates ?? null,
        surfaceLevel: payload.result?.surfaceLevel ?? null,
        heightfield: payload.result?.heightfield ?? null,
        injectedBodyPack: payload.injectedBodyPack,
        dynamics: payload.dynamics,
      },
      adapter: payload.adapter,
      health: payload.health,
      loadedAssets: payload.loadedAssets,
    };
  } finally {
    await page.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  await access(options.chromiumPath, constants.X_OK);
  await mkdir(options.outputDir, { recursive: true });
  const server = options.base ? null : await startLocalServer(options.preview);
  const base = options.base || server.base;
  const browser = await chromium.launch({
    executablePath: options.chromiumPath,
    headless: !options.headed,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const decoder = await context.newPage();
  await decoder.setContent('<!doctype html><title>water audit decoder</title>');
  const browserVersion = await browser.version();
  const captures = [];
  try {
    for (const renderer of options.renderers) {
      for (const cameraAngle of options.angles) {
        for (const objects of options.waterlineMatrix ? ['duck', 'ball'] : [options.objects]) {
          for (const objectSpeed of options.waterlineMatrix ? [0, 80] : [options.objectSpeed]) {
            let capture;
            try {
              capture = await captureView(
                context, decoder, base, options.outputDir, renderer, cameraAngle,
                objects, objectSpeed, options.ssfrView, options.timeoutMs, options.motionFrames, options.companionViews, options.sequenceFrames, options.profile, options.planeContactOracle, options.screenContactOracle,
              );
            } catch (error) {
              capture = {
                renderer, cameraAngle, objects, objectSpeed, ok: false,
                reasons: [error instanceof Error ? error.message : String(error)],
                metrics: null,
              };
            }
            captures.push(capture);
            const status = capture.ok ? 'OK' : 'ECHEC';
            const warning = options.ssfrView === 'final' && capture.metrics?.centerUniformityRisk
              ? ' | centre uniforme' : '';
            console.error(`${renderer}/${cameraAngle}/${objects}/speed${objectSpeed}: ${status}${warning}`);
            if (!capture.ok) console.error(capture.reasons.join('\n'));
            // Conserver les résultats déjà terminés si un long audit est
            // interrompu ; ce fichier n'est pas un rapport de qualification.
            await writeFile(resolve(options.outputDir, 'progress.json'), JSON.stringify({
              complete: false, updatedAt: new Date().toISOString(), captures,
            }, null, 2) + '\n', 'utf8');
          }
        }
      }
    }
  } finally {
    await decoder.close();
    await browser.close();
    server?.close();
  }
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    viewport: VIEWPORT,
    preset: 'med',
    particleCount: 6000,
    objects: options.waterlineMatrix ? null : options.objects,
    objectSpeed: options.waterlineMatrix ? null : options.objectSpeed,
    objectSets: options.waterlineMatrix ? ['duck', 'ball'] : [options.objects],
    objectSpeeds: options.waterlineMatrix ? [0, 80] : [options.objectSpeed],
    waterlineMatrix: options.waterlineMatrix,
    motionFrames: options.motionFrames,
    sequenceFrames: options.sequenceFrames,
    profile: options.profile,
    planeContactOracle: options.planeContactOracle,
    screenContactOracle: options.screenContactOracle,
    contactGate: options.screenContactOracle ? 'projected-depth-visible-mesh-v1.1; connectivity diagnostic only' : options.planeContactOracle ? 'plane-visible-mesh-v1 + legacy connectivity' : 'legacy connectivity only',
    ssfrView: options.ssfrView,
    canonical: options.headed,
    sourceMode: options.base ? 'external' : options.preview ? 'preview' : 'dev',
    browser: browserVersion,
    captures,
    totals: {
      passed: captures.filter(capture => capture.ok).length,
      failed: captures.filter(capture => !capture.ok).length,
      sequenceSamples: captures.reduce((sum, capture) => sum + (capture.sequence?.length ?? 0), 0),
      failedSequenceSamples: captures.reduce((sum, capture) => sum + (options.screenContactOracle
        ? capture.screenOracle?.filter(sample => !sample.passed).length ?? 0
        : capture.sequence?.filter(sample => !sample.metrics.passed).length ?? 0), 0),
      failedConnectivitySamples: captures.reduce((sum, capture) => sum + (capture.sequence?.filter(sample => !sample.metrics.passed).length ?? 0), 0),
      screenOracleSamples: captures.reduce((sum, capture) => sum + (capture.screenOracle?.length ?? 0), 0),
      failedScreenOracleSamples: captures.reduce((sum, capture) => sum + (capture.screenOracle?.filter(sample => !sample.passed).length ?? 0), 0),
      planeOracleSamples: captures.reduce((sum, capture) => sum + (capture.planeOracle?.length ?? 0), 0),
      failedPlaneOracleSamples: captures.reduce((sum, capture) => sum + (capture.planeOracle?.filter(sample => !sample.passed).length ?? 0), 0),
      centerUniformityWarnings: options.ssfrView === 'final'
        ? captures.filter(capture => capture.metrics?.centerUniformityRisk).length : 0,
    },
  };
  await writeFile(resolve(options.outputDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  await writeFile(resolve(options.outputDir, 'progress.json'), JSON.stringify({
    complete: true, report: 'report.json', totals: report.totals,
  }, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(report.totals));
  if (report.totals.failed > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
