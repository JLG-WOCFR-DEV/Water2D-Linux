import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';
const url = `${base}/?mode=3d`;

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

  const beforeBar = await page.evaluate(() => ({
    phase: window.__bootState?.phase ?? null,
    frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
    library: !!window.__sceneLibrary,
  }));

  await page.waitForFunction(() => !!window.__sceneLibrary, null, { timeout: 90_000 });
  const atBar = await page.evaluate(() => ({
    phase: window.__bootState?.phase ?? null,
    frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
    fatal: window.__gpuHealth?.()?.fatalGpuError ?? null,
    renderer: window.__gpuHealth?.()?.rendererKind ?? null,
    adapter: (() => {
      const info = window.__gpuAdapter?.info;
      return info ? { vendor: info.vendor, architecture: info.architecture } : null;
    })(),
  }));

  await page.evaluate(() => {
    document.getElementById('o_library')?.click();
    document.getElementById('libraryCapture')?.click();
  });
  const afterClick = await page.evaluate(() => ({
    toast: document.getElementById('sceneFileStatus')?.textContent ?? '',
    busy: window.__sceneLibrary?.()?.busy ?? null,
    frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
  }));

  const settled = await page.waitForFunction(() => {
    const toast = document.getElementById('sceneFileStatus')?.textContent ?? '';
    if (window.__lastPngCapture || window.__lastCaptureError) return true;
    if (toast && !/en cours/i.test(toast)) return true;
    return false;
  }, null, { timeout: 12_000 }).then(() => 'settled').catch(() => 'timeout');

  const result = await page.evaluate(() => {
    const cap = window.__lastPngCapture;
    return {
      toast: document.getElementById('sceneFileStatus')?.textContent ?? '',
      error: window.__lastCaptureError ?? null,
      capture: cap
        ? { width: cap.width, height: cap.height, bytes: cap.bytes, png: cap.png, withUi: cap.withUi }
        : null,
      frames: window.__gpuHealth?.()?.completedFrameCount ?? 0,
      phase: window.__bootState?.phase ?? null,
    };
  });
  await page.screenshot({ path: join(out, 'captures', '01-early-capture.png'), animations: 'disabled' });

  const report = {
    date: '2026-09-19',
    lot: 'A17-4-early',
    url,
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter: atBar.adapter,
    beforeBar,
    atBar,
    afterClick,
    result,
    delayedAbortInjected: false,
    settled,
    verdict: {
      barBeforeLoopFrame: atBar.frames === 0,
      noFakeSuccess: !(result.toast.includes('PNG') && result.capture && result.capture.png !== true),
      finished: settled === 'settled',
    },
  };
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('OK', JSON.stringify({
    atBarFrames: atBar.frames,
    toast: result.toast,
    error: result.error,
    capture: result.capture,
    verdict: report.verdict,
    adapter: report.adapter,
  }));
} catch (error) {
  await page.screenshot({ path: join(out, 'captures', 'fail.png'), animations: 'disabled' }).catch(() => {});
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
