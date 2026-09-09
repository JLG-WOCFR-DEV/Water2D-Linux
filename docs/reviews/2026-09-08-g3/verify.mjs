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
  ticket: 'G3',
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

  await page.locator('#uiExpert').click();
  await page.locator('details[data-reset-group="Physique"] > summary').click();
  const lab = await page.evaluate(() => {
    const phys = document.querySelector('details[data-reset-group="Physique"]');
    const recon = document.querySelector('details[data-reset-group="Reconstruction"]');
    const grav = document.getElementById('o_grav');
    const num = grav?.parentElement?.querySelector('input.num-field');
    const pcount = document.getElementById('o_pcount');
    return {
      physOpen: phys instanceof HTMLDetailsElement ? phys.open : false,
      physTitle: phys?.querySelector('summary')?.childNodes[0]?.textContent?.trim(),
      reconTitle: recon?.querySelector('summary')?.childNodes[0]?.textContent?.trim(),
      pcountInPhys: !!(phys && pcount && phys.contains(pcount)),
      grav: grav?.value,
      numValue: num instanceof HTMLInputElement ? num.value : null,
      quality: window.__quality?.(),
      qualityStatus: document.getElementById('qualityStatus')?.textContent,
    };
  });
  check('physique-group', lab.physTitle === 'Physique' && lab.pcountInPhys, lab);
  check('reconstruction-group', lab.reconTitle === 'Reconstruction et stabilité', lab);
  const startGrav = lab.grav;
  const startN = health.particleCount;
  check('numeric-mirrors-grav', lab.numValue === startGrav, lab);
  check('quality-snapshot', typeof lab.quality?.requested?.scale === 'number' && typeof lab.quality?.effective?.scale === 'number', lab.quality);
  check('quality-status-names-preset', /Fluidité|Équilibré|Détail/.test(lab.qualityStatus || ''), lab.qualityStatus);
  check('quality-no-fps-spam', !/fps|images\/s/i.test(lab.qualityStatus || ''), lab.qualityStatus);
  await page.screenshot({ path: join(captures, 'g3-lab-quality.png') });

  const gravNum = page.locator('#o_grav').locator('xpath=..').locator('input.num-field');
  await gravNum.fill('99999');
  await gravNum.press('Enter');
  const invalid = await page.evaluate((expected) => {
    const grav = document.getElementById('o_grav');
    const num = grav?.parentElement?.querySelector('input.num-field');
    const err = grav?.parentElement?.querySelector('.num-err');
    return {
      grav: grav?.value,
      invalid: num?.getAttribute('aria-invalid'),
      err: err?.textContent,
      errVisible: err instanceof HTMLElement ? !err.hidden : false,
      n: window.__gpuHealth?.()?.particleCount,
      expected,
    };
  }, startGrav);
  check('invalid-no-mutation', invalid.grav === startGrav && invalid.invalid === 'true' && invalid.errVisible && invalid.n === startN, invalid);
  await page.screenshot({ path: join(captures, 'g3-numeric-invalid.png') });

  await gravNum.press('Escape');
  const restored = await page.evaluate((expected) => {
    const grav = document.getElementById('o_grav');
    const num = grav?.parentElement?.querySelector('input.num-field');
    return { grav: grav?.value, num: num instanceof HTMLInputElement ? num.value : null, invalid: num?.getAttribute('aria-invalid'), expected };
  }, startGrav);
  check('escape-restores', restored.grav === startGrav && restored.num === startGrav && restored.invalid !== 'true', restored);

  await gravNum.fill('900');
  await gravNum.press('Enter');
  const committed = await page.evaluate((startN) => ({
    grav: document.getElementById('o_grav')?.value,
    n: window.__gpuHealth?.()?.particleCount,
    startN,
  }), startN);
  check('valid-commit', committed.grav === '900' && committed.n === startN, committed);

  await page.screenshot({ path: join(captures, 'g3-lab-physique.png') });
  await page.locator('details[data-reset-group="Reconstruction"] > summary').click();
  await page.screenshot({ path: join(captures, 'g3-lab-reconstruction.png') });
  await page.locator('details[data-reset-group="Surface"] > summary').click();
  await page.screenshot({ path: join(captures, 'g3-lab-surface.png') });
  await gravNum.fill(startGrav);
  await gravNum.press('Enter');
  const restoredEnd = await page.evaluate((expected) => document.getElementById('o_grav')?.value === expected, startGrav);
  check('restore-grav', restoredEnd, startGrav);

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
