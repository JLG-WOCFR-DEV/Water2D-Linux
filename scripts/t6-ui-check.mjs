// P17 T6 interface check in a real headed Chromium: first views, slopes (Courant), spin and stop reminder (Thé), moon (Marées).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
const base = process.argv.includes('--base')
    ? process.argv[process.argv.indexOf('--base') + 1]
    : 'http://127.0.0.1:4186',
  out = 'output/p17-ui';
mkdirSync(out, { recursive: true });
const lockPath = defaultLockPath(),
  mission = `t6-ui:${process.pid}`,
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
  const ready = () =>
    page.waitForFunction(
      () =>
        !document.querySelector('.loading-view') &&
        /[1-9]/.test(document.querySelector('.time-bar-clock')?.textContent ?? ''),
      null,
      { timeout: 120_000 },
    );
  const facts = () =>
    page.evaluate(() => ({
      summary: document.querySelector('#liquid-summary')?.textContent,
      clock: document.querySelector('.time-bar-clock')?.textContent,
      toast: document.querySelector('.ui-toast')?.textContent,
      challenge: document.querySelector('.liquid-challenge-reading')?.textContent,
    }));
  const open = async (id) => {
    await page.goto(`${base}/?mode=defi#/play/${id}`);
    await ready();
    await page
      .getByRole('button', { name: 'Compris' })
      .click({ timeout: 1500 })
      .catch(() => {});
  };

  await open('rupture-barrage');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/rupture-barrage.png` });
  report.steps.push({ step: 'barrage', ...(await facts()) });

  await open('courant-densite');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/courant-densite.png` });
  await page.locator('.liquid-gravity-menu summary').click();
  const slopes = await page.locator('.liquid-gravity-menu [role=menuitemradio]').allTextContents();
  await page.getByRole('menuitemradio', { name: 'Pente douce' }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/courant-pente.png` });
  report.steps.push({ step: 'courant', slopes, ...(await facts()) });

  await open('feuilles-the');
  await page.waitForTimeout(1500);
  await page.locator('.liquid-spin-menu summary').click();
  const spins = await page.locator('.liquid-spin-menu [role=menuitemradio]').allTextContents();
  await page.keyboard.press('Escape');
  await page
    .locator('.liquid-spin-menu summary')
    .click({ force: true })
    .catch(() => {});
  await page
    .locator('.liquid-spin-menu summary')
    .click({ force: true })
    .catch(() => {});
  await page.screenshot({ path: `${out}/feuilles-the.png` });
  const reminder = await page
    .waitForFunction(() => document.querySelector('.ui-toast')?.textContent?.includes('Arrêtez'), null, {
      timeout: 60_000,
    })
    .then(
      () => true,
      () => false,
    );
  report.steps.push({ step: 'the', spins, reminder, ...(await facts()) });
  await page.screenshot({ path: `${out}/feuilles-the-rappel.png` });

  await open('marees');
  await page.waitForTimeout(2500);
  const moon = page.getByRole('button', { name: 'Déplacer la lune' }),
    before = await moon.boundingBox();
  await page.screenshot({ path: `${out}/marees.png` });
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2 + 60, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(3000);
  const dragged = await moon.boundingBox();
  await page.screenshot({ path: `${out}/marees-lune-deplacee.png` });
  await moon.focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(800);
  const home = await moon.boundingBox();
  report.steps.push({
    step: 'marees',
    before,
    dragged,
    home,
    dock: await page.locator('.liquid-gravity-menu, .liquid-forces-menu').count(),
    ...(await facts()),
  });
} catch (error) {
  report.errors.push(String(error));
} finally {
  await browser.close();
  release(lockPath, mission);
  writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
