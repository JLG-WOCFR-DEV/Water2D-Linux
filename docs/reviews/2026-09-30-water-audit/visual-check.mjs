import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = dirname(new URL(import.meta.url).pathname);
mkdirSync(join(dir, 'captures'), { recursive: true });
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const report = { startedAt: new Date().toISOString(), cases: [], errors: [] };
try {
  for (const [name, query] of [
    ['2d', 'mode=2d'],
    ['3d-day', 'mode=3d&cameraangle=oblique&ambiance=midi'],
    ['3d-ssfr', 'mode=3d&renderer=ssfr&cameraangle=oblique&ambiance=midi'],
    ['3d-underwater', 'mode=3d&cameraangle=underwater&ambiance=midi'],
    ['3d-grazing-night', 'mode=3d&cameraangle=grazing&ambiance=nuit'],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`http://127.0.0.1:4186/?${query}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const h = window.__gpuHealth?.();
      return h?.ready && h.completedFrameCount >= 3 && !h.fatalGpuError;
    }, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
    if (await page.locator('#o_pause').count()) {
      const h = await page.evaluate(() => window.__gpuHealth?.());
      if (!h?.paused) await page.locator('#o_pause').click();
    }
    await page.waitForTimeout(250);
    const health = await page.evaluate(() => window.__gpuHealth?.());
    const healthErrors = [health?.fatalGpuError, health?.rendererError, health?.simulationError, health?.rendererSwitchError].filter(Boolean);
    if (healthErrors.length) throw new Error(`${name}: ${healthErrors.join('; ')}`);
    await page.screenshot({ path: join(dir, 'captures', `${name}-ui.png`) });
    await page.evaluate(() => {
      for (const id of ['modebar','panel','insp','hud','pfps','loadStatus','boot','gizmo','swimPad','lightpreview','lampgizmo']) {
        const el = document.getElementById(id);
        if (el) el.style.visibility = 'hidden';
      }
    });
    await page.locator('#c').screenshot({ path: join(dir, 'captures', `${name}.png`) });
    report.cases.push({ name, query, health, errors });
    if (errors.some(message => !/favicon/i.test(message))) throw new Error(`${name}: ${errors.join('; ')}`);
    await context.close();
  }
} catch (error) {
  report.errors.push(error.stack || String(error));
  process.exitCode = 1;
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(dir, 'visual-check.json'), JSON.stringify(report, null, 2));
}
