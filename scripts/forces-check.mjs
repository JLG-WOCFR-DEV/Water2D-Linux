#!/usr/bin/env node
// P10: plays the Forces menu of the free workshop as a person would (mouse only, no notice), under the GPU lock:
// water ball at the centre and a ball thrown in, an adjustable wave machine, two nozzles flowing at once (one dropped
// and aimed, one stopped on its own), an attractor dragged under the finger, with a rewind after each force.
// Captures and a JSON report in --out. Usage:
// node scripts/forces-check.mjs [--base http://127.0.0.1:4199] [--out output/p10/forces]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4199').replace(/\/$/, ''),
  out = path.resolve(option('--out', 'output/p10/forces'));
const MISSION = `forces-check:${process.pid}`;
const report = {
  base,
  startedAt: new Date().toISOString(),
  steps: [],
  pageErrors: [],
  consoleErrors: [],
  gpuErrors: [],
};

const ready = () =>
  !!document.querySelector('canvas.liquid-workshop-canvas') &&
  !document.querySelector('.loading-view') &&
  !!document.querySelector('.liquid-workshop button:not(:disabled)');
const clock = (page) => page.locator('.time-bar-clock').innerText();
const summary = (page) => page.locator('#liquid-summary').innerText();
const toast = (page) => page.locator('.ui-toast [role=status]').innerText();
const seconds = (text) => Number(text.replace(/[^0-9,.]/g, '').replace(',', '.'));

async function shot(page, name) {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}
async function step(page, name, action) {
  const entry = { name };
  try {
    Object.assign(entry, await action());
    entry.ok = true;
  } catch (error) {
    entry.ok = false;
    entry.error = error.message;
  }
  entry.capture = await shot(page, name);
  entry.clock = await clock(page).catch(() => null);
  entry.summary = await summary(page).catch(() => null);
  report.steps.push(entry);
  console.log(`${name}: ${entry.ok ? 'OK' : `FAIL ${entry.error}`} · ${entry.clock} · ${entry.summary}`);
  return entry;
}
const forcesMenu = async (page) => {
  if (!(await page.locator('.liquid-forces-menu').evaluate((el) => el.open)))
    await page.locator('.liquid-forces-menu > summary').click();
};
const closeMenus = (page) =>
  page.evaluate(() =>
    document.querySelectorAll('details[open]').forEach((menu) => menu.removeAttribute('open')),
  );
/** Pause, rewind as far as the bar allows (Home on the slider), check the clock went back, resume. */
async function rewindAll(page) {
  // A message may cover the bar for a few seconds; dismiss it as a person would.
  const dismiss = page.getByRole('button', { name: 'Masquer le message' });
  if (await dismiss.isVisible()) await dismiss.click();
  await page.getByRole('button', { name: /^Pause$/ }).click();
  const before = seconds(await clock(page));
  const slider = page.locator('.time-bar-rewind input[type=range]');
  await slider.focus();
  await page.keyboard.down('Home');
  await page.keyboard.up('Home');
  await page.waitForTimeout(400);
  const after = seconds(await clock(page)),
    state = await summary(page);
  await page.getByRole('button', { name: /^Reprendre$/ }).click();
  if (!(after < before - 1)) throw new Error(`clock did not go back: ${before} → ${after}`);
  return { rewoundFrom: before, rewoundTo: after, summaryAfterRewind: state };
}
/** Pause and rewind about `seconds` by a click on the slider (value from −available to 0), then check the clock. */
async function rewindBy(page, back) {
  const dismiss = page.getByRole('button', { name: 'Masquer le message' });
  if (await dismiss.isVisible()) await dismiss.click();
  await page.getByRole('button', { name: /^Pause$/ }).click();
  const before = seconds(await clock(page)),
    slider = page.locator('.time-bar-rewind input[type=range]');
  const available = -Number(await slider.getAttribute('min')),
    box = await slider.boundingBox();
  // The thumb's centre runs from half a thumb inside each end: aim on that track.
  const thumb = Math.min(16, box.height),
    fraction = Math.max(0, 1 - Math.min(back, available) / available);
  await page.mouse.click(box.x + thumb / 2 + (box.width - thumb) * fraction, box.y + box.height / 2);
  await page.waitForTimeout(500);
  const after = seconds(await clock(page));
  if (!(after < before - 0.5)) throw new Error(`clock did not go back: ${before} → ${after}`);
  return { rewoundFrom: before, rewoundTo: after };
}
const resume = (page) => page.getByRole('button', { name: /^Reprendre$/ }).click();
const centreOf = (box) => [box.x + box.width / 2, box.y + box.height / 2];
const grips = (page) => page.locator('.liquid-nozzle-grip');
async function drag(page, from, to, steps = 12) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++)
    await page.mouse.move(
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    );
  await page.mouse.up();
}
async function open(browser, hash) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('water2d.gestureHintSeen', '1');
    } catch {
      /* the hint then stays */
    }
    const errors = (window.__forcesGpuErrors = []);
    if (!globalThis.GPUAdapter) return;
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...a) {
      const device = await requestDevice.apply(this, a);
      device.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
      return device;
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => report.pageErrors.push(`${hash}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') report.consoleErrors.push(`${hash}: ${message.text()}`);
  });
  await page.bringToFront();
  await page.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForFunction(ready, undefined, { timeout: 90_000 });
  return { context, page };
}
async function gpuErrors(page, hash) {
  report.gpuErrors.push(
    ...(await page.evaluate(() => window.__forcesGpuErrors ?? [])).map((e) => `${hash}: ${e}`),
  );
}

async function run(browser) {
  mkdirSync(out, { recursive: true });
  // 1. Water ball at the centre, then a ball thrown into it.
  {
    const { context, page } = await open(browser, '#/atelier');
    await page.waitForTimeout(1500);
    await step(page, '1a-forces-menu', async () => {
      await forcesMenu(page);
      await page.getByRole('button', { name: /Gravité libre/ }).click();
      return {};
    });
    await step(page, '1b-dial-drag', async () => {
      const dial = await page.locator('.liquid-dial').boundingBox();
      const c = [dial.x + dial.width / 2, dial.y + dial.height / 2];
      await drag(page, [c[0], c[1] + 30], [c[0] + 30, c[1]], 20); // down → right, one command per frame at most
      return { dial: await page.locator('.liquid-dial').getAttribute('aria-valuetext') };
    });
    await page.waitForTimeout(2500);
    await step(page, '1c-gravity-right', async () => ({}));
    await step(page, '1d-centre', async () => {
      await forcesMenu(page);
      await page.getByRole('radio', { name: 'Au centre' }).click();
      await closeMenus(page);
      await page.waitForTimeout(7000);
      return {};
    });
    await step(page, '1e-ball-added', async () => {
      await page.locator('.liquid-add-menu > summary').click();
      await page.getByRole('menuitem', { name: 'Balle' }).click();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(2500);
      return {};
    });
    await step(page, '1f-ball-thrown', async () => {
      const target = page.locator('.liquid-object').first(),
        box = await target.boundingBox();
      const canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      const from = [box.x + box.width / 2, box.y + box.height / 2],
        to = [canvas.x + canvas.width / 2, canvas.y + canvas.height * 0.45];
      await drag(page, from, [from[0] + (to[0] - from[0]) * 0.4, from[1] + (to[1] - from[1]) * 0.4], 6);
      await page.waitForTimeout(1500);
      return { from, to };
    });
    await step(page, '1g-rewind', () => rewindAll(page));
    await page.waitForTimeout(2000);
    await step(page, '1h-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier');
    await context.close();
  }
  // 2. Wave machine, adjustable.
  {
    const { context, page } = await open(browser, '#/atelier');
    await step(page, '2a-wave-machine', async () => {
      await forcesMenu(page);
      await page.getByRole('button', { name: /Machine à vagues/ }).click();
      await closeMenus(page);
      await page.waitForTimeout(8000);
      return {};
    });
    await step(page, '2b-fast-strong', async () => {
      await forcesMenu(page);
      await page.getByRole('radio', { name: 'Rapide' }).click();
      await page.getByRole('radio', { name: 'Forte' }).click();
      await closeMenus(page);
      await page.waitForTimeout(6000);
      return {};
    });
    await step(page, '2c-rewind', () => rewindAll(page));
    await page.waitForTimeout(2000);
    await step(page, '2d-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier');
    await context.close();
  }
  // 3. A nozzle dropped on the back wall from the tray, aimed by its handle; a second one flows at the same time; the
  // first is stopped on its own; a rewind brings both back, a full rewind none.
  {
    const { context, page } = await open(browser, '#/atelier');
    // Simulated clocks of each change, to know what a rewind must bring back.
    const at = {};
    await step(page, '3a-nozzle-dropped', async () => {
      await page.locator('.liquid-add-menu > summary').click();
      const item = await page.getByRole('menuitem', { name: 'Buse' }).boundingBox(),
        canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await drag(
        page,
        [item.x + item.width / 2, item.y + item.height / 2],
        [canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.33],
        16,
      );
      at.dropped = seconds(await clock(page));
      await page.waitForTimeout(3000);
      if ((await grips(page).count()) !== 1) throw new Error('one nozzle expected');
      return {};
    });
    await step(page, '3b-nozzle-aimed', async () => {
      const handle = await page.locator('.liquid-nozzle-handle').first().boundingBox();
      const from = [handle.x + handle.width / 2, handle.y + handle.height / 2];
      await drag(page, from, [from[0] + 160, from[1] - 140], 16);
      at.aimed = seconds(await clock(page));
      await page.waitForTimeout(3000);
      return { handle: from };
    });
    await step(page, '3b-nozzle-close', async () => {
      const canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await page.mouse.wheel(0, -600);
      await page.waitForTimeout(800);
      const file = await shot(page, '3b-nozzle-close-view');
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(300);
      return { closeUp: file };
    });
    await step(page, '3c-flow-strong', async () => {
      await forcesMenu(page);
      await page
        .getByRole('radiogroup', { name: 'Débit, Buse 1' })
        .getByRole('radio', { name: 'Fort', exact: true })
        .click();
      at.strong = seconds(await clock(page));
      await closeMenus(page);
      await page.waitForTimeout(3000);
      return {};
    });
    let removedAt = null;
    await step(page, '3d-two-nozzles', async () => {
      await forcesMenu(page);
      const chip = await page.locator('.liquid-nozzle-chip').boundingBox(),
        canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      await drag(
        page,
        [chip.x + chip.width / 2, chip.y + chip.height / 2],
        [canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.45],
        16,
      );
      at.second = seconds(await clock(page));
      await page.waitForTimeout(3000);
      const flowing = await grips(page).evaluateAll((list) => list.map((grip) => grip.dataset.flowing));
      const text = await summary(page);
      if (flowing.length !== 2 || flowing.some((value) => value !== 'true'))
        throw new Error(`two flowing nozzles expected: ${flowing}`);
      // A new nozzle takes the rate of the one placed before it.
      if (!/buse 1 fort, buse 2 fort/.test(text) || /à l’arrêt/.test(text))
        throw new Error(`summary: ${text}`);
      return { flowing };
    });
    await step(page, '3e-first-stopped', async () => {
      await page.getByRole('button', { name: 'Retirer la buse 1' }).first().click();
      removedAt = at.removed = seconds(await clock(page));
      await page.waitForTimeout(3000);
      const text = await summary(page),
        count = await grips(page).count();
      // The second nozzle keeps flowing and is now the first in the list.
      if (count !== 1 || !/buse 1 fort/.test(text) || /buse 2/.test(text) || /à l’arrêt/.test(text))
        throw new Error(`one nozzle left expected: ${count}, ${text}`);
      return { removedAt };
    });
    await step(page, '3f-rewind-two', async () => {
      // Back to a second before the first nozzle was stopped: both nozzles are there again.
      const now = seconds(await clock(page)),
        rewound = await rewindBy(page, now - removedAt + 1);
      await page.waitForTimeout(800);
      const text = await summary(page),
        count = await grips(page).count();
      await resume(page);
      if (count !== 2 || !/buse 1 fort, buse 2 fort/.test(text))
        throw new Error(`two nozzles expected after the rewind: ${count}, ${text}`);
      return { ...rewound, summaryAfterRewind: text };
    });
    await page.waitForTimeout(2500);
    await step(page, '3g-rewind-all', async () => {
      // As far back as the rewind window allows (about ten seconds): the nozzles as they were at that clock. A tenth of a
      // second around each change is left out, the clock text being rounded.
      const rewound = await rewindAll(page),
        text = rewound.summaryAfterRewind,
        t = rewound.rewoundTo;
      const near = Object.values(at).some((change) => Math.abs(change - t) < 0.15);
      const expected = near
        ? null
        : t < at.dropped
          ? /^(?!.*Jet d’eau)/
          : t < at.strong
            ? /Jet d’eau : buse 1 moyen, réserve/
            : t < at.second
              ? /Jet d’eau : buse 1 fort, réserve/
              : t < at.removed
                ? /buse 1 fort, buse 2 fort/
                : /Jet d’eau : buse 1 fort, réserve/;
      if (expected && !expected.test(text))
        throw new Error(`at ${t} s (changes ${JSON.stringify(at)}): ${text}`);
      return { ...rewound, changes: at };
    });
    await page.waitForTimeout(2000);
    await step(page, '3h-after-rewind', async () => ({}));
    await gpuErrors(page, '#/atelier');
    await context.close();
  }
  // 6. The « Au centre » attractor follows the finger, comes back with a rewind, and « Recentrer » brings it home.
  {
    const { context, page } = await open(browser, '#/atelier/boule');
    await page.waitForTimeout(6000);
    const mark = () => page.locator('.liquid-attractor-mark').boundingBox().then(centreOf);
    let home = null;
    await step(page, '6a-attractor-centre', async () => {
      home = await mark();
      await forcesMenu(page);
      const help = await page.locator('#liquid-attractor-help').innerText();
      await closeMenus(page);
      if (!/le glisser déplace l’attracteur/.test(help)) throw new Error(`help line: ${help}`);
      return { home, help };
    });
    let dropped = null;
    await step(page, '6b-attractor-dragged', async () => {
      const canvas = await page.locator('canvas.liquid-workshop-canvas').boundingBox();
      dropped = [home[0] + canvas.width * 0.14, home[1] - canvas.height * 0.03];
      await drag(page, home, dropped, 24);
      await page.waitForTimeout(400);
      const at = await mark(),
        off = Math.hypot(at[0] - dropped[0], at[1] - dropped[1]);
      if (off > 12) throw new Error(`the attractor is ${off.toFixed(1)} px from the finger`);
      await page.waitForTimeout(4000);
      return { dropped, mark: at, offPx: off, summaryText: await summary(page) };
    });
    await step(page, '6c-rewind', async () => {
      const rewound = await rewindAll(page);
      await page.getByRole('button', { name: /^Pause$/ }).click();
      const at = await mark(),
        off = Math.hypot(at[0] - home[0], at[1] - home[1]);
      await resume(page);
      if (off > 4) throw new Error(`the attractor is ${off.toFixed(1)} px from the centre after the rewind`);
      if (/centre déplacé/.test(rewound.summaryAfterRewind))
        throw new Error(`summary: ${rewound.summaryAfterRewind}`);
      return { ...rewound, mark: at };
    });
    await step(page, '6d-recentre', async () => {
      await page.waitForTimeout(1500);
      await drag(page, home, [home[0] - 120, home[1] + 30], 16);
      await page.waitForTimeout(1500);
      const moved = await mark();
      await forcesMenu(page);
      await page.getByRole('button', { name: 'Recentrer' }).click();
      await closeMenus(page);
      await page.waitForTimeout(400);
      const at = await mark(),
        off = Math.hypot(at[0] - home[0], at[1] - home[1]);
      if (Math.hypot(moved[0] - home[0], moved[1] - home[1]) < 60 || off > 4)
        throw new Error(`moved to ${moved}, back at ${at} (centre ${home})`);
      await page.waitForTimeout(2500);
      return { moved, mark: at };
    });
    await gpuErrors(page, '#/atelier/boule');
    await context.close();
  }
  // 5. The panel with the three forces on, on a desktop and on a phone.
  for (const [name, viewport] of [
    ['5a-panel', null],
    ['5b-panel-phone', { width: 375, height: 812 }],
  ]) {
    const { context, page } = await open(browser, '#/atelier');
    if (viewport) await page.setViewportSize(viewport);
    await step(page, name, async () => {
      await forcesMenu(page);
      for (const toggle of [/Gravité libre/, /Machine à vagues/, /Jet d’eau/])
        await page.getByRole('button', { name: toggle }).click();
      await forcesMenu(page);
      await page.waitForTimeout(2500);
      const panel = await page.locator('.liquid-forces-panel').boundingBox(),
        size = page.viewportSize();
      return {
        panelInside:
          panel.x >= 0 &&
          panel.y >= 0 &&
          panel.x + panel.width <= size.width &&
          panel.y + panel.height <= size.height,
      };
    });
    await gpuErrors(page, '#/atelier');
    await context.close();
  }
  // 4. The drawer's workshop vignettes and the three presets.
  {
    const { context, page } = await open(browser, '#/atelier');
    await step(page, '4a-drawer', async () => {
      await page.getByRole('button', { name: 'Expériences' }).click();
      await page.getByRole('heading', { name: 'Ateliers' }).scrollIntoViewIfNeeded();
      return {};
    });
    await gpuErrors(page, '#/atelier');
    await context.close();
    for (const [preset, wait] of [
      ['boule', 8],
      ['vagues', 8],
      ['jet', 4],
    ]) {
      const opened = await open(browser, `#/atelier/${preset}`);
      await opened.page.waitForTimeout(wait * 1000);
      await step(opened.page, `4-${preset}`, async () => ({}));
      await gpuErrors(opened.page, `#/atelier/${preset}`);
      await opened.context.close();
    }
  }
}

let locked = false,
  browser;
try {
  const lock = acquire(defaultLockPath(), MISSION);
  if (!lock.ok) {
    console.error(`GPU lock held by ${lock.record?.mission}`);
    process.exitCode = 3;
  } else {
    locked = true;
    browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
    await run(browser);
    report.valid =
      report.steps.every((s) => s.ok) &&
      !report.pageErrors.length &&
      !report.consoleErrors.length &&
      !report.gpuErrors.length;
    process.exitCode = report.valid ? 0 : 1;
  }
} catch (error) {
  report.error = error.stack ?? error.message;
  console.error(report.error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (locked && !release(defaultLockPath(), MISSION).ok) {
    console.error('GPU lock release refused');
    process.exitCode = 3;
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(
    path.join(out, 'report.json'),
    `${JSON.stringify({ ...report, finishedAt: new Date().toISOString() }, null, 2)}\n`,
  );
}
