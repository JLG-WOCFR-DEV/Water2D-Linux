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
  ticket: 'C4',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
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
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 8);
  }, null, { timeout: 60_000 });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  const clock = health.clock;
  const balanced = clock
    && Math.abs(clock.activeSeconds - clock.scheduledSeconds - clock.pendingSeconds - clock.droppedSeconds) < 1e-5;
  check('scene-ready', health.mode === '2d' && health.ready, `${health.rendererKind} · n=${health.particleCount}`);
  check('clock-present', !!clock && clock.tickSeconds === 1 / 60 && clock.maxTicksPerBatch === 4, clock);
  check('clock-balanced', balanced, clock);
  check('clock-bounded', !!clock && clock.pendingSeconds <= 4 / 60 + 1e-9, clock);

  await page.waitForFunction(() => (window.__gpuHealth?.()?.physicsTicks ?? 0) >= 24, null, { timeout: 30_000 });
  const beforeStir = await page.evaluate(() => window.__gpuHealth?.());

  const canvas = page.locator('#c');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas absent');
  await canvas.click({ position: { x: box.width * 0.45, y: box.height * 0.42 } });
  await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.48);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.40, { steps: 24 });
  await page.mouse.up();
  await page.waitForFunction(n => (window.__gpuHealth?.()?.physicsTicks ?? 0) > n + 6, beforeStir.physicsTicks ?? 0);
  const afterStir = await page.evaluate(() => window.__gpuHealth?.());
  const pathGain = (afterStir.stirPath ?? 0) - (beforeStir.stirPath ?? 0);
  const impulseGain = Math.hypot(
    (afterStir.stirImpulse?.[0] ?? 0) - (beforeStir.stirImpulse?.[0] ?? 0),
    (afterStir.stirImpulse?.[1] ?? 0) - (beforeStir.stirImpulse?.[1] ?? 0),
  );
  check('stir-command-consumed', pathGain > 20 && impulseGain > 20, {
    pathGain, impulseGain, ticks: afterStir.physicsTicks,
  });
  await page.screenshot({ path: join(captures, 'c4-stir.png') });

  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true && !window.__gpuHealth()?.queuePending);
  const paused = await page.evaluate(() => window.__gpuHealth?.());
  await page.waitForTimeout(280);
  const held = await page.evaluate(() => window.__gpuHealth?.());
  check('pause-freezes-time', held.paused === true && held.simulationElapsedTime === paused.simulationElapsedTime, {
    paused: paused.simulationElapsedTime, held: held.simulationElapsedTime,
  });
  await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.50);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.70, box.y + box.height * 0.35, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const stillPaused = await page.evaluate(() => window.__gpuHealth?.());
  check('pause-no-sim-during-drag', stillPaused.simulationElapsedTime === paused.simulationElapsedTime, {
    paused: paused.simulationElapsedTime, after: stillPaused.simulationElapsedTime,
  });

  await page.evaluate(() => {
    window.__visibilityEvents = [];
    document.addEventListener('visibilitychange', () => {
      window.__visibilityEvents.push({ hidden: document.hidden, health: window.__gpuHealth() });
    });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(400);
  const hidden = await page.evaluate(() => window.__gpuHealth?.());
  check('hidden-no-catch-up', hidden.simulationElapsedTime === stillPaused.simulationElapsedTime, {
    paused: stillPaused.simulationElapsedTime, hidden: hidden.simulationElapsedTime,
    dropped: hidden.clock?.droppedSeconds, overload: hidden.clock?.overloadSeconds,
  });
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === false);
  await page.screenshot({ path: join(captures, 'c4-pause-hidden.png') });

  report.ok = report.errors.length === 0;
} catch (error) {
  report.errors.push(String(error));
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, errors: report.errors, checks: report.checks.length }));
  process.exitCode = report.ok ? 0 : 1;
}
