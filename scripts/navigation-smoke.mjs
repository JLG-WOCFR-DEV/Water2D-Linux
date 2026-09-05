#!/usr/bin/env node
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:8000').replace(/\/$/, '');
const executablePath = process.argv[3] || '/usr/bin/chromium';
const outputPrefix = process.argv[4] || '/tmp/water-navigation-smoke';

const scenes = [
  { id: 'pbf-ssfr', path: '/?mode=3d&pcount=4000&preset=med&cameraangle=outside&renderer=ssfr' },
  { id: 'pbf-heightfield', path: '/?mode=3d&pcount=4000&preset=med&cameraangle=outside&renderer=heightfield' },
  { id: 'flex-ssfr', path: '/?mode=flex&pcount=4000&preset=med&cameraangle=outside' },
];

const close = (a, b, eps = 1e-3) =>
  Math.hypot((a?.[0] ?? 0) - (b?.[0] ?? 0), (a?.[1] ?? 0) - (b?.[1] ?? 0), (a?.[2] ?? 0) - (b?.[2] ?? 0)) < eps;

const browser = await chromium.launch({
  executablePath,
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const pageErrors = [];
  const reports = [];

  for (const scene of scenes) {
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(`${scene.id}: ${error.message}`));
    await page.goto(`${base}${scene.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__gpuHealth?.().ready && (window.__gpuHealth?.().frameCount ?? 0) >= 6, null, { timeout: 90_000 });
    const health = () => page.evaluate(() => window.__gpuHealth?.());
    const before = await health();
    if (!before?.cameraEye) throw new Error(`${scene.id}: pose caméra absente`);

    await page.locator('#camSwim').click();
    await page.waitForTimeout(120);
    const afterSwim = await health();
    if (afterSwim?.cameraMode !== 'swim') throw new Error(`${scene.id}: Nager n’active pas le mode swim`);
    if (!close(afterSwim.cameraEye, before.cameraEye) || !close(afterSwim.cameraFwd, before.cameraFwd)) {
      throw new Error(`${scene.id}: Nager a téléporté la caméra ${JSON.stringify({ before: before.cameraEye, after: afterSwim.cameraEye })}`);
    }

    await page.locator('#camOrbit').click();
    await page.waitForTimeout(80);
    const backOrbit = await health();
    if (backOrbit?.cameraMode !== 'orbit') throw new Error(`${scene.id}: Orbite n’a pas quitté la nage`);
    if (!close(backOrbit.cameraEye, before.cameraEye) || !close(backOrbit.cameraFwd, before.cameraFwd)) {
      throw new Error(`${scene.id}: le retour Orbite a sauté la pose`);
    }
    const afterToggle = await page.evaluate(() => {
      for (let i = 0; i < 20; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true, cancelable: true }));
      }
      return window.__gpuHealth?.();
    });
    if (afterToggle?.cameraMode !== 'orbit') {
      throw new Error(`${scene.id}: 20× F n’est pas revenu en orbite (${afterToggle?.cameraMode})`);
    }
    if (!close(afterToggle.cameraEye, before.cameraEye, 2e-3) || !close(afterToggle.cameraFwd, before.cameraFwd, 2e-3)) {
      throw new Error(`${scene.id}: 20× F a modifié la pose`);
    }

    await page.locator('#camSwim').click();
    await page.keyboard.down('w');
    await page.waitForTimeout(400);
    await page.keyboard.up('w');
    const afterMove = await health();
    if (close(afterMove.cameraEye, afterSwim.cameraEye, 0.4)) {
      throw new Error(`${scene.id}: WASD n’a pas déplacé la nage`);
    }

    await page.evaluate(() => document.getElementById('o_pause')?.click());
    await page.waitForTimeout(250);
    const paused = await health();
    if (!paused?.paused) throw new Error(`${scene.id}: pause inactive`);
    const simTime = paused.simulationElapsedTime;
    const frames = paused.frameCount;
    await page.keyboard.down('d');
    await page.waitForTimeout(450);
    await page.keyboard.up('d');
    const pausedMoved = await health();
    if (pausedMoved?.simulationElapsedTime !== simTime) {
      throw new Error(`${scene.id}: la pause a avancé le temps physique ${simTime} → ${pausedMoved?.simulationElapsedTime}`);
    }
    if ((pausedMoved?.frameCount ?? 0) <= frames) {
      throw new Error(`${scene.id}: aucune frame caméra en pause`);
    }
    if (close(pausedMoved.cameraEye, paused.cameraEye, 0.2)) {
      throw new Error(`${scene.id}: caméra immobile pendant la pause`);
    }

    await page.locator('#camRecenter').click();
    await page.waitForTimeout(200);
    const recentered = await health();
    if (recentered?.cameraMode !== 'orbit') throw new Error(`${scene.id}: Recentrer n’est pas revenu en orbite`);
    if (close(recentered.cameraEye, pausedMoved.cameraEye, 5)) {
      throw new Error(`${scene.id}: Recentrer n’a pas changé le cadrage`);
    }

    const shot = `${outputPrefix}-${scene.id}.png`;
    await page.screenshot({ path: shot, fullPage: true });
    reports.push({
      id: scene.id,
      mode: recentered?.mode,
      renderer: scene.path.includes('heightfield') ? 'heightfield' : 'ssfr',
      screenshot: shot,
      startEye: before.cameraEye,
      swimEye: afterSwim.cameraEye,
      movedEye: afterMove.cameraEye,
      pausedEye: pausedMoved.cameraEye,
      recenterEye: recentered.cameraEye,
      simulationElapsedTime: simTime,
      pausedFrames: (pausedMoved?.frameCount ?? 0) - frames,
    });
    await page.close();
  }

  if (pageErrors.length) throw new Error(`erreurs page: ${pageErrors.join(' | ')}`);
  console.log(JSON.stringify({ ok: true, chromium: executablePath, reports }, null, 2));
} finally {
  await browser.close();
}
