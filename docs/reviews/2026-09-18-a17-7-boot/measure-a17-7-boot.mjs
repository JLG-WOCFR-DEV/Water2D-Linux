import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';
const modes = [
  { id: '2d', url: `${base}/?mode=2d` },
  { id: '3d', url: `${base}/?mode=3d` },
  { id: 'flex', url: `${base}/?mode=flex` },
];

async function setCacheDisabled(page, disabled) {
  const client = await page.context().newCDPSession(page);
  await client.send('Network.setCacheDisabled', { cacheDisabled: disabled });
  return client;
}

async function measureOnce(browser, spec, { cacheDisabled, label }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  await setCacheDisabled(page, cacheDisabled);
  await page.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  const wall0 = Date.now();
  await page.goto(spec.url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && phase === 'running') {
      const info = window.__gpuAdapter?.info;
      return {
        ok: true,
        mode: h.mode,
        renderer: h.rendererKind,
        frames: h.completedFrameCount,
        firstFrameMs: h.firstFrameMs,
        healthElapsedMs: h.elapsedMs,
        particles: h.particleCount,
        adapter: info ? { vendor: info.vendor, architecture: info.architecture } : null,
        bootStartedAt: window.__bootState?.startedAt ?? null,
        now: performance.now(),
      };
    }
    return false;
  }, null, { timeout: 90_000 });
  const gpu = await boot.jsonValue();
  const wallMs = Date.now() - wall0;
  if (!gpu.ok) {
    await page.screenshot({ path: join(out, 'captures', `${label}-fail.png`), animations: 'disabled' }).catch(() => {});
    await context.close();
    throw new Error(label + ' ' + JSON.stringify(gpu));
  }
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource')
      .map((r) => ({
        name: String(r.name).split('/').pop(),
        duration: Math.round(r.duration),
        transfer: r.transferSize ?? 0,
        encoded: r.encodedBodySize ?? 0,
      }))
      .filter((r) => r.duration >= 15 || r.transfer >= 8_000 || r.encoded >= 8_000)
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 12);
    return {
      nav: nav ? {
        type: nav.type,
        transferSize: nav.transferSize,
        responseEnd: Math.round(nav.responseEnd),
        domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
        loadEventEnd: Math.round(nav.loadEventEnd),
      } : null,
      resources,
      userAgent: navigator.userAgent,
    };
  });
  await page.screenshot({ path: join(out, 'captures', `${label}.png`), animations: 'disabled' });
  await context.close();
  return {
    label,
    mode: spec.id,
    cacheDisabled,
    wallMs,
    gpuFirstFrameMs: gpu.firstFrameMs,
    healthElapsedMs: gpu.healthElapsedMs,
    bootToNowMs: gpu.bootStartedAt == null ? null : Math.round(gpu.now - gpu.bootStartedAt),
    renderer: gpu.renderer,
    gpuMode: gpu.mode,
    particles: gpu.particles,
    frames: gpu.frames,
    adapter: gpu.adapter,
    ...timing,
  };
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});

try {
  const rows = [];
  for (const spec of modes) {
    rows.push(await measureOnce(browser, spec, { cacheDisabled: true, label: `${spec.id}-cold` }));
    rows.push(await measureOnce(browser, spec, { cacheDisabled: false, label: `${spec.id}-warm` }));
    rows.push(await measureOnce(browser, spec, { cacheDisabled: false, label: `${spec.id}-warm2` }));
  }
  const report = {
    date: '2026-09-18',
    lot: 'A17-7-boot',
    url: base,
    viewport: { width: 1280, height: 720, dpr: 1 },
    browser: 'Chromium headed (Playwright channel=chrome)',
    note: 'firstFrameMs = horloge GPU depuis le début de main/main3d, pas le p95 C3. wallMs inclut goto Playwright.',
    rows,
  };
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('OK', JSON.stringify(rows.map((r) => ({
    label: r.label,
    wallMs: r.wallMs,
    gpuFirstFrameMs: r.gpuFirstFrameMs,
    bootToNowMs: r.bootToNowMs,
    renderer: r.renderer,
  }))));
} catch (error) {
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
