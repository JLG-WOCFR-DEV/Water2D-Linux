#!/usr/bin/env node
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const output = 'docs/reviews/2026-09-12-g21';
const captures = join(output, 'captures');
mkdirSync(captures, { recursive: true });
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
const executablePath = process.argv[3] || chromium.executablePath();

function sha(path) {
  if (!existsSync(path)) return null;
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

const report = {
  ticket: 'G21',
  model: 'grok-4.6',
  effort: 'low',
  startedAt: new Date().toISOString(),
  base,
  executablePath,
  node: process.version,
  hashes: {
    distIndex: sha('dist/index.html'),
    previewJpg: sha('dist/assets/boot/bassin-preview.jpg'),
    indexHtml: sha('index.html'),
    panel: sha('src/panel.ts'),
    libraryBar: sha('src/sceneLibraryBar.ts'),
    workshopDialog: sha('src/workshopDialog.ts'),
    numericField: sha('src/numericField.ts'),
    boot: sha('src/boot.ts'),
  },
  checks: [],
  errors: [],
  cases: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${JSON.stringify(detail)}`);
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
    throw new Error(`unhealthy ${JSON.stringify(health)}`);
  }
  return health;
}

let browser;
try {
  browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
  report.browser = browser.version();

  for (const mode of ['3d', '2d', 'flex']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const entry = { mode, errors: [] };
    page.on('pageerror', error => entry.errors.push(error.message));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    if (mode === '3d') {
      entry.adapter = await page.evaluate(async () => {
        const adapter = await navigator.gpu?.requestAdapter();
        const info = adapter?.info;
        return info ? { vendor: info.vendor, architecture: info.architecture } : null;
      });
      report.adapter = entry.adapter;
      await page.screenshot({ path: join(captures, 'home.png') });
    }
    await page.locator(mode === '3d' ? '#boot3d' : mode === '2d' ? '#boot2d' : '#bootflex').click();
    entry.health = await waitReady(page);
    const canvas = page.locator('#c');
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.45);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5, { steps: 6 });
      await page.mouse.up();
    }
    await page.locator('#addBtn').click();
    await page.locator('#addMenu button[data-tool="duck"]').click();
    if (box) await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.locator('#camRecenter').click();
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false);
    entry.described = await page.evaluate(() => document.getElementById('c')?.getAttribute('aria-describedby'));
    check(`${mode}-describedby`, entry.described === 'sceneSummary', entry.described);
    check(`${mode}-pageerror`, entry.errors.length === 0, entry.errors);
    await page.screenshot({ path: join(captures, `${mode}-desktop.png`) });
    report.cases.push(entry);
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  if (await page.locator('#boot3d').isVisible().catch(() => false)) await page.locator('#boot3d').click();
  await waitReady(page);
  await page.evaluate(() => localStorage.removeItem('water2d.library.v1'));

  await page.locator('#helpBtn').click();
  const help = await page.evaluate(() => document.getElementById('helpDialog') instanceof HTMLDialogElement
    && document.getElementById('helpDialog').open);
  check('help-modal', help, { help });
  await page.keyboard.press('Escape');

  const panelClosed = await page.evaluate(() => document.getElementById('panel')?.classList.contains('closed'));
  if (panelClosed) await page.locator('#panelToggle').click();
  const volume = page.locator('#o_audioVol').locator('xpath=..').locator('input.num-field');
  await volume.fill('41');
  await volume.press('Enter');
  const snapped = await page.evaluate(() => ({
    range: document.getElementById('o_audioVol')?.value,
    field: document.getElementById('o_audioVol')?.parentElement?.querySelector('input.num-field')?.value,
  }));
  check('volume-41-40', snapped.range === '40' && snapped.field === '40', snapped);

  await page.locator('#o_library').click();
  await page.waitForFunction(() => document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open);
  const emptyDis = await page.evaluate(() => ['libraryOpen', 'libraryDup', 'libraryRename', 'libraryRemove']
    .every(id => document.getElementById(id)?.disabled));
  check('library-empty-disabled', emptyDis, { emptyDis });
  await page.locator('#libraryTitle').fill('G21 copie');
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1);
  await page.locator('#libraryRename').click();
  await page.locator('#libraryRemove').click();
  const afterRemove = await page.evaluate(() => window.__sceneLibrary?.());
  check('library-remove', afterRemove?.trash === true && afterRemove?.total === 0, afterRemove);
  await page.locator('#libraryUndo').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1);
  await page.locator('#libraryCapture').click();
  await page.waitForFunction(() => window.__lastPngCapture?.width === 1280);
  const png = await page.evaluate(() => window.__lastPngCapture);
  check('png-1280x720', png?.width === 1280 && png?.height === 720 && png?.png === true, png);
  await page.keyboard.press('Escape');
  await context.close();

  for (const vp of [
    { name: 'phone-320', width: 320, height: 568 },
    { name: 'phone-390', width: 390, height: 844 },
    { name: 'landscape-568', width: 568, height: 320 },
    { name: 'desktop-1280', width: 1280, height: 720 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
    if (await p.locator('#boot3d').isVisible().catch(() => false)) await p.locator('#boot3d').click();
    await waitReady(p);
    await p.waitForFunction(() => (window.__gpuHealth?.()?.completedFrameCount || 0) >= 8);
    const chrome = await p.evaluate(() => {
      const bar = document.getElementById('modebar')?.getBoundingClientRect();
      return { barH: Math.round(bar?.height || 0), scene: (innerHeight - (bar?.height || 0)) / innerHeight };
    });
    check(`${vp.name}-chrome`, vp.width >= 1100 || chrome.barH <= 168, chrome);
    await p.screenshot({ path: join(captures, `${vp.name}.png`) });
    await ctx.close();
  }

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(String(error?.stack || error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(output, 'browser.json'), JSON.stringify(report, null, 2));
  await browser?.close();
}
console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, errors: report.errors }, null, 2));
if (!report.ok) process.exitCode = 1;
