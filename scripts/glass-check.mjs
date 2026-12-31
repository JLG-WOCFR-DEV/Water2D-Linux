#!/usr/bin/env node
// « Le verre d'eau » (GPU, headless, about a minute) on the live product:
// - The tap pours its measure and stops: the water stands where its volume says, none lost, none over the rim.
// - The stream drags a cloud of bubbles down, and they all rise and are gone soon after it stops.
// - Rewinding across the pour gives the same particle bits, whatever the batches.
// - The workshop opens it at a quarter of the speed of life.
//   node scripts/glass-check.mjs --base=http://127.0.0.1:4534 [--tier=standard] [--only=pour,rewind,opening]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  only = option('only', 'pour,rewind,opening').split(',');

const lock = defaultLockPath(),
  mission = `glass-check:${process.pid}`,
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

async function open(browser, query = 'paused=1&opening=0&') {
  const page = await (
    await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?${query}calm=0&dynamicScale=0&tier=${tier}#/play/verre-eau`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  await page.evaluate(() => {
    const { runtime, renderer } = globalThis.__water2dDev,
      { sim } = runtime,
      { originMetres, dxMetres: dx } = sim.layout;
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 16 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    globalThis.look = async () => {
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer),
        heights = [];
      let digest = 0x811c9dc5;
      for (let o = 0; o < p.length; o += 20) {
        if (!(p[o + 3] > 0) || p[o + 1] > 1000) continue;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        heights.push(originMetres[1] + p[o + 1] * dx);
      }
      heights.sort((a, b) => a - b);
      return {
        digest: digest >>> 0,
        litres: (heights.length * dx ** 3 * 1000) / 8,
        // Even water of this depth has its middle particle at half of it.
        depthMm: 2000 * heights[heights.length >> 1],
        highestMm: 1000 * (heights.at(-1) ?? 0),
      };
    };
    globalThis.bubbles = async () => {
      const staging = sim.device.createBuffer({ size: renderer.diffuse.size, usage: 9 }),
        encoder = sim.device.createCommandEncoder();
      encoder.copyBufferToBuffer(renderer.diffuse, 0, staging, 0, staging.size);
      sim.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(1);
      const d = new Float32Array(staging.getMappedRange());
      let count = 0;
      for (let i = 0; i < d.length; i += 8) if (d[i + 3] > 0 && Math.floor(d[i + 7]) === 2) count++;
      staging.destroy();
      return count;
    };
  });
  return page;
}
const cases = {
  async pour(browser) {
    const page = await open(browser),
      seen = await page.evaluate(async () => {
        const first = await look();
        await run(2.6);
        const pouring = { ...(await look()), bubbles: await bubbles() };
        await run(6);
        const full = { ...(await look()), bubbles: await bubbles() };
        return { first, pouring, full };
      });
    const poured = seen.full.litres - seen.first.litres;
    expect('the tap pours 0.2 litre and stops, none lost', Math.abs(poured - 0.2) < 0.002, { poured });
    const depth = (seen.full.litres * 1e6) / (Math.PI * 32 ** 2);
    expect(
      'the full glass stands where its volume says, under the rim',
      Math.abs(seen.full.depthMm - depth) < 4 && seen.full.highestMm < 92,
      { expectedMm: depth, ...seen.full },
    );
    expect(
      'the stream drags a cloud of bubbles down; four seconds after it stops they are gone',
      seen.pouring.bubbles > 800 && seen.full.bubbles < 40,
      { pouring: seen.pouring.bubbles, after: seen.full.bubbles },
    );
  },
  async rewind(browser) {
    const page = await open(browser),
      seen = await page.evaluate(async () => {
        await run(2, 2);
        const first = await look(),
          back = globalThis.__water2dDev.runtime.rewind(1).ok;
        await run(1, 7);
        const again = await look();
        return { back, first: first.digest, again: again.digest, litres: [first.litres, again.litres] };
      });
    expect(
      'a rewind during the pour gives the same bits, whatever the batches',
      seen.back && seen.first === seen.again,
      seen,
    );
  },
  async opening(browser) {
    const page = await open(browser, ''),
      seen = await page.evaluate(async () => {
        const { runtime } = globalThis.__water2dDev,
          { sim } = runtime,
          at = performance.now(),
          from = sim.completedTicks;
        await new Promise((done) => setTimeout(done, 3000));
        return {
          rate: runtime.status().rate ?? runtime.time().rate,
          pace: ((sim.completedTicks - from) * sim.quantumSeconds * 1000) / (performance.now() - at),
        };
      });
    // Two other pages share the card: only never faster than asked.
    expect('it opens at a quarter of the speed of life', seen.rate === 0.25 && seen.pace < 0.3, seen);
  },
};
const browser = await launchHeadless();
try {
  // Simulated time only: they can share the card.
  await Promise.all(only.map((name) => cases[name](browser)));
} finally {
  await browser.close();
  release(lock, mission);
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
