import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const output = 'docs/reviews/2026-09-12-handoff';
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
        await page.locator('#libraryTitle').fill('Handoff - test');
        await page.locator('#librarySave').click();
        await page.waitForFunction(() => document.getElementById('libraryStatus').textContent.includes('ajoutée'));
        const before = await page.evaluate(() => localStorage.getItem('water2d.library.v1'));
        const saved = JSON.parse(before);
        assert.equal(saved.version, 2);
        assert.equal(saved.entries.length, 1);
        assert.equal(JSON.parse(saved.entries[0].document).title, 'Handoff - test');
        assert.ok(saved.entries[0].thumb.startsWith('data:image/png'));
        entry.library = { saved: true, thumbnail: true };

        await page.locator('#libraryTitle').fill('Nuit handoff');
        await page.evaluate(() => {
          window.__handoffSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key === 'water2d.library.v1') throw new DOMException('injected quota', 'QuotaExceededError');
            return window.__handoffSetItem.call(this, key, value);
          };
        });
        await page.locator('#libraryRename').click();
        assert.match(await page.locator('#libraryStatus').innerText(), /Stockage local plein/);
        assert.equal(await page.evaluate(() => localStorage.getItem('water2d.library.v1')), before);
        await page.locator('#libraryRemove').click();
        assert.match(await page.locator('#libraryStatus').innerText(), /Stockage local plein/);
        assert.equal(await page.evaluate(() => localStorage.getItem('water2d.library.v1')), before);
        entry.library.quotaPreservesRenameAndDelete = true;
        await page.screenshot({ path: join(captures, 'library-quota.png') });
        await page.evaluate(() => { Storage.prototype.setItem = window.__handoffSetItem; delete window.__handoffSetItem; });

        await page.locator('#libraryRename').click();
        assert.match(await page.locator('#libraryStatus').innerText(), /renommée/);
        await page.locator('#libraryRemove').click();
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('water2d.library.v1')).entries.length), 0);
        await page.locator('#libraryUndo').click();
        assert.match(await page.locator('#libraryStatus').innerText(), /rétablie/);
        entry.library.undo = true;

        await page.locator('#libraryCapture').click();
        await page.waitForFunction(() => window.__lastPngCapture?.png === true);
        entry.capture = await page.evaluate(() => {
          const { width, height, png, bytes } = window.__lastPngCapture;
          return { width, height, png, bytes };
        });
        assert.equal(entry.capture.width, 1280);
        assert.equal(entry.capture.height, 720);
        assert.ok(entry.capture.bytes > 1000);

        await page.locator('#libraryClose').click();
        await page.evaluate(() => {
          window.__handoffStorageDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
          window.__handoffDeniedReads = 0;
          Object.defineProperty(window, 'localStorage', { configurable: true, get() {
            window.__handoffDeniedReads++;
            throw new DOMException('injected origin denial', 'SecurityError');
          } });
        });
        await page.locator('#o_library').click();
        assert.match(await page.locator('#libraryStatus').innerText(), /Stockage local indisponible/);
        const deniedReads = await page.evaluate(() => window.__handoffDeniedReads);
        await page.locator('#librarySave').click();
        await page.waitForFunction(previous => window.__handoffDeniedReads > previous, deniedReads);
        assert.match(await page.locator('#libraryStatus').innerText(), /Exportez votre scène/);
        entry.library.unavailableExplained = true;
        await page.screenshot({ path: join(captures, 'library-unavailable.png') });
        await page.evaluate(() => {
          Object.defineProperty(window, 'localStorage', window.__handoffStorageDescriptor);
          delete window.__handoffStorageDescriptor;
          delete window.__handoffDeniedReads;
        });
        await page.locator('#libraryClose').click();
        await page.setViewportSize({ width: 390, height: 844 });
        entry.mobile = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
          modebarHeight: document.getElementById('modebar').getBoundingClientRect().height }));
        await page.screenshot({ path: join(captures, '3d-mobile.png') });
        await page.reload({ waitUntil: 'domcontentloaded' });
        const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('water2d.library.v1')));
        assert.equal(persisted.entries.length, 1);
        assert.equal(JSON.parse(persisted.entries[0].document).title, 'Nuit handoff');
        entry.library.survivesReload = true;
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
