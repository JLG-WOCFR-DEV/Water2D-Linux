#!/usr/bin/env node
// 31 December: light on what stands in the water (06-shading.wgsl solidLight, causticRGB; 04-bodies.wgsl shadeSand). GPU, headless,
// under the GPU lock, about half a minute.
//   node scripts/solid-light-check.mjs [--base=http://127.0.0.1:4534] [--shots=folder]
// Passes when the sand mirrors the window just after the wave, and no longer once its film has sunk in though it is still dark, and when the side of « L'île » turned
// away from the sun is even under water: the floor's caustics, read straight below, used to draw upright bars on it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4534'),
  shots = option('shots', '');
if (shots) mkdirSync(shots, { recursive: true });
const lock = defaultLockPath(),
  holder = `solid-light-check:${process.pid}`;
while (!acquire(lock, holder, { ttlMinutes: 5 }).ok) await new Promise((done) => setTimeout(done, 1000));
const browser = await launchHeadless();
let failed = false;
const check = (ok, text) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};

async function open(scene, view) {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
  page.on('pageerror', (error) => check(false, `${scene}: page error ${String(error).slice(0, 300)}`));
  page.on('console', (message) => message.type() === 'error' && check(false, message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0#/play/${scene}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  await page.evaluate((view) => {
    const { runtime, renderer } = globalThis.__water2dDev,
      { sim } = runtime;
    runtime.setViewpoint(view);
    /** The picture at `seconds`: a data URL, and the mean colour of a few pixels round each point. */
    globalThis.look = async (seconds, points) => {
      while (sim.completedTicks * sim.quantumSeconds < seconds) {
        runtime.benchFrame(Math.max(1, Math.round(1 / 60 / sim.quantumSeconds)));
        await renderer.device.queue.onSubmittedWorkDone();
      }
      const image = await runtime.captureImage();
      if (!image.ok) throw new Error(image.detail);
      const bitmap = await createImageBitmap(image.value),
        canvas = new OffscreenCanvas(960, 640),
        context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0, 960, 640);
      const colours = points.map(([x, y]) => {
        const { data } = context.getImageData(x - 2, y - 2, 5, 5);
        return [0, 1, 2].map((c) => data.reduce((sum, v, i) => sum + (i % 4 === c ? v : 0), 0) / 25);
      });
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
      return { colours, png: bytes.toBase64?.() ?? '' };
    };
  }, view);
  return page;
}
const look = async (page, name, seconds, points) => {
  const { colours, png } = await page.evaluate(([s, p]) => globalThis.look(s, p), [seconds, points]);
  if (shots && png) writeFileSync(`${shots}/${name}.png`, Buffer.from(png, 'base64'));
  return colours;
};
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;

async function sand() {
  const page = await open('plage', { target: [1.25, 0.1, 0], distance: 0.35, yaw: 0.1, pitch: 0.22 });
  await page.evaluate(() => {
    const sent = globalThis.__water2dDev.runtime.pulseWaveMaker({ strokeMetres: 0.06, durationSeconds: 0.3 });
    if (!sent.ok) throw new Error(sent.detail);
  });
  // Along the middle of the slope, between the pane and the far edge.
  const points = Array.from({ length: 16 }, (_, i) => [450 + 20 * i, Math.round(334 - 4.55 * i)]),
    blue = (colours) => mean(colours.map(([r, , b]) => b / r));
  const dry = await look(page, 'sand-dry', 0.2, points),
    wet = await look(page, 'sand-wet', 2.6, points);
  // Four seconds without water, at the same instant: the wave goes to and fro and would wet the sand again.
  await page.evaluate(() => {
    const { renderer } = globalThis.__water2dDev,
      first = 8 * 32 * 16 + 4 * 96 * 64; // wetMap: the objects, the panes, then the beach (13-wetness.wgsl)
    renderer.device.queue.writeBuffer(renderer.wetMap, first * 4, new Float32Array(256 * 8).fill(0.5));
  });
  const sunk = await look(page, 'sand-sunk', 0, points),
    light = (colours) => mean(colours.map((c) => mean(c)));
  check(
    blue(wet) > blue(dry) + 0.12 && blue(sunk) < blue(dry) + 0.05 && light(sunk) < 0.95 * light(dry),
    `plage: blue over red ${blue(dry).toFixed(2)} on dry sand, ${blue(wet).toFixed(2)} just after the wave, ${blue(sunk).toFixed(2)} once the film has sunk in; ${Math.round((100 * light(sunk)) / light(dry))} % of the light of dry sand`,
  );
  await page.close();
}
async function island() {
  const page = await open('ile', { target: [0, 0.08, 0], distance: 0.55, yaw: 0.6, pitch: 0.8 }),
    points = Array.from({ length: 37 }, (_, i) => [402 + 5 * i, Math.round(464 - 0.93 * i)]),
    light = (await look(page, 'island', 3, points)).map((c) => mean(c)),
    // What stands out from its neighbours, not the slow change along the side.
    bars = light.slice(3, -3).map((v, i) => Math.abs(v - mean(light.slice(i, i + 7))) / mean(light));
  check(
    Math.max(...bars) < 0.08,
    `ile: at most ${(100 * Math.max(...bars)).toFixed(1)} % of unevenness along the shaded side`,
  );
  await page.close();
}
try {
  await Promise.all([sand(), island()]);
} catch (error) {
  check(false, String(error).slice(0, 400));
} finally {
  await browser.close();
  release(lock, holder);
}
process.exit(failed ? 1 : 0);
