#!/usr/bin/env node
// An object put down stays still (docs/refonte-2026-10/journal/standard-60-2026-12.md): on the floor, on another one, on a
// step of the scene. Carried by its deepest sample alone, a cube on a cube rocked at 0.8 rad/s and a pebble on a cube
// turned by 14 degrees in three seconds. Development server only, headless, under the GPU lock, about a minute.
//   node scripts/rest-check.mjs --base=http://127.0.0.1:4534 [--only=cube-on-cube]
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { launchHeadless } from './headless-gpu.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  only = option('only', '');
const KINDS = ['ball', 'duck', 'cube', 'pebble']; // BODY_KINDS, src/next/liquid/api.ts
/** Bodies as [kind, radius, centre], in metres; the seconds given to settle, then watched. */
const CASES = {
  'pebble-on-floor': { route: 'calme', bodies: [['pebble', 0.03, [0, 0.05, 0]]], settle: 4, watch: 2 },
  'pebble-on-cube': {
    route: 'calme',
    bodies: [
      ['cube', 0.05, [0, 0.055, 0]],
      ['pebble', 0.03, [0, 0.15, 0]],
    ],
    settle: 4,
    watch: 2,
  },
  'cube-on-cube': {
    route: 'calme',
    bodies: [
      ['cube', 0.05, [0, 0.055, 0]],
      ['cube', 0.035, [0.01, 0.16, 0]],
    ],
    settle: 4,
    watch: 2,
  },
  'cube-on-step': { route: 'vanne', bodies: [['cube', 0.02, [-0.126, 0.2, -0.018]]], settle: 2, watch: 1 },
};
const LIMITS = { rockRadPerSecond: 0.3, turnDegreesPerSecond: 1.5 };

async function rest([bodies, settle, watch]) {
  const { sim } = globalThis.__water2dDev.runtime,
    perSecond = Math.round(1 / sim.quantumSeconds),
    slots = [];
  for (const body of bodies) {
    const added = sim.addBody(body);
    if (!added.ok) throw new Error(added.detail);
    slots.push(added.value);
  }
  const go = async (quanta) => {
    const encoder = sim.device.createCommandEncoder();
    sim.encodeQuanta(encoder, quanta);
    sim.device.queue.submit([encoder.finish()]);
    await sim.device.queue.onSubmittedWorkDone();
  };
  const poses = async () => {
    const all = await sim.readPoses();
    return slots.map((slot) => all.find((pose) => pose.slot === slot));
  };
  for (let i = 0; i < (settle * perSecond) / 10; i++) await go(10);
  const first = await poses(),
    squares = slots.map(() => 0),
    samples = watch * 20;
  for (let i = 0; i < samples; i++) {
    await go(perSecond / 20);
    (await poses()).forEach(({ angularRadPerSecond: [x, , z] }, j) => (squares[j] += x * x + z * z));
  }
  const last = await poses();
  return slots.map((_, j) => {
    const cosine = Math.abs(first[j].orientation.reduce((sum, v, i) => sum + v * last[j].orientation[i], 0));
    return {
      rockRadPerSecond: +Math.sqrt(squares[j] / samples).toFixed(3),
      turnDegreesPerSecond: +((360 / Math.PI) * (Math.acos(Math.min(1, cosine)) / watch)).toFixed(2),
    };
  });
}

const lock = defaultLockPath(),
  mission = `rest-check:${process.pid}`;
if (!acquire(lock, mission, { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
let browser,
  failed = false;
try {
  browser = await launchHeadless();
  await Promise.all(
    Object.entries(CASES)
      .filter(([name]) => name.includes(only))
      .map(async ([name, { route, bodies, settle, watch }]) => {
        const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
        await page.goto(`${base}/?calm=0&opening=0&paused=1&dynamicScale=0#/play/${route}`);
        await page.waitForFunction(
          () => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready',
          null,
          { timeout: 90_000 },
        );
        const specs = bodies.map(([kind, radiusMetres, centerMetres]) => ({
          visual: KINDS.indexOf(kind),
          radiusMetres,
          centerMetres,
          densityKgPerM3: 2700,
          colourLinear: [0.5, 0.5, 0.5],
        }));
        const found = await page.evaluate(rest, [specs, settle, watch]);
        const ok = found.every((body) => Object.keys(LIMITS).every((key) => body[key] <= LIMITS[key]));
        failed ||= !ok;
        console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(found));
        await page.close();
      }),
  );
} finally {
  await browser?.close();
  release(lock, mission);
}
process.exitCode = failed ? 1 : 0;
