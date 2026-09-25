import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';

async function waitMode(page, want) {
  const boot = await page.waitForFunction((target) => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    const mode = h?.mode ?? window.__bootState?.mode;
    const match = target === '2d'
      ? mode === '2d'
      : target === 'flex'
        ? mode === '3d-flex' || window.__bootState?.mode === 'flex'
        : mode === '3d-pbf' || window.__bootState?.mode === 'pbf';
    if (h && h.completedFrameCount > 0 && match) {
      return { ok: true, mode, frames: h.completedFrameCount, renderer: h.rendererKind };
    }
    return false;
  }, want, { timeout: 90_000 });
  const value = await boot.jsonValue();
  if (!value.ok) throw new Error(want + ' ' + JSON.stringify(value));
  return value;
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
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  const home = await page.locator('#boot-title').textContent();
  await page.screenshot({ path: join(out, 'captures', '01-home.png'), animations: 'disabled' });
  await page.locator('#boot3d').click();
  const pbf = await waitMode(page, '3d');
  await page.screenshot({ path: join(out, 'captures', '02-3d.png'), animations: 'disabled' });
  await page.locator('#mode2d').click();
  const two = await waitMode(page, '2d');
  await page.screenshot({ path: join(out, 'captures', '03-2d.png'), animations: 'disabled' });
  await page.locator('#modeflex').click();
  const flex = await waitMode(page, 'flex');
  await page.screenshot({ path: join(out, 'captures', '04-flex.png'), animations: 'disabled' });
  const adapter = await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });
  const indexJs = await page.evaluate(() => {
    const s = document.querySelector('script[src*="assets/index-"]');
    return s ? s.getAttribute('src') : null;
  });
  const report = {
    date: '2026-09-18',
    lot: 'A17-6',
    url: base,
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter,
    indexJs,
    home,
    pbf,
    two,
    flex,
    verdict: {
      home: /eau/i.test(home || ''),
      pbf: pbf.mode === '3d-pbf',
      two: two.mode === '2d',
      flex: flex.mode === '3d-flex',
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else console.log('OK', JSON.stringify({ verdict: report.verdict, adapter, indexJs }));
} catch (error) {
  await page.screenshot({ path: join(out, 'captures', 'fail.png'), animations: 'disabled' }).catch(() => {});
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
