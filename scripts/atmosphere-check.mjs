#!/usr/bin/env node
// Lot 5 on the live product (GPU, headless, under a minute):
// - An atmosphere is one click: the light, the rain and the sounds; the sound silenced by hand stays off; « Recommencer »
//   keeps them, « Pièce calme » undoes them, a page out of sight is silent, 360 px holds the panel.
// - The sun through the tank: the table is dark behind the water and not in front of it, and the water is not touched.
//   node scripts/atmosphere-check.mjs --base=http://127.0.0.1:4188 [--shots=folder]
import { mkdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4188'),
  shots = option('shots', '');
if (shots) mkdirSync(shots, { recursive: true });
const lock = defaultLockPath();
if (!acquire(lock, 'atmosphere-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless('--autoplay-policy=no-user-gesture-required');
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
const ready = (page) =>
  page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, { timeout: 60000 });

async function open(width, height, query, route) {
  const page = await (await browser.newContext({ viewport: { width, height }, locale: 'fr-FR' })).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  // What the loudspeakers would get, by an analyser before them.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination && this.context instanceof AudioContext) {
        const ear = (globalThis.__ear = this.context.createAnalyser());
        ear.fftSize = 8192;
        connect.call(this, ear);
      }
      return connect.call(this, to, ...rest);
    };
    globalThis.__loudness = async (ms) => {
      if (!globalThis.__ear) return 0;
      const data = new Float32Array(8192);
      let most = 0;
      for (const end = performance.now() + ms; performance.now() < end; ) {
        globalThis.__ear.getFloatTimeDomainData(data);
        most = Math.max(most, Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return globalThis.__ear.context.state === 'running' ? most : 0;
    };
  });
  await page.goto(`${base}/?opening=0&${query}#/play/${route}`);
  await ready(page);
  return page;
}

async function hands() {
  const page = await open(1280, 800, '', 'calme'),
    seen = {};
  const state = () =>
    page.evaluate(() => {
      const { runtime } = globalThis.__water2dDev,
        { sun, ambiance } = runtime.light();
      return { azimuth: sun.azimuthDeg, sun: sun.intensity, ambiance: ambiance ?? 'day', rain: runtime.view().rain };
    });
  const loud = (ms) => page.evaluate((time) => globalThis.__loudness(time), ms);
  const menu = page.locator('.liquid-light-menu summary'),
    choose = (name) => page.getByRole('radio', { name, exact: true }).click();
  const before = await state();
  await menu.click();
  await choose('Nuit d’orage');
  await page.waitForTimeout(600);
  seen.storm = await state();
  seen.stormLoud = await loud(1500);
  if (shots) await page.screenshot({ path: `${shots}/orage.png` });
  await choose('Soir d’été');
  await page.waitForTimeout(600);
  seen.evening = await state();
  if (shots) await page.screenshot({ path: `${shots}/soir.png` });
  // The visitor pauses the water: the room goes on.
  await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
  await page.waitForTimeout(500);
  seen.pausedLoud = await loud(2500);
  await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: false }));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Recommencer/ }).first().click();
  await page.waitForTimeout(800);
  await ready(page);
  await page.waitForTimeout(500);
  seen.kept = await state();
  if (!(await page.locator('.liquid-light-menu[open]').count())) await menu.click();
  seen.checked = await page.getByRole('radio', { name: 'Soir d’été', exact: true }).getAttribute('aria-checked');
  // Silenced by hand, then another atmosphere: still silent.
  await page.locator('.liquid-view-menu > summary').click();
  await page.getByRole('switch', { name: /^Son de l/ }).click();
  await page.keyboard.press('Escape');
  await menu.click();
  await choose('Bord de mer');
  await page.waitForTimeout(500);
  seen.silenced = await loud(800);
  seen.shore = await state();
  await choose('Pièce calme');
  await page.waitForTimeout(300);
  seen.back = await state();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  expect(
    'one click sets the light, the rain and the sounds; a restart keeps them; the quiet room undoes them',
    seen.storm.ambiance === 'night' &&
      seen.storm.rain === 'storm' &&
      seen.stormLoud > 0.002 &&
      seen.evening.azimuth === 250 &&
      seen.evening.rain === 'off' &&
      seen.pausedLoud > 0.0005 &&
      same(seen.kept, seen.evening) &&
      seen.checked === 'true' &&
      seen.silenced === 0 &&
      seen.shore.azimuth === 345 &&
      same(seen.back, before),
    seen,
  );
  await page.context().close();
}

async function phone() {
  const page = await open(360, 740, '', 'calme');
  await page.locator('.liquid-light-menu summary').click();
  await page.getByRole('radio', { name: 'Nuit d’orage', exact: true }).waitFor();
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => {
    const box = document.querySelector('.liquid-light-panel').getBoundingClientRect(),
      cut = [...document.querySelectorAll('.liquid-atmospheres button')].filter((b) => b.scrollWidth > b.clientWidth + 1);
    return {
      left: Math.round(box.left),
      right: Math.round(box.right),
      cut: cut.map((b) => b.textContent),
      wider: document.documentElement.scrollWidth - innerWidth,
    };
  });
  if (shots) await page.screenshot({ path: `${shots}/ambiance-petit.png` });
  expect('at 360 px the panel holds in the screen', seen.left >= 0 && seen.right <= 360 && !seen.cut.length && !seen.wider, seen);
  await page.context().close();
}

async function table() {
  const page = await open(640, 400, 'paused=1&calm=0&dynamicScale=0&frame=0&tier=standard', 'grand-splash');
  const seen = await page.evaluate(async () => {
    const { runtime, renderer } = globalThis.__water2dDev,
      sim = runtime.sim,
      device = sim.device;
    const digest = async () => {
      const words = new Uint32Array((await sim.snapshot()).particles);
      let hash = 0x811c9dc5;
      for (const word of words) hash = Math.imul(hash ^ word, 0x01000193);
      return hash >>> 0;
    };
    /** Mean light of the table's part of the map in a square round a point of the table (tank frame, m). */
    const light = async (points) => {
      const [x, z, width, depth] = renderer.sunPatch.patch,
        map = renderer.causticMap,
        rows = map.height - 384;
      const buffer = device.createBuffer({ size: 3072 * 384, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: map, origin: [0, rows] }, { buffer, bytesPerRow: 3072 }, [384, 384]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const half = new Uint16Array(buffer.getMappedRange()),
        number = (h) => ((h >> 10) & 31 ? (1 + (h & 1023) / 1024) * 2 ** (((h >> 10) & 31) - 15) : (h & 1023) * 2 ** -24);
      const at = points.map(([px, pz]) => {
        const u = Math.round(((px - x) / width) * 384),
          v = Math.round(((pz - z) / depth) * 384);
        let sum = 0;
        for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) sum += number(half[((v + j) * 384 + u + i) * 4]);
        return Math.round((sum / 81) * 1000) / 1000;
      });
      buffer.destroy();
      return at;
    };
    const texture = device.createTexture;
    device.createTexture = function (descriptor) {
      const read = descriptor.label === 'water caustics' ? GPUTextureUsage.COPY_SRC : 0;
      return texture.call(this, { ...descriptor, usage: descriptor.usage | read });
    };
    renderer.causticMap?.destroy();
    renderer.causticMap = null;
    const sun = (azimuthDeg, elevationDeg) =>
      runtime.setLight({ ...runtime.light(), ambiance: 'day', sun: { azimuthDeg, elevationDeg, colorTemperatureK: 5600, intensity: 1 } });
    for (let i = 0; i < 60; i++) {
      runtime.benchFrame(1);
      if (i % 8 === 7) await device.queue.onSubmittedWorkDone();
    }
    const water = await digest();
    const { min, max } = runtime.liveTankBounds();
    const middle = 0.5 * (min[2] + max[2]);
    // The sun in the east, then in the west: the shadow changes sides.
    const sides = [
      [max[0] + 0.06, middle],
      [min[0] - 0.06, middle],
    ];
    const rows = {};
    for (const [name, azimuth] of [['east', 90], ['west', 270]]) {
      sun(azimuth, 40);
      runtime.benchFrame(0);
      runtime.benchFrame(0);
      rows[name] = await light(sides);
    }
    runtime.setLight({ ...runtime.light(), sun: { ...runtime.light().sun, intensity: 0 } });
    runtime.benchFrame(0);
    return { ...rows, off: renderer.sunPatch === null, same: water === (await digest()) };
  });
  const [eastRight, eastLeft] = seen.east,
    [westRight, westLeft] = seen.west;
  const free = (v) => Math.abs(v - 1) < 0.03;
  expect(
    'the table is dark behind the water, untouched before it, and the water is the same',
    // East: the sun stands at +x or -x; whichever side it lights, the other is in the shadow, and west reverses them.
    ((free(eastRight) && eastLeft < 0.6 && free(westLeft) && westRight < 0.6) ||
      (free(eastLeft) && eastRight < 0.6 && free(westRight) && westLeft < 0.6)) &&
      seen.off &&
      seen.same,
    seen,
  );
  await page.context().close();
}

try {
  await table();
  await hands();
  await phone();
} catch (error) {
  errors.push(String(error).slice(0, 600));
} finally {
  await browser.close();
  release(lock, 'atmosphere-check');
}
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', errors.slice(0, 5));
process.exit(results.every(({ ok }) => ok) && results.length === 3 && !errors.length ? 0 : 1);
