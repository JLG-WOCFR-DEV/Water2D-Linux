import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield&cameraangle=underwater`;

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
      return { ok: false, phase, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield' && h.cameraMode === 'swim') {
      return { ok: true, frames: h.completedFrameCount };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  const swimHud = await page.evaluate(() => document.getElementById('hud')?.textContent ?? '');
  if (!/Nager/.test(swimHud)) throw new Error('expected swim HUD, got ' + JSON.stringify(swimHud));

  await page.locator('#addBtn').click();
  await page.locator('#addMenu button[data-tool="light"]').click();
  const lightHud = await page.evaluate(() => document.getElementById('hud')?.textContent ?? '');
  if (!/lumière/i.test(lightHud) || /Nager/.test(lightHud)) {
    throw new Error('expected light HUD in swim, got ' + JSON.stringify(lightHud));
  }

  await page.screenshot({ path: join(out, 'l4b-tool.png'), type: 'png' });

  const box = await page.locator('#c').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.55);
  const placed = await page.evaluate(() => ({
    hud: document.getElementById('hud')?.textContent ?? '',
    pick: document.getElementById('insp_pick')?.value ?? '',
    summary: document.getElementById('sceneSummary')?.textContent ?? '',
    swim: window.__gpuHealth?.()?.cameraMode,
  }));
  if (!/Lampe/.test(placed.hud) || placed.swim !== 'swim' || !placed.pick.startsWith('light:')) {
    throw new Error('expected lamp placed in swim: ' + JSON.stringify(placed));
  }

  await page.screenshot({ path: join(out, 'l4b-placed.png'), type: 'png' });
  writeFileSync(join(out, 'l4b-ui.json'), JSON.stringify({ ok: true, swimHud, lightHud, placed }, null, 2) + '\n');
} catch (error) {
  await page.screenshot({ path: join(out, 'l4b-ui-fail.png'), type: 'png' }).catch(() => {});
  writeFileSync(join(out, 'l4b-ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
