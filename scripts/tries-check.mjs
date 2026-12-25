#!/usr/bin/env node
// Lot 7 (GPU, headless, about a minute): rewind, repeat, compare, on the live product.
//  - a gesture made again by itself keeps the water moving, in the tank, and a rewind gives the same bits back whatever
//    the size of the batches; stopped, the water calms down;
//  - the time bar marks an object let go, its impact and an overflow, at their instants; a mark brings back just before;
//  - after a rewind the previous try plays in its corner; the gesture is still there after « Recommencer ».
//   node scripts/tries-check.mjs --base=http://127.0.0.1:4534 [--shots=folder] [--only=repeat,marks,overflow]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', ''),
  only = option('only', 'repeat,marks,overflow').split(',');
const lock = defaultLockPath();
if (!acquire(lock, 'tries-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
async function open(route, viewport = { width: 1280, height: 800 }) {
  const page = await (await browser.newContext({ viewport, locale: 'fr-FR' })).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/${route}`);
  await ready(page);
  return page;
}
const ready = (page) =>
  page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

/** `seconds` of repetition; short enough to be rewound whole, its start is replayed too. */
async function repeated(shape, seconds) {
  const page = await open('?paused=1&opening=0#/play/calme', { width: 640, height: 480 });
  const seen = await page.evaluate(
    async ({ shape, seconds }) => {
      const { runtime } = globalThis.__water2dDev,
        sim = runtime.sim,
        dt = sim.quantumSeconds;
      const run = async (seconds, batch = 2) => {
        const end = sim.completedTicks + Math.round(seconds / dt);
        while (sim.completedTicks < end) {
          runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
          if (sim.completedTicks % 32 < batch) await sim.device.queue.onSubmittedWorkDone();
        }
      };
      const look = async () => {
        const p = new Float32Array((await sim.snapshot()).particles),
          words = new Uint32Array(p.buffer),
          { originMetres, dxMetres, tank } = sim.layout;
        let digest = 0x811c9dc5,
          energy = 0,
          outside = 0,
          alive = 0;
        for (let i = 0; i < sim.count; i++) {
          const o = i * 20;
          if (p[o + 3] < 0) continue;
          alive++;
          const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dxMetres);
          if (!x.every((c, a) => c >= tank.min[a] - 1e-3 && c <= tank.max[a] + 1e-3)) outside++;
          energy += (p[o + 4] ** 2 + p[o + 5] ** 2 + p[o + 6] ** 2) * dxMetres ** 2;
          for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        }
        return { digest: digest >>> 0, energy: energy / alive, outside, alive };
      };
      const at = (x) => runtime.screenPoint([x, 0.18, 0]);
      runtime.setBrush({ shape, radiusMetres: 0.06 });
      await run(0.2);
      const refused = !runtime.repeatLast(true).ok;
      runtime.pointer({ canvasCssPixels: at(-0.1), phase: 'start' }, 'stir');
      for (let i = 1; i <= 12; i++) {
        await run(0.05);
        runtime.pointer({ canvasCssPixels: at(-0.1 + i / 60), phase: 'move' }, 'stir');
      }
      runtime.pointer({ canvasCssPixels: at(0.1), phase: 'end' }, 'stir');
      const offered = runtime.status().repeat,
        whole = seconds < 9;
      await run(0.5);
      const on = runtime.repeatLast(true).ok && runtime.status().repeat.on;
      await run(seconds, 10);
      const going = await look();
      // Back into the middle, played again in batches of another size.
      const back = runtime.rewind(3.7);
      await run(3.7, 7);
      const again = await look();
      // Back before the start of the repetition: it is not there yet, then it starts again by itself.
      runtime.rewind(whole ? seconds + 0.3 : 9);
      const before = whole && sim.repeatingGesture;
      await run(whole ? seconds + 0.3 : 9, whole ? 2 : 6);
      const third = await look();
      runtime.repeatLast(false);
      const off = !runtime.status().repeat.on;
      await run(8); // a slosh keeps 97 % of its height a period
      return { refused, offered, on, going, back: back.ok, again, before, third, off, after: await look() };
    },
    { shape, seconds },
  );
  expect(
    `${shape}: offered once made, made again, and stopped`,
    seen.refused && seen.offered.available && !seen.offered.on && seen.on && seen.off,
    seen,
  );
  expect(
    `${shape}: the water goes on moving, inside, then calms down`,
    seen.going.energy > 3 * seen.after.energy && !seen.going.outside && !seen.after.outside,
    { going: seen.going, after: seen.after },
  );
  expect(
    `${shape}: the same bits after a rewind, in batches of other sizes`,
    seen.back &&
      !seen.before &&
      seen.going.digest === seen.again.digest &&
      seen.going.digest === seen.third.digest,
    [seen.going.digest, seen.again.digest, seen.third.digest],
  );
  await page.context().close();
}

async function marks() {
  const page = await open('?opening=0#/play/calme');
  const until = (test, arg) => page.waitForFunction(test, arg, { timeout: 15000 });
  const seconds = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
  await page.click('.liquid-view-menu > summary');
  await page.getByText('Comparer deux essais').click();
  await page.keyboard.press('Escape');
  await until(() => globalThis.__water2dDev.runtime.status().simSeconds > 1);
  const dropped = await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.addBody({
      shape: 'sphere',
      sizeMetres: 0.03,
      densityKgPerM3: 2500,
      positionMetres: [0, 0.38, 0],
      materialId: 'pierre',
    });
    return { at: runtime.status().simSeconds, level: runtime.waterLevel() };
  });
  await until(() => document.querySelectorAll('.time-bar-mark').length === 2);
  await until((at) => globalThis.__water2dDev.runtime.status().simSeconds > at + 2, dropped.at);
  const found = await page.evaluate(() => globalThis.__water2dDev.runtime.moments());
  const release = found.find((m) => m.kind === 'release'),
    impact = found.find((m) => m.kind === 'impact'),
    fall = Math.sqrt((2 * (0.35 - dropped.level)) / 9.81);
  expect(
    'a drop and its impact are marked at their instants',
    found.length === 2 &&
      Math.abs(release.seconds - dropped.at) < 0.05 &&
      Math.abs(impact.seconds - release.seconds - fall) < 0.05,
    { found, dropped, fall },
  );
  await shot(page, 'marks');
  const boxes = await page.$$eval('.time-bar-mark', (all) =>
    all.map((mark) => {
      const { left, right, width, height } = mark.getBoundingClientRect();
      return { left, right, width, height, name: mark.getAttribute('aria-label') };
    }),
  );
  expect(
    'two marks side by side, large enough to touch',
    boxes.every((box) => box.width >= 24 && box.height >= 24) &&
      (boxes[0].right <= boxes[1].left + 0.5 || boxes[1].right <= boxes[0].left + 0.5),
    boxes,
  );
  await page.click('.time-bar-mark[data-kind="impact"]');
  const landed = await seconds();
  expect(
    'a mark brings back just before its moment, in pause',
    impact.seconds - landed > 0.1 &&
      impact.seconds - landed < 0.2 &&
      (await page.evaluate(() => globalThis.__water2dDev.runtime.time().paused)),
    { landed, impact },
  );
  // The other try: the stone is taken away before it strikes.
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.makeWave(1);
    runtime.setTime({ paused: false });
  });
  await until((at) => globalThis.__water2dDev.runtime.status().simSeconds > at + 0.8, landed);
  const film = await page.evaluate(() => {
    const canvas = document.querySelector('.liquid-try canvas'),
      data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let low = 255,
      high = 0;
    for (let i = 0; i < data.length; i += 4) {
      low = Math.min(low, data[i + 1]);
      high = Math.max(high, data[i + 1]);
    }
    return {
      size: [canvas.width, canvas.height],
      low,
      high,
      place: document.querySelector('.liquid-try').dataset.place,
      line: document.querySelector('.liquid-try p').textContent,
      now: globalThis.__water2dDev.runtime.status().simSeconds,
    };
  });
  const said = Number(/([\d,]+) s/.exec(film.line)?.[1].replace(',', '.'));
  expect(
    'the previous try plays in its corner, at the same instant',
    film.place === 'during' && film.high - film.low > 60 && Math.abs(said - film.now) < 0.35,
    film,
  );
  await shot(page, 'compare');
  // The same gesture for the next try.
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.setBrush({ shape: 'spout', radiusMetres: 0.05 });
    const css = runtime.screenPoint([0.1, 0.18, 0]);
    runtime.pointer({ canvasCssPixels: css, phase: 'start' }, 'stir');
    runtime.pointer({ canvasCssPixels: css, phase: 'end' }, 'stir');
  });
  await page.click('.liquid-brush-menu > summary');
  await page.click('.liquid-brush-repeat:not([disabled])');
  await until(() => globalThis.__water2dDev.runtime.status().repeat.on);
  await shot(page, 'repeat');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (globalThis.first = globalThis.__water2dDev.runtime));
  await page.click('.liquid-restart');
  await until(
    () =>
      globalThis.__water2dDev.runtime !== globalThis.first &&
      globalThis.__water2dDev.runtime.status().phase === 'ready' &&
      globalThis.__water2dDev.runtime.status().repeat?.on,
  );
  await until(() => globalThis.__water2dDev.runtime.status().simSeconds > 1);
  const restarted = await page.evaluate(() => ({
    line: document.querySelector('.liquid-try p').textContent,
    place: document.querySelector('.liquid-try').dataset.place,
  }));
  expect(
    'after « Recommencer » the gesture goes on and the film stays',
    restarted.place !== 'none',
    restarted,
  );
  await page.context().close();
}

async function overflow() {
  const page = await open('?opening=0#/play/debordement');
  const found = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      start = performance.now();
    for (let i = 0; performance.now() - start < 25000; i++) {
      const over = runtime.moments().filter((m) => m.kind === 'overflow');
      if (over.length)
        return { over, now: runtime.status().simSeconds, litres: runtime.status().overflowedLitres };
      if (i % 4 === 0) runtime.makeWave(1);
      await new Promise((done) => setTimeout(done, 250));
    }
    return { over: [], litres: runtime.status().overflowedLitres, moments: runtime.moments() };
  });
  expect('an overflow is marked', found.over.length > 0, found);
  await page.context().close();
}

try {
  if (only.includes('repeat')) await Promise.all([repeated('swirl', 30), repeated('push', 6)]);
  // Live pages: one at a time, their clock is the display's.
  if (only.includes('marks')) await marks();
  if (only.includes('overflow')) await overflow();
} catch (error) {
  expect('the check runs to its end', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  release(lock, 'tries-check');
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail).slice(0, 900)}`);
if (errors.length) console.log('errors', errors.slice(0, 5));
process.exit(results.every((r) => r.ok) && !errors.length ? 0 : 1);
