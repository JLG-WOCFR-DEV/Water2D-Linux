#!/usr/bin/env node
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { assertProductionResources } from './navigationSmokeCore.mjs';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const base = (args[0] || 'http://127.0.0.1:4200').replace(/\/$/, '');
const output = args[1] || '/tmp/water-production-lifecycle';
const executablePath = args[2] || chromium.executablePath();
const onlyCase = process.argv.find(arg => arg.startsWith('--case='))?.slice('--case='.length);
mkdirSync(output, { recursive: true });
const report = { ok: false, base, executablePath, onlyCase: onlyCase ?? null, startedAt: new Date().toISOString(), cases: [], errors: [] };
let currentPage;
const browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
report.browser = browser.version();
const sceneUrl = (mode, renderer = 'ssfr') => `${base}/?mode=${mode}&renderer=${renderer}&pcount=4000&preset=med&cameraangle=outside`;
const modeValue = mode => mode === '2d' ? '2d' : mode === 'flex' ? '3d-flex' : '3d-pbf';
async function health(page, mode, minFrames = 3) {
  await page.waitForFunction(({ mode, minFrames }) => {
    const h = window.__gpuHealth?.();
    return window.__bootState?.phase === 'error' || h?.fatalGpuError || h?.rendererError || h?.simulationError
      || (h?.mode === mode && h.ready && h.completedFrameCount >= minFrames);
  }, { mode: modeValue(mode), minFrames }, { timeout: 60_000 });
  const state = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.(), devices: window.__deviceAudit }));
  const h = state.gpu;
  if (state.boot?.phase !== 'running' || h?.mode !== modeValue(mode) || !h.ready || h.completedFrameCount < minFrames
    || h.fatalGpuError || h.rendererError || h.simulationError || !Number.isFinite(h.firstFrameMs) || !(h.particleCount > 0)) {
    throw new Error(`état GPU invalide : ${JSON.stringify(state)}`);
  }
  return state;
}
async function newCase(id, run) {
  if (onlyCase && onlyCase !== id) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    window.__deviceAudit = [];
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args);
      const record = { id: window.__deviceAudit.length, createdAt: performance.now(), destroyed: false };
      window.__deviceAudit.push(record);
      const destroy = device.destroy.bind(device);
      device.destroy = () => { record.destroyed = true; destroy(); };
      return device;
    };
  });
  const page = currentPage = await context.newPage();
  const entry = { id, resources: [], browserErrors: [], expectedHttpPaths: [], allowAssetAbort: false };
  const pending = [];
  page.on('pageerror', error => entry.browserErrors.push({ type: 'pageerror', message: error.message }));
  page.on('console', message => { if (message.type() === 'error') entry.browserErrors.push({ type: 'console', message: message.text() }); });
  page.on('requestfailed', request => entry.browserErrors.push({ type: 'requestfailed', url: request.url(), message: request.failure()?.errorText }));
  page.on('response', response => {
    if (!response.url().startsWith(base)) return;
    pending.push((async () => {
      const bytes = await response.body();
      entry.resources.push({ url: response.url(), status: response.status(), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    })().catch(error => entry.browserErrors.push({ type: 'body', url: response.url(), message: error.message })));
  });
  try {
    await run(page, entry);
    await page.waitForLoadState('networkidle');
    await Promise.all(pending);
    const unexpected = entry.browserErrors.filter(error => {
      if (error.type === 'pageerror') return true;
      if (error.type === 'console') return !(entry.expectedHttpPaths.length && /Failed to load resource.*404/.test(error.message));
      return !(entry.allowAssetAbort && error.url?.includes('/assets/') && /ABORTED|No resource|No data|cancel|Failed to fetch/i.test(error.message));
    });
    if (unexpected.length) throw new Error(`erreurs navigateur : ${JSON.stringify(unexpected)}`);
    for (const resource of entry.resources) {
      const path = new URL(resource.url).pathname;
      if (resource.status >= 400 && !entry.expectedHttpPaths.includes(path)) throw new Error(`HTTP inattendu : ${resource.url}`);
      if (/\/(src|@vite|@id)\//.test(path)) throw new Error(`dépendance dev : ${path}`);
    }
    entry.screenshot = `${id}.png`;
    await page.screenshot({ path: `${output}/${entry.screenshot}` });
    entry.ok = true;
    report.cases.push(entry);
    console.error(`${id}: OK`);
  } catch (error) {
    report.cases.push(entry);
    throw error;
  } finally {
    if (entry.ok) { await context.close(); currentPage = null; }
  }
}
async function switchMode(page, mode) {
  await page.locator(mode === '2d' ? '#mode2d' : mode === 'flex' ? '#modeflex' : '#mode3d').click();
  return health(page, mode);
}
async function switchRenderer(page, renderer, mode = '3d') {
  await page.locator('#uiExpert').click();
  await page.locator('#sec_ssfr').evaluate(el => { el.open = true; });
  const start = performance.now();
  const before = (await health(page, mode)).gpu;
  await page.locator('#o_renderer3d').selectOption(renderer);
  await page.waitForFunction(renderer => {
    const h = window.__gpuHealth?.();
    return h?.rendererSwitchError || (h?.rendererKind === renderer && h.ready);
  }, renderer, { timeout: 60_000 });
  const after = await health(page, mode, before.completedFrameCount + 1);
  if (after.gpu.rendererKind !== renderer || after.gpu.rendererSwitchError) throw new Error(`transition échouée : ${JSON.stringify(after)}`);
  const t = after.gpu.rendererTransition;
  if (!t?.sameSimulation || !t.sameParticleBuffer || !t.countConserved) throw new Error(`transition destructive : ${JSON.stringify(t)}`);
  return { requested: renderer, elapsedMs: performance.now() - start, ...after };
}
try {
  await newCase('cold-2d', async (page, entry) => {
    await page.goto(sceneUrl('2d'));
    entry.state = await health(page, '2d');
    await page.evaluate(() => window.__benchmark2D.setPaused(true));
    await page.waitForFunction(() => !window.__gpuHealth().queuePending);
    entry.diagnostics = await page.evaluate(async () => {
      const before = window.__gpuHealth().completedFrameCount;
      await window.__benchmark2D.solveExact(1/60, 1);
      const solved = window.__gpuHealth().completedFrameCount;
      await window.__benchmark2D.renderCurrent();
      return { before, solved, rendered: window.__gpuHealth().completedFrameCount };
    });
    if (entry.diagnostics.solved !== entry.diagnostics.before || entry.diagnostics.rendered !== entry.diagnostics.before + 1) {
      throw new Error('télémétrie 2D confond solveur et image');
    }
    await page.waitForLoadState('networkidle');
    // Response body collection is completed by newCase before final validation.
  });
  await newCase('modes-and-renderers', async (page, entry) => {
    await page.goto(sceneUrl('3d'));
    entry.cold = await health(page, '3d');
    entry.adapter = await page.evaluate(() => ({ vendor: window.__gpuAdapter.info.vendor, architecture: window.__gpuAdapter.info.architecture }));
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth().paused && !window.__gpuHealth().queuePending);
    const time = (await health(page, '3d')).gpu.simulationElapsedTime;
    entry.diagnostic = await page.evaluate(async () => {
      const before = window.__gpuHealth().completedFrameCount;
      await window.__renderSsfrDiagnostic('final');
      return { before, after: window.__gpuHealth().completedFrameCount };
    });
    if (entry.diagnostic.after !== entry.diagnostic.before + 1) throw new Error('image diagnostic non comptée');
    entry.transitions = [];
    for (const renderer of ['heightfield', 'hybrid', 'ssfr']) {
      const transition = await switchRenderer(page, renderer);
      if (!transition.gpu.paused || transition.gpu.simulationElapsedTime !== time) throw new Error('transition a avancé la physique en pause');
      entry.transitions.push(transition);
    }
    entry.modes = [];
    for (const mode of ['flex', '2d', '3d']) {
      const start = performance.now();
      const state = await switchMode(page, mode);
      if (state.devices.filter(d => !d.destroyed).length !== 1) throw new Error(`device sortant vivant : ${JSON.stringify(state.devices)}`);
      entry.modes.push({ requested: mode, elapsedMs: performance.now() - start, ...state });
    }
  });
  for (const mode of ['2d', '3d']) {
    await newCase(`runtime-device-loss-${mode}`, async (page, entry) => {
      await page.goto(sceneUrl(mode));
      entry.before = await health(page, mode);
      await page.evaluate(() => window.__simRef().device.destroy());
      await page.waitForFunction(() => window.__bootState?.phase === 'error', null, { timeout: 5000 });
      entry.failed = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.(), devices: window.__deviceAudit }));
      if (entry.failed.gpu?.ready || entry.failed.devices.some(d => !d.destroyed)) throw new Error('device perdu encore présenté comme utilisable');
      await page.locator('#retryLoad').click();
      entry.recovered = await health(page, mode);
      if (entry.recovered.devices.length !== entry.before.devices.length + 1
        || entry.recovered.devices.filter(d => !d.destroyed).length !== 1) throw new Error('retry ne recrée pas un unique device');
    });
  }
  for (const fault of [
    { id: 'missing-duck', path: 'assets/canard/canard_vinyle.glb', status: 404 },
    { id: 'missing-pbr', path: 'assets/pbr/tiles036/normal.jpg', status: 404 },
    { id: 'corrupt-tap', path: 'assets/robinet/robinet_chrome.glb', status: 200 },
    { id: 'corrupt-pbr', path: 'assets/pbr/terrazzo_tiles/albedo.jpg', status: 200 },
  ]) {
    await newCase(fault.id, async (page, entry) => {
      entry.allowAssetAbort = true;
      if (fault.status === 404) entry.expectedHttpPaths.push('/'+fault.path);
      const url = `${base}/${fault.path}`;
      await page.route(url, route => route.fulfill({ status: fault.status, body: 'invalid asset', contentType: 'application/octet-stream' }));
      await page.goto(sceneUrl('3d'));
      await page.waitForFunction(() => window.__bootState?.phase === 'error');
      entry.failure = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.(), devices: window.__deviceAudit }));
      if (entry.failure.gpu?.ready || entry.failure.devices.some(d => !d.destroyed)) throw new Error('faux succès ou device non libéré après échec');
      if (!/Chargement de/.test(entry.failure.boot.error)) throw new Error('asset absent du message');
      await page.screenshot({ path: `${output}/${fault.id}-error.png` });
      await page.unroute(url);
      await page.locator('#retryLoad').click();
      entry.retry = await health(page, '3d');
      if (entry.retry.devices.filter(d => !d.destroyed).length !== 1) throw new Error('device en fuite après retry');
    });
  }
  for (const [id, path] of [
    ['cancel-mesh', 'assets/canard/canard_vinyle.glb'],
    ['cancel-pbr', 'assets/pbr/tiles036/albedo.jpg'],
  ]) {
    await newCase(id, async (page, entry) => {
      entry.allowAssetAbort = true;
      let intercepted, release;
      const arrival = new Promise(r => { intercepted = r; });
      const hold = new Promise(r => { release = r; });
      await page.route(`${base}/${path}`, async route => { intercepted(); await hold; await route.continue(); });
      await page.goto(sceneUrl('3d'), { waitUntil: 'domcontentloaded' });
      await arrival;
      entry.loading = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.() }));
      if (entry.loading.boot.phase !== 'loading' || entry.loading.gpu?.ready) throw new Error('prêt avant les assets');
      await page.locator('#mode2d').click();
      release();
      entry.recovered = await health(page, '2d');
      await page.waitForTimeout(200);
      if (entry.recovered.devices.filter(d => !d.destroyed).length !== 1) throw new Error('annulation : ancien device vivant');
      await page.unroute(`${base}/${path}`);
      entry.secondStart = await switchMode(page, '3d');
    });
  }
  await newCase('renderer-failure-retry', async (page, entry) => {
    entry.allowAssetAbort = true;
    const path = '/assets/canard/canard_vinyle.glb', url = base+path;
    entry.expectedHttpPaths.push(path);
    await page.goto(sceneUrl('3d', 'billboard'));
    await health(page, '3d');
    await page.route(url, route => route.fulfill({ status: 404, body: 'missing' }));
    await page.locator('#uiExpert').click();
    await page.locator('#sec_ssfr').evaluate(el => { el.open = true; });
    await page.locator('#o_renderer3d').selectOption('heightfield');
    await page.waitForFunction(() => window.__gpuHealth?.().rendererSwitchError);
    entry.failed = await health(page, '3d');
    if (entry.failed.gpu.rendererKind !== 'billboard' || !entry.failed.gpu.ready) throw new Error('rendu sortant perdu');
    await page.screenshot({ path: `${output}/renderer-error.png` });
    await page.unroute(url);
    entry.retry = await switchRenderer(page, 'heightfield');
  });
  for (const stage of ['device', 'shader']) {
    await newCase(`cancel-${stage}`, async (page, entry) => {
      await page.addInitScript(stage => {
        let held = false;
        if (stage === 'device') {
          const request = GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice = async function (...args) {
            const device = await request.apply(this, args);
            if (!held) { held = true; await new Promise(r => { window.__releaseInit = r; }); }
            return device;
          };
        } else {
          const compile = GPUShaderModule.prototype.getCompilationInfo;
          GPUShaderModule.prototype.getCompilationInfo = async function () {
            const result = await compile.call(this);
            if (!held && this.label === 'sim3d.gridCount') {
              held = true; await new Promise(r => { window.__releaseInit = r; });
            }
            return result;
          };
        }
      }, stage);
      await page.goto(sceneUrl('3d'), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__releaseInit);
      await page.locator('#mode2d').click();
      await page.evaluate(() => window.__releaseInit());
      entry.recovered = await health(page, '2d');
      if (entry.recovered.devices.filter(d => !d.destroyed).length !== 1) throw new Error(`device abandonné pendant ${stage}`);
    });
  }
  await newCase('cancel-renderer', async (page, entry) => {
    entry.allowAssetAbort = true;
    await page.goto(sceneUrl('3d', 'billboard'));
    await health(page, '3d');
    let intercepted, release;
    const arrival = new Promise(r => { intercepted = r; });
    const hold = new Promise(r => { release = r; });
    await page.route(`${base}/assets/pbr/tiles036/albedo.jpg`, async route => { intercepted(); await hold; await route.continue(); });
    await page.locator('#uiExpert').click();
    await page.locator('#sec_ssfr').evaluate(el => { el.open = true; });
    await page.locator('#o_renderer3d').selectOption('heightfield');
    await arrival;
    entry.pending = await page.evaluate(() => window.__gpuHealth());
    if (entry.pending.ready || !entry.pending.queuePending) throw new Error('transition partielle déclarée prête');
    await page.locator('#mode2d').click();
    release();
    entry.recovered = await health(page, '2d');
    if (entry.recovered.devices.filter(d => !d.destroyed).length !== 1) throw new Error('device du renderer abandonné vivant');
  });
  for (const entry of report.cases) {
    if (entry.id === 'cold-2d') assertProductionResources(entry.resources, 'main');
    if (entry.id === 'modes-and-renderers') assertProductionResources(entry.resources);
  }
  if (!report.cases.length) throw new Error(`cas inconnu : ${onlyCase}`);
  report.ok = true;
} catch (error) {
  report.errors.push(String(error));
  if (currentPage) {
    try { await currentPage.screenshot({ path: `${output}/failed.png` }); } catch { /* retain original error */ }
    try { report.failedState = await currentPage.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.(), devices: window.__deviceAudit })); } catch { /* page gone */ }
  }
  process.exitCode = 1;
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(`${output}/REPORT.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
