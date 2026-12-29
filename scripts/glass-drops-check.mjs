#!/usr/bin/env node
// 29 December: the drops on the inside of the panes gather, run down and go back to the water (18-glass-drops.wgsl). GPU,
// headless, under the GPU lock, about a minute. The scene plays quantum by quantum; the drops are read back at each time.
//   node scripts/glass-drops-check.mjs [--base=http://127.0.0.1:4186] [--scene=rupture-barrage] [--times=1.2,2.5,5,30]
//     [--out=output/glass-drops] [--shots] [--tier=default] [--quanta=2]
// Passes when beads appear, gather into drops larger than any bead, run down, and when under a tenth of what was left hangs
// there at the end.
import { mkdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  scene = option('scene', 'rupture-barrage'),
  times = option('times', '1.2,2.5,5,30').split(',').map(Number),
  out = option('out', 'output/glass-drops'),
  shots = process.argv.includes('--shots'),
  quanta = Number(option('quanta', '2')),
  camera = JSON.parse(option('camera', 'null'));
const lock = defaultLockPath(),
  holder = `glass-drops-check:${process.pid}`;
while (!acquire(lock, holder, { ttlMinutes: 6 }).ok) await new Promise((done) => setTimeout(done, 1500));
const browser = await launchHeadless();
const seen = [];
let failed = false;
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (error) => {
    failed = true;
    console.log('FAIL page error', String(error).slice(0, 400));
  });
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console', message.text().slice(0, 500));
  });
  await page.goto(`${base}/?paused=1&dynamicScale=0&tier=${option('tier', 'default')}#/play/${scene}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  if (shots) mkdirSync(out, { recursive: true });
  for (const time of times) {
    const state = await page.evaluate(
      async ({ time, quanta, camera }) => {
        const { runtime } = globalThis.__water2dDev,
          { sim, renderer } = runtime,
          device = sim.device,
          end = Math.round(time / sim.quantumSeconds);
        if (camera) Object.assign(runtime.camera, camera);
        while (sim.completedTicks < end) {
          const before = sim.completedTicks;
          runtime.benchFrame(Math.min(quanta, end - before));
          if (sim.completedTicks % 16 < quanta) await device.queue.onSubmittedWorkDone();
          if (sim.completedTicks === before) throw new Error(`stopped: ${JSON.stringify(runtime.status())}`);
        }
        // The first of the two states: after the objects' maps, the panes' film and the beach.
        const from = 8 * 32 * 16 + 4 * 96 * 64 + 256 * 8,
          floats = 4 * 256 * 160 * 4;
        const copy = device.createBuffer({
          size: floats * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(renderer.wetMap, from * 4, copy, 0, floats * 4);
        device.queue.submit([encoder.finish()]);
        await copy.mapAsync(GPUMapMode.READ);
        const cells = new Float32Array(copy.getMappedRange());
        let drops = 0,
          volume = 0,
          largest = 0,
          running = 0,
          fastest = 0;
        for (let i = 0; i < floats; i += 4) {
          if (!(cells[i + 2] > 0)) continue;
          drops++;
          volume += cells[i + 2];
          largest = Math.max(largest, cells[i + 2]);
          fastest = Math.max(fastest, cells[i + 3]);
          if (cells[i + 3] > 0.005) running++;
        }
        copy.destroy();
        const round = (value, digits) => +value.toFixed(digits);
        return {
          drops,
          // A cap as deep as half its radius: 13/24 pi r^3 is close enough to say how little water this is.
          millilitres: round((volume * Math.PI * 7) / 24 / 1000, 2),
          largestMm: round(Math.cbrt(largest), 2),
          running,
          fastestCmPerS: round(fastest * 100, 1),
        };
      },
      { time, quanta, camera },
    );
    seen.push(state);
    console.log(`${scene} ${time} s`, JSON.stringify(state));
    if (shots) await page.screenshot({ path: `${out}/${scene}-${time}.png` });
  }
} finally {
  await browser.close();
  release(lock, holder);
}
const check = (ok, text) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};
const peak = seen.reduce((best, state) => (state.millilitres > best.millilitres ? state : best), seen[0]),
  last = seen.at(-1);
check(peak.drops > 50, 'the falling water leaves beads on the panes');
check(
  seen.some((state) => state.running > 0),
  'some of them run down',
);
// A bead is born 1.7 mm in radius at most (on a pane under 1.15 m): anything of 2.5 mm holds three of them or more.
check(
  seen.some((state) => state.largestMm > 2.5),
  'they gather into larger drops',
);
check(last.millilitres < 0.1 * peak.millilitres, 'nearly all of it is back in the water at the end');
process.exit(failed ? 1 : 0);
