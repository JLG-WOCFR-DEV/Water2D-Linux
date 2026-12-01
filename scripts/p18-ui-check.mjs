// P18 Plage interface check in a real headed Chromium: the beach drawn, the challenge's line, the four strokes, a run.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
const base = process.argv.includes('--base')
    ? process.argv[process.argv.indexOf('--base') + 1]
    : 'http://127.0.0.1:4186',
  out = 'output/p18-ui';
mkdirSync(out, { recursive: true });
const lockPath = defaultLockPath(),
  mission = `p18-ui:${process.pid}`,
  lock = acquire(lockPath, mission, { ttlMinutes: 20 });
if (!lock.ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const report = { steps: [], errors: [] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text());
  });
  const facts = () =>
    page.evaluate(() => ({
      clock: document.querySelector('.time-bar-clock')?.textContent,
      challenge: document.querySelector('.liquid-challenge-reading')?.textContent,
      stars: document.querySelector('.liquid-challenge')?.getAttribute('data-stars'),
      toast: document.querySelector('.ui-toast')?.textContent,
      region: document.querySelector('.liquid-region-mark polygon')?.getAttribute('points'),
    }));
  await page.goto(`${base}/?mode=defi#/play/plage`);
  await page.waitForFunction(
    () =>
      !document.querySelector('.loading-view') &&
      /[1-9]/.test(document.querySelector('.time-bar-clock')?.textContent ?? ''),
    null,
    { timeout: 120_000 },
  );
  await page
    .getByRole('button', { name: 'Compris' })
    .click({ timeout: 1500 })
    .catch(() => {});
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/plage-repos.png` });
  report.steps.push({ step: 'rest', ...(await facts()) });
  await page.locator('.liquid-forces-menu summary').click();
  const sections = await page.locator('.liquid-forces-panel > section').count();
  const strokes = await page.locator('.liquid-pulse [role=radio]').allTextContents();
  await page.screenshot({ path: `${out}/plage-menu.png` });
  await page.locator('.liquid-pulse [role=radio]').last().click();
  await page.locator('.liquid-pulse-go').click();
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${out}/plage-vague.png` });
  await page.waitForTimeout(2500);
  report.steps.push({ step: 'strong-1', sections, strokes, ...(await facts()) });
  await page.screenshot({ path: `${out}/plage-remontee.png` });
  await page.locator('.liquid-pulse-return').click();
  await page.waitForTimeout(3600);
  await page.locator('.liquid-pulse-go').click();
  await page.waitForTimeout(4000);
  report.steps.push({ step: 'strong-2', ...(await facts()) });
  await page.screenshot({ path: `${out}/plage-deux-coups.png` });
  await page.keyboard.press('Escape');
  const tray = await page.locator('.liquid-tray-nozzle').count();
  report.steps.push({ step: 'tray', nozzleInTray: tray });
} catch (error) {
  report.errors.push(String(error));
} finally {
  await browser.close();
  release(lockPath, mission);
  writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
