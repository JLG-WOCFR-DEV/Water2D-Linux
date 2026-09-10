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
  ticket: 'G10',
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

async function scene(page) {
  return page.evaluate(() => {
    const doc = window.__sceneDocument?.();
    const guided = window.__guidedExperience?.();
    const sim = window.__simRef?.();
    const bodies = (sim?.bodies ?? []).map(b => ({ id: b.id, ratio: b.ratio, type: b.type }));
    const coach = document.getElementById('guidedCoach');
    const actions = [...(document.querySelectorAll('#guidedActions button') ?? [])].map(b => b.textContent);
    return {
      mode: doc?.mode ?? null,
      ids: (doc?.objects ?? []).map(o => o.id),
      kinds: (doc?.objects ?? []).map(o => o.kind),
      seed: doc?.seed ?? null,
      guided,
      bodies,
      holeW: sim?.hole?.w ?? null,
      tapOn: sim?.tap?.on ?? null,
      coachHidden: coach?.hidden ?? null,
      coachTitle: document.getElementById('guidedTitle')?.textContent ?? '',
      objective: document.getElementById('guidedObjective')?.textContent ?? '',
      actions,
      exit: document.getElementById('guidedExit')?.textContent ?? '',
      url: location.search,
    };
  });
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
    float: document.getElementById('bootFloat')?.textContent ?? '',
    dam: !!document.getElementById('bootDam'),
    waves: !!document.getElementById('bootWaves'),
    basin: !!document.getElementById('boot3d'),
    gpu: typeof navigator.gpu !== 'undefined' && !!navigator.gpu,
  }));
  check('home-cards', home.boot && home.dam && home.waves && home.basin && home.float.includes('Flotte ou coule'), home);
  await page.screenshot({ path: join(captures, 'g10-home.png') });

  await page.locator('#bootFloat').click();
  const healthFloat = await waitReady(page);
  check('float-ready', healthFloat.mode === '2d' && healthFloat.particleCount > 0, {
    mode: healthFloat.mode, n: healthFloat.particleCount, renderer: healthFloat.rendererKind,
  });
  await page.waitForTimeout(400);
  const floatScene = await scene(page);
  check('float-coach', floatScene.coachHidden === false && floatScene.actions.length === 3 && floatScene.exit.includes('Atelier'), {
    title: floatScene.coachTitle, actions: floatScene.actions, objective: floatScene.objective,
  });
  check('float-ids', floatScene.ids.includes('body-light') && floatScene.ids.includes('body-heavy'), floatScene.ids);
  const light0 = floatScene.bodies.find(b => b.id === 'body-light');
  const heavy0 = floatScene.bodies.find(b => b.id === 'body-heavy');
  check('float-ratios', light0?.ratio === 0.45 && heavy0?.ratio === 2.8, { light: light0, heavy: heavy0 });
  check('float-copy', !/newton|archimède|scientifique|kg\/m/i.test(floatScene.objective), floatScene.objective);
  await page.screenshot({ path: join(captures, 'g10-float.png') });

  await page.locator('#guidedActions button[data-guided-action="invert-density"]').click();
  await page.waitForTimeout(120);
  const inverted = await scene(page);
  const light1 = inverted.bodies.find(b => b.id === 'body-light');
  const heavy1 = inverted.bodies.find(b => b.id === 'body-heavy');
  check('float-invert', light1?.ratio === 2.8 && heavy1?.ratio === 0.45, { light: light1, heavy: heavy1 });

  await page.locator('#guidedActions button[data-guided-action="restart"]').click();
  await page.waitForTimeout(200);
  const restarted = await scene(page);
  const light2 = restarted.bodies.find(b => b.id === 'body-light');
  const heavy2 = restarted.bodies.find(b => b.id === 'body-heavy');
  check('float-restart', light2?.ratio === 0.45 && heavy2?.ratio === 2.8 && restarted.ids.includes('body-light'), {
    light: light2, heavy: heavy2, ids: restarted.ids,
  });

  await page.locator('#guidedExit').click();
  await page.waitForTimeout(150);
  const atelier = await scene(page);
  check('float-exit', atelier.coachHidden === true && atelier.url.includes('mode=2d') && !atelier.url.includes('experience='), {
    url: atelier.url, coachHidden: atelier.coachHidden,
  });

  await page.goto(`${base}/?experience=dam`, { waitUntil: 'domcontentloaded' });
  const healthDam = await waitReady(page);
  check('dam-ready', healthDam.mode === '2d', { mode: healthDam.mode, n: healthDam.particleCount });
  await page.waitForTimeout(800);
  const damScene = await scene(page);
  check('dam-rocks', damScene.kinds.filter(k => k === 'rock').length === 3 && damScene.holeW === 0, {
    kinds: damScene.kinds, hole: damScene.holeW, title: damScene.coachTitle,
  });
  await page.screenshot({ path: join(captures, 'g10-dam.png') });
  await page.locator('#guidedActions button[data-guided-action="open-gap"]').click();
  await page.waitForTimeout(120);
  const damGap = await scene(page);
  check('dam-gap', damGap.holeW === 120, { hole: damGap.holeW });
  await page.locator('#guidedActions button[data-guided-action="open-tap"]').click();
  await page.waitForTimeout(120);
  const damTap = await scene(page);
  check('dam-tap', damTap.tapOn === true, { tap: damTap.tapOn });

  await page.goto(`${base}/?experience=waves`, { waitUntil: 'domcontentloaded' });
  const healthWaves = await waitReady(page);
  check('waves-ready', healthWaves.mode === '2d', { mode: healthWaves.mode, n: healthWaves.particleCount });
  await page.waitForTimeout(300);
  const wavesScene = await scene(page);
  check('waves-obstacle', wavesScene.kinds.includes('rock') && wavesScene.actions.includes('Agiter une fois'), {
    kinds: wavesScene.kinds, actions: wavesScene.actions, title: wavesScene.coachTitle,
  });
  await page.locator('#guidedActions button[data-guided-action="pulse-stir"]').click();
  await page.waitForTimeout(200);
  check('waves-stir', true, 'clicked');
  await page.screenshot({ path: join(captures, 'g10-waves.png') });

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
