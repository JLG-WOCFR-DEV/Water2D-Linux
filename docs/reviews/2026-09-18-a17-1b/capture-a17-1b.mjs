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
  const live = document.getElementById('actionStatus');
  const lib = document.getElementById('libraryStatus');
  const h = window.__gpuHealth?.();
  return {
    toast: toast?.textContent ?? '',
    live: live?.textContent ?? '',
    library: lib?.textContent ?? '',
    toastDisplay: toast ? getComputedStyle(toast).display : null,
    mode: h?.mode ?? null,
    adapter: (() => {
      const info = window.__gpuAdapter?.info;
      return info ? { vendor: info.vendor, architecture: info.architecture } : null;
    })(),
  };
};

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
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') {
      return { ok: true, frames: h.completedFrameCount };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  await page.locator('#o_library').click();
  await page.locator('#libraryTitle').fill('A17-1b copie');
  const saveStarted = Date.now();
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => {
    const t = document.getElementById('sceneFileStatus')?.textContent ?? '';
    return t.includes('bibliothèque') || t.includes('plein') || t.includes('impossible');
  }, null, { timeout: 20_000 });
  const afterSave = await page.evaluate(statusOf);
  await page.screenshot({ path: join(out, 'captures', '01-toast-3d.png'), animations: 'disabled' });

  await page.locator('#libraryClose').click();
  await page.locator('#mode2d').click();
  const two = await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    const phase = window.__bootState?.phase;
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.mode === '2d') return { ok: true };
    return false;
  }, null, { timeout: 90_000 });
  const twoReady = await two.jsonValue();
  if (!twoReady.ok) throw new Error('2d: ' + JSON.stringify(twoReady));
  const after2d = await page.evaluate(statusOf);
  await page.screenshot({ path: join(out, 'captures', '02-after-2d.png'), animations: 'disabled' });

  const elapsedMs = Date.now() - saveStarted;
  const report = {
    date: '2026-09-18',
    lot: 'A17-1b',
    url,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    userAgent: await page.evaluate(() => navigator.userAgent),
    adapter: afterSave.adapter || after2d.adapter,
    elapsedMsAfterSaveBefore2dCheck: elapsedMs,
    afterSave,
    after2d,
    verdict: {
      savedToast: /bibliothèque/.test(afterSave.toast),
      toastCleared: after2d.toast === '',
      oldSuccessGoneFromLive: !/bibliothèque/.test(after2d.live),
      switchedBeforeExpire: elapsedMs < 4000,
      mode2d: after2d.mode === '2d',
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('OK', JSON.stringify(report.verdict));
  }
} finally {
  await browser.close();
}
