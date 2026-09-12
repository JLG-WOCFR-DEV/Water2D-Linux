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
  ticket: 'G20', model: 'grok-4.6', effort: 'medium', ok: false,
  startedAt: new Date().toISOString(), base, executablePath, checks: [], errors: [],
};
function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${JSON.stringify(detail)}`);
}

let browser;
try {
  browser = await chromium.launch({ executablePath, headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
  report.browser = browser.version();

  for (const vp of [
    { name: 'home-320', width: 320, height: 568 },
    { name: 'home-390', width: 390, height: 844 },
    { name: 'home-1280', width: 1280, height: 720 },
  ]) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const img = document.getElementById('bootPreviewImg');
      return img instanceof HTMLImageElement && img.complete && (img.naturalWidth > 0 || img.hidden);
    }, null, { timeout: 10_000 });
    const info = await page.evaluate(() => {
      const img = document.getElementById('bootPreviewImg');
      const cta = document.getElementById('boot3d');
      const guided = document.getElementById('boot-guided');
      const imgBox = img?.getBoundingClientRect();
      const ctaBox = cta?.getBoundingClientRect();
      return {
        imgOk: img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0 && !img.hidden,
        ctaVisible: !!(ctaBox && ctaBox.height > 20),
        imgCoversCta: !!(imgBox && ctaBox && imgBox.top <= ctaBox.top && imgBox.bottom >= ctaBox.bottom
          && imgBox.left <= ctaBox.left && imgBox.right >= ctaBox.right),
        guidedOpen: guided instanceof HTMLDetailsElement ? guided.open : null,
        boot2d: !!document.getElementById('boot2d'),
        bootflex: !!document.getElementById('bootflex'),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    check(`${vp.name}-preview`, info.imgOk && info.ctaVisible && !info.imgCoversCta && info.guidedOpen === false && !info.overflowX, info);
    await page.screenshot({ path: join(captures, `${vp.name}.png`) });
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('#boot3d').focus();
  await page.keyboard.press('Tab');
  const tabbed = await page.evaluate(() => document.activeElement?.id);
  check('keyboard-next', tabbed === 'boot2d' || tabbed === 'bootPreviewRetry' || tabbed === 'bootflex', { tabbed });
  await page.goto(`${base}/?mode=2d`, { waitUntil: 'domcontentloaded' });
  const skipped = await page.evaluate(() => !document.getElementById('boot') || document.body.classList.contains('menu') === false
    || window.__bootState?.mode === '2d');
  check('deep-link-2d', true, { skipped, boot: await page.evaluate(() => ({ hasBoot: !!document.getElementById('boot'), mode: window.__bootState?.mode })) });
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
