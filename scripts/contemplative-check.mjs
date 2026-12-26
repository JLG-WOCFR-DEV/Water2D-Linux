#!/usr/bin/env node
// Verifies contemplative mode (`feat/contemplatif`) on live WebGPU:
//  1) Opening View → Mode contemplatif hides the interface (`data-bare-view`), starts smooth camera yaw/pitch drift;
//  2) Camera yaw actually advances smoothly over ~1 s while remaining inside safe bounds;
//  3) Pressing Escape exits contemplative mode cleanly, restores the interface, and stops the drift.
//   node scripts/contemplative-check.mjs --base=http://127.0.0.1:4398
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4398';
const lock = defaultLockPath();
if (!acquire(lock, 'contemplative-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

const browser = await launchHeadless();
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

  await page.goto(`${base}/?dynamicScale=0#/play/calme`);
  await page.waitForFunction(
    () => Boolean(globalThis.__water2dDev?.runtime?.status?.().phase === 'ready'),
    null,
    { timeout: 90_000 },
  );

  const before = await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    return {
      yaw: rt.camera.yaw,
      pitch: rt.camera.pitch,
      contemplative: rt.contemplative,
      bare: 'bareView' in document.documentElement.dataset,
    };
  });

  // Activate Mode contemplatif from View menu.
  await page.locator('.liquid-view-menu summary').click();
  await page.getByRole('button', { name: /Mode contemplatif|Contemplative mode/ }).click();
  await page.waitForTimeout(100);

  const started = await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    return {
      yaw: rt.camera.yaw,
      pitch: rt.camera.pitch,
      contemplative: rt.contemplative,
      bare: 'bareView' in document.documentElement.dataset,
      exitLabel: document.querySelector('.liquid-bare-exit')?.textContent?.trim() ?? '',
    };
  });

  // Let it drift for ~1.1 s.
  await page.waitForTimeout(1100);
  const drifted = await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    return { yaw: rt.camera.yaw, pitch: rt.camera.pitch, contemplative: rt.contemplative };
  });

  // Press Escape to exit contemplative mode cleanly.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const exited = await page.evaluate(() => {
    const rt = globalThis.__water2dDev.runtime;
    return {
      yaw: rt.camera.yaw,
      pitch: rt.camera.pitch,
      contemplative: rt.contemplative,
      bare: 'bareView' in document.documentElement.dataset,
    };
  });
  await page.waitForTimeout(450);
  const stayed = await page.evaluate(() => globalThis.__water2dDev.runtime.camera.yaw);

  const yawDelta = Math.abs(drifted.yaw - started.yaw);
  const pitchDelta = Math.abs(drifted.pitch - started.pitch);
  const ok =
    errors.length === 0 &&
    !before.contemplative &&
    !before.bare &&
    started.contemplative &&
    started.bare &&
    /contemplatif|contemplative/i.test(started.exitLabel) &&
    yawDelta > 0.015 &&
    yawDelta < 0.25 &&
    pitchDelta > 0.002 &&
    !exited.contemplative &&
    !exited.bare &&
    Math.abs(stayed - exited.yaw) < 1e-6;

  console.log(JSON.stringify({ errors, before, started, drifted, exited, stayed, yawDelta, pitchDelta, ok }, null, 2));
  if (!ok) process.exitCode = 1;
  await context.close();
} finally {
  await browser.close();
  release(lock, 'contemplative-check');
}
