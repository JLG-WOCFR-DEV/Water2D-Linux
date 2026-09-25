import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield`;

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
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') {
      return { ok: true, frames: h.completedFrameCount };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const live = await page.evaluate(() => ({
    summary: document.getElementById('sceneSummary')?.textContent ?? '',
    pause: document.getElementById('o_pause')?.textContent ?? '',
    pick: [...document.querySelectorAll('#insp_pick option')].map(el => ({
      value: el instanceof HTMLOptionElement ? el.value : '',
      label: el.textContent ?? '',
    })),
    paused: window.__gpuHealth?.()?.paused === true,
    particles: window.__gpuHealth?.()?.particleCount ?? null,
  }));
  if (live.paused) throw new Error('expected running, got paused: ' + JSON.stringify(live));
  if (!/1 objet/.test(live.summary) || /aucun objet/.test(live.summary) || /en pause/.test(live.summary)) {
    throw new Error('expected 1 object before pause: ' + JSON.stringify(live));
  }
  if (!live.pick.some(item => /Canard/.test(item.label))) {
    throw new Error('expected duck in list: ' + JSON.stringify(live));
  }

  await page.screenshot({ path: join(out, 'u2-live.png'), type: 'png' });

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  const held = await page.evaluate(() => ({
    summary: document.getElementById('sceneSummary')?.textContent ?? '',
    pause: document.getElementById('o_pause')?.textContent ?? '',
    paused: window.__gpuHealth?.()?.paused === true,
  }));
  if (!held.paused) throw new Error('pause failed: ' + JSON.stringify(held));
  if (!/1 objet/.test(held.summary) || !/en pause/.test(held.summary) || /aucun objet/.test(held.summary)) {
    throw new Error('expected 1 object while paused: ' + JSON.stringify(held));
  }

  await page.screenshot({ path: join(out, 'u2-paused.png'), type: 'png' });
  writeFileSync(join(out, 'u2-ui.json'), JSON.stringify({ live, held }, null, 2));
} finally {
  await browser.close();
}
