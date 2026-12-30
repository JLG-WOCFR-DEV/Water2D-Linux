#!/usr/bin/env node
/**
 * The views of the solver and the measures of the expert mode (17-inspect.wgsl, pressureExport.wgsl, EngineMeasures.ts):
 *
 *   node scripts/engineer-views-check.mjs [--url http://127.0.0.1:4534] [--only calme,moulin] [--shots output/tmp/views]
 *
 * Three seconds of water in each experience, then: each view draws another picture than the water and leaves the picture as
 * it was once closed; in the solver's cells, the divergence left and the packing are finite and, over the full cells,
 * what a projection leaves; no particle is missing in the count; the passes are timed when asked and no longer after.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4534' },
    only: { type: 'string', default: 'calme,moulin,crique,bocal-rond,debordement,aquarium-table' },
    shots: { type: 'string', default: '' },
    seconds: { type: 'string', default: '3' },
  },
});
const VIEWS = ['clay', 'cells', 'divergence', 'packing', 'flow', 'history'];

/** In the page. */
const settle = async (seconds) => {
  const { runtime, renderer } = globalThis.__water2dDev,
    quantum = Math.max(1, Math.round(1 / 60 / runtime.sim.quantumSeconds));
  runtime.releaseBody('body-0'); // the pebble over the aquarium: its wave runs over the glass
  for (let i = 0; i < 60 * seconds; i++) {
    runtime.benchFrame(quantum);
    await renderer.device.queue.onSubmittedWorkDone();
  }
};
const view = async (viz) => {
  const { runtime, renderer } = globalThis.__water2dDev;
  runtime.setView({ viz, split: 0 });
  await renderer.compileInspect();
  while (renderer.pictureMissing()) await new Promise((r) => setTimeout(r, 20));
  renderer.forgetHistory();
  renderer.restartFrameCount();
  for (let i = 0; i < 12; i++) runtime.benchFrame(0);
  const canvas = runtime.options.canvas,
    copy = new OffscreenCanvas(canvas.width, canvas.height),
    context = copy.getContext('2d');
  context.drawImage(canvas, 0, 0);
  const data = context.getImageData(0, 0, copy.width, copy.height).data,
    plain = (globalThis.plainPicture ??= data);
  let apart = 0;
  for (let i = 0; i < data.length; i += 4)
    apart += Number(Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c] - plain[i + c]))) > 2);
  return apart / (data.length / 4);
};
const cells = async () => {
  const { runtime, renderer } = globalThis.__water2dDev,
    { device } = renderer,
    encoder = device.createCommandEncoder();
  runtime.sim.encodePressureExport(encoder);
  const { texture, dims } = runtime.sim.pressureView(),
    row = Math.ceil((dims[0] * 8) / 256) * 256,
    staging = device.createBuffer({
      size: row * dims[1] * dims[2],
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: row, rowsPerImage: dims[1] }, [
    ...dims,
  ]);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const half = new Uint16Array(staging.getMappedRange()),
    float = (h) => {
      const e = (h >> 10) & 31,
        f = h & 1023,
        s = h & 0x8000 ? -1 : 1;
      return e === 31 ? NaN : s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024));
    };
  const divergence = [],
    packing = [];
  let bad = 0,
    solid = 0;
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++) {
        const at = (row / 2) * (y + dims[1] * z) + 4 * x,
          [p, liquid, left, packed] = [0, 1, 2, 3].map((c) => float(half[at + c]));
        bad += Number(![p, liquid, left, packed].every(Number.isFinite));
        solid += Number(packed < 0);
        if (liquid > 0.5) divergence.push(Math.abs(left));
        if (liquid > 0.5 && packed > 0) packing.push(packed);
      }
  const sorted = (list) => list.sort((a, b) => a - b),
    at = (list, share) => sorted(list)[Math.floor(share * (list.length - 1))] ?? 0;
  staging.destroy();
  return {
    bad,
    solid,
    liquid: divergence.length,
    divergence: [at(divergence, 0.5), at(divergence, 0.95), at(divergence, 1)],
    packing: [at(packing, 0.05), at(packing, 0.5), at(packing, 0.95)],
  };
};
const measures = async () => {
  const { runtime, renderer } = globalThis.__water2dDev,
    idle = () => renderer.device.queue.onSubmittedWorkDone(),
    quantum = Math.max(1, Math.round(1 / 60 / runtime.sim.quantumSeconds));
  runtime.waterCount(); // counted from now on
  await runtime.pollBodies(performance.now());
  const count = runtime.waterCount(),
    before = runtime.gpuCosts().state,
    asked = runtime.measurePasses(true);
  for (let i = 0; i < 12; i++) {
    runtime.benchFrame(quantum);
    await idle();
    await new Promise((r) => setTimeout(r, 5));
  }
  const costs = runtime.gpuCosts();
  runtime.measurePasses(false);
  runtime.benchFrame(quantum);
  await idle();
  // One particle spoiled behind the solver's back (the page closes next): the count must miss it, and only it.
  const { sim } = runtime,
    found = await sim.readWaterFound();
  let missed = 0;
  for (let at = 0; at < 200 && !missed; at++) {
    renderer.device.queue.writeBuffer(sim.particles, 64 * at, new Float32Array([NaN, 1, 1, 1]));
    missed = found - (await sim.readWaterFound());
  }
  return {
    missed,
    count,
    before,
    asked: asked.ok,
    costs,
    after: runtime.gpuCosts().state,
    pictures: runtime.pictureTimes().length,
  };
};

const lock = defaultLockPath(),
  who = 'engineer-views-check';
while (!acquire(lock, who, { ttlMinutes: 15 }).ok) await new Promise((r) => setTimeout(r, 1000));
const browser = await launchHeadless();
let failed = 0;
const f = (list) => list.map((v) => v.toFixed(3)).join(' / ');
await Promise.all(
  values.only.split(',').map(async (id) => {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } }),
      log = new Set(),
      lines = [];
    const say = (ok, text) => {
      failed += Number(!ok);
      lines.push(`${ok ? 'ok  ' : 'FAIL'} ${id}: ${text}`);
    };
    page.on('pageerror', (e) => log.add(String(e).slice(0, 300)));
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.add(m.text().slice(0, 300)));
    try {
      await page.goto(`${values.url}/?paused=1&dynamicScale=0#/play/${id}`);
      await page.waitForFunction(
        () => ['ready', 'fault'].includes(globalThis.__water2dDev?.runtime?.status?.().phase),
        null,
        { timeout: 90_000, polling: 50 },
      );
      await page.evaluate(settle, Number(values.seconds));
      await page.evaluate(view, 'water');
      for (const name of VIEWS) {
        const apart = await page.evaluate(view, name);
        say(apart > 0.1, `${name} changes ${(100 * apart).toFixed(0)} % of the picture`);
        if (values.shots) {
          mkdirSync(values.shots, { recursive: true });
          await page
            .locator('canvas.liquid-workshop-canvas')
            .screenshot({ path: path.join(values.shots, `${id}-${name}.png`) });
        }
      }
      const back = await page.evaluate(view, 'water');
      say(back < 1e-4, `the water is back as it was (${back} apart)`);
      const seen = await page.evaluate(cells);
      say(
        seen.bad === 0 && seen.liquid > 1000,
        `${seen.liquid} liquid cells, ${seen.solid} solid; divergence left, median / 95 % / most: ${f(seen.divergence)} per second`,
      );
      say(
        seen.packing[1] > 0.8 && seen.packing[1] < 1.25,
        `packing, 5 % / median / 95 %: ${f(seen.packing)}`,
      );
      const { count, missed, before, asked, costs, after, pictures } = await page.evaluate(measures),
        gap = count.enteredLitres - count.insideLitres - count.outLitres;
      say(
        Math.abs(gap) < 1e-9,
        `${count.insideLitres.toFixed(3)} L inside + ${count.outLitres.toFixed(3)} out, gap ${gap}`,
      );
      say(missed === 1, `a spoiled particle is missed (${missed})`);
      const ms = costs.passes?.reduce((sum, pass) => sum + pass.ms, 0) ?? 0;
      say(
        before === 'off' && asked && costs.state === 'measured' && ms > 0 && after === 'off',
        `passes ${costs.state}, ${costs.passes?.length} labels, ${ms.toFixed(1)} ms a picture over ${costs.pictures}; then ${after}; ${pictures} pictures timed`,
      );
      if (log.size) say(false, [...log].slice(0, 4).join('\n     '));
    } catch (error) {
      say(false, String(error).slice(0, 400));
    } finally {
      await page.close();
    }
    console.log(lines.join('\n'));
  }),
);
await browser.close();
release(lock, who);
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
