import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
mkdirSync(out, { recursive: true });
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield&cameraangle=underwater`;

const overlap = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

const rects = async (page) => page.evaluate(() => {
  const box = (id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      width: r.width, height: r.height,
      hidden: el.hidden || cs.display === 'none' || cs.visibility === 'hidden',
      display: cs.display,
      cssLeft: cs.left,
    };
  };
  return {
    pad: box('swimPad'),
    insp: box('insp'),
    sheet: document.body.classList.contains('sheet-insp'),
    swim: window.__gpuHealth?.()?.cameraMode,
  };
});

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

  const before = await rects(page);
  if (before.pad?.hidden) throw new Error('pad hidden before place: ' + JSON.stringify(before));

  await page.locator('#addBtn').click();
  await page.locator('#addMenu button[data-tool="light"]').click();
  const box = await page.locator('#c').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.55);

  const desktop = await rects(page);
  if (desktop.pad?.hidden || desktop.insp?.hidden) {
    throw new Error('expected visible pad+insp at 1280: ' + JSON.stringify(desktop));
  }
  if (overlap(desktop.pad, desktop.insp)) {
    throw new Error('pad overlaps inspector at 1280: ' + JSON.stringify(desktop));
  }
  if (desktop.pad.left < 200) {
    throw new Error('expected pad shifted right of inspector: ' + JSON.stringify(desktop));
  }
  await page.screenshot({ path: join(out, 'u3-desktop.png'), type: 'png' });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForFunction(() => window.innerWidth <= 360);
  const compact = await rects(page);
  if (!compact.pad?.hidden) {
    throw new Error('expected pad hidden with object sheet at 360: ' + JSON.stringify(compact));
  }
  await page.screenshot({ path: join(out, 'u3-compact.png'), type: 'png' });

  writeFileSync(join(out, 'u3-ui.json'), JSON.stringify({ ok: true, before, desktop, compact }, null, 2) + '\n');
} catch (error) {
  await page.screenshot({ path: join(out, 'u3-ui-fail.png'), type: 'png' }).catch(() => {});
  writeFileSync(join(out, 'u3-ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
