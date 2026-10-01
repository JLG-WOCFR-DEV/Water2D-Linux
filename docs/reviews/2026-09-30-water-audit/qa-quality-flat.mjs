import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const directory = dirname(new URL(import.meta.url).pathname);
const captures = join(directory, 'quality-flat-captures');
mkdirSync(captures, { recursive: true });
const report = { cases: [], errors: [] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      page.on('pageerror', error => report.errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error' && !/favicon/i.test(message.text())) report.errors.push(message.text()); });
      await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
      await page.goto('http://127.0.0.1:4186/?mode=flex&renderer=hybrid');
      await page.waitForFunction(() => window.__gpuHealth?.()?.ready, null, { timeout: 90000 });
      await page.locator('#o_pause').click();
      if (await page.locator('#panel').evaluate(el => el.classList.contains('closed'))) await page.locator('#panelToggle').click();
      await page.locator('#o_preset').focus();
      await page.keyboard.press('Tab');
      const keyboardFocus = await page.evaluate(() => document.activeElement?.id);
      const style = await page.locator('.quality-controls').evaluate(el => {
        const s = getComputedStyle(el);
        return { background: s.backgroundColor, borderTop: s.borderTopWidth, borderBottom: s.borderBottomWidth, radius: s.borderRadius, padding: s.padding };
      });
      const geometry = await page.locator('#panel').evaluate(el => {
        const p = el.getBoundingClientRect();
        const controls = ['o_preset', 'o_auto', 'o_ambiance3'].map(id => {
          const control = document.getElementById(id), r = control.getBoundingClientRect();
          return { id, visible: r.width > 0 && r.height > 0, fits: r.left >= p.left && r.right <= p.right };
        });
        return { panelFits: p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, controls };
      });
      await page.mouse.move(2, 2);
      await page.screenshot({ path: join(captures, `${viewport.width}.png`), fullPage: true });
      await page.locator('#o_ambiance3').scrollIntoViewIfNeeded();
      const ambienceReachable = await page.locator('#o_ambiance3').evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      });
      report.cases.push({ viewport, style, geometry, keyboardFocus, ambienceReachable,
        passed: keyboardFocus === 'o_auto' && geometry.panelFits && geometry.controls.every(c => c.visible && c.fits) && ambienceReachable });
    } finally { await context.close(); }
  }
} catch (error) { report.errors.push(error.stack || String(error)); }
finally {
  await browser.close();
  report.ok = report.errors.length === 0 && report.cases.length === 3 && report.cases.every(c => c.passed);
  writeFileSync(join(directory, 'quality-flat.json'), JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
