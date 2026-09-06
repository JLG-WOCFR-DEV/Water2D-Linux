// Reproduction of the Pause/tools overlap, including the shared 2D header.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] || 'http://127.0.0.1:4200';
const output = fileURLToPath(new URL('./', import.meta.url));
const report = { ok: false, base, cases: [], errors: [] };
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
try {
  for (const mode of ['3d', '2d']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
    await page.goto(`${base}/?mode=${mode}&pcount=4000&preset=med`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__simRef && !document.getElementById('tools').hidden);
    if (mode === '3d') await page.waitForFunction(() => window.__gpuHealth?.().frameCount >= 6);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => document.getElementById('o_pause').textContent === 'Reprendre');
    for (const [width, height] of [[1280, 720], [960, 720], [640, 360], [360, 800]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => Math.ceil(document.getElementById('modebar').getBoundingClientRect().height) === parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-h')));
      await page.waitForTimeout(250);
      const layout = await page.evaluate(() => {
        const bar = document.getElementById('modebar').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('#modebar button')].filter(el => el.getClientRects().length).map(el => {
          const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
          return { id: el.id || el.dataset.tool, reachable: (hit === el || el.contains(hit)) && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
        });
        const panels = ['panel', 'insp'].map(id => {
          const el = document.getElementById(id), r = el.getBoundingClientRect();
          return { id, clear: !el.getClientRects().length || (r.top >= bar.bottom && r.bottom <= innerHeight) };
        });
        return { barHeight: bar.height, buttons, panels };
      });
      if (!layout.buttons.length || layout.buttons.some(b => !b.reachable) || layout.panels.some(p => !p.clear)) {
        throw new Error(`${mode} ${width}x${height}: ${JSON.stringify(layout)}`);
      }
      await page.locator('#o_pause').click();
      await page.waitForFunction(() => document.getElementById('o_pause').textContent === 'Pause');
      await page.locator('#o_pause').click();
      await page.waitForFunction(() => document.getElementById('o_pause').textContent === 'Reprendre');
      const screenshot = `layout-${mode}-${width}x${height}.png`;
      await page.screenshot({ path: output+screenshot });
      report.cases.push({ mode, width, height, ...layout, screenshot });
    }
    await context.close();
  }
  if (report.errors.length) throw new Error(report.errors.join(' | '));
  report.ok = true;
} catch (error) {
  report.errors.push(String(error));
  process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(output+'layout-REPORT.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
