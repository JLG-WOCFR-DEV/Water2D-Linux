import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const base = (process.env.G29_BASE || 'http://127.0.0.1:4327').replace(/\/$/, '');
const outDir = dirname(new URL(import.meta.url).pathname);
const captureDir = join(outDir, 'captures');
mkdirSync(captureDir, { recursive: true });

const CHROME = ['modebar', 'panel', 'insp', 'hud', 'pfps', 'loadStatus', 'boot', 'gizmo', 'swimPad', 'lightpreview', 'lampgizmo'];
const VIEWS = ['final', 'normals', 'filteredDepth', 'thickness', 'waterMask', 'foamMeniscus', 'wallSheet'];

const report = {
  mission: 'G29-2',
  startedAt: new Date().toISOString(),
  base,
  browser: null,
  adapter: null,
  bundle: [],
  servedScript: null,
  sheets: [],
  notRun: [
    'setHeadless',
    'scripts/water-realism-audit.mjs',
    'oracle de contact C2',
    'saturation GPU / refus de resize',
    'p95',
    'OOM matériel',
  ],
};

function hashFile(path) {
  const bytes = readFileSync(path);
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function bundleFingerprints() {
  const root = '/Volumes/Dev/Code/Water2D-Linux';
  const indexPath = join(root, 'dist/index.html');
  const html = readFileSync(indexPath, 'utf8');
  const files = [indexPath];
  for (const match of html.matchAll(/assets\/[^"']+\.js/g)) files.push(join(root, 'dist', match[0]));
  for (const name of ['assets/main3d-bXqn-6ks.js', 'assets/main-ColzcMIN.js', 'assets/sceneLibraryBar-Dx6vvwrl.js']) {
    files.push(join(root, 'dist', name));
  }
  report.bundle = [...new Set(files)].map(hashFile);
}

function attachErrors(page) {
  const errors = [];
  page.on('pageerror', error => errors.push({ type: 'pageerror', message: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') errors.push({ type: 'console', message: message.text() });
  });
  page.on('requestfailed', request => {
    errors.push({ type: 'requestfailed', url: request.url(), message: request.failure()?.errorText ?? '' });
  });
  return errors;
}

function relevantErrors(errors) {
  return errors.filter(error => !/favicon\.ico/i.test(`${error.url ?? ''} ${error.message ?? ''}`));
}

async function shot(page, name, canvasOnly) {
  const path = join(captureDir, `${name}.png`);
  if (canvasOnly) {
    await page.evaluate(ids => {
      for (const id of ids) {
        const element = document.getElementById(id);
        if (!element) continue;
        element.dataset.g29vis = element.style.visibility;
        element.style.visibility = 'hidden';
      }
    }, CHROME);
    await page.locator('#c').screenshot({ path, animations: 'disabled' });
    await page.evaluate(ids => {
      for (const id of ids) {
        const element = document.getElementById(id);
        if (!element) continue;
        element.style.visibility = element.dataset.g29vis ?? '';
        delete element.dataset.g29vis;
      }
    }, CHROME);
  } else {
    await page.screenshot({ path, animations: 'disabled' });
  }
  return hashFile(path);
}

async function openPanel(page) {
  const toggle = page.locator('#panelToggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.locator('#pbody').waitFor({ state: 'visible' });
}

async function ensureLab(page) {
  await openPanel(page);
  const expert = page.locator('#uiExpert');
  if (await expert.getAttribute('aria-pressed') !== 'true') await expert.click();
  await page.locator('#sec_ssfr').evaluate(element => { element.open = true; });
  await page.locator('#o_view').locator('xpath=ancestor::details[1]').evaluate(element => { element.open = true; });
  await page.locator('#o_renderer3d').waitFor({ state: 'visible' });
  await page.locator('#o_view option[value="waterMask"]').waitFor({ state: 'attached' });
  await page.locator('#o_view').scrollIntoViewIfNeeded();
  await page.locator('#o_depthMaxRadiusPx').scrollIntoViewIfNeeded();
}

async function waitWorkshop(page) {
  await page.waitForFunction(() => {
    const boot = window.__bootState;
    if (boot?.phase === 'error') return true;
    const health = window.__gpuHealth?.();
    return health?.mode === '3d-pbf' && health.ready && health.completedFrameCount >= 2 && !health.fatalGpuError;
  }, null, { timeout: 90_000 });
}

async function waitQuality(page, label) {
  await page.waitForFunction(expected => {
    const status = document.getElementById('qualityStatus')?.textContent ?? '';
    const quality = window.__quality?.();
    const health = window.__gpuHealth?.();
    return status.startsWith(expected)
      && quality
      && !quality.pending
      && !quality.resizeError
      && health?.ready
      && !health.queuePending;
  }, label, { timeout: 20_000 });
  await page.waitForTimeout(300);
}

async function readState(page) {
  return page.evaluate(() => {
    const health = window.__gpuHealth?.() ?? {};
    const sim = window.__simRef?.();
    const value = id => {
      const element = document.getElementById(id);
      if (element instanceof HTMLInputElement && element.type === 'checkbox') return element.checked;
      return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.value : null;
    };
    const canvas = document.getElementById('c');
    const bodies = Array.isArray(sim?.bodies) ? sim.bodies.map(body => ({
      type: body.type,
      radius: body.r,
      position: [body.x, body.y, body.z],
    })) : null;
    return {
      boot: window.__bootState ?? null,
      kind: health.rendererKind ?? null,
      mode: health.mode ?? null,
      paused: health.paused ?? null,
      time: health.simulationElapsedTime ?? null,
      particles: health.particleCount ?? null,
      capacity: health.capacity ?? null,
      yaw: health.cameraYaw ?? null,
      pitch: health.cameraPitch ?? null,
      cameraMode: health.cameraMode ?? null,
      eye: health.cameraEye ?? null,
      transition: health.rendererTransition ?? null,
      errors: [health.rendererSwitchError, health.rendererError, health.simulationError, health.fatalGpuError].filter(Boolean),
      frames: health.completedFrameCount ?? null,
      bodies,
      lightArrays: sim ? ['lights', 'lamps', 'lightList'].filter(key => Array.isArray(sim[key])).map(key => sim[key].length) : [],
      quality: window.__quality?.() ?? null,
      status: document.getElementById('qualityStatus')?.textContent ?? '',
      qualityDetail: document.getElementById('qualityEffective')?.textContent ?? '',
      qualityDetailHidden: document.getElementById('qualityEffective')?.hidden ?? null,
      view: value('o_view'),
      ambiance: value('o_ambiance3'),
      controls: {
        preset: value('o_preset'),
        auto: value('o_auto'),
        res: value('o_res'),
        qual: value('o_qual'),
        blur: value('o_blur'),
        cf: value('o_cf'),
        taa: value('o_taa3'),
        depthRadiusScale: value('o_depthRadiusScale'),
        depthMaxRadiusPx: value('o_depthMaxRadiusPx'),
        thicknessBlur: value('o_thicknessBlur'),
        wall: value('o_ssfrWall'),
        depthMaxLabel: document.getElementById('v_depthMaxRadiusPx')?.textContent ?? '',
      },
      canvas: canvas instanceof HTMLCanvasElement ? {
        width: canvas.width,
        height: canvas.height,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
      } : null,
      viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
      scripts: [...document.scripts].map(script => script.src).filter(Boolean),
    };
  });
}

async function readAdapter(page) {
  return page.evaluate(async () => {
    const adapter = window.__gpuAdapter;
    if (!adapter) return null;
    let info = adapter.info ?? null;
    if (!info && adapter.requestAdapterInfo) info = await adapter.requestAdapterInfo();
    return info ? {
      vendor: info.vendor ?? '',
      architecture: info.architecture ?? '',
      device: info.device ?? '',
      description: info.description ?? '',
    } : { vendor: '', architecture: '', device: '', description: '' };
  });
}

async function pause(page) {
  if (!await page.evaluate(() => window.__gpuHealth?.()?.paused === true)) {
    await page.locator('#o_pause').click();
  }
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true, null, { timeout: 10_000 });
  const first = await page.evaluate(() => window.__gpuHealth?.()?.simulationElapsedTime ?? null);
  await page.waitForTimeout(400);
  const second = await page.evaluate(() => window.__gpuHealth?.()?.simulationElapsedTime ?? null);
  return { first, second, frozen: first === second };
}

async function setView(page, view) {
  const before = await page.evaluate(() => ({
    frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
    view: document.getElementById('o_view') instanceof HTMLSelectElement ? document.getElementById('o_view').value : '',
  }));
  if (before.view !== view) {
    await page.locator('#o_view').selectOption(view);
    await page.waitForFunction(expected => {
      const select = document.getElementById('o_view');
      return select instanceof HTMLSelectElement && select.value === expected;
    }, view, { timeout: 10_000 });
    await page.waitForFunction(start => (window.__gpuHealth?.()?.completedFrameCount ?? 0) > start, before.frames, { timeout: 8_000 }).catch(() => {});
  }
  await page.waitForTimeout(200);
}

async function setRadius(page, value) {
  const before = await page.evaluate(() => window.__gpuHealth?.()?.completedFrameCount ?? 0);
  await page.locator('#o_depthMaxRadiusPx').evaluate((element, next) => {
    element.value = String(next);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForFunction(start => (window.__gpuHealth?.()?.completedFrameCount ?? 0) > start, before, { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(200);
}

async function switchRenderer(page, kind) {
  await page.locator('#o_renderer3d').selectOption(kind);
  await page.waitForFunction(expected => {
    const select = document.getElementById('o_renderer3d');
    const health = window.__gpuHealth?.();
    if (health?.rendererSwitchError) return true;
    return select instanceof HTMLSelectElement && !select.disabled
      && health?.rendererKind === expected && health.ready && !health.queuePending;
  }, kind, { timeout: 90_000 });
  await page.waitForTimeout(300);
}

function poseDelta(before, after) {
  return {
    yawDelta: before.yaw == null || after.yaw == null ? null : Math.abs(after.yaw - before.yaw),
    pitchDelta: before.pitch == null || after.pitch == null ? null : Math.abs(after.pitch - before.pitch),
    eyeDelta: before.eye && after.eye ? Math.hypot(...before.eye.map((value, index) => value - after.eye[index])) : null,
    particles: { before: before.particles, after: after.particles },
    time: { before: before.time, after: after.time },
    paused: after.paused,
    kind: after.kind,
    canvas: { before: before.canvas, after: after.canvas },
    viewport: { before: before.viewport, after: after.viewport },
    transition: after.transition,
    errors: after.errors,
  };
}

async function captureViews(page, prefix) {
  const images = [];
  for (const view of VIEWS) {
    await setView(page, view);
    const state = await readState(page);
    const image = await shot(page, `${prefix}-${view}`, true);
    images.push({ view, image, state: {
      view: state.view,
      paused: state.paused,
      time: state.time,
      kind: state.kind,
      frames: state.frames,
      canvas: state.canvas,
    } });
  }
  await setView(page, 'final');
  return images;
}

async function sheetContour(page) {
  const sheet = {
    id: 'B25-2',
    url: `${base}/?mode=3d&cameraangle=grazing&ambiance=nuit`,
    status: 'NOT RUN',
    steps: [
      'Ouvrir la scène nuit, angle rasant, renderer hybride produit',
      'Passer le select Qualité à Détail pendant la lecture, puis mettre en pause',
      'Capturer la vue finale et les vues diagnostic',
      'Basculer vers SSFR sans bouger la caméra ni le viewport',
      'Répéter les vues',
      'Témoin unique : rayon maximal de lissage 16 puis 8 puis 16, SSFR en pause',
      'Reprendre quelques images sur SSFR',
    ],
  };
  await page.goto(sheet.url, { waitUntil: 'domcontentloaded' });
  await waitWorkshop(page);
  await openPanel(page);
  await page.locator('#o_preset').selectOption('high');
  await waitQuality(page, 'Détail');
  const running = await readState(page);
  const paused = await pause(page);
  await ensureLab(page);
  const hybrid = await readState(page);
  const hybridPage = await shot(page, 'b25-2-hybrid-page', false);
  const hybridViews = await captureViews(page, 'b25-2-hybrid');
  const beforeSwitch = await readState(page);
  await switchRenderer(page, 'ssfr');
  const ssfr = await readState(page);
  const ssfrPage = await shot(page, 'b25-2-ssfr-page', false);
  const ssfrViews = await captureViews(page, 'b25-2-ssfr');
  const beforeRadius = await readState(page);
  await setRadius(page, 8);
  const radius8 = await readState(page);
  const radiusImage = await shot(page, 'b25-2-ssfr-radius8', true);
  await setRadius(page, 16);
  const radiusRestored = await readState(page);
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false, null, { timeout: 10_000 });
  const motion = [];
  for (let index = 1; index <= 3; index += 1) {
    await page.waitForTimeout(450);
    const state = await readState(page);
    const image = await shot(page, `b25-2-ssfr-motion-${index}`, true);
    motion.push({ index, time: state.time, paused: state.paused, kind: state.kind, frames: state.frames, image });
  }
  sheet.observed = {
    runningDetail: { particles: running.particles, quality: running.quality, status: running.status, canvas: running.canvas, ambiance: running.ambiance },
    pause: paused,
    hybrid: { pose: hybrid, page: hybridPage },
    hybridViews,
    switchDelta: poseDelta(beforeSwitch, ssfr),
    ssfr: { pose: ssfr, page: ssfrPage },
    ssfrViews,
    radiusWitness: {
      variable: 'o_depthMaxRadiusPx',
      renderer: 'ssfr',
      before: beforeRadius.controls,
      at8: { controls: radius8.controls, time: radius8.time, paused: radius8.paused, canvas: radius8.canvas },
      image: radiusImage,
      restored: radiusRestored.controls,
    },
    motion,
  };
  const delta = sheet.observed.switchDelta;
  const radiusOk = beforeRadius.controls.depthRadiusScale === radius8.controls.depthRadiusScale
    && beforeRadius.controls.thicknessBlur === radius8.controls.thicknessBlur
    && radius8.controls.depthMaxRadiusPx === '8'
    && radiusRestored.controls.depthMaxRadiusPx === '16';
  const motionAdvanced = motion.length === 3 && motion.every((frame, index) => index === 0 || frame.time > motion[index - 1].time);
  const held = Math.abs(delta.yawDelta) < 1e-4 && Math.abs(delta.pitchDelta) < 1e-4 && Math.abs(delta.eyeDelta) < 1e-3;
  sheet.status = paused.frozen && held && delta.yawDelta != null && delta.pitchDelta != null && delta.eyeDelta != null
    && delta.paused === true && delta.kind === 'ssfr' && ssfr.errors.length === 0 && radiusOk && motionAdvanced
    ? 'CAPTURED' : 'FAIL';
  return sheet;
}

async function sheetDiagonals(page) {
  const sheet = {
    id: 'B25-3',
    url: `${base}/?mode=3d&cameraangle=oblique&ambiance=midi`,
    status: 'NOT RUN',
    steps: [
      'Ouvrir le bassin midi, cadrage oblique, hybride, Fluidité produit',
      'Pause et capture',
      'Passer le select à Détail',
      'Si le bitmap ne suit pas en pause, reprendre le temps d’appliquer la qualité puis reposer la pause',
      'Capturer Détail comme témoin de budget distinct',
    ],
  };
  await page.goto(sheet.url, { waitUntil: 'domcontentloaded' });
  await waitWorkshop(page);
  await waitQuality(page, 'Fluidité');
  const pauseLow = await pause(page);
  const low = await readState(page);
  const lowPage = await shot(page, 'b25-3-fluidite-page', false);
  const lowCanvas = await shot(page, 'b25-3-fluidite', true);
  await openPanel(page);
  await page.locator('#o_preset').selectOption('high');
  let resumedForResize = false;
  try {
    await waitQuality(page, 'Détail');
  } catch {
    resumedForResize = true;
    await page.locator('#o_pause').click();
    await waitQuality(page, 'Détail');
    await pause(page);
  }
  const high = await readState(page);
  const highPage = await shot(page, 'b25-3-detail-page', false);
  const highCanvas = await shot(page, 'b25-3-detail', true);
  sheet.observed = {
    pauseLow,
    resumedForResize,
    low: { state: low, page: lowPage, canvas: lowCanvas },
    high: { state: high, page: highPage, canvas: highCanvas },
    poseDelta: poseDelta(low, high),
    particleDelta: (high.particles ?? 0) - (low.particles ?? 0),
  };
  const pose = sheet.observed.poseDelta;
  const sameCamera = pose.yawDelta != null && pose.pitchDelta != null && pose.eyeDelta != null
    && Math.abs(pose.yawDelta) < 1e-4 && Math.abs(pose.pitchDelta) < 1e-4 && Math.abs(pose.eyeDelta) < 1e-3;
  const distinctBudget = low.controls.preset === 'low' && high.controls.preset === 'high'
    && low.status.startsWith('Fluidité') && high.status.startsWith('Détail')
    && (low.canvas?.width !== high.canvas?.width || low.controls.res !== high.controls.res || low.controls.taa !== high.controls.taa);
  sheet.status = pauseLow.frozen && sameCamera && sheet.observed.particleDelta === 0 && distinctBudget && high.errors.length === 0
    ? 'CAPTURED' : 'FAIL';
  return sheet;
}

bundleFingerprints();
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
report.browser = browser.version();
let fatal = null;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = attachErrors(page);
  try {
    const contour = await sheetContour(page);
    contour.errors = relevantErrors(errors);
    if (contour.errors.length && contour.status === 'CAPTURED') contour.status = 'FAIL';
    report.sheets.push(contour);
    report.adapter = await readAdapter(page);
    report.servedScript = (await readState(page)).scripts;
  } catch (error) {
    report.sheets.push({
      id: 'B25-2',
      status: 'FAIL',
      observed: { error: error instanceof Error ? error.message : String(error) },
      errors: relevantErrors(errors),
    });
  }
  await context.close();

  const contextB = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const pageB = await contextB.newPage();
  const errorsB = attachErrors(pageB);
  try {
    const diagonals = await sheetDiagonals(pageB);
    diagonals.errors = relevantErrors(errorsB);
    if (diagonals.errors.length && diagonals.status === 'CAPTURED') diagonals.status = 'FAIL';
    report.sheets.push(diagonals);
    if (!report.adapter) report.adapter = await readAdapter(pageB);
  } catch (error) {
    report.sheets.push({
      id: 'B25-3',
      status: 'FAIL',
      observed: { error: error instanceof Error ? error.message : String(error) },
      errors: relevantErrors(errorsB),
    });
  }
  await contextB.close();
} catch (error) {
  fatal = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close();
}

report.finishedAt = new Date().toISOString();
report.fatal = fatal;
writeFileSync(join(outDir, 'resultats.json'), JSON.stringify(report, null, 2));
if (fatal || report.sheets.some(sheet => sheet.status !== 'CAPTURED')) process.exitCode = 1;
