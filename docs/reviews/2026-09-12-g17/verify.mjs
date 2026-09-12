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
  ticket: 'G17',
  model: 'grok-4.6',
  effort: 'high',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  executablePath,
  checks: [],
  errors: [],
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
  if (health.boot?.phase !== 'running' || !health.gpu?.ready) throw new Error(JSON.stringify(health));
  return health;
}

async function openSecondaryIfNeeded(page) {
  const visible = await page.locator('#helpBtn').isVisible();
  if (!visible) {
    await page.locator('#modebarMore').click();
    await page.locator('#helpBtn').waitFor({ state: 'visible' });
  }
}

let browser;
try {
  browser = await chromium.launch({
    executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  if (await page.locator('#boot3d').isVisible().catch(() => false)) await page.locator('#boot3d').click();
  await waitReady(page);
  await openSecondaryIfNeeded(page);

  await page.locator('#helpBtn').click();
  const helpOpen = await page.evaluate(() => {
    const dlg = document.getElementById('helpDialog');
    return {
      tag: dlg?.tagName,
      open: dlg instanceof HTMLDialogElement ? dlg.open : false,
      active: document.activeElement?.id || document.activeElement?.tagName,
      inside: !!document.activeElement?.closest('#helpDialog'),
    };
  });
  check('help-native-dialog', helpOpen.tag === 'DIALOG' && helpOpen.open && helpOpen.inside, helpOpen);
  await page.screenshot({ path: join(captures, 'help-open.png') });

  const tabCycle = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    tabCycle.push(await page.evaluate(() => ({
      id: document.activeElement?.id,
      inside: !!document.activeElement?.closest('#helpDialog'),
    })));
  }
  check('help-tab-trap', tabCycle.every(s => s.inside), tabCycle);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+Tab');
  const shiftInside = await page.evaluate(() => !!document.activeElement?.closest('#helpDialog'));
  check('help-shift-tab-trap', shiftInside, { active: await page.evaluate(() => document.activeElement?.id) });

  const objectsBefore = await page.evaluate(() => document.getElementById('insp_pick')?.options.length ?? 0);
  await page.locator('#helpTitle').focus();
  await page.keyboard.press('Delete');
  await page.keyboard.press('KeyG');
  await page.keyboard.press('Space');
  const afterShortcuts = await page.evaluate(() => ({
    objects: document.getElementById('insp_pick')?.options.length ?? 0,
    paused: window.__gpuHealth?.()?.paused ?? null,
    helpOpen: document.getElementById('helpDialog') instanceof HTMLDialogElement
      && document.getElementById('helpDialog').open,
  }));
  check('help-shortcuts-blocked', afterShortcuts.objects === objectsBefore && afterShortcuts.helpOpen, afterShortcuts);

  await page.keyboard.press('Escape');
  const helpClosed = await page.evaluate(() => ({
    open: document.getElementById('helpDialog') instanceof HTMLDialogElement
      && document.getElementById('helpDialog').open,
    active: document.activeElement?.id,
  }));
  check('help-escape-restores', !helpClosed.open && (helpClosed.active === 'helpBtn' || helpClosed.active === 'modebarMore'), helpClosed);
  await page.locator('#helpBtn').click();
  await page.locator('#helpClose').click();
  const helpCloseBtn = await page.evaluate(() => document.getElementById('helpDialog') instanceof HTMLDialogElement
    && document.getElementById('helpDialog').open);
  check('help-close-button', !helpCloseBtn, { helpCloseBtn });

  await page.locator('#o_library').click();
  const libOpen = await page.evaluate(() => {
    const dlg = document.getElementById('libraryDialog');
    return {
      tag: dlg?.tagName,
      open: dlg instanceof HTMLDialogElement ? dlg.open : false,
      helpOpen: document.getElementById('helpDialog') instanceof HTMLDialogElement
        && document.getElementById('helpDialog').open,
      active: document.activeElement?.id,
      inside: !!document.activeElement?.closest('#libraryDialog'),
    };
  });
  check('library-native-dialog', libOpen.tag === 'DIALOG' && libOpen.open && !libOpen.helpOpen && libOpen.inside, libOpen);
  await page.screenshot({ path: join(captures, 'library-open.png') });
  const libTabs = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    libTabs.push(await page.evaluate(() => !!document.activeElement?.closest('#libraryDialog')));
  }
  check('library-tab-trap', libTabs.every(Boolean), libTabs);
  await page.keyboard.press('Escape');
  const libClosed = await page.evaluate(() => ({
    open: document.getElementById('libraryDialog') instanceof HTMLDialogElement
      && document.getElementById('libraryDialog').open,
    active: document.activeElement?.id,
  }));
  check('library-escape-restores', !libClosed.open && (libClosed.active === 'o_library' || libClosed.active === 'modebarMore'), libClosed);

  await page.locator('#addBtn').click();
  const menuOpen = await page.evaluate(() => !document.getElementById('addMenu')?.hidden);
  check('add-menu-open', menuOpen, { menuOpen });
  const first = await page.evaluate(() => document.activeElement?.getAttribute('data-tool'));
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => document.activeElement?.getAttribute('data-tool'));
  await page.keyboard.press('End');
  const last = await page.evaluate(() => document.activeElement?.getAttribute('data-tool'));
  await page.keyboard.press('Home');
  const home = await page.evaluate(() => document.activeElement?.getAttribute('data-tool'));
  check('add-menu-arrows', first === 'duck' && second === 'ball' && last === 'erase' && home === 'duck', { first, second, last, home });
  await page.screenshot({ path: join(captures, 'add-menu.png') });
  await page.keyboard.press('Escape');
  const menuClosed = await page.evaluate(() => ({
    hidden: document.getElementById('addMenu')?.hidden,
    active: document.activeElement?.id,
  }));
  check('add-menu-escape', menuClosed.hidden === true && menuClosed.active === 'addBtn', menuClosed);

  for (const sel of ['#mode2d', '#modeflex', '#mode3d']) {
    await openSecondaryIfNeeded(page);
    await page.locator(sel).click();
    await waitReady(page);
  }
  await openSecondaryIfNeeded(page);
  await page.locator('#o_library').click();
  const afterModes = await page.evaluate(() => ({
    open: document.getElementById('libraryDialog') instanceof HTMLDialogElement
      && document.getElementById('libraryDialog').open,
    mode: window.__sceneLibrary?.()?.mode,
  }));
  check('library-after-mode-changes', afterModes.mode === '3d', afterModes);
  await page.keyboard.press('Escape');
  const oneEscape = await page.evaluate(() => document.getElementById('libraryDialog') instanceof HTMLDialogElement
    && document.getElementById('libraryDialog').open);
  check('one-escape-after-modes', !oneEscape, { oneEscape });

  check('pageerror', pageErrors.length === 0, pageErrors);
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
