#!/usr/bin/env node
/** C8 follow-up: G21 gaps only. Not isolated p95. Not G14 reds. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
const executablePath = process.argv[3] || chromium.executablePath();
const report = {
  ticket: 'C8-followup',
  model: 'grok-4.6',
  startedAt: new Date().toISOString(),
  base,
  executablePath,
  node: process.version,
  checks: [],
  errors: [],
  concurrentServersNote: 'p95 isolé non rejoué : autres projets Portly en cours, non arrêtés',
};
function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${JSON.stringify(detail)}`);
}
async function waitReady(page) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return window.__bootState?.phase === 'error' || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout: 60_000 });
}
async function closeLibrary(page) {
  await page.evaluate(() => {
    const dlg = document.getElementById('libraryDialog');
    if (dlg instanceof HTMLDialogElement && dlg.open) dlg.close();
  });
}

let browser;
try {
  browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  report.adapter = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    const info = adapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });
  if (await page.locator('#boot3d').isVisible().catch(() => false)) await page.locator('#boot3d').click();
  await waitReady(page);
  await page.evaluate(() => localStorage.removeItem('water2d.library.v1'));

  const before = await page.evaluate(() => document.getElementById('insp_pick')?.options.length ?? 0);
  await page.locator('#addBtn').click();
  await page.locator('#addMenu button[data-tool="duck"]').click();
  const box = await page.locator('#c').boundingBox();
  if (box) await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.42);
  await page.waitForFunction(n => (document.getElementById('insp_pick')?.options.length ?? 0) > n, before);
  await page.locator('[data-tool="select"]').click();
  const selectOn = await page.evaluate(() => document.querySelector('[data-tool="select"]')?.classList.contains('active'));
  check('select-tool', selectOn === true, { selectOn });
  const afterAdd = await page.evaluate(() => document.getElementById('insp_pick')?.options.length ?? 0);
  const undoEnabled = await page.evaluate(() => !document.getElementById('o_undo')?.disabled);
  check('undo-enabled-after-add', undoEnabled && afterAdd > before, { before, afterAdd, undoEnabled });
  await page.locator('#o_undo').click();
  await page.waitForFunction(n => (document.getElementById('insp_pick')?.options.length ?? 0) <= n, before);
  const afterUndo = await page.evaluate(() => document.getElementById('insp_pick')?.options.length ?? 0);
  check('object-undo', afterUndo <= before, { afterUndo, before });
  await page.locator('#o_redo').click();
  await page.waitForFunction(n => (document.getElementById('insp_pick')?.options.length ?? 0) > n, before);
  const afterRedo = await page.evaluate(() => document.getElementById('insp_pick')?.options.length ?? 0);
  check('object-redo', afterRedo > before, { afterRedo, before });
  await page.screenshot({ path: join(captures, 'undo-redo.png') });

  await page.locator('#o_library').click();
  await page.waitForFunction(() => document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open);
  await page.locator('#libraryTitle').fill('C8 followup');
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1);
  const stored = await page.evaluate(() => localStorage.getItem('water2d.library.v1'));
  await page.locator('#libraryTitle').fill('C8 quota');
  await page.evaluate(() => {
    window.__c8SetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'water2d.library.v1') throw new DOMException('injected quota', 'QuotaExceededError');
      return window.__c8SetItem.call(this, key, value);
    };
  });
  await page.locator('#libraryRename').click();
  const quotaRename = await page.locator('#libraryStatus').innerText();
  const afterQuotaRename = await page.evaluate(() => localStorage.getItem('water2d.library.v1'));
  check('quota-rename', /plein/i.test(quotaRename) && afterQuotaRename === stored, { quotaRename });
  await page.locator('#libraryRemove').click();
  const quotaRemove = await page.locator('#libraryStatus').innerText();
  const afterQuotaRemove = await page.evaluate(() => localStorage.getItem('water2d.library.v1'));
  check('quota-remove', /plein/i.test(quotaRemove) && afterQuotaRemove === stored, { quotaRemove });
  await page.screenshot({ path: join(captures, 'library-quota.png') });
  await page.evaluate(() => {
    Storage.prototype.setItem = window.__c8SetItem;
    delete window.__c8SetItem;
  });
  await closeLibrary(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (await page.locator('#boot3d').isVisible().catch(() => false)) await page.locator('#boot3d').click();
  await waitReady(page);
  const persisted = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('water2d.library.v1') || 'null'); }
    catch { return null; }
  });
  check('library-reload', persisted?.entries?.length === 1
    && JSON.parse(persisted.entries[0].document).title === 'C8 followup', persisted);
  report.ok = report.errors.length === 0;
  await context.close();
} catch (error) {
  report.errors.push(String(error?.stack || error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'followup-proofs.json'), JSON.stringify(report, null, 2));
  await browser?.close();
}
console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, errors: report.errors }, null, 2));
if (!report.ok) process.exitCode = 1;
