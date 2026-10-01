import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const base = (process.env.G29_BASE || 'http://127.0.0.1:4327').replace(/\/$/, '');
const outDir = dirname(new URL(import.meta.url).pathname);
const captureDir = join(outDir, 'captures');
const CHROME = ['modebar', 'panel', 'insp', 'hud', 'pfps', 'loadStatus', 'boot', 'gizmo', 'swimPad', 'lightpreview', 'lampgizmo'];

function hashFile(path) {
  const bytes = readFileSync(path);
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function hideChrome(page, hidden) {
  await page.evaluate(({ ids, hidden }) => {
    for (const id of ids) {
      const element = document.getElementById(id);
      if (!element) continue;
      if (hidden) {
        element.dataset.g29vis = element.style.visibility;
        element.style.visibility = 'hidden';
      } else {
        element.style.visibility = element.dataset.g29vis ?? '';
        delete element.dataset.g29vis;
      }
    }
  }, { ids: CHROME, hidden });
}

async function shot(page, name) {
  await page.mouse.move(8, 8);
  await hideChrome(page, true);
  const path = join(captureDir, `${name}.png`);
  await page.locator('#c').screenshot({ path, animations: 'disabled' });
  await hideChrome(page, false);
  return hashFile(path);
}

async function readState(page) {
  return page.evaluate(() => {
    const health = window.__gpuHealth?.() ?? {};
    const canvas = document.getElementById('c');
    const value = id => {
      const element = document.getElementById(id);
      return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.value : null;
    };
    return {
      kind: health.rendererKind ?? null,
      paused: health.paused ?? null,
      time: health.simulationElapsedTime ?? null,
      particles: health.particleCount ?? null,
      yaw: health.cameraYaw ?? null,
      pitch: health.cameraPitch ?? null,
      eye: health.cameraEye ?? null,
      transition: health.rendererTransition ?? null,
      errors: [health.rendererSwitchError, health.rendererError, health.simulationError, health.fatalGpuError].filter(Boolean),
      status: document.getElementById('qualityStatus')?.textContent ?? '',
      view: value('o_view'),
      ambiance: value('o_ambiance3'),
      preset: value('o_preset'),
      canvas: canvas instanceof HTMLCanvasElement ? { width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight } : null,
      viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    };
  });
}

async function setView(page, view) {
  const before = await page.evaluate(() => window.__gpuHealth?.()?.completedFrameCount ?? 0);
  const current = await page.locator('#o_view').inputValue();
  if (current !== view) {
    await page.locator('#o_view').selectOption(view);
    await page.waitForFunction(start => (window.__gpuHealth?.()?.completedFrameCount ?? 0) > start, before, { timeout: 8_000 }).catch(() => {});
  }
  await page.waitForTimeout(250);
}

const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { mission: 'G29-2-calme', startedAt: new Date().toISOString(), browser: browser.version(), fatal: null };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const url = `${base}/?mode=3d&cameraangle=oblique&ambiance=nuit`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const health = window.__gpuHealth?.();
    return health?.mode === '3d-pbf' && health.ready && health.completedFrameCount >= 2 && !health.fatalGpuError;
  }, null, { timeout: 90_000 });
  if (await page.locator('#panelToggle').getAttribute('aria-expanded') !== 'true') await page.locator('#panelToggle').click();
  await page.locator('#o_preset').selectOption('high');
  await page.waitForFunction(() => {
    const status = document.getElementById('qualityStatus')?.textContent ?? '';
    const quality = window.__quality?.();
    const health = window.__gpuHealth?.();
    return status.startsWith('Détail') && quality && !quality.pending && health?.ready && !health.queuePending;
  }, null, { timeout: 20_000 });
  await page.waitForFunction(() => (window.__gpuHealth?.()?.simulationElapsedTime ?? 0) >= 12, null, { timeout: 30_000 });
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  const t1 = await page.evaluate(() => window.__gpuHealth?.()?.simulationElapsedTime ?? null);
  await page.waitForTimeout(400);
  const t2 = await page.evaluate(() => window.__gpuHealth?.()?.simulationElapsedTime ?? null);
  if (await page.locator('#uiExpert').getAttribute('aria-pressed') !== 'true') await page.locator('#uiExpert').click();
  await page.locator('#sec_ssfr').evaluate(element => { element.open = true; });
  await page.locator('#o_view').locator('xpath=ancestor::details[1]').evaluate(element => { element.open = true; });
  await page.locator('#o_view option[value="waterMask"]').waitFor({ state: 'attached' });
  const hybrid = await readState(page);
  await setView(page, 'final');
  const hybridFinal = await shot(page, 'b25-2-calme-hybrid-final');
  await setView(page, 'waterMask');
  const hybridMask = await shot(page, 'b25-2-calme-hybrid-waterMask');
  await setView(page, 'final');
  await page.locator('#o_renderer3d').selectOption('ssfr');
  await page.waitForFunction(() => {
    const health = window.__gpuHealth?.();
    const select = document.getElementById('o_renderer3d');
    return select instanceof HTMLSelectElement && !select.disabled && health?.rendererKind === 'ssfr' && health.ready && !health.queuePending;
  }, null, { timeout: 90_000 });
  await page.waitForTimeout(300);
  const ssfr = await readState(page);
  await setView(page, 'final');
  const ssfrFinal = await shot(page, 'b25-2-calme-ssfr-final');
  await setView(page, 'waterMask');
  const ssfrMask = await shot(page, 'b25-2-calme-ssfr-waterMask');
  await setView(page, 'foamMeniscus');
  const ssfrMeniscus = await shot(page, 'b25-2-calme-ssfr-foamMeniscus');
  report.observed = {
    url,
    pause: { t1, t2, frozen: t1 === t2 },
    hybrid,
    ssfr,
    yawDelta: hybrid.yaw == null || ssfr.yaw == null ? null : Math.abs(ssfr.yaw - hybrid.yaw),
    pitchDelta: hybrid.pitch == null || ssfr.pitch == null ? null : Math.abs(ssfr.pitch - hybrid.pitch),
    eyeDelta: hybrid.eye && ssfr.eye ? Math.hypot(...hybrid.eye.map((value, index) => value - ssfr.eye[index])) : null,
    images: { hybridFinal, hybridMask, ssfrFinal, ssfrMask, ssfrMeniscus },
    errors: errors.filter(message => !/favicon/i.test(message)),
  };
  await context.close();
} catch (error) {
  report.fatal = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close();
}
report.finishedAt = new Date().toISOString();
writeFileSync(join(outDir, 'complement-calme.json'), JSON.stringify(report, null, 2));
if (report.fatal) process.exitCode = 1;
