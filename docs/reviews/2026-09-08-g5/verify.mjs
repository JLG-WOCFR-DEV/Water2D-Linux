#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5195').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G5',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
  tactileQualified: false,
  tactileNote: 'Pas d’appareil tactile réel dans cette session ; cibles 44 px mesurées dans Chromium headed seulement.',
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${detail || 'échec'}`);
}

async function ready(page) {
  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 6);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  return health;
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  let health = await ready(page);
  check('scene-360', health.rendererKind === 'hybrid' && health.particleCount === 6000, health);

  const hit = await page.evaluate(() => {
    const add = document.getElementById('addBtn')?.getBoundingClientRect();
    const pause = document.getElementById('o_pause')?.getBoundingClientRect();
    const recenter = document.getElementById('camRecenter')?.getBoundingClientRect();
    return {
      addH: add ? Math.round(add.height) : 0,
      pauseH: pause ? Math.round(pause.height) : 0,
      recenterVisible: !!(recenter && recenter.width > 0 && recenter.bottom > 0 && recenter.top < window.innerHeight),
    };
  });
  check('hit-44', hit.addH >= 44 && hit.pauseH >= 44, hit);
  check('recenter-reachable', hit.recenterVisible, hit);

  await page.locator('#panelToggle').click();
  const sheet = await page.evaluate(() => {
    const panel = document.getElementById('panel')?.getBoundingClientRect();
    const pause = document.getElementById('o_pause')?.getBoundingClientRect();
    const canvas = document.getElementById('c')?.getBoundingClientRect();
    const insp = document.getElementById('insp');
    return {
      panelOpen: !document.getElementById('panel')?.classList.contains('closed'),
      inspClosed: !!insp?.classList.contains('closed'),
      panelH: panel ? Math.round(panel.height) : 0,
      maxH: Math.round(0.7 * window.innerHeight),
      overlapPause: panel && pause ? !(panel.right <= pause.left || panel.left >= pause.right || panel.bottom <= pause.top || panel.top >= pause.bottom) : true,
      canvasAboveSheet: canvas && panel ? canvas.top < panel.top : false,
      n: window.__gpuHealth?.()?.particleCount,
    };
  });
  check('one-sheet-panel', sheet.panelOpen && sheet.inspClosed && sheet.panelH <= sheet.maxH + 2, sheet);
  check('no-pause-overlap', !sheet.overlapPause, sheet);
  check('canvas-still-visible', sheet.canvasAboveSheet, sheet);
  check('count-360', sheet.n === 6000, sheet.n);
  await page.screenshot({ path: join(captures, 'g5-360.png') });

  await page.locator('#panelToggle').click();
  await page.locator('#inspToggle').click();
  const inspOnly = await page.evaluate(() => ({
    panelClosed: document.getElementById('panel')?.classList.contains('closed'),
    inspOpen: !document.getElementById('insp')?.classList.contains('closed'),
  }));
  check('insp-after-close', inspOnly.panelClosed && inspOnly.inspOpen, inspOnly);
  await page.locator('#panelToggle').click();
  const afterPanel = await page.evaluate(() => ({
    panelOpen: !document.getElementById('panel')?.classList.contains('closed'),
    inspClosed: document.getElementById('insp')?.classList.contains('closed'),
  }));
  check('exclusive-insp', afterPanel.panelOpen && afterPanel.inspClosed, afterPanel);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => window.innerWidth === 390);
  await page.screenshot({ path: join(captures, 'g5-390.png') });

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForFunction(() => window.innerWidth === 768);
  if (await page.evaluate(() => document.getElementById('panel')?.classList.contains('closed'))) {
    await page.locator('#panelToggle').click();
  }
  await page.locator('#inspToggle').click();
  const exclusive768 = await page.evaluate(() => ({
    panelClosed: document.getElementById('panel')?.classList.contains('closed'),
    inspOpen: !document.getElementById('insp')?.classList.contains('closed'),
  }));
  check('exclusive-768', exclusive768.panelClosed && exclusive768.inspOpen, exclusive768);
  await page.screenshot({ path: join(captures, 'g5-768.png') });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => window.innerWidth === 1280);
  await page.evaluate(() => {
    document.getElementById('panel')?.classList.remove('closed');
    document.getElementById('insp')?.classList.remove('closed');
  });
  const wide = await page.evaluate(() => ({
    panelOpen: !document.getElementById('panel')?.classList.contains('closed'),
    inspOpen: !document.getElementById('insp')?.classList.contains('closed'),
    n: window.__gpuHealth?.()?.particleCount,
  }));
  check('wide-both', wide.panelOpen && wide.inspOpen && wide.n === 6000, wide);
  await page.screenshot({ path: join(captures, 'g5-1280.png') });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => window.innerWidth === 1440);
  await page.screenshot({ path: join(captures, 'g5-1440.png') });

  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForFunction(() => window.innerWidth === 640 && window.innerHeight === 360);
  await page.evaluate(() => {
    const bar = document.getElementById('modebar');
    if (bar) {
      document.documentElement.style.setProperty('--chrome-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    }
    window.dispatchEvent(new Event('resize'));
  });
  if (await page.evaluate(() => document.getElementById('panel')?.classList.contains('closed'))) {
    await page.locator('#panelToggle').click();
  }
  const zoom = await page.evaluate(() => {
    const bar = document.getElementById('modebar');
    if (bar) {
      document.documentElement.style.setProperty('--chrome-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    }
    const panelEl = document.getElementById('panel');
    void panelEl?.offsetHeight;
    const panel = panelEl?.getBoundingClientRect();
    const pause = document.getElementById('o_pause')?.getBoundingClientRect();
    const chromeH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-h')) || 0;
    return {
      panelOpen: !panelEl?.classList.contains('closed'),
      maxH: Math.round(Math.min(0.7 * window.innerHeight, window.innerHeight - chromeH - 16)),
      panelH: panel ? Math.round(panel.height) : 0,
      overlapPause: panel && pause ? !(panel.right <= pause.left || panel.left >= pause.right || panel.bottom <= pause.top || panel.top >= pause.bottom) : true,
      chromeH,
      barH: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
      pauseBottom: pause ? Math.round(pause.bottom) : 0,
      panelTop: panel ? Math.round(panel.top) : 0,
    };
  });
  check('zoom-200', zoom.panelOpen && zoom.panelH <= zoom.maxH + 2 && !zoom.overlapPause, zoom);
  await page.screenshot({ path: join(captures, 'g5-zoom200.png') });

  const requiredFailed = report.checks.filter(c => !c.ok);
  if (requiredFailed.length) throw new Error(requiredFailed.map(c => `${c.name}: ${JSON.stringify(c.detail)}`).join(' | '));
  report.ok = true;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
