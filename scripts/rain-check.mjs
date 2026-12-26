#!/usr/bin/env node
// Verifies deterministic rain on the water surface (`feat/pluie`) on live WebGPU:
//  1) Opening `calme`, enabling View → Pluie → Averse produces crisp concentric ripples on the water surface
//     (pixel difference against calm water with rain off) and emits raindrop bubble + pour audio events;
//  2) Clicking « Recommencer » preserves the chosen rain mode (U4 composition);
//  3) Saves a visual inspection PNG when `--shot=<path>` is given.
//   node scripts/rain-check.mjs --base=http://127.0.0.1:4398 [--shot=/tmp/rain.png]
import { writeFileSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [k, v] = arg.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4398';
const shotPath = typeof args.shot === 'string' ? args.shot : null;

const lock = defaultLockPath();
if (!acquire(lock, 'rain-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

const browser = await launchHeadless('--autoplay-policy=no-user-gesture-required');
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await context.addInitScript(() => {
    localStorage.setItem('water2d.tour', 'done');
    localStorage.setItem('water2d.gestureHintSeen', '1');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));

  await page.goto(`${base}/?calm=0&paused=1&dynamicScale=0#/play/calme`);
  await page.waitForFunction(
    () => Boolean(globalThis.__water2dDev?.runtime?.status?.().phase === 'ready'),
    null,
    { timeout: 90_000 },
  );

  // Baseline calm picture (rain off).
  const baseline = await page.evaluate(async () => {
    const { runtime, renderer } = globalThis.__water2dDev;
    for (let i = 0; i < 20; i++) runtime.benchFrame(1);
    await runtime.sim.device.queue.onSubmittedWorkDone();
    renderer.bloom = false;
    renderer.resetTemporal();
    renderer.restartFrameCount();
    const s = await runtime.captureImage();
    if (!s.ok) throw new Error(s.detail);
    const bmp = await createImageBitmap(s.value);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    globalThis.__rainBase = ctx.getImageData(0, 0, bmp.width, bmp.height);
    globalThis.__rainEvents = { bubble: 0, pour: 0 };
    runtime.onEvents((batch) => {
      for (const ev of batch) {
        if (ev.kind === 'bubble') globalThis.__rainEvents.bubble++;
        if (ev.kind === 'pour') globalThis.__rainEvents.pour++;
      }
    });
    return true;
  });

  // Enable Rain -> Averse via View menu.
  await page.locator('.liquid-view-menu summary').click();
  await page.getByRole('radio', { name: /Averse|Shower/ }).click();
  await page.waitForTimeout(100);

  const rainResult = await page.evaluate(async (wantShot) => {
    const { runtime, renderer } = globalThis.__water2dDev;
    const mode = runtime.view().rain;
    for (let i = 0; i < 80; i++) runtime.benchFrame(1);
    await runtime.sim.device.queue.onSubmittedWorkDone();
    renderer.bloom = false;
    renderer.restartFrameCount();
    const s = await runtime.captureImage();
    if (!s.ok) throw new Error(s.detail);
    const bmp = await createImageBitmap(s.value);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const after = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const before = globalThis.__rainBase;
    let changed = 0;
    let maxDiff = 0;
    for (let i = 0; i < after.data.length; i += 4) {
      const d = Math.max(
        Math.abs(after.data[i] - before.data[i]),
        Math.abs(after.data[i + 1] - before.data[i + 1]),
        Math.abs(after.data[i + 2] - before.data[i + 2]),
      );
      if (d > 4) changed++;
      if (d > maxDiff) maxDiff = d;
    }
    let shotB64 = null;
    if (wantShot) {
      const buf = new Uint8Array(await s.value.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      shotB64 = btoa(bin);
    }
    return { mode, changed, maxDiff, events: globalThis.__rainEvents, shotB64 };
  }, Boolean(shotPath));

  if (shotPath && rainResult.shotB64) {
    writeFileSync(shotPath, Buffer.from(rainResult.shotB64, 'base64'));
  }

  // Click « Recommencer » and verify rain='shower' is preserved (U4 composition).
  await page.evaluate(() => (globalThis.__prevRt = globalThis.__water2dDev.runtime));
  await page.getByRole('button', { name: 'Recommencer' }).first().click();
  await page.waitForFunction(
    () =>
      globalThis.__water2dDev.runtime !== globalThis.__prevRt &&
      globalThis.__water2dDev.runtime?.status?.().phase === 'ready',
    null,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(300);
  const afterRestart = await page.evaluate(() => globalThis.__water2dDev.runtime.view().rain);

  const ok =
    errors.length === 0 &&
    baseline &&
    rainResult.mode === 'shower' &&
    rainResult.changed > 5000 &&
    rainResult.maxDiff > 20 &&
    rainResult.events.bubble > 5 &&
    rainResult.events.pour > 3 &&
    afterRestart === 'shower';

  const { shotB64: _omit, ...summary } = rainResult;
  console.log(JSON.stringify({ errors, ...summary, afterRestart, ok }, null, 2));
  if (!ok) process.exitCode = 1;
  await context.close();
} finally {
  await browser.close();
  release(lock, 'rain-check');
}
