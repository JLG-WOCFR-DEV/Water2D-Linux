import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const out = { errors: [] };
page.on('pageerror', error => out.errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') out.errors.push(message.text()); });
try {
  await page.goto('http://127.0.0.1:4319/?mode=3d&preset=low', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const health = window.__gpuHealth?.();
    return health?.mode === '3d-pbf' && health.ready && health.completedFrameCount >= 2;
  }, null, { timeout: 90_000 });
  const early = await page.evaluate(() => document.getElementById('qualityStatus')?.textContent ?? '');
  await page.waitForTimeout(1200);
  await page.locator('#panelToggle').click();
  const settled = await page.evaluate(() => {
    const canvas = document.getElementById('c');
    const box = canvas.getBoundingClientRect();
    return {
      status: document.getElementById('qualityStatus')?.textContent ?? '',
      detailHidden: document.getElementById('qualityEffective')?.hidden ?? null,
      detail: document.getElementById('qualityEffective')?.textContent ?? '',
      preset: document.getElementById('o_preset')?.value ?? null,
      fpsHidden: document.getElementById('lab_fps')?.hidden ?? null,
      bitmap: { width: canvas.width, height: canvas.height },
      client: { width: box.width, height: box.height },
    };
  });
  await page.setViewportSize({ width: 980, height: 660 });
  await page.waitForTimeout(1200);
  const resized = await page.evaluate(() => {
    const canvas = document.getElementById('c');
    const box = canvas.getBoundingClientRect();
    const health = window.__gpuHealth?.();
    return {
      bitmap: { width: canvas.width, height: canvas.height },
      client: { width: box.width, height: box.height },
      paused: health?.paused ?? null,
      frames: health?.completedFrameCount ?? null,
    };
  });
  out.earlyStatus = early;
  out.settled = settled;
  out.resizedWhileRunning = resized;
} catch (error) {
  out.error = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close();
  writeFileSync(new URL('./complement.json', import.meta.url), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
  if (out.error) process.exitCode = 1;
}
