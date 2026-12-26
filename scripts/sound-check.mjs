#!/usr/bin/env node
// Verifies simulation-driven water sound (`feat/son-simulation`) on live WebGPU scenes:
//  1) View menu "Son de l’eau" switch enables BubbleSound in any scene (`aquarium-table`) and attaches a listener;
//  2) Releasing the pebble produces live `impact`, `pour` (overflow), and `bubble` LiquidEvents with physical values;
//  3) Pausing silences the synthesizer without error; zero console/page errors.
//   node scripts/sound-check.mjs --base=http://127.0.0.1:4398
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4398';
const lock = defaultLockPath();
if (!acquire(lock, 'sound-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

const browser = await launchHeadless('--autoplay-policy=no-user-gesture-required');
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    localStorage.setItem('water2d.tour', 'done');
    localStorage.setItem('water2d.gestureHintSeen', '1');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));

  await page.goto(`${base}/?calm=0&dynamicScale=0#/play/aquarium-table`);
  await page.waitForFunction(
    () => Boolean(globalThis.__water2dDev?.runtime?.status?.().phase === 'ready'),
    null,
    { timeout: 90_000 },
  );

  const listenersBefore = await page.evaluate(() => globalThis.__water2dDev.runtime.eventListeners?.size ?? 0);

  // Open View menu and toggle "Son de l’eau" ON.
  await page.locator('.liquid-view-menu summary').click();
  const soundSwitch = page.getByRole('switch', { name: /Son de l.eau|Water sound/ }).first();
  await soundSwitch.click();
  await page.waitForTimeout(250);
  const checkedAfter = await soundSwitch.isChecked();
  const listenersAfter = await page.evaluate(() => globalThis.__water2dDev.runtime.eventListeners?.size ?? 0);

  // Observe emitted LiquidEvents while dropping the pebble.
  await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    globalThis.__soundEvents = { bubble: 0, impact: 0, pour: 0, maxImpactJ: 0, maxPourLps: 0 };
    rt.onEvents((batch) => {
      for (const ev of batch) {
        globalThis.__soundEvents[ev.kind]++;
        if (ev.kind === 'impact') globalThis.__soundEvents.maxImpactJ = Math.max(globalThis.__soundEvents.maxImpactJ, ev.energyJoules);
        if (ev.kind === 'pour') globalThis.__soundEvents.maxPourLps = Math.max(globalThis.__soundEvents.maxPourLps, ev.rateLitresPerSecond);
      }
    });
    rt.releaseBody('body-0');
  });

  await page.waitForFunction(
    () =>
      globalThis.__water2dDev.runtime.status().simSeconds > 3.0 ||
      (globalThis.__soundEvents.impact > 0 && globalThis.__soundEvents.pour > 0 && globalThis.__soundEvents.bubble > 0),
    null,
    { timeout: 45_000 },
  );
  // Give a brief moment for any async pop/poll batch to deliver.
  await page.waitForTimeout(400);

  const seen = await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    rt.setTime({ paused: true });
    return {
      simSeconds: +rt.status().simSeconds.toFixed(2),
      paused: rt.time().paused,
      ...globalThis.__soundEvents,
    };
  });

  const ok =
    errors.length === 0 &&
    checkedAfter === true &&
    listenersAfter === listenersBefore + 1 &&
    seen.impact > 0 &&
    seen.maxImpactJ > 0.05 &&
    seen.pour > 0 &&
    seen.maxPourLps > 0.005 &&
    seen.bubble > 0 &&
    seen.paused === true;

  console.log(JSON.stringify({ errors, listenersBefore, listenersAfter, checkedAfter, seen, ok }, null, 2));
  if (!ok) process.exitCode = 1;
  await context.close();
} finally {
  await browser.close();
  release(lock, 'sound-check');
}
