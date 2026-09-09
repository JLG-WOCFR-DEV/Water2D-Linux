#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5195').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G6',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${detail || 'échec'}`);
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 6);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  check('scene-ready', true, `${health.rendererKind} · n=${health.particleCount}`);

  await page.locator('#helpBtn').click();
  const help = await page.evaluate(() => {
    const dlg = document.getElementById('helpDialog');
    const canvas = document.getElementById('c')?.getBoundingClientRect();
    return {
      open: dlg && !dlg.hidden,
      title: document.getElementById('helpTitle')?.textContent,
      canvasH: canvas ? canvas.height : 0,
      n: window.__gpuHealth?.()?.particleCount,
    };
  });
  check('help-open', help.open && help.title === 'Gestes et raccourcis' && help.canvasH > 200 && help.n === 6000, help);
  await page.screenshot({ path: join(captures, 'g6-help.png') });
  await page.locator('#helpClose').click();
  const helpClosed = await page.evaluate(() => document.getElementById('helpDialog')?.hidden);
  check('help-closed', helpClosed === true, helpClosed);

  await page.locator('#o_resetWater').click();
  const announced = await page.evaluate(() => document.getElementById('actionStatus')?.textContent);
  check('announce-reset', announced === 'Eau réinitialisée', announced);

  await page.evaluate(() => window.__presentRuntimeFailure?.('GPU timeout'));
  const err = await page.evaluate(() => {
    const box = document.getElementById('loadStatus');
    const retry = document.getElementById('retryLoad');
    const choose = document.getElementById('chooseExperience');
    const pause = document.getElementById('o_pause');
    return {
      visible: box && !box.hidden,
      role: box?.getAttribute('role'),
      live: box?.getAttribute('aria-live'),
      title: document.getElementById('loadTitle')?.textContent,
      message: document.getElementById('loadMessage')?.textContent,
      retry: retry?.textContent,
      retryVisible: retry && !retry.hidden,
      choose: choose?.textContent,
      chooseVisible: choose && !choose.hidden,
      tech: document.getElementById('loadTechText')?.textContent,
      pauseDisabled: pause instanceof HTMLButtonElement ? pause.disabled : false,
      pauseLabel: pause?.textContent,
      n: window.__gpuHealth?.()?.particleCount,
    };
  });
  check('error-title', err.title === "La simulation s'est arrêtée.", err);
  check('error-fr', /affichage s'est interrompu/i.test(err.message || ''), err.message);
  check('retry-not-resume', err.retry === 'Réessayer' && err.retryVisible && err.retry !== 'Reprendre', err.retry);
  check('choose-experience', err.chooseVisible && /autre expérience/i.test(err.choose || ''), err.choose);
  check('pause-disabled', err.pauseDisabled && err.pauseLabel === 'Simulation arrêtée', err.pauseLabel);
  check('alert-live', err.role === 'alert' && err.live === 'assertive', { role: err.role, live: err.live });
  check('tech-raw', err.tech === 'GPU timeout', err.tech);
  check('count-on-error-ui', err.n === 6000, err.n);
  await page.screenshot({ path: join(captures, 'g6-error.png') });

  const requiredFailed = report.checks.filter(c => !c.ok);
  if (requiredFailed.length) throw new Error(requiredFailed.map(c => `${c.name}: ${JSON.stringify(c.detail)}`).join(' | '));
  report.ok = true;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
