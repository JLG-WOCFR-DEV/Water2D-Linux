#!/usr/bin/env node
// « Le canal d'essai » (GPU, headless, about a minute) on the live product:
// - The gauge reads Archimedes' thrust on a bar half under still water (the scene's own hangs over it, and reads nothing).
// - Three waves: the harder the stroke, the harder the push and the higher the splash; none packed against the bar or the
//   piston for long, none in the bar, none lost.
// - Rewinding across a stroke gives the same particle bits, whatever the batches.
//   node scripts/flume-check.mjs --base=http://127.0.0.1:4534 [--tier=standard] [--only=archimedes,waves,rewind]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  only = option('only', 'archimedes,waves,rewind').split(',');

const lock = defaultLockPath(),
  mission = `flume-check:${process.pid}`,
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

async function open(browser, barHeight = null) {
  const page = await (
    await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  if (barHeight !== null)
    await page.route('**/flumeScene.ts*', async (route) => {
      const response = await route.fetch(),
        body = await response.text(),
        moved = body.replace(/y: 0?\.2\b/, `y: ${barHeight}`);
      if (moved === body) errors.push('the bar could not be moved');
      await route.fulfill({ response, body: moved });
    });
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0&tier=${tier}#/play/canal-essai`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { rockDistance } = await import('/src/next/liquid/apic/rockField.ts'),
      { decodeRockPush, ROCK_PUSH_BYTES } = await import('/src/next/liquid/apic/RockPush.ts'),
      { FLUME_BAR, FLUME_DEPTH_METRES, FLUME_END_METRES, FLUME_PULSES, FLUME_SLOPE } =
        await import('/src/next/content/scenes/flumeScene.ts'),
      ashore =
        FLUME_SLOPE.toeMetres +
        ((FLUME_END_METRES - FLUME_SLOPE.toeMetres) * FLUME_DEPTH_METRES) / FLUME_SLOPE.topMetres,
      poured = (0.6 + (ashore + FLUME_SLOPE.toeMetres) / 2) * 0.12 * FLUME_DEPTH_METRES * 1e6,
      sim = runtime.sim,
      { originMetres, dxMetres: dx, dims } = sim.layout;
    globalThis.stroke = (name) => {
      if (!runtime.pulseWaveMaker(FLUME_PULSES[name]).ok) throw new Error('The piston refused the stroke');
    };
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 16 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    /** Newtons on the bar over the last quanta, (along, up). */
    globalThis.pushes = async (quanta) => {
      const staging = sim.device.createBuffer({
          size: ROCK_PUSH_BYTES,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        }),
        encoder = sim.device.createCommandEncoder();
      sim.rockPush.copyTo(encoder, staging);
      sim.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const { forces } = decodeRockPush(staging.getMappedRange().slice(0), sim.pushNewtonsPerUnit);
      staging.destroy();
      return forces.slice(-quanta);
    };
    globalThis.look = async () => {
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer),
        cells = new Uint16Array(dims[0] * dims[1] * dims[2]);
      let digest = 0x811c9dc5,
        water = 0,
        inBar = 0;
      const heights = [],
        columns = new Array(12).fill(0); // between the piston at home and the bar, five centimetres each
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        water++;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        if (rockDistance(sim.rock, [p[o], p[o + 1], p[o + 2]]) < -0.1) inBar++;
        const x = originMetres[0] + p[o] * dx;
        if (Math.abs(x - FLUME_BAR.x) < 0.15) heights.push(originMetres[1] + p[o + 1] * dx);
        if (x >= -0.55 && x < 0.05) columns[Math.floor((x + 0.55) / 0.05)]++;
        const c = [p[o], p[o + 1], p[o + 2]].map(Math.floor);
        if (c.every((v, a) => v >= 0 && v < dims[a])) cells[c[0] + dims[0] * (c[1] + dims[1] * c[2])]++;
      }
      heights.sort((a, b) => b - a);
      const level = columns.reduce((a, b) => a + b, 0) / columns.length;
      const fullest = cells.reduce((best, n, i) => (n > cells[best] ? i : best), 0);
      return {
        digest: digest >>> 0,
        water,
        inBar,
        /** How uneven the surface is, root mean square. */
        unevenMm: +(
          (Math.sqrt(columns.reduce((sum, n) => sum + (n - level) ** 2, 0) / columns.length) / level) *
          FLUME_DEPTH_METRES *
          1000
        ).toFixed(1),
        packed: cells.reduce((sum, n) => sum + (n > 24 ? n : 0), 0),
        fullest: cells[fullest],
        fullestXcm: +((originMetres[0] + ((fullest % dims[0]) + 0.5) * dx) * 100).toFixed(0),
        /** Twenty particles are higher: a sheet, not a stray drop. */
        splashCm: +((heights[20] ?? 0) * 100).toFixed(1),
        /** Millilitres over the top of the bar. */
        thrownMl: +(
          (heights.filter((y) => y > FLUME_BAR.y + FLUME_BAR.radiusMetres).length * poured) /
          water
        ).toFixed(0),
      };
    };
  });
  return page;
}
const cases = {
  async archimedes(browser) {
    const page = await open(browser, 0.14),
      half = await page.evaluate(async () => {
        await run(4, 3);
        const last = await pushes(60),
          mean = (axis) => last.reduce((sum, f) => sum + f[axis], 0) / last.length;
        // The level the solver's own pressure says, four centimetres up, far from the bar.
        const { sim } = globalThis.__water2dDev.runtime,
          { originMetres, dxMetres: dx, dims } = sim.layout,
          size = sim.buffers.pressure.size,
          staging = sim.device.createBuffer({
            size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          }),
          encoder = sim.device.createCommandEncoder();
        encoder.copyBufferToBuffer(sim.buffers.pressure, 0, staging, 0, size);
        sim.device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const p = new Float32Array(staging.getMappedRange()),
          row = Math.floor((0.04 - originMetres[1]) / dx),
          levels = [];
        for (let x = Math.ceil(dims[0] / 6); x < dims[0] / 3; x++)
          levels.push(
            originMetres[1] +
              (row + 0.5) * dx +
              (p[x + dims[0] * (row + dims[1] * (dims[2] >> 1))] * dx * dx) / 9.81,
          );
        const level = levels.reduce((a, b) => a + b, 0) / levels.length;
        return { along: +mean(0).toFixed(3), up: +mean(1).toFixed(3), levelCm: +(level * 100).toFixed(2) };
      }),
      // The part of the disc under that level, times the canal's width.
      h = half.levelCm / 100 - 0.14,
      r = 0.05,
      under = (Math.PI * r * r) / 2 + h * Math.sqrt(r * r - h * h) + r * r * Math.asin(h / r),
      expected = 998.2 * 9.81 * under * 0.12;
    expect(
      `half under still water: ${expected.toFixed(2)} N upwards, nothing along the canal`,
      Math.abs(half.up / expected - 1) < 0.05 && Math.abs(half.along) < 0.15,
      half,
    );
  },
  async waves(browser) {
    const seen = await Promise.all(
      ['small', 'medium', 'strong'].map(async (name) => {
        const page = await open(browser);
        return page.evaluate(async (name) => {
          await run(0.5, 3);
          const still = (await pushes(20)).reduce((m, f) => Math.max(m, Math.abs(f[0])), 0);
          stroke(name);
          const rows = [];
          for (let i = 0; i < 60; i++) {
            await run(0.1, 3);
            rows.push(await look());
          }
          const forces = (await pushes(Math.round(6 / sim().quantumSeconds))).map((f) => f[0]);
          // Once the piston is home, the slope has taken the wave: against a wall it still stood 17 mm high (rms).
          const calm = [];
          await run(1, 3);
          for (let i = 0; i < 10; i++) {
            await run(0.4, 3);
            calm.push((await look()).unevenMm);
          }
          const parked = sim().waveMaker().phase;
          const most = (key) => Math.max(...rows.map((r) => r[key])),
            peak = Math.max(...forces),
            worst = rows.reduce((a, b) => (b.fullest > a.fullest ? b : a));
          // The crest as it breaks, then each blow against an end of the canal as the wave goes to and fro, crush a few cells
          // for a tenth of a second or two (161 particles in one, in High): what must not happen is water that stays packed
          // in one place.
          let full = 0,
            longest = 0;
          rows.forEach((r, i) => {
            const there = i > 0 && Math.abs(r.fullestXcm - rows[i - 1].fullestXcm) <= 5;
            full = r.fullest > 60 ? (there ? full + 1 : 1) : 0;
            longest = Math.max(longest, full);
          });
          return {
            name,
            still: +still.toFixed(2),
            peakNewtons: +peak.toFixed(2),
            peakSeconds: +((forces.indexOf(peak) + 1) * sim().quantumSeconds).toFixed(2),
            backNewtons: +Math.min(...forces).toFixed(2),
            splashCm: most('splashCm'),
            thrownMl: most('thrownMl'),
            fullest: worst.fullest,
            fullestXcm: worst.fullestXcm,
            fullLooks: longest,
            packed: most('packed'),
            inBar: most('inBar'),
            water: [rows[0].water, rows.at(-1).water],
            calmMm: +(calm.reduce((a, b) => a + b, 0) / calm.length).toFixed(1),
            parked,
          };
          function sim() {
            return globalThis.__water2dDev.runtime.sim;
          }
        }, name);
      }),
    );
    const grows = (key) => seen.every((s, i) => i === 0 || s[key] > seen[i - 1][key]);
    expect('a harder stroke pushes harder on the bar', grows('peakNewtons') && seen[2].peakNewtons > 7, seen);
    expect(
      'and throws more water over it, every one at least ten centimetres over the water at rest',
      grows('thrownMl') && seen.every((s) => s.splashCm > 24),
      seen.map(({ splashCm, thrownMl }) => ({ splashCm, thrownMl })),
    );
    expect(
      'no water in the bar, packed for long or lost; still water does not push; the piston is home after eleven seconds',
      seen.every(
        (s) =>
          s.inBar === 0 &&
          s.fullLooks <= 2 &&
          s.packed < s.water[0] * 0.05 &&
          s.water[0] === s.water[1] &&
          s.still < 0.1 &&
          s.parked === 'parked',
      ),
      seen.map(({ fullest, fullestXcm, fullLooks, packed }) => ({ fullest, fullestXcm, fullLooks, packed })),
    );
    expect(
      'the slope takes the wave: from seven to eleven seconds after the stroke the canal is even to 12 mm (17 against a wall)',
      seen.every((s) => s.calmMm < 12),
      seen.map(({ name, calmMm }) => ({ name, calmMm })),
    );
  },
  async rewind(browser) {
    const page = await open(browser),
      seen = await page.evaluate(async () => {
        await run(0.5, 2);
        stroke('strong');
        await run(1.3, 5);
        const first = await look(),
          push = await pushes(30),
          back = globalThis.__water2dDev.runtime.rewind(1.5).ok;
        await run(1.5, 7);
        const again = await look(),
          pushAgain = await pushes(30);
        return {
          back,
          first: first.digest,
          again: again.digest,
          samePush: JSON.stringify(push) === JSON.stringify(pushAgain),
        };
      });
    expect(
      'a rewind across the stroke gives the same bits and the same push, whatever the batches',
      seen.back && seen.first === seen.again && seen.samePush,
      seen,
    );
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
