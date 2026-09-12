#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
const executablePath = process.argv[3] || chromium.executablePath();

const viewports = [
  { name: 'phone-320', width: 320, height: 568 },
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'landscape-568', width: 568, height: 320 },
  { name: 'desktop-1280', width: 1280, height: 720 },
];

const report = {
  ticket: 'G16',
  model: 'grok-4.6',
  effort: 'medium',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  executablePath,
  checks: [],
  errors: [],
  viewports: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${JSON.stringify(detail) || 'échec'}`);
}

async function waitReady(page) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return window.__bootState?.phase === 'error' || h?.fatalGpuError || h?.rendererError || h?.simulationError
      || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.() }));
  const h = health.gpu;
  if (health.boot?.phase !== 'running' || !h?.ready || !(h.particleCount > 0)
    || h.fatalGpuError || h.rendererError || h.simulationError) {
    throw new Error(`Runtime unhealthy: ${JSON.stringify(health)}`);
  }
  return health;
}

function measureChrome() {
  const bar = document.getElementById('modebar');
  const hud = document.getElementById('hud');
  const insp = document.getElementById('insp');
  const panel = document.getElementById('panel');
  const barBox = bar.getBoundingClientRect();
  const hudBox = hud.getBoundingClientRect();
  const inspBox = insp.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  const overlap = (a, b) => a.width > 0 && b.width > 0
    && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const ids = ['o_pause', 'camRecenter', 'addBtn', 'modebarMore'];
  const tools = [...document.querySelectorAll('#tools > button')];
  const visible = [...ids.map(id => document.getElementById(id)), ...tools]
    .filter(el => el && el.getClientRects().length)
    .map(el => {
      const r = el.getBoundingClientRect();
      return {
        id: el.id || el.dataset.tool,
        w: Math.round(r.width),
        h: Math.round(r.height),
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        off: r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1,
      };
    });
  return {
    inner: { w: innerWidth, h: innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    barH: Math.round(barBox.height),
    sceneRatio: (innerHeight - barBox.height) / innerHeight,
    moreOpen: bar.classList.contains('more-open'),
    hud: { left: Math.round(hudBox.left), right: Math.round(hudBox.right), text: hud.textContent, w: Math.round(hudBox.width) },
    inspClosed: insp.classList.contains('closed'),
    panelClosed: panel.classList.contains('closed'),
    hudOverlapsInsp: insp.classList.contains('closed') && overlap(hudBox, inspBox),
    hudOverlapsPanel: panel.classList.contains('closed') && overlap(hudBox, panelBox),
    visible,
  };
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browser = browser.version();

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const entry = { name: vp.name, errors: [] };
    page.on('pageerror', error => entry.errors.push(error.message));
    await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
    const bootVisible = await page.locator('#boot3d').isVisible().catch(() => false);
    if (bootVisible) await page.locator('#boot3d').click();
    entry.health = await waitReady(page);
    await page.waitForFunction(() => (window.__gpuHealth?.()?.completedFrameCount || 0) >= 8, null, { timeout: 30_000 });

    const closed = await page.evaluate(measureChrome);
    entry.closed = closed;
    const compact = vp.width <= 1100 || vp.height <= 500;
    check(`${vp.name}-bar-le-168`, !compact || closed.barH <= 168, closed);
    check(`${vp.name}-scene-60`, !compact || closed.sceneRatio >= 0.6, closed);
    check(`${vp.name}-no-hscroll`, closed.scrollWidth <= closed.inner.w + 1, closed);
    check(`${vp.name}-hud-clear`, !closed.hudOverlapsInsp && !closed.hudOverlapsPanel, closed);
    check(`${vp.name}-buttons-on-screen`, closed.visible.every(b => !b.off), closed.visible);
    const primaryHits = closed.visible.filter(b => ['interact', 'addBtn', 'o_pause', 'camRecenter', 'modebarMore'].includes(b.id));
    if (compact) {
      check(`${vp.name}-hit-44`, primaryHits.every(b => b.h >= 44 && b.w >= 44), primaryHits);
    }

    await page.screenshot({ path: join(captures, `${vp.name}-closed.png`) });

    const beforeStatus = closed.barH;
    await page.evaluate(() => {
      const el = document.getElementById('sceneFileStatus');
      if (el) el.textContent = 'Scène exportée — les objets et la caméra sont enregistrés.';
    });
    const withStatus = await page.evaluate(measureChrome);
    entry.withStatus = { barH: withStatus.barH, status: await page.locator('#sceneFileStatus').textContent() };
    check(`${vp.name}-status-no-reflow`, withStatus.barH === beforeStatus, entry.withStatus);
    await page.screenshot({ path: join(captures, `${vp.name}-status.png`) });
    await page.evaluate(() => { const el = document.getElementById('sceneFileStatus'); if (el) el.textContent = ''; });

    await page.locator('#panelToggle').click();
    const panelOpen = await page.evaluate(() => !document.getElementById('panel').classList.contains('closed'));
    const pauseVisible = await page.evaluate(() => {
      const r = document.getElementById('o_pause').getBoundingClientRect();
      const close = document.getElementById('panelToggle').getBoundingClientRect();
      return {
        pause: r.width > 0 && r.bottom > 0 && r.top < innerHeight,
        close: close.width > 0 && close.bottom > 0 && close.top < innerHeight,
      };
    });
    check(`${vp.name}-panel-open`, panelOpen, pauseVisible);
    check(`${vp.name}-pause-and-close-visible`, pauseVisible.pause && pauseVisible.close, pauseVisible);
    await page.screenshot({ path: join(captures, `${vp.name}-panel.png`) });
    await page.locator('#panelToggle').click();

    if (compact) {
      await page.locator('#modebarMore').click();
      const more = await page.evaluate(() => ({
        open: document.getElementById('modebar').classList.contains('more-open'),
        library: !!document.getElementById('o_library')?.getClientRects().length,
        home: !!document.getElementById('bootHome')?.getClientRects().length,
      }));
      check(`${vp.name}-scene-drawer`, more.open && more.library && more.home, more);
      await page.screenshot({ path: join(captures, `${vp.name}-scene.png`) });
      await page.keyboard.press('Escape');
      const closedMore = await page.evaluate(() => !document.getElementById('modebar').classList.contains('more-open'));
      check(`${vp.name}-escape-closes-scene`, closedMore, { closedMore });
    }

    if (entry.errors.length) check(`${vp.name}-pageerror`, false, entry.errors);
    report.viewports.push(entry);
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  for (const [mode, sel] of [['2d', '#boot2d'], ['flex', '#bootflex']]) {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator(sel).click();
    await waitReady(page);
    const m = await page.evaluate(measureChrome);
    check(`${mode}-390-bar-le-168`, m.barH <= 168, m);
    check(`${mode}-390-hud-clear`, !m.hudOverlapsInsp && !m.hudOverlapsPanel, m);
    await page.screenshot({ path: join(captures, `${mode}-390-closed.png`) });
    await page.locator('#panelToggle').click();
    await page.locator('#panelToggle').click();
    await page.locator('#modebarMore').click();
    await page.locator('#mode2d, #mode3d').first().isVisible();
    await page.keyboard.press('Escape');
  }
  await context.close();

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(String(error?.stack || error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'verify.json'), JSON.stringify(report, null, 2));
  await browser?.close();
}

console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, errors: report.errors }, null, 2));
if (!report.ok) process.exitCode = 1;
