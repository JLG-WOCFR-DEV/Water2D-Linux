#!/usr/bin/env node
// A bubble ends at the surface, never in the water (docs/refonte-2026-10/journal/bulles-verre-2026-12.md). GPU, headless,
// under a minute. The bubbles are read back every 0.1 s: which reached the surface, which went out below it, and how many
// a stream falling into deep water keeps there.
//   node scripts/bubble-fate-check.mjs --base=http://127.0.0.1:4186
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base =
  process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length) ?? 'http://127.0.0.1:4186';
/** Seconds watched, and the bubbles that the water must hold at the end. */
const SCENES = { 'grand-splash': [3, 0], 'jets-torricelli': [5, 500], 'fontaine-vasques': [4, 1] };
const MOST_LOST = 0.02; // share of those that end

async function watch(seconds) {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    { device } = sim,
    bytes = renderer.diffuse.size,
    WORDS = 8,
    BUBBLE = 2,
    FOAM = 1;
  const copy = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
    frame = Math.max(1, Math.round(1 / 60 / sim.quantumSeconds)),
    step = Math.round(0.1 / sim.quantumSeconds);
  let before = null,
    held = 0,
    surfaced = 0,
    lost = 0;
  for (let goal = sim.completedTicks + step; goal * sim.quantumSeconds <= seconds; goal += step) {
    while (sim.completedTicks < goal) runtime.benchFrame(frame);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(renderer.diffuse, 0, copy, 0, bytes);
    device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const now = new Float32Array(copy.getMappedRange().slice(0));
    copy.unmap();
    held = 0;
    for (let at = 0; at < now.length; at += WORDS) {
      const kind = Math.floor(now[at + 7]),
        alive = now[at + 3] > 0;
      if (alive && kind === BUBBLE) held++;
      if (!before || !(before[at + 3] > 0) || Math.floor(before[at + 7]) !== BUBBLE) continue;
      const same = Math.abs((before[at + 7] % 1) - (now[at + 7] % 1)) < 1e-6;
      if (same && kind === FOAM) surfaced++;
      else if (before[at + 3] < 0.06 && !(same && alive)) lost++; // its life was over
    }
    before = now;
  }
  copy.destroy();
  return { held, surfaced, lost };
}

const lock = defaultLockPath();
if (!acquire(lock, 'bubble-fate-check', { ttlMinutes: 5 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
let failed = false;
const report = (ok, text) => {
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};
try {
  await Promise.all(
    Object.entries(SCENES).map(async ([id, [seconds, least]]) => {
      const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
      page.on('pageerror', (error) => report(false, `${id}: ${String(error).slice(0, 300)}`));
      await page.goto(`${base}/?paused=1&calm=0&dynamicScale=0&opening=0#/play/${id}`);
      await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
        timeout: 90_000,
      });
      const { held, surfaced, lost } = await page.evaluate(watch, seconds);
      report(
        surfaced > 0 && lost <= MOST_LOST * (surfaced + lost) && held >= least,
        `${id}: ${surfaced} bubbles reached the surface, ${lost} went out below it, ${held} in the water`,
      );
      await page.close();
    }),
  );
} catch (error) {
  report(false, String(error).slice(0, 400));
} finally {
  await browser.close();
  release(lock, 'bubble-fate-check');
}
process.exit(failed ? 1 : 0);
