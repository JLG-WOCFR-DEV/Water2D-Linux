#!/usr/bin/env node
// Slow motion (GPU, headless, about a minute) on the live product, its animation loop driven at exactly 60 pictures a second:
// - Every picture moves, by about as much, where the water used to stand still and jump at each new state.
// - A new state arrives without a jump: that picture changes no more than the others.
// - The solver computes the same bits with (`?glide=1`) and without (`?glide=0`).
//   node scripts/slow-motion-check.mjs --base=http://127.0.0.1:4534 [--scenes=crique,canard-jet] [--rates=0.1,0.25] [--out=dir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'high'),
  out = option('out', ''),
  from = +option('from', '1.5'),
  extra = option('extra', ''),
  scenes = option('scenes', 'crique,grand-splash').split(','),
  rates = option('rates', '0.1,0.25').split(',').map(Number);
if (out) mkdirSync(out, { recursive: true });

const lock = defaultLockPath(),
  mission = `slow-motion-check:${process.pid}`,
  giveUp = Date.now() + 15 * 60_000;
while (!acquire(lock, mission, { ttlMinutes: 10 }).ok) {
  if (Date.now() > giveUp) {
    console.error('GPU busy');
    process.exit(1);
  }
  await new Promise((done) => setTimeout(done, 500));
}
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function play(browser, scene, glide) {
  const page = await (
    await browser.newContext({ viewport: { width: 720, height: 450 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on(
    'console',
    (message) =>
      ['error', 'warning'].includes(message.type()) &&
      errors.push(`${scene} ${message.text().slice(0, 300)}`),
  );
  await page.goto(
    `${base}/?paused=1&opening=0&calm=0&dynamicScale=0&smooth=0&tier=${tier}&glide=${glide}${extra}#/play/${scene}`,
  );
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  const seen = await page.evaluate(
    async ({ rates, from, keep }) => {
      const { runtime, renderer } = globalThis.__water2dDev,
        { sim } = runtime,
        done = () => sim.device.queue.onSubmittedWorkDone(),
        canvas = runtime.options.canvas,
        { width, height } = canvas,
        row = Math.ceil((4 * width) / 256) * 256,
        staging = sim.device.createBuffer({ size: row * height, usage: 1 | 8 });
      runtime.context.configure({
        device: runtime.device,
        format: navigator.gpu.getPreferredCanvasFormat(),
        alphaMode: 'opaque',
        usage: 0x10 | 1, // drawn, then read
      });
      // The loop, at this clock instead of the display's.
      cancelAnimationFrame(runtime.frameHandle);
      await new Promise((next) => setTimeout(next, 100));
      let waiting = [],
        clock = performance.now() + 1000;
      globalThis.requestAnimationFrame = (callback) => waiting.push(callback); // the interface asks for some too
      runtime.loop(clock);
      runtime.last = clock;
      runtime.smoothedFrameMs = 1000 / 60;
      const picture = async (read) => {
        await done(); // with too many pictures waiting the loop skips one
        clock += 1000 / 60;
        renderer.frameIndex = 0; // the grain and the camera stay put: only the water changes the picture
        renderer.taa = false;
        const due = waiting;
        waiting = [];
        for (const callback of due) callback(clock);
        let pixels = null;
        if (read) {
          const encoder = sim.device.createCommandEncoder();
          encoder.copyTextureToBuffer(
            { texture: runtime.context.getCurrentTexture() },
            { buffer: staging, bytesPerRow: row },
            [width, height],
          );
          sim.device.queue.submit([encoder.finish()]);
          await staging.mapAsync(1);
          pixels = new Uint8Array(staging.getMappedRange()).slice();
          staging.unmap();
        } else await done();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return pixels;
      };
      const rows = [],
        shots = [];
      runtime.setTime({ paused: false, rate: 1 });
      while (sim.completedTicks * sim.quantumSeconds < from) await picture(false);
      for (const rate of rates) {
        runtime.setTime({ rate });
        for (let i = 0; i < 30; i++) await picture(false);
        let before = await picture(true),
          tick = sim.completedTicks;
        const changes = [],
          arrivals = [];
        for (let i = 0; i < 72; i++) {
          const now = await picture(true);
          let sum = 0;
          for (let k = 1; k < now.length; k += 8) sum += Math.abs(now[k] - before[k]);
          changes.push((8 * sum) / now.length);
          arrivals.push(sim.completedTicks !== tick);
          tick = sim.completedTicks;
          before = now;
          if (keep && rate === rates[0] && i < 20) shots.push(pictureUrl(now));
        }
        const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1],
          between = changes.filter((_, i) => !arrivals[i]),
          landing = changes.filter((_, i) => arrivals[i]);
        rows.push({
          rate,
          states: landing.length,
          between: +middle(between).toFixed(3),
          landing: +middle(landing).toFixed(3),
          jump: +(middle(landing) / middle(between)).toFixed(2),
          steady: +(middle(changes) / (changes.reduce((a, b) => a + b, 0) / changes.length)).toFixed(2),
        });
      }
      runtime.setTime({ paused: true });
      await picture(false);
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer);
      let digest = 0x811c9dc5;
      for (let i = 0; i < sim.count; i++)
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[i * 20 + k], 0x01000193);
      return { rows, digest: digest >>> 0, tick: sim.completedTicks, shots: await Promise.all(shots) };

      async function pictureUrl(pixels) {
        const image = new ImageData(width, height),
          source = new OffscreenCanvas(width, height),
          swap = navigator.gpu.getPreferredCanvasFormat().startsWith('bgra');
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++)
            for (let k = 0, from = y * row + 4 * x, to = 4 * (y * width + x); k < 4; k++)
              image.data[to + k] = k === 3 ? 255 : pixels[from + (swap ? 2 - k : k)];
        source.getContext('2d').putImageData(image, 0, 0);
        const blob = await source.convertToBlob({ type: 'image/png' }),
          reader = new FileReader();
        reader.readAsDataURL(blob);
        await new Promise((resolve) => (reader.onload = resolve));
        return reader.result;
      }
    },
    { rates, from, keep: Boolean(out) },
  );
  seen.shots.forEach((url, i) =>
    writeFileSync(
      `${out}/${scene}-${glide}-${String(i).padStart(2, '0')}.png`,
      Buffer.from(url.split(',')[1], 'base64'),
    ),
  );
  delete seen.shots;
  return seen;
}
const browser = await launchHeadless();
try {
  await Promise.all(
    scenes.map(async (scene) => {
      const [glided, plain] = await Promise.all([
        play(browser, scene, +option('first', '1')),
        play(browser, scene, 0),
      ]);
      glided.rows.forEach((row, i) =>
        expect(
          `${scene} at x${row.rate}: every picture moves, none jumps`,
          row.jump < 2.1 && row.steady > 0.75,
          {
            between: row,
            states: plain.rows[i],
          },
        ),
      );
      expect(
        `${scene}: the water computed is the same`,
        glided.digest === plain.digest && glided.tick === plain.tick,
        [glided.digest, plain.digest, glided.tick],
      );
    }),
  );
} finally {
  await browser.close();
  release(lock, mission);
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
