#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5198').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G11',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${detail || 'échec'}`);
}

async function waitReady(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  return health;
}

async function snapshot(page) {
  return page.evaluate(() => {
    const doc = window.__sceneDocument?.();
    const scene2d = window.__scene2d?.();
    const sim = window.__simRef?.();
    const switcher = document.getElementById('scene2dSwitch');
    return {
      mode: doc?.mode ?? null,
      ids: (doc?.objects ?? []).map(o => o.id),
      kinds: (doc?.objects ?? []).map(o => o.kind),
      holeW: sim?.hole?.w ?? null,
      tapOn: sim?.tap?.on ?? null,
      scene2d,
      switchHidden: switcher?.hidden ?? null,
      switchDisplay: switcher ? getComputedStyle(switcher).display : null,
      calmPressed: document.getElementById('scene2dCalm')?.getAttribute('aria-pressed') ?? null,
      flowPressed: document.getElementById('scene2dFlow')?.getAttribute('aria-pressed') ?? null,
      exportBtn: !!document.getElementById('o_exportScene'),
      resetBtn: !!document.getElementById('o_resetWater'),
      homeBtn: !!document.getElementById('bootHome'),
      recenter: (() => {
        const el = document.getElementById('camRecenter');
        if (!el) return null;
        const style = getComputedStyle(el);
        return { display: style.display, visibility: style.visibility };
      })(),
      undoDisabled: document.getElementById('o_undo')?.disabled ?? null,
      panelClosed: document.getElementById('panel')?.classList.contains('closed') ?? null,
      stirTool: document.querySelector('#tools [data-tool="interact"]')?.getAttribute('aria-pressed') ?? null,
      url: location.search,
      hud: document.getElementById('hud')?.textContent ?? '',
    };
  });
}

async function dragStir(page) {
  const box = await page.locator('#c').boundingBox();
  if (!box) throw new Error('canvas absent');
  const x = box.x + box.width * 0.5;
  const y = box.y + box.height * 0.42;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 8, { steps: 8 });
  await page.mouse.up();
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  const home = await page.evaluate(() => ({
    boot: !!document.getElementById('boot'),
    basin: !!document.getElementById('boot3d'),
    cut: !!document.getElementById('boot2d'),
    flex: !!document.getElementById('bootflex'),
    float: !!document.getElementById('bootFloat'),
    gpu: typeof navigator.gpu !== 'undefined' && !!navigator.gpu,
  }));
  check('home-c1', home.boot && home.basin && home.cut && home.flex && home.float, home);
  await page.screenshot({ path: join(captures, 'g11-home.png') });

  await page.locator('#boot2d').click();
  const healthCalm = await waitReady(page);
  check('calm-ready', healthCalm.mode === '2d' && healthCalm.particleCount > 0, {
    mode: healthCalm.mode, n: healthCalm.particleCount, renderer: healthCalm.rendererKind,
  });
  await page.waitForTimeout(500);
  const calm = await snapshot(page);
  check('calm-objects', calm.ids.includes('body-float') && calm.ids.includes('body-ball') && calm.tapOn === true, {
    ids: calm.ids, tap: calm.tapOn, kinds: calm.kinds,
  });
  check('calm-switch', calm.calmPressed === 'true' && calm.flowPressed === 'false' && calm.switchHidden === false, {
    calm: calm.calmPressed, flow: calm.flowPressed, hidden: calm.switchHidden,
  });
  check('calm-look', calm.scene2d?.id === 'calm' && (calm.scene2d?.look?.skyDay ?? 0) > 0.8 && (calm.scene2d?.look?.skyWarmth ?? 0) < 0, calm.scene2d);
  check('calm-chrome', calm.exportBtn && calm.resetBtn && calm.homeBtn && calm.stirTool === 'true', {
    exportBtn: calm.exportBtn, reset: calm.resetBtn, home: calm.homeBtn, stir: calm.stirTool,
  });
  check('calm-recenter', calm.recenter?.display !== 'none' && calm.recenter?.visibility !== 'hidden', calm.recenter);
  await dragStir(page);
  await page.waitForTimeout(200);
  const stirred = await page.evaluate(() => window.__gpuHealth?.());
  check('calm-stir-c4', (stirred?.stirPath ?? 0) > 1 || Math.hypot(stirred?.stirImpulse?.[0] ?? 0, stirred?.stirImpulse?.[1] ?? 0) > 0, {
    path: stirred?.stirPath, impulse: stirred?.stirImpulse, ready: stirred?.ready,
  });
  await page.screenshot({ path: join(captures, 'g11-calm.png') });

  await page.locator('#scene2dFlow').click();
  await page.waitForTimeout(700);
  const flow = await snapshot(page);
  check('flow-objects', flow.kinds.filter(k => k === 'rock').length === 3 && flow.tapOn === true && flow.holeW === 120, {
    kinds: flow.kinds, tap: flow.tapOn, hole: flow.holeW,
  });
  check('flow-undo', flow.undoDisabled === false, { undo: flow.undoDisabled });
  await page.locator('#o_undo').click();
  await page.waitForTimeout(400);
  const undone = await snapshot(page);
  check('undo-back-to-calm', undone.scene2d?.id === 'calm' && undone.calmPressed === 'true' && undone.ids.includes('body-float'), {
    id: undone.scene2d?.id, calm: undone.calmPressed, ids: undone.ids,
  });
  await page.locator('#scene2dFlow').click();
  await page.waitForTimeout(500);
  check('flow-look', flow.scene2d?.id === 'flow' && (flow.scene2d?.look?.skyDay ?? 1) < 0.7 && (flow.scene2d?.look?.skyWarmth ?? 0) > 0, flow.scene2d);
  check('flow-url', flow.url.includes('scene=flow') && !flow.url.includes('experience='), flow.url);
  check('flow-switch', flow.flowPressed === 'true' && flow.calmPressed === 'false', {
    calm: flow.calmPressed, flow: flow.flowPressed,
  });
  await page.screenshot({ path: join(captures, 'g11-flow.png') });

  await page.locator('#mode3d').click();
  const health3d = await waitReady(page);
  check('3d-ready', health3d.mode === '3d-pbf' || health3d.mode === '3d-flex', { mode: health3d.mode });
  const three = await snapshot(page);
  check('3d-hides-switch', three.switchHidden === true || three.switchDisplay === 'none', {
    hidden: three.switchHidden, display: three.switchDisplay, url: three.url,
  });
  check('3d-strips-scene', !three.url.includes('scene='), three.url);
  await page.screenshot({ path: join(captures, 'g11-3d.png') });

  await page.goto(`${base}/?experience=float`, { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const guided = await page.evaluate(() => ({
    coach: document.getElementById('guidedCoach')?.hidden,
    switchDisplay: document.getElementById('scene2dSwitch')
      ? getComputedStyle(document.getElementById('scene2dSwitch')).display
      : null,
    id: window.__guidedExperience?.()?.id ?? null,
  }));
  check('guided-hides-switch', guided.coach === false && guided.switchDisplay === 'none' && guided.id === 'float', guided);

  await page.locator('#bootHome').click();
  await page.waitForSelector('#boot2d', { timeout: 10_000 });
  const backHome = await page.evaluate(() => ({
    boot: !!document.getElementById('boot'),
    cut: !!document.getElementById('boot2d'),
    search: location.search,
  }));
  check('home-returns', backHome.boot && backHome.cut && backHome.search === '', backHome);

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  if (!report.ok) {
    console.error(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(report, null, 2));
}
