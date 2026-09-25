import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(out, 'captures'), { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4190';
const url = `${base}/?mode=3d&renderer=heightfield&cameraangle=underwater`;

const snap = () => {
  const h = window.__gpuHealth?.();
  const info = window.__gpuAdapter?.info;
  return {
    mode: h?.cameraMode ?? null,
    pitch: h?.cameraPitch ?? null,
    yaw: h?.cameraYaw ?? null,
    eye: h?.cameraEye ?? null,
    fwd: h?.cameraFwd ?? null,
    paused: h?.paused ?? null,
    renderer: h?.rendererKind ?? null,
    frames: h?.completedFrameCount ?? 0,
    adapter: info ? { vendor: info.vendor, architecture: info.architecture } : null,
    hud: document.getElementById('hud')?.textContent ?? '',
  };
};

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
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield' && h.cameraMode === 'swim') {
      return { ok: true };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);
  await page.waitForTimeout(400);

  const snell = await page.evaluate(snap);
  await page.screenshot({ path: join(out, 'captures', '01-snell.png'), animations: 'disabled' });

  await page.evaluate(() => document.getElementById('camRecenter')?.click());
  await page.waitForTimeout(350);
  const recenterSwim = await page.evaluate(snap);
  await page.screenshot({ path: join(out, 'captures', '02-recenter-immerse.png'), animations: 'disabled' });

  await page.evaluate(() => document.getElementById('camOrbit')?.click());
  await page.waitForFunction(() => window.__gpuHealth?.()?.cameraMode === 'orbit');
  await page.waitForTimeout(250);
  const orbit = await page.evaluate(snap);
  await page.screenshot({ path: join(out, 'captures', '03-orbit.png'), animations: 'disabled' });

  await page.evaluate(() => document.getElementById('camRecenter')?.click());
  await page.waitForTimeout(350);
  const recenterOrbit = await page.evaluate(snap);
  await page.screenshot({ path: join(out, 'captures', '04-recenter-orbit.png'), animations: 'disabled' });

  const eyeDist = (a, b) => {
    if (!a?.eye || !b?.eye) return null;
    return Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1], a.eye[2] - b.eye[2]);
  };

  const report = {
    date: '2026-09-19',
    lot: 'A17-7-snell',
    url,
    browser: 'Chromium headed (Playwright channel=chrome)',
    adapter: snell.adapter,
    snell,
    recenterSwim,
    orbit,
    recenterOrbit,
    verdict: {
      snellSwim: snell.mode === 'swim',
      snellPitch: Math.abs((snell.pitch ?? 0) - 0.36) < 0.05,
      snellFwdUp: (snell.fwd?.[1] ?? 0) > 0.3,
      snellUnder: (snell.eye?.[1] ?? 999) < 150 - 8,
      recenterKeepsSwim: recenterSwim.mode === 'swim',
      recenterPitch: Math.abs((recenterSwim.pitch ?? 0) - 0.36) < 0.05,
      orbitMode: orbit.mode === 'orbit',
      orbitRecenter: recenterOrbit.mode === 'orbit',
      orbitEyeMoved: (eyeDist(orbit, recenterOrbit) ?? 0) > 5,
    },
  };
  const failed = Object.entries(report.verdict).filter(([, v]) => !v).map(([k]) => k);
  writeFileSync(join(out, 'ui.json'), JSON.stringify(report, null, 2) + '\n');
  if (failed.length) {
    console.error('FAILED', failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('OK', JSON.stringify({ verdict: report.verdict, adapter: report.adapter }));
  }
} catch (error) {
  await page.screenshot({ path: join(out, 'captures', 'fail.png'), animations: 'disabled' }).catch(() => {});
  writeFileSync(join(out, 'ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
