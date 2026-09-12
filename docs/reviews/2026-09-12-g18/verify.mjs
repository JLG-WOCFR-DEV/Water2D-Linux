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
  ticket: 'G18', model: 'grok-4.6', effort: 'medium', ok: false,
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

  const startDesc = await page.evaluate(() => ({
    id: document.getElementById('c')?.id,
    described: document.getElementById('c')?.getAttribute('aria-describedby'),
    label: document.getElementById('c')?.getAttribute('aria-label'),
    tab: document.getElementById('c')?.getAttribute('tabindex'),
  }));
  check('canvas-start', startDesc.described === 'sceneSummary' && startDesc.label && startDesc.tab === '0', startDesc);

  const panel = page.locator('#panel');
  if (await panel.evaluate(el => el.classList.contains('closed'))) await page.locator('#panelToggle').click();
  const volume = page.locator('#o_audioVol').locator('xpath=..').locator('input.num-field');
  await volume.fill('41');
  await volume.press('Enter');
  const snapped = await page.evaluate(() => {
    const range = document.getElementById('o_audioVol');
    const num = range?.parentElement?.querySelector('input.num-field');
    return {
      range: range?.value,
      field: num?.value,
      invalid: num?.getAttribute('aria-invalid'),
      described: num?.getAttribute('aria-describedby'),
    };
  });
  check('volume-41-to-40', snapped.range === '40' && snapped.field === '40' && snapped.invalid === 'false', snapped);
  await page.screenshot({ path: join(captures, 'volume-snapped.png') });

  await page.evaluate(() => {
    const num = document.getElementById('o_audioVol')?.parentElement?.querySelector('input.num-field');
    if (!(num instanceof HTMLInputElement)) throw new Error('num-field');
    num.focus();
    num.value = 'abc';
    num.dispatchEvent(new Event('blur'));
  });
  const refused = await page.evaluate(() => {
    const range = document.getElementById('o_audioVol');
    const num = range?.parentElement?.querySelector('input.num-field');
    const err = document.getElementById('o_audioVol-num-err');
    return {
      range: range?.value,
      field: num?.value,
      invalid: num?.getAttribute('aria-invalid'),
      err: err?.textContent,
      described: num?.getAttribute('aria-describedby'),
      errHidden: err?.hidden,
    };
  });
  check('invalid-keeps-40', refused.range === '40' && refused.field === '40' && refused.invalid === 'true' && refused.described === 'o_audioVol-num-err' && !refused.errHidden, refused);

  await volume.fill('45');
  await volume.press('Escape');
  const escaped = await page.evaluate(() => {
    const range = document.getElementById('o_audioVol');
    const num = range?.parentElement?.querySelector('input.num-field');
    return { range: range?.value, field: num?.value, invalid: num?.getAttribute('aria-invalid') };
  });
  check('escape-restores', escaped.range === '40' && escaped.field === '40' && escaped.invalid === 'false', escaped);

  for (const [sel, mode] of [['#mode2d', '2d'], ['#modeflex', 'flex'], ['#mode3d', '3d']]) {
    await page.locator(sel).click();
    await waitReady(page);
    const desc = await page.evaluate(() => document.getElementById('c')?.getAttribute('aria-describedby'));
    check(`canvas-described-${mode}`, desc === 'sceneSummary', { desc, mode });
  }
  await page.screenshot({ path: join(captures, 'canvas-described.png') });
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
