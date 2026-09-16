import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

try {
  await page.addInitScript(() => {
    try { localStorage.removeItem('water2d.library.v1'); } catch { /* ignore */ }
  });
  await page.goto(`${base}/?mode=3d&renderer=heightfield&duck`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window.__gpuHealth?.()?.completedFrameCount ?? 0) > 0, null, { timeout: 90_000 });
  await page.locator('#o_library').click();
  await page.locator('#librarySave').click();
  await page.waitForFunction(() => (window.__sceneLibrary?.()?.total ?? 0) >= 1, null, { timeout: 20_000 });
  const afterSave = await page.evaluate(() => window.__sceneLibrary?.());
  await page.screenshot({ path: join(out, 'r2-saved.png'), type: 'png' });

  await page.locator('#mode2d').click();
  await page.waitForFunction(() => window.__bootState?.phase === 'running' && window.__bootState?.mode === '2d', null, { timeout: 90_000 });
  await page.locator('#o_library').click();
  const afterMode = await page.evaluate(() => window.__sceneLibrary?.());
  await page.screenshot({ path: join(out, 'r2-mode2d.png'), type: 'png' });

  const summary = {
    ok: true,
    afterSave,
    afterMode,
    note: 'Copie figée en 3D ; en 2D elle reste « ailleurs », pas une liste 2D fantôme.',
  };
  writeFileSync(join(out, 'r2-ui.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, saved: afterSave, mode2d: afterMode }));
} catch (error) {
  await page.screenshot({ path: join(out, 'r2-ui-fail.png'), type: 'png' }).catch(() => {});
  writeFileSync(join(out, 'r2-ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
