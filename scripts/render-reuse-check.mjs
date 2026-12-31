#!/usr/bin/env node
/**
 * What the renderer does not do again (WaterRenderer.sameWater, render/core/reuse.ts), and what the settings of the
 * picture cost:
 *
 *   node scripts/render-reuse-check.mjs [--url http://127.0.0.1:4534] [--only calme,moulin] [--parallel 3]
 *
 * In pause, the camera turns for 16 pictures, drawn from the water kept and from the water built again each time: the two
 * last pictures, with their temporal antialiasing, are compared; then again after the sun, a lamp, an object, the surface, the
 * box, the resolution, the bloom and the splashes have changed. Fails when more pixels differ than between two runs built
 * the same way, when the water is built although nothing changed, when it is not although something did, or when a
 * setting is not what it says: the bloom's passes without bloom, the resolution or the history without the antialiasing.
 */
import { parseArgs } from 'node:util';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4534' },
    only: { type: 'string', default: 'calme,crique,moulin,mer-lumineuse,fontaine-vasques,plage' },
    parallel: { type: 'string', default: '3' },
  },
});

/** In the page. */
const check = async () => {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    { device } = renderer,
    idle = () => device.queue.onSubmittedWorkDone(),
    results = [],
    report = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });

  const quantum = Math.max(1, Math.round(1 / 60 / sim.quantumSeconds));
  for (let i = 0; i < 60; i++) {
    runtime.benchFrame(quantum);
    await idle();
  }
  // From here the pictures are the product's own in pause, drawn by hand: the loop waits while the bench drives.
  const canvas = runtime.options.canvas,
    copy = new OffscreenCanvas(1, 1),
    context = copy.getContext('2d', { willReadFrequently: true });
  let built = 0,
    passes = [];
  const { buildWater } = renderer,
    begin = GPUCommandEncoder.prototype.beginRenderPass;
  renderer.buildWater = function (...args) {
    built++;
    return buildWater.apply(this, args);
  };
  GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
    passes.push(descriptor.label);
    return begin.call(this, descriptor);
  };
  const picture = () => {
    runtime.benchDriven = false;
    runtime.renderFrame(0);
    runtime.benchDriven = true;
  };
  const pixels = () => {
    copy.width = canvas.width;
    copy.height = canvas.height;
    context.drawImage(canvas, 0, 0);
    return context.getImageData(0, 0, copy.width, copy.height).data;
  };
  const from = { yaw: runtime.camera.yaw, pitch: runtime.camera.pitch };
  const turn = async (reuse, pictures = 16) => {
    renderer.reuseWater = reuse;
    renderer.forgetHistory();
    renderer.restartFrameCount();
    if (renderer.lightVolume) renderer.lightVolume.frames = 0;
    Object.assign(runtime.camera, from);
    built = 0;
    let last;
    for (let i = 0; i < pictures; i++) {
      runtime.camera.yaw = from.yaw + 0.01 * Math.min(i, pictures - 8);
      picture();
      if (i === pictures - 1) last = pixels(); // before the browser presents it
      if (i % 4 === 3) await idle();
    }
    return { last, built };
  };
  const apart = (a, b) => {
    let count = 0;
    for (let i = 0; i < a.length; i += 4)
      count += Number(Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c]))) > 1);
    return count;
  };
  let noise = null,
    before = null;
  const compare = async (name, change) => {
    const done = change?.();
    if (done && !done.ok) return report(`${name} (refused here)`, true, done.detail);
    await idle();
    while (renderer.pictureMissing() || (renderer.light && !renderer.lightPipelines))
      await new Promise((r) => setTimeout(r, 20));
    // The light in the water starts from that of the pictures before: both runs from the same.
    const settled = renderer.light ? (await turn(true)).built : 0;
    const kept = await turn(true),
      again = await turn(false);
    noise ??= apart(again.last, (await turn(false)).last);
    const off = apart(kept.last, again.last),
      size = kept.last.length / 4;
    report(
      name,
      off <= size / 20_000 + 2 * noise && settled + kept.built <= (change ? 4 : 1) && again.built === 16,
      `${off} pixels apart (${noise} between two rebuilt runs); built ${settled + kept.built} of 16` +
        (before?.length === kept.last.length ? `; the change moved ${apart(before, kept.last)}` : ''),
    );
    before = kept.last;
  };

  await compare('camera');
  const nothing = await turn(true);
  report('nothing built while only the camera turns', nothing.built === 0, nothing.built);
  const light = runtime.light();
  await compare('sun', () =>
    runtime.setLight({
      ...light,
      sun: { ...light.sun, azimuthDeg: (light.sun.azimuthDeg + 60) % 360, intensity: 1 },
    }),
  );
  await compare('sun back', () => runtime.setLight(light));
  await compare('object', () =>
    runtime.addBody({ shape: 'sphere', sizeMetres: 0.05, densityKgPerM3: 300, drawnAs: 'duck' }),
  );
  await compare('fine surface', () => runtime.setGraphics({ fineSurface: true }));
  await compare('surface back', () => runtime.setGraphics({ fineSurface: false }));
  await compare('no splashes', () => runtime.setGraphics({ splashes: false }));
  await compare('splashes back', () => runtime.setGraphics({ splashes: true }));
  // A lamp lights the water itself, picture after picture (lightVolume.ts).
  const tank = runtime.options.scene.tank.bounds,
    middle = [0, 1, 2].map((axis) => (tank.min[axis] + tank.max[axis]) / 2);
  await compare('lamp and milk', () =>
    runtime.setLight({
      ...light,
      milk: 0.5,
      spot: {
        positionMetres: [middle[0], tank.max[1] + 0.3, middle[2]],
        targetMetres: middle,
        coneDeg: 40,
        intensity: 1,
      },
    }),
  );
  await compare('lamp out', () => runtime.setLight(light));
  if (runtime.canResizeBox) await compare('box', () => runtime.setBox({ widthFraction: 0.9 }));

  // Bloom.
  const filters = () => {
    passes = [];
    picture();
    return passes.filter((label) => /bloom|prefilter|downsample|upsample/i.test(label)).length;
  };
  const withBloom = filters();
  await compare('no bloom', () => runtime.setGraphics({ bloom: false }));
  const without = filters();
  report('no filter without bloom', withBloom === 7 && without === 0, `${withBloom} then ${without}`);
  await compare('bloom back', () => runtime.setGraphics({ bloom: true }));

  // Resolution, and the history of the antialiasing.
  let weight = null;
  const write = device.queue.writeBuffer;
  device.queue.writeBuffer = function (buffer, offset, data, ...rest) {
    if (buffer === renderer.taaState?.uniform) weight = data[35];
    return write.call(this, buffer, offset, data, ...rest);
  };
  const width = () => {
    picture();
    return Math.round((100 * renderer.targets.hdr.width) / canvas.width);
  };
  await compare('65 %', () => runtime.setGraphics({ renderScale: 0.65 }));
  const at65 = [width(), runtime.stats().renderScale, weight];
  runtime.setGraphics({ taa: false });
  const plain = [width(), runtime.stats().renderScale];
  for (let i = 0; i < 9; i++) picture();
  runtime.setGraphics({ taa: true });
  const back = [width(), runtime.stats().renderScale, weight];
  picture();
  report('65 % drawn and said', at65[0] === 65 && at65[1] === 0.65, at65);
  report('full size without antialiasing, and said', plain[0] === 100 && plain[1] === 1, plain);
  report('the choice comes back', back[0] === 65 && back[1] === 0.65, back);
  report('no old history', back[2] === 0 && weight > 0.8, `weight ${back[2]}, then ${weight}`);
  runtime.setGraphics({ renderScale: 1 });
  // Between two states of the water, in slow motion.
  runtime.benchDriven = false;
  runtime.setTime({ paused: false, rate: 0.1 });
  for (let i = 0; i < 100 && !(i > 10 && renderer.behindSeconds > 0 && renderer.shownState.ready); i++)
    await new Promise((r) => setTimeout(r, 50));
  runtime.setTime({ paused: true, rate: 0.1 });
  runtime.benchDriven = true;
  // The pause itself takes a picture or two to settle.
  for (let i = 0; i < 3; i++) {
    picture();
    await idle();
  }
  before = null;
  await compare(`slow motion, ${(1000 * renderer.behindSeconds).toFixed(1)} ms behind`);
  await idle();
  return results;
};

const lock = defaultLockPath(),
  who = 'render-reuse-check';
while (!acquire(lock, who, { ttlMinutes: 15 }).ok) await new Promise((r) => setTimeout(r, 1000));
const browser = await launchHeadless();
let failed = 0;
const one = async (id) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } }),
    log = new Set();
  page.on('pageerror', (e) => log.add(String(e).slice(0, 300)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.add(m.text().slice(0, 300)));
  const lines = [];
  try {
    await page.goto(`${values.url}/?paused=1&dynamicScale=0&opening=0&calm=0#/play/${id}`);
    await page.waitForFunction(
      () => ['ready', 'fault'].includes(globalThis.__water2dDev?.runtime?.status?.().phase),
      null,
      { timeout: 90_000, polling: 50 },
    );
    const results = await page.evaluate(check);
    if (log.size) results.push({ name: 'console', ok: false, detail: [...log].slice(0, 4).join('\n     ') });
    for (const { name, ok, detail } of results) {
      failed += Number(!ok);
      lines.push(`${ok ? 'ok  ' : 'FAIL'} ${id}, ${name}: ${detail}`);
    }
  } catch (error) {
    failed++;
    lines.push(`FAIL ${id}: ${String(error).slice(0, 400)}`, ...[...log].slice(0, 4));
  } finally {
    await page.close();
  }
  console.log(lines.join('\n'));
};
try {
  const queue = values.only.split(',');
  await Promise.all(
    Array.from({ length: Math.max(1, Number(values.parallel) || 1) }, async () => {
      while (queue.length) await one(queue.shift());
    }),
  );
  console.log(failed ? `${failed} failed` : 'all ok');
} finally {
  await browser.close();
  release(lock, who);
}
process.exit(failed ? 1 : 0);
