import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';
const url = `${base}/?mode=3d&renderer=heightfield`;

const statusOf = () => {
  const toast = document.getElementById('sceneFileStatus');
  const lib = window.__sceneLibrary?.();
  const doc = window.__sceneDocument?.();
  const cap = window.__lastPngCapture;
  const info = window.__gpuAdapter?.info;
  return {
    toast: toast?.textContent ?? '',
    library: lib ?? null,
    title: doc && typeof doc === 'object' && 'title' in doc ? doc.title : null,
    capture: cap
      ? { width: cap.width, height: cap.height, bytes: cap.bytes, png: cap.png, withUi: cap.withUi }
      : null,
    captureError: window.__lastCaptureError ?? null,
    adapter: info ? { vendor: info.vendor, architecture: info.architecture } : null,
    mode: window.__gpuHealth?.()?.mode ?? window.__bootState?.mode ?? null,
    frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
  };
};

async function waitBoot(page, mode) {
  const boot = await page.waitForFunction((want) => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    const bootMode = window.__bootState?.mode;
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    const matches = !want
      || (want === '2d' && (h?.mode === '2d' || bootMode === '2d'))
      || (want === '3d' && (h?.mode === '3d-pbf' || h?.mode === '3d-flex' || bootMode === 'pbf' || bootMode === 'flex'));
    if (h && h.completedFrameCount > 0 && matches) {
      return { ok: true, frames: h.completedFrameCount, mode: h.mode ?? bootMode };
    }
    return false;
  }, mode, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot ' + JSON.stringify(first));
  return first;
}

async function openLibrary(page) {
  const libraryBtn = page.locator('#o_library');
  if (!(await libraryBtn.isVisible())) {
    const more = page.locator('#modebarMore');
    if (await more.isVisible()) await more.click();
  }
  await page.evaluate(() => document.getElementById('o_library')?.click());
  await page.waitForFunction(() => window.__sceneLibrary?.()?.open === true, null, { timeout: 10_000 });
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

try {
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('a17-4-once')) {
        sessionStorage.setItem('a17-4-once', '1');
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('water2d.')) localStorage.removeItem(key);
        }
      }
    } catch { /* ignore */ }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitBoot(page, '3d');

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  await openLibrary(page);
  await page.locator('#libraryTitle').fill('A17-4 copie');
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1, null, { timeout: 20_000 });
  const afterSave = await page.evaluate(statusOf);
  await page.screenshot({ path: join(out, 'captures', '01-saved.png'), animations: 'disabled' });

  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 }).catch(() => null);
  await page.locator('#libraryCapture').click();
  await page.waitForFunction(() => window.__lastPngCapture || window.__lastCaptureError, null, { timeout: 20_000 });
  const download = await downloadPromise;
  if (download) await download.saveAs(join(out, 'captures', '03-scene.png'));
  const afterCapture = await page.evaluate(statusOf);

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitBoot(page, '3d');
  await openLibrary(page);
  const afterReload = await page.evaluate(statusOf);
  await page.locator('.library-row').first().click();
  await page.locator('#libraryOpen').click();
  await page.waitForFunction(() => {
    const doc = window.__sceneDocument?.();
    return !!(doc && typeof doc === 'object' && doc.title === 'A17-4 copie');
  }, null, { timeout: 10_000 });
  const afterOpen = await page.evaluate(statusOf);
  await page.screenshot({ path: join(out, 'captures', '02-reload-open.png'), animations: 'disabled' });

  await page.locator('#mode2d').click();
  await waitBoot(page, '2d');
  await openLibrary(page);
  const after2d = await page.evaluate(statusOf);
  await page.screenshot({ path: join(out, 'captures', '04-mode-2d.png'), animations: 'disabled' });

  let early = { ok: false, error: 'not-run' };
  const earlyPage = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  earlyPage.setDefaultTimeout(15_000);
  try {
    await earlyPage.goto(url, { waitUntil: 'domcontentloaded' });
    await earlyPage.evaluate(() => document.getElementById('o_library')?.click());
    await earlyPage.locator('#libraryCapture').click({ timeout: 5_000 });
    await earlyPage.waitForFunction(() => window.__lastPngCapture || window.__lastCaptureError, null, { timeout: 12_000 });
    early = await earlyPage.evaluate(() => ({
      ok: true,
      capture: window.__lastPngCapture
        ? { width: window.__lastPngCapture.width, height: window.__lastPngCapture.height, png: window.__lastPngCapture.png, bytes: window.__lastPngCapture.bytes }
        : null,
      error: window.__lastCaptureError ?? null,
      frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
    }));
  } catch (error) {
    early = { ok: false, error: String(error) };
  } finally {
    await earlyPage.close();
  }

  const report = {
    date: '2026-09-18',
    lot: 'A17-4',
    url,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    userAgent: await page.evaluate(() => navigator.userAgent),
    adapter: afterSave.adapter || afterOpen.adapter,
    afterSave,
    afterCapture,
    afterReload,
    afterOpen,
    after2d,
    earlyCapture: early,
    delayedAbortInjected: false,
    verdict: {
      saved: afterSave.library?.total === 1 && afterSave.library?.titles?.includes('A17-4 copie'),
      reloadKept: afterReload.library?.titles?.includes('A17-4 copie'),
      opened: afterOpen.title === 'A17-4 copie',
      png: afterCapture.capture?.width === 1280 && afterCapture.capture?.height === 720 && afterCapture.capture?.png === true,
      twoDFilters3d: after2d.library?.mode === '2d' && after2d.library?.count === 0 && after2d.library?.total === 1,
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('OK', JSON.stringify({ verdict: report.verdict, early: report.earlyCapture, adapter: report.adapter }));
  }
} catch (error) {
  await page.screenshot({ path: join(out, 'captures', 'fail.png'), animations: 'disabled' }).catch(() => {});
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
