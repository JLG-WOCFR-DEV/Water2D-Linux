#!/usr/bin/env node
// P10: plays the Forces menu of the free workshop as a person would (mouse only, no notice), under the GPU lock:
// water ball at the centre and a ball thrown in, an adjustable wave machine, a nozzle dropped on a wall and aimed,
// with a rewind after each force. Captures and a JSON report in --out. Usage:
// node scripts/forces-check.mjs [--base http://127.0.0.1:4199] [--out output/p10/forces]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2), option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base', 'http://127.0.0.1:4199').replace(/\/$/, ''), out = path.resolve(option('--out', 'output/p10/forces'));
const MISSION = `forces-check:${process.pid}`;
const report = { base, startedAt: new Date().toISOString(), steps: [], pageErrors: [], consoleErrors: [], gpuErrors: [] };

const ready = () => !!document.querySelector('canvas.liquid-workshop-canvas') && !document.querySelector('.loading-view')
  && !!document.querySelector('.liquid-workshop button:not(:disabled)');
const clock = page => page.locator('.time-bar-clock').innerText();
const summary = page => page.locator('#liquid-summary').innerText();
const toast = page => page.locator('.ui-toast [role=status]').innerText();
const seconds = text => Number(text.replace(/[^0-9,.]/g, '').replace(',', '.'));

async function shot(page, name) {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}
async function step(page, name, action) {
  const entry = { name };
  try { Object.assign(entry, await action()); entry.ok = true; } catch (error) { entry.ok = false; entry.error = error.message; }
  entry.capture = await shot(page, name);
  entry.clock = await clock(page).catch(() => null);
  entry.summary = await summary(page).catch(() => null);
  report.steps.push(entry);
  console.log(`${name}: ${entry.ok ? 'OK' : `FAIL ${entry.error}`} · ${entry.clock} · ${entry.summary}`);
  return entry;
}
const forcesMenu = async page => { if (!await page.locator('.liquid-forces-menu').evaluate(el => el.open)) await page.locator('.liquid-forces-menu > summary').click(); };
const closeMenus = page => page.evaluate(() => document.querySelectorAll('details[open]').forEach(menu => menu.removeAttribute('open')));
/** Pause, rewind as far as the bar allows (Home on the slider), check the clock went back, resume. */
async function rewindAll(page) {
  // A message may cover the bar for a few seconds; dismiss it as a person would.
  const dismiss = page.getByRole('button', { name: 'Masquer le message' });
  if (await dismiss.isVisible()) await dismiss.click();
  await page.getByRole('button', { name: /^Pause$/ }).click();
  const before = seconds(await clock(page));
  const slider = page.locator('.time-bar-rewind input[type=range]');
  await slider.focus(); await page.keyboard.down('Home'); await page.keyboard.up('Home');
  await page.waitForTimeout(400);
  const after = seconds(await clock(page)), state = await summary(page);
  await page.getByRole('button', { name: /^Reprendre$/ }).click();
  if (!(after < before - 1)) throw new Error(`clock did not go back: ${before} → ${after}`);
  return { rewoundFrom: before, rewoundTo: after, summaryAfterRewind: state };
}
async function drag(page, from, to, steps = 12) {
  await page.mouse.move(...from); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
  await page.mouse.up();
}
async function open(browser, hash) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try { localStorage.setItem('water2d.gestureHintSeen', '1'); } catch { /* the hint then stays */ }
    const errors = window.__forcesGpuErrors = [];
    if (!globalThis.GPUAdapter) return;
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...a) {
      const device = await requestDevice.apply(this, a);
      device.addEventListener('uncapturederror', event => errors.push(event.error.message));
      return device;
    };
  });
  const page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(`${hash}: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(`${hash}: ${message.text()}`); });
  await page.bringToFront();
  await page.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForFunction(ready, undefined, { timeout: 90_000 });
  return { context, page };
}
async function gpuErrors(page, hash) { report.gpuErrors.push(...(await page.evaluate(() => window.__forcesGpuErrors ?? [])).map(e => `${hash}: ${e}`)); }

async function run(browser) {
  mkdirSync(out, { recursive: true });
  // 1. Water ball at the centre, then a ball thrown into it.
  {
    const { context, page } = await open(browser, '#/atelier');
    await page.waitForTimeout(1500);
    await step(page, '1a-forces-menu', async () => { await forcesMenu(page); await page.getByRole('button', { name: /Gravité libre/ }).click(); return {}; });
    await step(page, '1b-dial-drag', async () => {
      const dial = await page.locator('.liquid-dial').boundingBox();
      const c = [dial.x + dial.width / 2, dial.y + dial.height / 2];
      await drag(page, [c[0], c[1] + 30], [c[0] + 30, c[1]], 20); // down → right, one command per frame at most
      return { dial: await page.locator('.liquid-dial').getAttribute('aria-valuetext') };
    });
    await page.waitForTimeout(2500);
    await step(page, '1c-gravity-right', async () => ({}));
    await step(page, '1d-centre', async () => { await forcesMenu(page); await page.getByRole('radio', { name: 'Au centre' }).click(); await closeMenus(page); await page.waitForTimeout(7000); return {}; });
    await step(page, '1e-ball-added', async () => {
      await page.locator('.liquid-add-menu > summary').click(); await page.getByRole('menuitem', { name: 'Balle' }).click();
      await page.keyboard.press('Escape'); await page.waitForTimeout(2500); return {};
    });
    await step(page, '1f-ball-thrown', async () => {
      const target = page.locator('.liquid-object').first(), box = await target.boundingBox();
      const canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      const from = [box.x + box.width / 2, box.y + box.height / 2], to = [canvas.x + canvas.width / 2, canvas.y + canvas.height * 0.45];
      await drag(page, from, [from[0] + (to[0] - from[0]) * 0.4, from[1] + (to[1] - from[1]) * 0.4], 6);
      await page.waitForTimeout(1500); return { from, to };
    });
    await step(page, '1g-rewind', () => rewindAll(page));
    await page.waitForTimeout(2000);
    await step(page, '1h-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier'); await context.close();
  }
  // 2. Wave machine, adjustable.
  {
    const { context, page } = await open(browser, '#/atelier');
    await step(page, '2a-wave-machine', async () => { await forcesMenu(page); await page.getByRole('button', { name: /Machine à vagues/ }).click(); await closeMenus(page); await page.waitForTimeout(8000); return {}; });
    await step(page, '2b-fast-strong', async () => {
      await forcesMenu(page); await page.getByRole('radio', { name: 'Rapide' }).click(); await page.getByRole('radio', { name: 'Forte' }).click();
      await closeMenus(page); await page.waitForTimeout(6000); return {};
    });
    await step(page, '2c-rewind', () => rewindAll(page));
    await page.waitForTimeout(2000);
    await step(page, '2d-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier'); await context.close();
  }
  // 3. A nozzle dropped on the back wall from the tray, then aimed by its handle; a second nozzle replaces it.
  {
    const { context, page } = await open(browser, '#/atelier');
    await step(page, '3a-nozzle-dropped', async () => {
      await page.locator('.liquid-add-menu > summary').click();
      const item = await page.getByRole('menuitem', { name: 'Buse' }).boundingBox(), canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await drag(page, [item.x + item.width / 2, item.y + item.height / 2], [canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.33], 16);
      await page.waitForTimeout(3000); return {};
    });
    await step(page, '3b-nozzle-aimed', async () => {
      const handle = await page.locator('.liquid-nozzle-handle').boundingBox();
      const from = [handle.x + handle.width / 2, handle.y + handle.height / 2];
      await drag(page, from, [from[0] + 160, from[1] - 140], 16);
      await page.waitForTimeout(3000); return { handle: from };
    });
    await step(page, '3b-nozzle-close', async () => {
      const canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await page.mouse.wheel(0, -600); await page.waitForTimeout(800);
      const file = await shot(page, '3b-nozzle-close-view'); await page.mouse.wheel(0, 600); await page.waitForTimeout(300);
      return { closeUp: file };
    });
    await step(page, '3c-flow-strong', async () => { await forcesMenu(page); await page.getByRole('radio', { name: 'Fort', exact: true }).click(); await closeMenus(page); await page.waitForTimeout(3000); return {}; });
    await step(page, '3d-second-nozzle', async () => {
      await forcesMenu(page);
      const chip = await page.locator('.liquid-nozzle-chip').boundingBox(), canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await drag(page, [chip.x + chip.width / 2, chip.y + chip.height / 2], [canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.45], 16);
      await page.waitForTimeout(300); const message = await toast(page);
      await page.waitForTimeout(2500); return { message };
    });
    await step(page, '3e-rewind', () => rewindAll(page));
    await page.waitForTimeout(2000);
    await step(page, '3f-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier'); await context.close();
  }
  // 5. The panel with the three forces on, on a desktop and on a phone.
  for (const [name, viewport] of [['5a-panel', null], ['5b-panel-phone', { width: 375, height: 812 }]]) {
    const { context, page } = await open(browser, '#/atelier');
    if (viewport) await page.setViewportSize(viewport);
    await step(page, name, async () => {
      await forcesMenu(page);
      for (const toggle of [/Gravité libre/, /Machine à vagues/, /Jet d’eau/]) await page.getByRole('button', { name: toggle }).click();
      await forcesMenu(page); await page.waitForTimeout(2500);
      const panel = await page.locator('.liquid-forces-panel').boundingBox(), size = page.viewportSize();
      return { panelInside: panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= size.width && panel.y + panel.height <= size.height };
    });
    await gpuErrors(page, '#/atelier'); await context.close();
  }
  // 4. The drawer's workshop vignettes and the three presets.
  {
    const { context, page } = await open(browser, '#/atelier');
    await step(page, '4a-drawer', async () => { await page.getByRole('button', { name: 'Expériences' }).click(); await page.getByRole('heading', { name: 'Ateliers' }).scrollIntoViewIfNeeded(); return {}; });
    await gpuErrors(page, '#/atelier'); await context.close();
    for (const [preset, wait] of [['boule', 8], ['vagues', 8], ['jet', 4]]) {
      const opened = await open(browser, `#/atelier/${preset}`);
      await opened.page.waitForTimeout(wait * 1000);
      await step(opened.page, `4-${preset}`, async () => ({}));
      await gpuErrors(opened.page, `#/atelier/${preset}`); await opened.context.close();
    }
  }
}

let locked = false, browser;
try {
  const lock = acquire(defaultLockPath(), MISSION);
  if (!lock.ok) { console.error(`GPU lock held by ${lock.record?.mission}`); process.exitCode = 3; }
  else {
    locked = true;
    browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
    await run(browser);
    report.valid = report.steps.every(s => s.ok) && !report.pageErrors.length && !report.consoleErrors.length && !report.gpuErrors.length;
    process.exitCode = report.valid ? 0 : 1;
  }
} catch (error) { report.error = error.stack ?? error.message; console.error(report.error); process.exitCode = 1; }
finally {
  await browser?.close();
  if (locked && !release(defaultLockPath(), MISSION).ok) { console.error('GPU lock release refused'); process.exitCode = 3; }
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'report.json'), `${JSON.stringify({ ...report, finishedAt: new Date().toISOString() }, null, 2)}\n`);
}
