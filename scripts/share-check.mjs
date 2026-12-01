// P14 share check: photo, clip and link in a real headed Chromium (the in-app pane may be hidden and stop frames).
import { chromium } from 'playwright';
import { statSync, writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { mkdirSync } from 'node:fs';
const base = process.argv.includes('--base')
    ? process.argv[process.argv.indexOf('--base') + 1]
    : 'http://127.0.0.1:4186',
  out = 'output/p14';
mkdirSync(out, { recursive: true });
const lockPath = defaultLockPath(),
  mission = `share-check:${process.pid}`;
const lock = acquire(lockPath, mission, { ttlMinutes: 20 });
if (!lock.ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const report = { steps: [], errors: [] };
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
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
  await page.goto(`${base}/#/atelier/jet`);
  await ready();
  await page.waitForTimeout(3000);
  await page
    .getByRole('button', { name: 'Compris' })
    .click()
    .catch(() => {});
  const openShare = () =>
    page.evaluate(() => {
      document.querySelectorAll('details[open]').forEach((d) => d.removeAttribute('open'));
      document.querySelector('.liquid-share-menu').setAttribute('open', '');
    });
  // Photo
  await openShare();
  let download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Photo' }).click();
  let file = await download;
  await file.saveAs(`${out}/photo.png`);
  report.steps.push({
    step: 'photo',
    name: file.suggestedFilename(),
    bytes: statSync(`${out}/photo.png`).size,
  });
  // Clip: 3 s then stop
  await openShare();
  await page.getByRole('menuitem', { name: /Clip de 10 s/ }).click();
  await page.waitForTimeout(3000);
  const label = await page.locator('.liquid-share-menu .ui-tool-label').textContent();
  await openShare();
  download = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('menuitem', { name: /Arrêter le clip/ }).click();
  file = await download;
  const clipName = file.suggestedFilename();
  await file.saveAs(`${out}/${clipName}`);
  report.steps.push({ step: 'clip', label, name: clipName, bytes: statSync(`${out}/${clipName}`).size });
  // Link: add a duck, change light? (free workshop has no light tool) — use forces state from the jet preset + one object.
  await page.evaluate(() => {
    document.querySelectorAll('details[open]').forEach((d) => d.removeAttribute('open'));
    document.querySelector('.liquid-add-menu').setAttribute('open', '');
  });
  await page.getByRole('menuitem', { name: /Canard/ }).click();
  await page.waitForTimeout(2000);
  await openShare();
  await page.getByRole('menuitem', { name: 'Copier le lien' }).click();
  await page.waitForTimeout(500);
  const link = await page.locator('.liquid-share-link').inputValue();
  report.steps.push({ step: 'link', length: link.length, link });
  // Reopen the link in a fresh page
  const second = await context.newPage();
  second.on('pageerror', (e) => report.errors.push('second: ' + e.message));
  await second.goto(link);
  await second.waitForFunction(
    () => !!document.querySelector('.liquid-workshop button:not(:disabled)'),
    null,
    { timeout: 90_000 },
  );
  await second.waitForTimeout(4000);
  const reopened = await second.evaluate(() => ({
    url: location.href,
    summary: document.getElementById('liquid-summary')?.textContent,
    grips: document.querySelectorAll('.liquid-nozzle-grip').length,
    toast: document.querySelector('.ui-toast')?.textContent,
  }));
  await second.screenshot({ path: `${out}/link-reopened.png` });
  report.steps.push({
    step: 'reopen',
    ...reopened,
    oneNozzle: reopened.grips === 1,
    calloutOpen: await second.evaluate(() => !!document.querySelector('.liquid-callout:not([hidden])')),
  });
} catch (error) {
  report.errors.push(String(error));
} finally {
  await browser.close();
  release(lockPath, mission);
  writeFileSync(`${out}/share-report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
