// P13 challenge card check in a real headed Chromium: Eurêka (spill) and Calme (height), card, stars, rewind.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
const base = process.argv.includes('--base')
    ? process.argv[process.argv.indexOf('--base') + 1]
    : 'http://127.0.0.1:4186',
  out = 'output/p13-ui';
mkdirSync(out, { recursive: true });
const lockPath = defaultLockPath(),
  mission = `challenge-ui:${process.pid}`,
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
        !!document.querySelector('.liquid-workshop button:not(:disabled)') &&
        !document.querySelector('.loading-view'),
      null,
      { timeout: 90_000 },
    );
  const card = () =>
    page.evaluate(() => ({
      title: document.querySelector('#liquid-challenge-title')?.textContent,
      stars: document.querySelector('.liquid-challenge')?.getAttribute('data-stars'),
      reading: document.querySelector('.liquid-challenge-reading')?.textContent,
      gauge: document.querySelector('.liquid-challenge-gauge')?.getAttribute('aria-valuenow'),
      clock: document.querySelector('.time-bar-clock')?.textContent,
      toast: document.querySelector('.ui-toast')?.textContent,
    }));
  // Calme: the card shows; stirring hard lifts the water.
  await page.goto(`${base}/?mode=defi#/play/calme`);
  await ready();
  await page.waitForTimeout(2000);
  await page
    .getByRole('button', { name: 'Compris' })
    .click()
    .catch(() => {});
  report.steps.push({ step: 'calme-open', ...(await card()) });
  const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
  for (let k = 0; k < 6; k++) {
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.62);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.45, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1500);
  report.steps.push({ step: 'calme-stirred', ...(await card()) });
  await page.screenshot({ path: `${out}/calme-defi.png` });
  // Rewind to the start: the attempt forgets the future.
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.locator('.time-bar-rewind input').focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(1500);
  report.steps.push({ step: 'calme-rewound', ...(await card()) });
  // The banner's tabs: « Libre » takes the card away, « Défi » brings it back.
  await page.getByRole('tab', { name: 'Libre' }).click();
  const closed = await page.locator('.liquid-challenge').count();
  await page.getByRole('tab', { name: 'Défi' }).click();
  report.steps.push({
    step: 'close-reopen',
    closed,
    reopened: await page.locator('.liquid-challenge').count(),
  });
  // Drawer tag.
  await page.getByRole('button', { name: 'Expériences' }).click();
  await page.waitForTimeout(500);
  report.steps.push({ step: 'drawer', tags: await page.locator('.play-drawer-tag').count() });
  await page.keyboard.press('Escape');
  // Vagues: two challenges, choice.
  await page.goto(`${base}/?mode=defi#/play/vagues`);
  await ready();
  await page.waitForTimeout(1500);
  report.steps.push({
    step: 'vagues',
    choices: await page.locator('.liquid-challenge-choice button').count(),
    ...(await card()),
  });
  await page.screenshot({ path: `${out}/vagues-defi.png` });
} catch (error) {
  report.errors.push(String(error));
} finally {
  await browser.close();
  release(lockPath, mission);
  writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
