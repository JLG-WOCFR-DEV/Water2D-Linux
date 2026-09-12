import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const output = 'docs/reviews/2026-09-12-bilan';
const captures = join(output, 'captures');
mkdirSync(captures, { recursive: true });
const base = process.argv[2] || 'http://127.0.0.1:4186';
const executablePath = process.argv[3] || chromium.executablePath();
const report = { base, executablePath, node: process.version, startedAt: new Date().toISOString(),
  indexSha256: createHash('sha256').update(readFileSync('dist/index.html')).digest('hex'), cases: [] };
const browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu'] });
report.browser = browser.version();
try {
  for (const mode of ['3d', '2d', 'flex']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const entry = { mode, errors: [], resources: [] };
    page.on('pageerror', error => entry.errors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(base) && /assets\/.*\.js/.test(response.url())) entry.resources.push(response.url());
    });
    try {
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      entry.adapter = await page.evaluate(async () => {
        const adapter = await navigator.gpu?.requestAdapter();
        const info = adapter?.info;
        return info ? { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description } : null;
      });
      if (mode === '3d') await page.screenshot({ path: join(captures, 'home.png') });
      await page.locator(mode === '3d' ? '#boot3d' : mode === '2d' ? '#boot2d' : '#bootflex').click();
      await page.waitForFunction(() => {
        const h = window.__gpuHealth?.();
        return window.__bootState?.phase === 'error' || h?.fatalGpuError || h?.rendererError || h?.simulationError
          || (h?.ready && h.completedFrameCount >= 4);
      }, null, { timeout: 60_000 });
      entry.health = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.() }));
      const h = entry.health.gpu;
      if (entry.health.boot?.phase !== 'running' || !h?.ready || !(h.particleCount > 0) || h.fatalGpuError || h.rendererError || h.simulationError) {
        throw new Error('Runtime did not reach healthy running state');
      }
      await page.locator('#o_pause').click();
      await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
      entry.paused = true;
      await page.screenshot({ path: join(captures, `${mode}-desktop.png`) });
      if (mode === '3d') {
        await page.locator('#o_library').click();
        await page.waitForFunction(() => !document.getElementById('libraryDialog').hidden);
        entry.emptyLibrary = await page.evaluate(() => ['libraryOpen', 'libraryDup', 'libraryRename', 'libraryRemove']
          .map(id => ({ id, disabled: document.getElementById(id).disabled })));
        await page.screenshot({ path: join(captures, 'library.png') });
        await page.locator('#libraryClose').click();
        await page.setViewportSize({ width: 390, height: 844 });
        entry.mobile = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
          modebarHeight: document.getElementById('modebar').getBoundingClientRect().height }));
        await page.screenshot({ path: join(captures, '3d-mobile.png') });
      }
      entry.ok = entry.errors.length === 0;
    } catch (error) {
      entry.ok = false;
      entry.failure = String(error);
      entry.lastState = await page.evaluate(() => ({ boot: window.__bootState, gpu: window.__gpuHealth?.(),
        message: document.getElementById('loadMessage')?.textContent, log: window.__getLog?.() })).catch(() => null);
      await page.screenshot({ path: join(captures, `${mode}-failure.png`), timeout: 10_000 }).catch(() => {});
    } finally {
      report.cases.push(entry);
      writeFileSync(join(output, 'browser-smoke.json'), JSON.stringify(report, null, 2) + '\n');
      await context.close();
    }
  }
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.ok = report.cases.length === 3 && report.cases.every(entry => entry.ok);
  writeFileSync(join(output, 'browser-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, cases: report.cases.map(entry => ({ mode: entry.mode, ok: entry.ok, failure: entry.failure })) }));
}
if (!report.ok) process.exitCode = 1;
