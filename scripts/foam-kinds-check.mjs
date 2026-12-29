#!/usr/bin/env node
// The three foams keep the durations measured in laboratories (GPU, headless, about a minute). The field of the foam is
// read back while nothing feeds it any more:
// - tap and sea water: what is left falls by e in 2.54 and 3.85 s (Monahan & Zietlow 1969);
// - bubble bath: the mounds follow (1 + t / 60 s)^-0.115 (US 5,336,446, table I), a minute at the real pace, whose steps
//   are finer than a half float, then thirty with the clock of the foam a hundred times faster;
// - a rewind gives back the mounds, and none of the three touches a bit of the water.
//   node scripts/foam-kinds-check.mjs --base=http://127.0.0.1:4186  (--bath: the bubble bath alone)
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base =
  process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length) ?? 'http://127.0.0.1:4186';
const lock = defaultLockPath();
if (!acquire(lock, 'foam-kinds-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function measure(kind) {
  const page = await (await browser.newContext({ viewport: { width: 320, height: 200 } })).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?opening=0&paused=1&calm=0&dynamicScale=0&frame=0&tier=low#/play/grand-splash`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  const seen = await page.evaluate(async (kind) => {
    const { runtime, renderer } = globalThis.__water2dDev,
      { sim } = runtime,
      { device } = sim;
    const run = async (seconds) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      for (let i = 0; sim.completedTicks < end; i++) {
        runtime.benchFrame(Math.min(2, end - sim.completedTicks));
        if (i % 8 === 7) await device.queue.onSubmittedWorkDone();
      }
    };
    const half = (bits) => {
      const exponent = (bits >> 10) & 31,
        part = bits & 1023;
      return (bits & 32768 ? -1 : 1) * (exponent ? 2 ** (exponent - 15) * (1 + part / 1024) : 2 ** -24 * part);
    };
    /** Total of the foam, and mean youth of the mounds (bubble bath). */
    const foam = async () => {
      const { fields, current, dims } = renderer.foamField,
        row = Math.ceil((dims[0] * 8) / 256) * 256,
        read = device.createBuffer({ size: row * dims[1], usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: fields[current] }, { buffer: read, bytesPerRow: row }, dims);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const words = new Uint16Array(read.getMappedRange());
      let total = 0,
        mounds = 0,
        youth = 0,
        speed = 0;
      const thickest = [];
      for (let y = 0; y < dims[1]; y++)
        for (let x = 0; x < dims[0]; x++) {
          const at = (y * row) / 2 + 4 * x,
            thick = half(words[at]);
          total += thick;
          thickest.push(thick);
          if (thick > 0.5) {
            mounds += thick;
            youth += thick * half(words[at + 1]);
            speed += thick * half(words[at + 3]);
          }
        }
      read.destroy();
      const top = thickest.sort((a, b) => b - a).slice(0, thickest.length >> 7),
        high = top.reduce((sum, thick) => sum + thick, 0) / top.length;
      return { total, high, speed: speed / mounds, calm: sim.calmAmount, mounds, age: 60 * (mounds / Math.max(youth, 1e-9) - 1) };
    };
    const digest = async () => {
      let hash = 0x811c9dc5;
      for (const word of new Uint32Array((await sim.snapshot()).particles))
        hash = Math.imul(hash ^ word, 0x01000193);
      return hash >>> 0;
    };
    runtime.setWaterStyle({ foamKind: kind });
    await run(2.5);
    const out = { water: await digest() };
    runtime.setWaterStyle({ foam: 0, bubbles: 0, spray: 0 }); // nothing more is born
    if (kind !== 'bath') {
      await run(1.5);
      const points = (out.points = []);
      for (let i = 0; i <= 6; i++) {
        points.push([sim.completedTicks * sim.quantumSeconds, Math.log((await foam()).total)]);
        if (i < 6) await run(0.8);
      }
      const mean = (at) => points.reduce((sum, point) => sum + point[at], 0) / points.length,
        [t, y] = [mean(0), mean(1)];
      out.seconds =
        -points.reduce((sum, p) => sum + (p[0] - t) ** 2, 0) /
        points.reduce((sum, p) => sum + (p[0] - t) * (p[1] - y), 0);
      return out;
    }
    sim.setCalm(true); // in water still moving the field is carried about, and loses by it a share the law knows nothing of
    await run(25);
    const law = (from, to) => ((1 + to / 60) / (1 + from / 60)) ** -0.115,
      calm = await foam();
    await run(3);
    const later = await foam();
    out.rewound = runtime.rewind(3).ok;
    await runtime.settleRewind?.();
    await run(0.1);
    out.speeds = [calm, later].map(({ speed, calm }) => [speed, calm]);
    out.kept = (await foam()).mounds / calm.mounds;
    out.later = later.mounds / calm.mounds;
    const start = await foam();
    await run(60);
    const real = await foam();
    out.real = { left: real.high / start.high, all: real.total / start.total, mounds: real.mounds / start.mounds, law: law(start.age, real.age), aged: real.age - start.age };
    out.speeds.push([real.speed, real.calm]);
    renderer.style = { ...renderer.style, foamLife: 0.01 };
    await run(18);
    const old = await foam();
    out.old = { left: old.high / real.high, all: old.total / real.total, law: law(real.age, old.age), minutes: old.age / 60 };
    return out;
  }, kind);
  await page.context().close();
  return seen;
}

try {
  const only = process.argv.includes('--bath');
  const tap = await measure(only ? 'bath' : 'tap'),
    sea = only ? tap : await measure('sea'),
    bath = only ? tap : await measure('bath');
  expect('tap water: 2.54 s', Math.abs(tap.seconds / 2.54 - 1) < 0.15, tap);
  expect('sea water: 3.85 s', Math.abs(sea.seconds / 3.85 - 1) < 0.15, sea);
  expect(
    'bubble bath: the height follows the measured law, at the real pace and over half an hour',
    Math.abs(bath.real.left / bath.real.law - 1) < 0.1 && Math.abs(bath.old.left / bath.old.law - 1) < 0.05 && Math.abs(bath.real.aged / 60 - 1) < 0.1,
    bath,
  );
  expect('a rewind gives back the mounds', bath.rewound && Math.abs(bath.kept - 1) < 0.1, bath.kept);
  expect('the water is the same under the three', tap.water === sea.water && sea.water === bath.water);
  expect('no error', errors.length === 0, errors.slice(0, 3));
} catch (error) {
  expect('the check runs to its end', false, String(error).slice(0, 400));
} finally {
  await browser.close();
  release(lock, 'foam-kinds-check');
}
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`, JSON.stringify(detail ?? ''));
process.exitCode = results.every(({ ok }) => ok) ? 0 : 1;
