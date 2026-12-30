#!/usr/bin/env node
// Real GPU, no screen capture. Read the film from the renderer and compare the final pixels at a fixed pose.
import assert from 'node:assert/strict';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4186';
const path = defaultLockPath(),
  mission = 'immersion:' + process.pid;
if (!acquire(path, mission).ok) throw new Error('GPU busy');
let browser;
try {
  browser = await launchHeadless('--autoplay-policy=no-user-gesture-required');
  const page = await browser.newPage({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 320));
  });
  const scene = async (id) => {
    await page.goto('about:blank');
    await page.goto(base + '/?paused=1&opening=0&dynamicScale=0&calm=0#/play/' + id);
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status().phase === 'ready', null, {
      timeout: 90000,
    });
  };
  await page.addInitScript(() => {
    const make = AudioContext.prototype.createBiquadFilter;
    globalThis.filters = [];
    AudioContext.prototype.createBiquadFilter = function () {
      const node = make.call(this);
      globalThis.filters.push(node);
      return node;
    };
  });
  await scene('fenetre-snell');
  await page.locator('.liquid-view-menu summary').click();
  await page
    .getByRole('switch', { name: /Son de l.eau|Water sound/ })
    .first()
    .click();
  await page.waitForFunction(() => globalThis.filters.some((f) => f.type === 'lowpass'));
  assert.equal(
    await page.evaluate(async () => (await navigator.gpu.requestAdapter()).info.isFallbackAdapter),
    false,
  );
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    globalThis.crossings = [];
    runtime.onImmersion((wet, silent) => globalThis.crossings.push([wet, silent]));
    runtime.setUnderwater(true);
  });
  await page.waitForFunction(() => globalThis.crossings.at(-1)[0]);
  await page.waitForFunction(
    () => globalThis.filters.find((f) => f.type === 'lowpass').frequency.value < 900,
  );
  await page.evaluate(() => globalThis.__water2dDev.runtime.setUnderwater(false));
  await page.waitForFunction(() => globalThis.__water2dDev.renderer.lensAge >= 0);
  await page.waitForFunction(() => globalThis.__water2dDev.renderer.lensAge < 0, null, { timeout: 6000 });
  assert.deepEqual(await page.evaluate(() => globalThis.crossings), [
    [false, true],
    [true, false],
    [false, false],
  ]);

  assert(
    await page.evaluate(() => globalThis.filters.find((f) => f.type === 'lowpass').frequency.value > 16000),
  );
  // Check a measured surface too. The explicit dive above used the initial water at tick zero.
  await page.evaluate(() => globalThis.__water2dDev.runtime.step());
  await page.waitForFunction(() => globalThis.__water2dDev.runtime.surfaceSnapshotTick > 0);
  // Free zoom can cross the surface even when the explicit dive command is off.
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.setView({ noclip: true });
    Object.assign(runtime.camera, { target: [0, 0.07, 0], distance: 0.03, pitch: 0 });
  });
  await page.waitForFunction(() => globalThis.crossings.at(-1)[0]);
  await page.evaluate(() => globalThis.__water2dDev.runtime.setView({ noclip: false }));
  await page.waitForFunction(() => !globalThis.crossings.at(-1)[0]);

  const changed = await page.evaluate(async () => {
    const { runtime, renderer } = globalThis.__water2dDev;
    runtime.benchFrame(0);
    renderer.bloom = false;
    const pixels = async (age) => {
      renderer.lensAge = age;
      renderer.resetTemporal();
      renderer.restartFrameCount();
      const shot = await runtime.captureImage();
      if (!shot.ok) throw Error(shot.detail);
      const b = await createImageBitmap(shot.value);
      const ctx = new OffscreenCanvas(b.width, b.height).getContext('2d');
      ctx.drawImage(b, 0, 0);
      b.close();
      return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    };
    const dry = await pixels(-1),
      wet = await pixels(0.25),
      clear = await pixels(2.4);
    let count = 0,
      stale = 0;
    for (let i = 0; i < dry.length; i += 4) {
      if (Math.abs(wet[i] - dry[i]) > 4) count++;
      if (Math.abs(clear[i] - dry[i]) > 4) stale++;
    }
    return { count, stale, total: dry.length / 4 };
  });
  console.log('lens', changed);
  assert(changed.count > 10 && changed.count < 0.015 * changed.total && changed.stale === 0);
  await scene('plage');
  const wave = await page.evaluate(async () => {
    const { runtime, renderer } = globalThis.__water2dDev,
      sim = runtime.sim,
      device = sim.device;
    const size = 256 * 8 * 4;
    const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const film = async () => {
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(renderer.wetMap, (8 * 32 * 16 + 4 * 96 * 64) * 4, read, 0, size);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(read.getMappedRange().slice(0));
      read.unmap();
      return data;
    };
    const advance = async (seconds) => {
      let left = Math.round(seconds / sim.quantumSeconds);
      while (left > 0) {
        const n = Math.min(left, 4);
        if (!runtime.benchFrame(n)) throw Error('not paused');
        left -= n;
        if (left % 16 === 0) await device.queue.onSubmittedWorkDone();
      }
    };
    await advance(0.4);
    const before = await film();
    const result = runtime.pulseWaveMaker({ strokeMetres: 0.06, durationSeconds: 0.3 });
    if (!result.ok) throw Error(result.detail);
    await advance(2.8);
    const after = await film();
    const damp = after.filter((v, i) => before[i] === 0 && v > 0.1 && v < 0.999);
    runtime.benchFrame(0);
    const paused = await film();
    renderer.resetTemporal();
    runtime.benchFrame(0);
    const reset = await film();
    read.destroy();
    return {
      initial: before.filter((v) => v > 0).length,
      damp: damp.length,
      paused: paused.every((v, i) => v === after[i]),
      reset: reset.every((v) => v === 0),
    };
  });
  console.log('beach', wave);
  assert(wave.initial > 0 && wave.damp > 0 && wave.paused && wave.reset);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  release(path, mission);
}
