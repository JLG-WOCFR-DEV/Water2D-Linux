#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5298').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G12',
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

async function waitReady(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  return health;
}

async function chrome(page) {
  return page.evaluate(() => {
    const ambiance = document.getElementById('ambiance3Switch');
    const audio = window.__workshopAudio?.();
    return {
      url: location.search,
      midi: document.getElementById('ambiance3Midi')?.getAttribute('aria-pressed') ?? null,
      nuit: document.getElementById('ambiance3Nuit')?.getAttribute('aria-pressed') ?? null,
      select: document.getElementById('o_ambiance3')?.value ?? null,
      sunEl: document.getElementById('o_sunEl3')?.value ?? null,
      ambianceHidden: ambiance?.hidden ?? null,
      ambianceDisplay: ambiance ? getComputedStyle(ambiance).display : null,
      sonPressed: document.getElementById('audioToggle')?.getAttribute('aria-pressed') ?? null,
      audio,
    };
  });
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

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  check('home-c1', await page.locator('#boot3d').isVisible(), null);
  await page.screenshot({ path: join(captures, 'g12-home.png') });

  await page.locator('#boot3d').click();
  await waitReady(page);
  const before = await chrome(page);
  check('sound-off-default', before.sonPressed === 'false' && before.audio?.enabled === false && before.audio?.context === false, before.audio);
  check('midi-default', before.midi === 'true' && before.nuit === 'false' && before.select === 'midi', {
    midi: before.midi, nuit: before.nuit, select: before.select,
  });
  check('ambiance-visible-3d', before.ambianceHidden === false && before.ambianceDisplay !== 'none', {
    hidden: before.ambianceHidden, display: before.ambianceDisplay,
  });
  report.costBefore = before.audio;
  await page.screenshot({ path: join(captures, 'g12-midi.png') });

  await page.locator('#ambiance3Nuit').click();
  await page.waitForTimeout(200);
  const night = await chrome(page);
  check('nuit-applies', night.nuit === 'true' && night.select === 'nuit' && Number(night.sunEl) < 20, night);
  await page.screenshot({ path: join(captures, 'g12-nuit.png') });

  await page.locator('#audioToggle').click();
  await page.waitForTimeout(150);
  const on = await chrome(page);
  check('sound-on-after-gesture', on.sonPressed === 'true' && on.audio?.enabled === true && on.audio?.context === true && (on.audio?.nodes ?? 99) <= 12, on.audio);
  report.costAfter = on.audio;

  await page.locator('#audioToggle').click();
  await page.waitForTimeout(100);
  const off = await chrome(page);
  check('mute-immediate', off.sonPressed === 'false' && off.audio?.enabled === false, off.audio);

  await page.locator('#mode2d').click();
  await waitReady(page);
  const cut = await chrome(page);
  check('2d-hides-ambiance', cut.ambianceHidden === true || cut.ambianceDisplay === 'none', {
    hidden: cut.ambianceHidden, display: cut.ambianceDisplay,
  });
  check('2d-keeps-sound', cut.sonPressed === 'false', { son: cut.sonPressed });
  await page.screenshot({ path: join(captures, 'g12-2d.png') });

  await page.goto(`${base}/?mode=3d&ambiance=nuit`, { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const urlNight = await chrome(page);
  check('url-nuit', urlNight.select === 'nuit' && urlNight.nuit === 'true' && urlNight.url.includes('ambiance=nuit'), urlNight);

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  if (!report.ok) {
    console.error(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(report, null, 2));
}
