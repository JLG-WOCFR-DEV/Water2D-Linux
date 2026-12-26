#!/usr/bin/env node
// 24 December (docs/refonte-2026-10/journal/audit-eau-optique-2026-12-24.md): water must not pack when it is tipped.
// Gravity leans to one side then the other, twice, a second each, then stands upright for ten seconds; the particles are
// counted per cell (eight are seeded). Before the fix, a 45 degree lean packed 25 to 48 % of the water of a plain tank
// into cells holding over twice their rest. Development server only, headless, under the GPU lock, a few minutes.
//   node scripts/crowd-check.mjs --base=http://127.0.0.1:4394 [--lean=45] [--only=calme,bocal-rond]
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { launchHeadless } from './headless-gpu.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4394'),
  lean = option('lean', ''),
  routes = option('only', 'calme,ile,vases-communicants,bocal-rond').split(',');
const MAX_CROWDED_SHARE = 0.05; // of the water, in cells over twice their rest
const MAX_FULLEST = 100; // particles in one cell: 671 against the right wall of the resting tank, leant by 30 degrees

/** In the page: the gesture, then the share of the water in crowded cells and the fullest cell. */
async function tip(degrees) {
  const { runtime } = globalThis.__water2dDev,
    { sim } = runtime,
    { device } = sim;
  runtime.setTime({ paused: true });
  const advance = async (seconds) => {
    for (let left = Math.round(seconds / sim.quantumSeconds); left > 0; left -= 10) {
      const encoder = device.createCommandEncoder();
      sim.encodeQuanta(encoder, Math.min(10, left));
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
    }
  };
  const census = async () => {
    const p = new Float32Array((await sim.snapshot()).particles),
      cells = new Map();
    let live = 0;
    for (let i = 0; i < p.length; i += 20) {
      if (!(p[i + 3] >= 0)) continue; // reserve
      live++;
      const key = Math.floor(p[i]) + 1024 * (Math.floor(p[i + 1]) + 1024 * Math.floor(p[i + 2]));
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
    const counts = [...cells.values()];
    return {
      fullest: Math.max(...counts),
      crowdedShare: counts.reduce((sum, n) => sum + (n > 16 ? n : 0), 0) / live,
    };
  };
  const angle = (degrees * Math.PI) / 180;
  for (const side of [1, -1, 1, -1]) {
    sim.setGravity([side * 9.81 * Math.sin(angle), -9.81 * Math.cos(angle), 0]);
    await advance(1);
  }
  const tipped = await census();
  sim.setGravity([0, -9.81, 0]);
  await advance(10);
  return { tipped, upright: await census() };
}

const mission = `crowd-check:${process.pid}`,
  lock = defaultLockPath();
if (!acquire(lock, mission).ok) throw new Error('GPU busy');
let browser,
  failed = false;
try {
  browser = await launchHeadless();
  const cases = routes.flatMap((route) =>
    (lean ? [Number(lean)] : route === 'calme' ? [45, 30] : [45]).map((degrees) => [route, degrees]),
  );
  for (const [route, degrees] of cases) {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    await page.goto(`${base}/?calm=0&opening=0&paused=1#/play/${route}`);
    await page.waitForFunction(
      () => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready',
      undefined,
      { timeout: 180_000 },
    );
    const result = await page.evaluate(tip, degrees);
    const passed = Object.values(result).every(
      (r) => r.crowdedShare <= MAX_CROWDED_SHARE && r.fullest <= MAX_FULLEST,
    );
    failed ||= !passed;
    console.log(passed ? 'pass' : 'FAIL', route, degrees, JSON.stringify(result));
    await page.close();
  }
} finally {
  await browser?.close();
  release(lock, mission);
}
process.exitCode = failed ? 1 : 0;
