/**
 * Heavy water plays at one speed (src/next/liquid/smoothView.ts): the same with a still camera and with a turning one,
 * and no read-back sends the pieces that wait behind the scheduler's back. Real time, so a passage during which another
 * program held the processor or the card is taken again.
 *
 *   node scripts/water-speed-check.mjs --url http://127.0.0.1:4394 [--scenes aquarium-table,debordement:high]
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const value = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const url = value('url', 'http://127.0.0.1:4394'),
  scenes = value('scenes', 'aquarium-table,debordement').split(',');
/** Of the still speed: closer than this, nobody tells them apart. */
const TOLERANCE = 0.12;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Linux with an NVIDIA card: who else works. Elsewhere, nothing is known and every passage counts.
let othersAt = 0;
const monitor = spawn('nvidia-smi', ['pmon', '-d', '1', '-s', 'u']).on('error', () => {});
let text = '';
monitor.stdout?.on('data', (data) => {
  const lines = (text += data).split('\n');
  text = lines.pop();
  for (const line of lines) {
    const cells = line.trim().split(/\s+/);
    if (Number(cells[3]) > 5 && !/chrome|Hyprland|quickshell/.test(line)) othersAt = Date.now();
  }
});
const processor = () => {
  try {
    const times = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    return { idle: times[3] + times[4], all: times.reduce((sum, v) => sum + v, 0) };
  } catch {
    return { idle: 0, all: 0 };
  }
};
const idleSince = (before) => {
  const now = processor();
  return now.all > before.all ? (now.idle - before.idle) / (now.all - before.all) : 1;
};
async function quiet() {
  for (let i = 0; i < 900; i++) {
    const before = processor();
    await wait(1000);
    if (idleSince(before) > 0.6 && Date.now() - othersAt > 5000) return;
  }
  throw new Error('The machine stayed busy');
}

const lock = defaultLockPath();
for (let waited = 0; !acquire(lock, 'water-speed-check', { ttlMinutes: 30 }).ok; waited++) {
  if (waited > 1800) throw new Error('The GPU stayed busy');
  await wait(1000);
}
const browser = await launchHeadless();
let failed = false;
try {
  for (const item of scenes) {
    const [scene, tier = 'default'] = item.split(':');
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (error) => console.log('ERR', String(error).slice(0, 300)));
    await page.goto(`${url}/?tier=${tier}&calm=0#/play/${scene}`);
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status().phase === 'ready', null, {
      timeout: 120_000,
    });
    await page.evaluate(() => {
      const { runtime } = globalThis.__water2dDev,
        { steps } = runtime.sim,
        probe = (globalThis.__probe = { turning: false, flushed: 0, pictures: 0 });
      const finish = steps.finish.bind(steps);
      steps.finish = () => {
        // A picture ends a batch itself; anyone else sends it unmeasured, all at once.
        if (steps.waiting.length && !runtime.disposed) probe.flushed++;
        finish();
      };
      const turn = () => {
        probe.pictures++;
        if (probe.turning) runtime.camera.yaw += 0.004;
        requestAnimationFrame(turn);
      };
      turn();
    });
    const speeds = { still: [], turning: [] };
    let flushed = 0;
    for (const phase of ['still', 'turning', 'still', 'turning'])
      for (let attempt = 0; attempt < 20; attempt++) {
        await quiet();
        const from = Date.now(),
          before = processor();
        await page.evaluate((turning) => (globalThis.__probe.turning = turning), phase === 'turning');
        await wait(speeds.still.length ? 1500 : 8000); // the speed settles once, at the start
        const seen = await page.evaluate(async () => {
          const { runtime } = globalThis.__water2dDev,
            { sim } = runtime,
            probe = globalThis.__probe,
            tick = sim.completedTicks,
            start = performance.now();
          probe.flushed = 0;
          await new Promise((resolve) => setTimeout(resolve, 5000));
          return {
            speed: ((sim.completedTicks - tick) * sim.quantumSeconds * 1000) / (performance.now() - start),
            flushed: probe.flushed,
          };
        });
        if (othersAt > from || idleSince(before) < 0.5) continue;
        speeds[phase].push(seen.speed);
        if (phase === 'turning') flushed += seen.flushed;
        break;
      }
    const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length,
      still = mean(speeds.still),
      turning = mean(speeds.turning),
      ok = Math.abs(turning / still - 1) <= TOLERANCE && flushed === 0;
    failed ||= !ok;
    console.log(
      ok ? 'OK    ' : 'FAILED',
      item,
      JSON.stringify({ still: +still.toFixed(2), turning: +turning.toFixed(2), flushed }),
    );
    await page.close();
  }
} finally {
  monitor.kill();
  await browser.close();
  release(lock, 'water-speed-check');
}
process.exit(failed ? 1 : 0);
