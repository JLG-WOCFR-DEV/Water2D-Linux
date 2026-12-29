#!/usr/bin/env node
// « Le souffleur » (GPU, headless, about a minute) on the live product:
// - At its own rhythm the waves throw a jet out of the chimney at every beat; off resonance nothing leaves the rock.
// - No water in the rock, none packed against it, none lost.
// - Rewinding across a change of rhythm gives the same particle bits, whatever the batches.
//   node scripts/blowhole-check.mjs --base=http://127.0.0.1:4534 [--tier=standard] [--only=jets,offbeat,rewind]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  only = option('only', 'jets,offbeat,rewind').split(',');

const lock = defaultLockPath(),
  mission = `blowhole-check:${process.pid}`,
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

async function open(browser) {
  const page = await (
    await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0&tier=${tier}#/play/souffleur`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { rockDistance } = await import('/src/next/liquid/apic/rockField.ts'),
      { waveMachinePiston } = await import('/src/next/ui/forces.ts'),
      { BLOWHOLE_DEPTH_METRES, BLOWHOLE_WAVES } = await import('/src/next/content/scenes/blowholeScene.ts'),
      sim = runtime.sim,
      { originMetres, dxMetres: dx, dims } = sim.layout;
    globalThis.rhythm = (name) => {
      const waves = waveMachinePiston(
        { rhythm: name, height: 'medium' },
        1,
        BLOWHOLE_DEPTH_METRES,
        BLOWHOLE_WAVES,
      );
      if (!runtime.setWaveMaker(waves).ok) throw new Error('The piston refused the waves');
    };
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
        cells = new Uint16Array(dims[0] * dims[1] * dims[2]);
      let digest = 0x811c9dc5,
        water = 0,
        inRock = 0,
        jet = 0,
        highest = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        water++;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        if (rockDistance(sim.rock, [p[o], p[o + 1], p[o + 2]]) < -0.1) inRock++;
        const x = originMetres[0] + p[o] * dx,
          y = originMetres[1] + p[o + 1] * dx;
        // Over the rock's top (20 to 21 cm there), above the chimney.
        if (y > 0.23 && Math.abs(x - 0.335) < 0.1) {
          jet++;
          highest = Math.max(highest, y);
        }
        const c = [p[o], p[o + 1], p[o + 2]].map(Math.floor);
        if (c.every((v, a) => v >= 0 && v < dims[a])) cells[c[0] + dims[0] * (c[1] + dims[1] * c[2])]++;
      }
      return {
        digest: digest >>> 0,
        water,
        inRock,
        packed: cells.reduce((sum, n) => sum + (n > 16 ? n : 0), 0),
        fullest: cells.reduce((a, b) => Math.max(a, b), 0),
        jet,
        jetTopCm: +(highest * 100).toFixed(1),
      };
    };
    /** Ten looks a second, gathered by the second and a half. */
    globalThis.watch = async (seconds) => {
      const rows = [];
      for (let t = 0; t < seconds; t += 1.5) {
        const seen = [];
        for (let i = 0; i < 15; i++) {
          await run(0.1, 3);
          seen.push(await look());
        }
        const most = (key) => Math.max(...seen.map((s) => s[key]));
        rows.push({
          jet: most('jet'),
          jetTopCm: most('jetTopCm'),
          fullest: most('fullest'),
          fullLooks: seen.reduce(
            ([run, longest], s) => ((run = s.fullest > 60 ? run + 1 : 0), [run, Math.max(longest, run)]),
            [0, 0],
          )[1],
          packed: most('packed'),
          inRock: most('inRock'),
          water: seen.at(-1).water,
        });
      }
      return rows;
    };
  });
  return page;
}
// The front of a wave squeezed into the throat fills a few cells for a tenth of a second (225 particles in one, in High) and
// is gone up the chimney: what must not happen is water that stays packed (three looks of ten a second).
const sound = (rows) =>
  rows.every(
    (s) =>
      s.inRock < s.water * 1e-3 && s.packed < s.water * 0.03 && s.fullLooks <= 2 && s.water === rows[0].water,
  );
const cases = {
  async jets(browser) {
    const page = await open(browser),
      rows = await page.evaluate(async () => (await run(1.5, 3), watch(9)));
    expect(
      'at its rhythm: a jet over 35 cm at every beat, no water in the rock, packed or lost',
      sound(rows) && rows.every((s) => s.jetTopCm > 35),
      rows,
    );
  },
  async offbeat(browser) {
    const page = await open(browser),
      rows = await page.evaluate(async () => (rhythm('offbeat'), await run(1.5, 3), watch(7.5)));
    expect('off resonance: the rock stays quiet', sound(rows) && rows.every((s) => s.jet < 20), rows);
  },
  async rewind(browser) {
    const page = await open(browser),
      seen = await page.evaluate(async () => {
        await run(2.5, 2);
        rhythm('offbeat');
        await run(0.4, 2);
        rhythm('resonance');
        await run(0.8, 5);
        const first = await look(),
          back = globalThis.__water2dDev.runtime.rewind(1.5).ok;
        await run(1.5, 7);
        return { back, first: first.digest, again: (await look()).digest };
      });
    expect(
      'a rewind gives the same bits, whatever the batches',
      seen.back && seen.first === seen.again,
      seen,
    );
  },
};
const browser = await launchHeadless();
try {
  // Simulated time only: the three can share the card.
  await Promise.all(only.map((name) => cases[name](browser)));
} finally {
  await browser.close();
  release(lock, mission);
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
