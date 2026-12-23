#!/usr/bin/env node
// Plan of 12 December, sheet 5: the first minute, scripted, on the artifact package (node scripts/build-artifact.mjs
// first). It does what the protocol asks a visitor (docs/refonte-2026-10/user-test-protocol.md) and times each step:
//   landing → its first link, the pebble held above the aquarium → « Lâcher le galet » → back, the free workshop → stir (a drag in the water) → add the boulder from the Add menu → rewind to
//   before the boulder (keyboard on the rewind slider) → reload the page.
// It cannot tell where a person hesitates; it tells which steps exist, how long the machine makes one wait, and what is
// lost. Headless Chromium with the GPU; one line per step, the report in output/first-minute/report.json.
//   node scripts/first-minute-check.mjs [--dir output/artifact] [--width 1280 --height 800] [--touch]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dir = path.resolve(option('--dir', 'output/artifact')),
  width = Number(option('--width', 1280)),
  height = Number(option('--height', 800)),
  touch = args.includes('--touch'),
  out = path.resolve(option('--out', 'output/first-minute'));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
};
const server = createServer((request, response) => {
  let file = path.join(dir, decodeURIComponent(new URL(request.url, 'http://local').pathname));
  if (!file.startsWith(dir)) return void response.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!existsSync(file)) return void response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const lockPath = defaultLockPath(),
  mission = `first-minute:${process.pid}`;
if (!acquire(lockPath, mission, { ttlMinutes: 15 }).ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ],
});
const report = { viewport: [width, height], touch, steps: [], errors: [] };
const started = Date.now();
const step = (name, details = {}) => {
  const line = { name, atMs: Date.now() - started, ...details };
  report.steps.push(line);
  console.log(JSON.stringify(line));
};
try {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  const state = () =>
    page.evaluate(() => ({
      clock: document.querySelector('.time-bar-clock')?.textContent ?? null,
      objects: [...document.querySelectorAll('.liquid-objects .liquid-object')].map((b) =>
        b.getAttribute('aria-label'),
      ),
      toast: document.querySelector('.ui-toast')?.textContent || null,
      callout: document.querySelector('.liquid-callout:not([hidden])')?.textContent ?? null,
    }));
  const ready = () =>
    page.waitForFunction(
      () =>
        !!document.querySelector('canvas.liquid-workshop-canvas') &&
        !document.querySelector('.loading-view') &&
        !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)'),
      null,
      { timeout: 120_000 },
    );

  await page.goto(base);
  const entry = await page.evaluate(() => {
    const links = [...document.querySelectorAll('a[href]')].filter((a) =>
      /app\/index\.html(#\/atelier)?$/.test(a.getAttribute('href')),
    );
    return links.map((a) => a.textContent.trim().slice(0, 60));
  });
  step('landing', { appLinks: entry });
  await page.locator('a[href$="app/index.html"]').first().click();
  await ready();
  step('pebble ready', await state());
  await page
    .getByRole('button', { name: /Lâcher le galet/ })
    .first()
    .click();
  await page.waitForTimeout(3000);
  step('pebble let go', {
    takenBack: await page
      .getByRole('button', { name: /Reprendre le galet/ })
      .first()
      .isVisible(),
    ...(await state()),
  });

  await page.goto(base);
  await page.locator('a[href$="#/atelier"]').first().click();
  await ready();
  step('workshop ready', await state());

  // Stir: a drag across the middle of the canvas, as a hand would.
  const box = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
  const y = box.y + box.height * 0.62;
  await page.mouse.move(box.x + box.width * 0.35, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x + box.width * (0.35 + 0.025 * i), y - 8 * Math.sin(i), { steps: 2 });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(1500);
  step('stirred', await state());

  // Add the boulder through the menu, as a click.
  const addMenu = page.locator('.liquid-add-menu > summary');
  const addVisible = await addMenu.isVisible().catch(() => false);
  if (addVisible) {
    await addMenu.click();
    await page.getByRole('menuitem', { name: /Gros rocher/ }).click();
    await page.waitForTimeout(3000);
  }
  step('boulder added', { addMenuVisible: addVisible, ...(await state()) });

  // Back to before the boulder: the rewind slider, keyboard only (Home = the oldest instant kept).
  const slider = page.locator('.time-bar-rewind input[type="range"]');
  const sliderUsable = (await slider.count()) > 0 && (await slider.isEnabled());
  if (sliderUsable) {
    await slider.focus();
    await page.keyboard.down('Home');
    await page.keyboard.up('Home');
    await page.waitForTimeout(2500);
  }
  step('rewound', { sliderUsable, ...(await state()) });

  await page.reload();
  await ready();
  await page.waitForTimeout(1500);
  step('reloaded', await state());
} catch (error) {
  report.errors.push(String(error?.stack ?? error));
} finally {
  await browser.close();
  release(lockPath, mission);
  server.close();
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (report.errors.length) console.log(JSON.stringify(report.errors, null, 2));
  process.exitCode = report.errors.length ? 1 : 0;
}
