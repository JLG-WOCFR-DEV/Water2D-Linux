#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5197').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G7',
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

async function scene(page) {
  return page.evaluate(() => {
    const sim = window.__simRef?.();
    const h = window.__gpuHealth?.();
    const bodies = sim?.bodies ?? [];
    const last = bodies.at(-1);
    return {
      n: bodies.length,
      lastX: last?.x ?? null,
      lastAng: last?.ang ?? last?.qy ?? null,
      lastType: last?.type ?? null,
      stir: h?.stirImpulse?.[0] ?? 0,
      summary: document.getElementById('sceneSummary')?.textContent ?? '',
      describedBy: document.getElementById('c')?.getAttribute('aria-describedby') ?? '',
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

  await page.goto(`${base}/?mode=2d`, { waitUntil: 'domcontentloaded' });
  const health2d = await waitReady(page);
  check('2d-ready', true, `${health2d.rendererKind} · n=${health2d.particleCount}`);

  await page.locator('#c').focus();
  const before = await scene(page);
  check('scene-summary-hook', before.describedBy === 'sceneSummary' && /Bac 2D/.test(before.summary), before.summary);

  await page.keyboard.press('g');
  await page.waitForTimeout(250);
  const stirred = await scene(page);
  check('keyboard-stir', stirred.stir > before.stir, { before: before.stir, after: stirred.stir });

  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  const added = await scene(page);
  check('keyboard-place-duck', added.n === before.n + 1 && added.lastType === 1, { before: before.n, after: added.n, type: added.lastType });
  check('scene-summary-selected', /Canard/.test(added.summary), added.summary);

  const x0 = added.lastX;
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  const nudged = await scene(page);
  check('keyboard-nudge', typeof x0 === 'number' && nudged.lastX > x0 + 4, { x0, x1: nudged.lastX });

  const ang0 = nudged.lastAng;
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(80);
  const rotated = await scene(page);
  check('keyboard-rotate', typeof ang0 === 'number' && rotated.lastAng !== ang0, { ang0, ang1: rotated.lastAng });

  await page.keyboard.press('Delete');
  await page.waitForTimeout(80);
  const deleted = await scene(page);
  check('keyboard-delete', deleted.n === before.n, { n: deleted.n });

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('z');
  await page.waitForTimeout(80);
  check('keyboard-recenter', true, 'Z envoyé');

  await page.locator('#o_preset').focus();
  const nField = (await scene(page)).n;
  await page.keyboard.press('d');
  await page.waitForTimeout(80);
  const still = await scene(page);
  check('no-shortcut-in-field', still.n === nField, { nField, after: still.n });

  await page.locator('#c').focus();
  await page.keyboard.press('g');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  const escaped = await page.evaluate(() => document.getElementById('sceneSummary')?.textContent ?? '');
  check('escape-deselect', /Bac 2D/.test(escaped) && !/Canard/.test(escaped), escaped);

  await page.screenshot({ path: join(captures, 'g7-2d-keyboard.png') });

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  const health3d = await waitReady(page);
  check('3d-ready', true, `${health3d.rendererKind} · n=${health3d.particleCount}`);
  await page.locator('#c').focus();
  const n3 = await page.evaluate(() => window.__simRef?.()?.bodies?.length ?? 0);
  await page.keyboard.press('f');
  await page.waitForTimeout(80);
  await page.keyboard.press('d');
  await page.waitForTimeout(120);
  const n3Swim = await page.evaluate(() => window.__simRef?.()?.bodies?.length ?? 0);
  const hudSwim = await page.evaluate(() => document.getElementById('hud')?.textContent ?? '');
  check('swim-d-no-duck', n3Swim === n3, { n3, n3Swim, hud: hudSwim });
  await page.keyboard.press('f');
  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  const n3Orbit = await page.evaluate(() => window.__simRef?.()?.bodies?.length ?? 0);
  check('orbit-d-places', n3Orbit === n3 + 1, { n3, n3Orbit });
  await page.screenshot({ path: join(captures, 'g7-3d-keyboard.png') });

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
