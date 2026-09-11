#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5298').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G13',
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

function pngMagic(buf) {
  return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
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
  check('home-c1', await page.locator('#boot3d').isVisible(), null);
  await page.screenshot({ path: join(captures, 'g13-home.png') });

  await page.locator('#boot3d').click();
  await waitReady(page);
  if (!(await page.evaluate(() => window.__gpuHealth?.()?.paused))) {
    await page.locator('#o_pause').click();
  }
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  const before = await page.evaluate(() => {
    const health = window.__gpuHealth?.();
    return { ticks: health?.physicsTicks ?? -1, time: health?.simulationElapsedTime ?? -1, paused: health?.paused ?? null };
  });
  await page.locator('#o_library').click();
  await page.waitForSelector('#libraryDialog:not([hidden])');
  await page.locator('#libraryTitle').fill('Atelier G13');
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.().titles ?? []).includes('Atelier G13'));
  const saved = await page.evaluate(() => window.__sceneLibrary?.());
  const afterSave = await page.evaluate(() => {
    const health = window.__gpuHealth?.();
    return { ticks: health?.physicsTicks ?? -1, time: health?.simulationElapsedTime ?? -1, paused: health?.paused ?? null };
  });
  check('save-without-tick', afterSave.paused === true && afterSave.ticks === before.ticks, { before, afterSave });
  check('library-saved', saved?.count === 1 && saved.titles.includes('Atelier G13'), saved);
  await page.screenshot({ path: join(captures, 'g13-library.png') });

  const pngPath = join(captures, 'g13-scene.png');
  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 }).catch(() => null);
  await page.locator('#libraryCapture').click();
  await page.waitForFunction(() => window.__lastPngCapture || window.__lastCaptureError, null, { timeout: 20_000 });
  const download = await downloadPromise;
  if (download) await download.saveAs(pngPath);
  else {
    const dataUrl = await page.evaluate(() => window.__lastPngCapture?.dataUrl ?? '');
    if (dataUrl.startsWith('data:image/png;base64,')) {
      writeFileSync(pngPath, Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64'));
    }
  }
  const { existsSync, readFileSync } = await import('node:fs');
  const png = existsSync(pngPath) ? readFileSync(pngPath) : Buffer.alloc(0);
  const last = await page.evaluate(() => {
    const cap = window.__lastPngCapture;
    return cap ? { width: cap.width, height: cap.height, bytes: cap.bytes, png: cap.png, withUi: cap.withUi, error: window.__lastCaptureError ?? null } : { error: window.__lastCaptureError ?? 'aucune capture' };
  });
  check('png-magic', pngMagic(png), { bytes: png.length, last });
  check('png-size', last?.width === 1280 && last?.height === 720 && last?.png === true, last);
  check('png-nonempty', png.length > 8000 && (last?.bytes ?? 0) > 8000, { file: png.length, last });

  await page.locator('#libraryClose').click();
  await page.goto(`${base}/?mode=3d`, { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.locator('#o_library').click();
  await page.waitForSelector('#libraryDialog:not([hidden])');
  const afterReload = await page.evaluate(() => window.__sceneLibrary?.());
  check('reload-keeps-scene', afterReload?.titles?.includes('Atelier G13'), afterReload);
  await page.screenshot({ path: join(captures, 'g13-reload.png') });

  await page.locator('.library-row').first().click();
  await page.locator('#libraryRemove').click();
  const removed = await page.evaluate(() => window.__sceneLibrary?.());
  check('remove-reversible', removed?.count === 0 && removed?.trash === true, removed);
  await page.locator('#libraryUndo').click();
  const restored = await page.evaluate(() => window.__sceneLibrary?.());
  check('undo-restore', restored?.titles?.includes('Atelier G13') && restored?.trash === false, restored);

  await page.locator('#libraryClose').click();
  await page.locator('#mode2d').click();
  await waitReady(page);
  await page.locator('#o_library').click();
  const filtered = await page.evaluate(() => window.__sceneLibrary?.());
  check('2d-filters-3d', filtered?.mode === '2d' && filtered?.count === 0, filtered);
  await page.screenshot({ path: join(captures, 'g13-2d.png') });

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter(c => c.ok).length;
  report.total = report.checks.length;
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  if (!report.ok) {
    console.error(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, passed: report.passed, total: report.total }, null, 2));
}
