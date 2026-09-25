import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';

const poseOf = () => {
  const h = window.__gpuHealth?.();
  return {
    mode: h?.cameraMode ?? null,
    yaw: h?.cameraYaw ?? null,
    pitch: h?.cameraPitch ?? null,
    eye: h?.cameraEye ?? null,
    paused: h?.paused ?? null,
  };
};

const waitIdle = (page) => page.waitForTimeout(350);

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

try {
  await page.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('water2d.')) localStorage.removeItem(key);
      }
    } catch { /* ignore */ }
  });
  await page.goto(`${base}/?mode=3d&renderer=heightfield`, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') return { ok: true };
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot ' + JSON.stringify(first));
  await waitIdle(page);
  const at1280 = await page.evaluate(poseOf);
  await page.screenshot({ path: join(out, 'captures', '01-1280.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 390, height: 844 });
  await waitIdle(page);
  const overview390 = await page.evaluate(poseOf);
  await page.screenshot({ path: join(out, 'captures', '02-overview-390.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 1280, height: 720 });
  await waitIdle(page);
  await page.locator('#camRecenter').evaluate(el => el.click());
  await waitIdle(page);
  const box = await page.locator('#c').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.wheel(0, 1800);
  await waitIdle(page);
  const zoomed = await page.evaluate(poseOf);
  await page.setViewportSize({ width: 390, height: 844 });
  await waitIdle(page);
  const zoomedAfter = await page.evaluate(poseOf);
  await page.screenshot({ path: join(out, 'captures', '03-zoom-kept-390.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 1280, height: 720 });
  await waitIdle(page);
  await page.locator('#camRecenter').evaluate(el => el.click());
  const swimBtn = page.locator('#camSwim');
  if (await swimBtn.isVisible()) await swimBtn.click();
  else await page.keyboard.press('KeyF');
  await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'swim');
  const swimBefore = await page.evaluate(poseOf);
  await page.setViewportSize({ width: 568, height: 320 });
  await waitIdle(page);
  const swimAfter = await page.evaluate(poseOf);
  await page.screenshot({ path: join(out, 'captures', '04-swim-568.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 1280, height: 720 });
  await waitIdle(page);
  if ((await page.evaluate(() => window.__gpuHealth?.()?.cameraMode)) === 'swim') {
    await page.keyboard.press('KeyF');
    await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'orbit');
  }
  const beforeQual = await page.evaluate(poseOf);
  await page.evaluate(() => {
    const qual = document.getElementById('o_qual');
    if (!(qual instanceof HTMLSelectElement)) return;
    qual.value = qual.value === '1' ? '1.5' : '1';
    qual.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitIdle(page);
  const afterQual = await page.evaluate(poseOf);

  const eyeDist = (a, b) => {
    if (!a?.eye || !b?.eye) return null;
    const d = Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1], a.eye[2] - b.eye[2]);
    return d;
  };

  const adapter = await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture } : null;
  });

  const report = {
    date: '2026-09-18',
    lot: 'A17-3',
    url: `${base}/?mode=3d&renderer=heightfield`,
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter,
    at1280,
    overview390,
    zoomed,
    zoomedAfter,
    swimBefore,
    swimAfter,
    beforeQual,
    afterQual,
    verdict: {
      overviewChangedOnAspect: eyeDist(at1280, overview390) > 5,
      zoomPreservedOnResize: eyeDist(zoomed, zoomedAfter) < 2,
      swimPreservedOnResize: swimBefore.mode === 'swim' && swimAfter.mode === 'swim' && eyeDist(swimBefore, swimAfter) < 2,
      qualitySameAspect: eyeDist(beforeQual, afterQual) < 2,
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else console.log('OK', JSON.stringify(report.verdict));
} finally {
  await browser.close();
}
