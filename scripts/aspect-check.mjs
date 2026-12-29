#!/usr/bin/env node
// Menu « Aspect », keys of the views and walk of the sun (GPU, headless, under a minute) on the live product:
// - Each setting changes the picture, none changes a bit of the water, and back at 100 % the picture is the first one.
// - In the interface: a colour, an amount, the button that puts it back, the keys 1 to 5, the sun that walks and stops
//   under a hand, all kept by « Recommencer »; nothing sticks out at 360 px.
//   node scripts/aspect-check.mjs --base=http://127.0.0.1:4534 [--shots=folder]
import { mkdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', '');
if (shots) mkdirSync(shots, { recursive: true });
const lock = defaultLockPath();
if (!acquire(lock, 'aspect-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function open(width, height, query, route) {
  const hash = route === 'atelier' ? 'atelier' : `play/${route}`;
  const page = await (await browser.newContext({ viewport: { width, height }, locale: 'fr-FR' })).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?opening=0&${query}#/${hash}`);
  await ready(page);
  return page;
}
const ready = (page) =>
  page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
const style = (page) => page.evaluate(() => globalThis.__water2dDev.runtime.waterStyle());

async function picture() {
  const page = await open(640, 400, 'paused=1&calm=0&dynamicScale=0&frame=0&tier=standard', 'grand-splash');
  const seen = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      sim = runtime.sim,
      canvas = document.querySelector('canvas.liquid-workshop-canvas');
    const run = async (quanta) => {
      for (let i = 0; i < quanta; i++) {
        runtime.benchFrame(1);
        if (i % 8 === 7) await sim.device.queue.onSubmittedWorkDone();
      }
    };
    const digest = async () => {
      const words = new Uint32Array((await sim.snapshot()).particles);
      let hash = 0x811c9dc5;
      for (const word of words) hash = Math.imul(hash ^ word, 0x01000193);
      return hash >>> 0;
    };
    const shot = async () => {
      // 64 pictures: whole rounds of the anti-aliasing and of the dither, the same phase at every reading.
      for (let k = 0; k < 63; k++) {
        runtime.benchFrame(0);
        if (k % 4 === 3) await sim.device.queue.onSubmittedWorkDone();
      }
      const paper = new OffscreenCanvas(320, 200).getContext('2d', { willReadFrequently: true });
      runtime.benchFrame(0);
      paper.drawImage(canvas, 0, 0, 320, 200);
      return paper.getImageData(0, 0, 320, 200).data;
    };
    const apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return Math.round((1000 * sum) / a.length) / 1000;
    };
    await run(Math.round(0.6 / sim.quantumSeconds));
    // The picture settles over the frames before it, and over the readings that come back late from the card.
    for (let k = 0; k < 3; k++) {
      await shot();
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const water = await digest(),
      first = await shot(),
      changed = {};
    const noise = apart(first, await shot());
    for (const [key, value] of Object.entries({
      colour: '#8a6a3a',
      clarity: 0,
      reflections: 0,
      ripples: 3,
      foamOpacity: 0,
      foamSize: 2,
      dropSize: 2.5,
    })) {
      runtime.setWaterStyle({ [key]: value });
      changed[key] = apart(first, await shot());
      runtime.setWaterStyle({ [key]: key === 'colour' ? null : 1 });
    }
    const back = apart(first, await shot());
    return { changed, noise, back, same: (await digest()) === water };
  });
  expect(
    'each setting shows, none touches the water, and 100 % gives the first picture back',
    seen.same &&
      seen.back <= Math.max(0.05, 2 * seen.noise) &&
      Object.values(seen.changed).every((d) => d > Math.max(0.03, 4 * seen.noise)),
    seen,
  );
  await page.context().close();
}

async function hands() {
  const page = await open(1280, 800, '', 'vagues'),
    seen = {};
  await page.locator('.liquid-aspect-menu summary').click();
  const row = () =>
    page.evaluate(() =>
      Math.round(document.querySelector('.liquid-aspect-panel').getBoundingClientRect().height),
    );
  await page.getByRole('slider', { name: 'Transparence' }).waitFor();
  const height = await row();
  await page.getByRole('button', { name: 'Émeraude' }).click();
  await page.getByRole('slider', { name: 'Transparence' }).fill('140');
  await page.waitForTimeout(200);
  seen.set = await style(page);
  seen.moved = (await row()) - height;
  if (shots) await page.screenshot({ path: `${shots}/aspect-large.png` });
  await page.getByRole('radio', { name: 'Bain moussant' }).click();
  await page.getByRole('button', { name: 'Transparence : revenir à 100 %' }).click();
  await page.waitForTimeout(200);
  seen.back = (await style(page)).clarity;
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.activeElement?.blur());
  const viz = () => page.evaluate(() => globalThis.__water2dDev.runtime.view().viz);
  await page.keyboard.press('Digit3');
  await page.waitForTimeout(200);
  seen.key3 = await viz();
  await page.keyboard.press('Digit1');
  await page.waitForTimeout(200);
  seen.key1 = await viz();
  await page.locator('.liquid-light-menu summary').click();
  const walk = page.getByLabel('Course du soleil');
  const sun = () => page.evaluate(() => globalThis.__water2dDev.runtime.lightSpec.sun.azimuthDeg);
  await walk.check();
  const from = await sun();
  await page.waitForTimeout(1500);
  seen.walked = Math.abs((await sun()) - from);
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: /Recommencer/ })
    .first()
    .click();
  await page.waitForTimeout(800);
  await ready(page);
  await page.waitForTimeout(500);
  ({ colour: seen.kept, foamKind: seen.foam } = await style(page));
  await page.locator('.liquid-light-menu summary').click();
  seen.stillWalks = await walk.isChecked();
  await page.getByRole('radio', { name: 'Midi' }).click();
  await page.waitForTimeout(300);
  seen.stopped = !(await walk.isChecked());
  expect(
    'the menu, the keys and the sun answer, and « Recommencer » keeps them',
    seen.set.colour &&
      seen.set.clarity === 1.4 &&
      seen.moved === 0 &&
      seen.back === 1 &&
      seen.key3 !== 'water' &&
      seen.key1 === 'water' &&
      seen.walked > 1 &&
      seen.kept === seen.set.colour &&
      seen.foam === 'bath' &&
      seen.stillWalks &&
      seen.stopped,
    seen,
  );
  await page.context().close();
}

async function phone() {
  const page = await open(360, 740, '', 'vagues');
  await page.locator('.liquid-aspect-menu summary').click();
  await page.getByRole('slider', { name: 'Transparence' }).waitFor();
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => {
    const box = document.querySelector('.liquid-aspect-panel').getBoundingClientRect(),
      tools = [...document.querySelectorAll('.liquid-workshop-toolbar > .liquid-menu > summary')]
        .filter((tool) => tool.offsetParent)
        .map((tool) => Math.round(tool.getBoundingClientRect().top));
    return {
      left: Math.round(box.left),
      right: Math.round(box.right),
      tools: tools.length,
      rows: new Set(tools).size,
      wider: document.documentElement.scrollWidth - innerWidth,
    };
  });
  if (shots) await page.screenshot({ path: `${shots}/aspect-petit.png` });
  expect(
    'at 360 px the tools hold in one row and the panel in the screen',
    seen.left >= 0 && seen.right <= 360 && seen.rows === 1 && seen.wider === 0,
    seen,
  );
  await page.context().close();
}

// The workshop has the most tools of all: a second row there moves the first view just after it opens.
async function laptop() {
  const page = await open(1280, 800, '', 'atelier');
  await page.waitForTimeout(700);
  const height = await page.evaluate(() =>
    Math.round(document.querySelector('.liquid-workshop-toolbar').getBoundingClientRect().height),
  );
  expect('at 1280 px the bar of the workshop keeps to one row', height < 80, { height });
  await page.context().close();
}

try {
  await picture();
  await Promise.all([hands(), phone(), laptop()]);
} finally {
  await browser.close();
  release(lock, 'aspect-check');
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
