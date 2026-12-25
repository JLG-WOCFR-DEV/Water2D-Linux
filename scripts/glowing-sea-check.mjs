#!/usr/bin/env node
// K7, « La mer qui s'allume » (GPU, headless, about a minute): the experience as a visitor meets it. It opens on black
// water with its invitation, in the quality the card can hold unless the visitor chose one; a finger lights the water,
// which fades back to black; the second message puts the whirlpool in hand; a rewind gives the same light back, bit for
// bit; the hardest strokes never make the whole screen flash (sheet K7); a system that asks for less motion gets a softer
// light, under the limit of WCAG 2.3.1 too: the ordinary one is over it when the water is shaken twice a second.
//   node scripts/glowing-sea-check.mjs --base=http://127.0.0.1:4534 [--shots=output/k7]
import { mkdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { flashesPerSecond } from './flashes.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', null);
if (shots) mkdirSync(shots, { recursive: true });
const lock = defaultLockPath();
if (!acquire(lock, 'glowing-sea-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

const open = async ({ query = '', preference = null, reducedMotion = 'no-preference' } = {}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion });
  if (preference)
    await context.addInitScript((tier) => localStorage.setItem('water2d.tier', tier), preference);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/${query}#/play/mer-lumineuse`);
  await page.waitForFunction(
    () =>
      globalThis.__water2dDev?.runtime.status().phase === 'ready' && !document.querySelector('.loading-view'),
    null,
    { timeout: 90_000 },
  );
  return page;
};
const tierOf = (page) => page.evaluate(() => globalThis.__water2dDev.runtime.status().pace.tier);
const bubble = (page) =>
  page.evaluate(() => document.querySelector('.liquid-invitation p')?.textContent ?? null);
/** Mean and brightest light of the particles, 0 to 1. */
const light = (page) =>
  page.evaluate(async () => {
    const glow = new Float32Array((await globalThis.__water2dDev.runtime.sim.snapshot()).glow);
    let sum = 0,
      most = 0;
    for (const value of glow) {
      sum += value;
      most = Math.max(most, value);
    }
    return { mean: sum / globalThis.__water2dDev.runtime.sim.count, most };
  });
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);

const visitor = async () => {
  const page = await open();
  const tier = await tierOf(page);
  expect('opens in the light or the normal quality', ['low', 'default'].includes(tier), tier);
  const first = await bubble(page);
  await page.waitForTimeout(800);
  const still = await light(page);
  await shot(page, '1-black');
  expect('opens on black water, with its invitation', first && still.mean < 0.002, { first, ...still });
  await page.mouse.move(520, 300);
  await page.mouse.down();
  for (let i = 0; i <= 30; i++) {
    await page.mouse.move(640 - 120 * Math.cos(i / 5), 300 + 50 * Math.sin(i / 5));
    await page.waitForTimeout(20);
  }
  const lit = await light(page);
  await shot(page, '2-finger');
  expect('no message during the gesture', (await bubble(page)) === null);
  await page.mouse.up();
  expect('a finger lights the water', lit.mean > 0.05 && lit.most > 0.5, lit);
  await page.waitForSelector('.liquid-invitation .ui-primary', { timeout: 8000 });
  await shot(page, '3-next');
  await page.click('.liquid-invitation .ui-primary');
  await page.waitForTimeout(1500);
  const before = await light(page);
  await page.mouse.move(640, 230);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  const held = await page.evaluate(() => globalThis.__water2dDev.runtime.drag?.held?.shape ?? null);
  const swirl = await light(page);
  await shot(page, '4-whirlpool');
  await page.mouse.up();
  expect('the whirlpool is in hand and lights the water', held === 'swirl' && swirl.mean > 0.05, {
    held,
    before,
    swirl,
  });
  expect('the invitation is over', (await bubble(page)) === null);
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.setLight({ ...runtime.light(), ambiance: 'day' });
  });
  expect(
    'by day the light does not show',
    await page.evaluate(() => globalThis.__water2dDev.renderer.glow === null),
  );
  await page.context().close();
};

/** The card is timed once a visit: opened again in the same tab, the experience takes the quality already found. */
const again = async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    globalThis.__trials = 0;
    const encode = GPUDevice.prototype.createCommandEncoder;
    GPUDevice.prototype.createCommandEncoder = function (options) {
      if (options?.label === 'liquid quality trial') globalThis.__trials++;
      return encode.call(this, options);
    };
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  const visit = async (go) => {
    const from = performance.now();
    await go();
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime.status().phase === 'ready', null, {
      timeout: 90_000,
    });
    return {
      seconds: Math.round((performance.now() - from) / 100) / 10,
      tier: await tierOf(page),
      trials: await page.evaluate(() => globalThis.__trials),
    };
  };
  const first = await visit(() => page.goto(`${base}/#/play/mer-lumineuse`)),
    second = await visit(() => page.reload());
  expect(
    'a reload keeps the quality found, without timing the card again',
    first.trials > 0 && second.trials === 0 && second.tier === first.tier,
    { first, second },
  );
  await context.close();
};

/**
 * The fastest strokes a hand makes, back and forth twice a second for two seconds, sampled every 1/60 s in 40 px cells.
 */
const filmed = (page) =>
  page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      canvas = document.querySelector('canvas.liquid-workshop-canvas'),
      { width, height } = canvas.getBoundingClientRect(),
      copy = new OffscreenCanvas(320, 200),
      pen = copy.getContext('2d', { willReadFrequently: true }),
      linear = Float64Array.from({ length: 256 }, (_, v) =>
        v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      ),
      columns = Math.ceil(width / 40),
      rows = Math.ceil(height / 40),
      point = (t) => [width / 2 + 120 * Math.sin(4 * Math.PI * t), 0.31 * height];
    pen.imageSmoothingQuality = 'high'; // a mean, not a few pixels
    const cells = Array.from({ length: columns * rows }, () => []);
    const send = (phase, t) => runtime.pointer({ phase, canvasCssPixels: point(t), pointerId: 1 }, 'stir');
    send('start', 0);
    for (let frame = 0; frame < 180; frame++) {
      if (frame < 120) send('move', frame / 60);
      if (frame === 120) send('end', 2);
      runtime.benchFrame(Math.round(1 / 60 / runtime.sim.quantumSeconds));
      pen.drawImage(canvas, 0, 0, copy.width, copy.height);
      // The mean relative luminance of each cell, from the picture brought down to 320 x 200.
      const { data } = pen.getImageData(0, 0, copy.width, copy.height),
        sums = new Float64Array(columns * rows),
        counts = new Uint32Array(columns * rows);
      for (let y = 0; y < copy.height; y++)
        for (let x = 0; x < copy.width; x++) {
          const at = 4 * (y * copy.width + x),
            cell = Math.floor((y * rows) / copy.height) * columns + Math.floor((x * columns) / copy.width);
          sums[cell] +=
            0.2126 * linear[data[at]] + 0.7152 * linear[data[at + 1]] + 0.0722 * linear[data[at + 2]];
          counts[cell]++;
        }
      cells.forEach((values, cell) => values.push(sums[cell] / counts[cell]));
      if (frame % 8 === 0) await runtime.sim.device.queue.onSubmittedWorkDone();
    }
    return cells;
  });
const strokes = async (page) => {
  const cells = await filmed(page),
    most = (list) => list.reduce((a, b) => Math.max(a, b), 0);
  return {
    flashes: flashesPerSecond(cells, 32),
    ofTheScreen: flashesPerSecond(cells, 32, { field: [1280, 800] }),
    brightest: most(cells.map(most)),
    // The quickest change of the whole picture, and of one cell, in a tenth of a second.
    steepestPicture: most(
      cells[0].map((_, at) =>
        at < 6 ? 0 : Math.abs(cells.reduce((sum, v) => sum + v[at] - v[at - 6], 0)) / cells.length,
      ),
    ),
    steepest: most(cells.map((v) => most(v.map((value, at) => (at < 6 ? 0 : Math.abs(value - v[at - 6])))))),
  };
};

const measured = async () => {
  const page = await open({ query: '?paused=1&opening=0', preference: 'default' });
  expect('a quality the visitor chose is kept', (await tierOf(page)) === 'default', await tierOf(page));
  const replay = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { sim } = runtime;
    const digest = async () => {
      const glow = new Uint32Array((await sim.snapshot()).glow);
      let sum = 0x811c9dc5,
        lit = 0;
      for (const word of glow) {
        sum = Math.imul(sum ^ word, 0x01000193);
        if (word) lit++;
      }
      return { digest: sum >>> 0, lit };
    };
    const run = async (quanta) => {
      for (let done = 0; done < quanta; done += 2) runtime.benchFrame(2);
      await sim.device.queue.onSubmittedWorkDone();
    };
    const touch = (phase, x) => runtime.pointer({ phase, canvasCssPixels: [x, 230], pointerId: 1 }, 'stir');
    runtime.setBrush({ shape: 'swirl', radiusMetres: 0.045 });
    touch('start', 640);
    await run(60);
    const tick = sim.completedTicks,
      before = await digest();
    await run(60);
    touch('end', 640);
    await run(60);
    const back = runtime.rewind((sim.completedTicks - tick) * sim.quantumSeconds);
    const from = performance.now();
    while (sim.completedTicks !== tick && performance.now() - from < 8000)
      await new Promise((resolve) => setTimeout(resolve, 30));
    await sim.device.queue.onSubmittedWorkDone();
    return { back: back.ok, tick, at: sim.completedTicks, before, after: await digest() };
  });
  expect(
    'a rewind into the whirlpool gives the same light back, bit for bit',
    replay.back &&
      replay.at === replay.tick &&
      replay.before.lit > 0 &&
      replay.before.digest === replay.after.digest,
    replay,
  );
  await page.context().close();
};
/** In the light quality, whose waves are the rougher. */
const shaken = async (reducedMotion, name) => {
  const page = await open({ query: '?paused=1&opening=0&tier=low', reducedMotion });
  const values = await strokes(page);
  await shot(page, name);
  await page.context().close();
  return values;
};

try {
  await visitor(); // alone, as the next one: they time the card
  await again();
  const [hard, gentle] = await Promise.all([
    shaken('no-preference', '5-shaken'),
    shaken('reduce', '6-shaken-soft'),
    measured(),
  ]); // they step the water themselves: no clock

  expect('the hardest strokes never make the whole screen flash', hard.ofTheScreen === 0, hard);
  expect(
    'less motion asked for: dimmer, slower light, under the flash limit',
    gentle.flashes <= 3 && gentle.steepestPicture < 0.5 * hard.steepestPicture,
    {
      hard,
      gentle,
    },
  );
} catch (error) {
  errors.push(String(error).slice(0, 500));
} finally {
  await browser.close();
  release(lock, 'glowing-sea-check');
}
expect('no error in the page', errors.length === 0, errors);
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
process.exitCode = results.every(({ ok }) => ok) ? 0 : 1;
