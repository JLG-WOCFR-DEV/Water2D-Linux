import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield&cameraangle=underwater&duck`;

function health() {
  return window.__gpuHealth?.() ?? null;
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(120_000);
const log = [];
page.on('pageerror', (e) => log.push('pageerror ' + e.message));

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) return { ok: false, phase, error: window.__bootState?.error || h?.fatalGpuError };
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') {
      return { ok: true, frames: h.completedFrameCount, kind: h.rendererKind, mode: h.cameraMode, pitch: h.cameraPitch };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const panel = page.locator('#panelToggle');
  if (await panel.getAttribute('aria-expanded') === 'true') await panel.click();

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForTimeout(400);

  const snap = async (name) => {
    const h = await page.evaluate(health);
    await page.screenshot({ path: join(out, name), type: 'png' });
    return {
      file: name,
      cameraMode: h?.cameraMode ?? null,
      pitch: h?.cameraPitch ?? null,
      yaw: h?.cameraYaw ?? null,
      eye: h?.cameraEye ?? null,
      fwdY: h?.cameraFwd?.[1] ?? null,
      paused: h?.paused ?? null,
      frames: h?.completedFrameCount ?? null,
      hud: await page.locator('#hud').innerText(),
      swim: await page.locator('#camSwim').getAttribute('aria-pressed'),
      orbit: await page.locator('#camOrbit').getAttribute('aria-pressed'),
    };
  };

  const snell = await snap('o3-snell.png');
  await page.locator('#camOrbit').click();
  await page.waitForTimeout(250);
  const orbit = await snap('o3-orbit.png');
  await page.locator('#camSwim').click();
  await page.waitForTimeout(250);
  const nager = await snap('o3-nager.png');
  await page.locator('#camRecenter').click();
  await page.waitForTimeout(250);
  const recenterSwim = await snap('o3-recenter-immerse.png');
  await page.locator('#camOrbit').click();
  await page.waitForTimeout(150);
  await page.locator('#camRecenter').click();
  await page.waitForTimeout(250);
  const recenterOrbit = await snap('o3-recenter-orbit.png');

  const help = await page.locator('.help-3d').first().innerText();
  const title = await page.locator('#camSwim').getAttribute('title');
  const summary = {
    url,
    adapterHint: 'chrome / atelier 1280×720',
    first,
    help,
    camSwimTitle: title,
    snell,
    orbit,
    nager,
    recenterSwim,
    recenterOrbit,
    log,
  };
  writeFileSync(join(out, 'o3-ui.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, snell: snell.pitch, nager: nager.pitch, recenterSwim: recenterSwim.cameraMode, recenterOrbit: recenterOrbit.cameraMode, hud: snell.hud }));
} catch (error) {
  const h = await page.evaluate(() => ({
    boot: window.__bootState,
    health: window.__gpuHealth?.(),
    log: window.__getLog?.()?.slice(-800),
  })).catch(() => null);
  await page.screenshot({ path: join(out, 'o3-ui-fail.png'), type: 'png' }).catch(() => {});
  writeFileSync(join(out, 'o3-ui.json'), JSON.stringify({ ok: false, error: String(error), h, log }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
