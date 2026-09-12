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
const report = {
  ticket: 'G19', model: 'grok-4.6', effort: 'medium', ok: false,
  startedAt: new Date().toISOString(), base, executablePath, checks: [], errors: [],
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

let browser;
try {
  browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  if (await page.locator('#boot3d').isVisible().catch(() => false)) await page.locator('#boot3d').click();
  await waitReady(page);
  await page.evaluate(() => localStorage.removeItem('water2d.library.v1'));
  await page.locator('#o_library').click();
  await page.waitForFunction(() => document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open);

  const empty = await page.evaluate(() => ({
    save: document.getElementById('librarySave')?.textContent,
    capture: document.getElementById('libraryCapture')?.textContent,
    captureUi: document.getElementById('libraryCaptureUi')?.textContent,
    lead: document.getElementById('libraryLead')?.textContent,
    count: document.getElementById('libraryCount')?.textContent,
    openDis: document.getElementById('libraryOpen')?.disabled,
    dupDis: document.getElementById('libraryDup')?.disabled,
    renameDis: document.getElementById('libraryRename')?.disabled,
    removeDis: document.getElementById('libraryRemove')?.disabled,
  }));
  check('labels', empty.save?.includes('Ajouter une copie') && empty.capture?.includes('Image du bassin')
    && empty.captureUi?.includes('Avec titre et légende') && empty.lead?.includes('sans l’état instantané'), empty);
  check('empty-disabled', empty.openDis && empty.dupDis && empty.renameDis && empty.removeDis, empty);
  check('count-total', empty.count?.startsWith('0 / 12 au total'), empty);
  await page.screenshot({ path: join(captures, 'library-empty.png') });

  await page.locator('#libraryTitle').fill('Canard du soir');
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1);
  const saved = await page.evaluate(() => ({
    lib: window.__sceneLibrary?.(),
    openDis: document.getElementById('libraryOpen')?.disabled,
    count: document.getElementById('libraryCount')?.textContent,
    status: document.getElementById('libraryStatus')?.textContent,
  }));
  check('saved-selects', saved.lib?.total === 1 && saved.lib?.selected && saved.openDis === false, saved);
  await page.screenshot({ path: join(captures, 'library-saved.png') });

  await page.locator('#libraryDup').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 2);
  const dup = await page.evaluate(() => window.__sceneLibrary?.());
  check('duplicate', dup?.total === 2 && dup?.count === 2, dup);

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !(document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open));
  await page.locator('#mode2d').click();
  await waitReady(page);
  await page.locator('#o_library').click();
  await page.waitForFunction(() => document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open);
  const filtered = await page.evaluate(() => ({
    lib: window.__sceneLibrary?.(),
    count: document.getElementById('libraryCount')?.textContent,
    empty: document.querySelector('#libraryList .library-empty')?.textContent,
  }));
  check('filter-global-count', filtered.lib?.total === 2 && filtered.lib?.count === 0
    && filtered.count?.startsWith('2 / 12 au total') && filtered.empty?.includes('ailleurs'), filtered);
  await page.screenshot({ path: join(captures, 'library-filter.png') });
  report.ok = report.errors.length === 0;
  await context.close();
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
