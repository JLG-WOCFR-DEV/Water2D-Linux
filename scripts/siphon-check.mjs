#!/usr/bin/env node
// « Le siphon » (GPU, headless, about a minute and a half) on the live product:
// - Left alone, the siphon primes, holds and breaks, twice over: water goes on crossing the crest while the vessel
//   stands below it, under suction at the top of the pipe, and stops once the vessel is down to the intake's lip.
//   An empty pipe does not pull: once broken, nothing leaves until the vessel has reached the crest again.
// - The gate shut on a running siphon leaves the column hanging; opened, it pulls at once.
// - Rewinding across a move of the gate gives the same particle bits, whatever the batches.
//   node scripts/siphon-check.mjs --base=http://127.0.0.1:4188 [--shots=folder] [--only=cycle,gate,rewind] [--tier=high]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', ''),
  tier = option('tier', ''),
  only = option('only', 'cycle,gate,rewind').split(',');

const lock = defaultLockPath();
if (!acquire(lock, 'siphon-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function open() {
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0${tier && `&tier=${tier}`}#/play/siphon`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { SIPHON: S } = await import('/src/next/content/scenes/siphonScene.ts'),
      sim = runtime.sim,
      { originMetres, dxMetres: dx, dims } = sim.layout,
      { min, max } = runtime.options.scene.tank.bounds;
    const inside = (x, margin) =>
      runtime.renderer.obstacles.some((b) =>
        x.every((v, a) => Math.abs(v - b.centreMetres[a]) < b.halfExtentMetres[a] - margin),
      );
    globalThis.S = S;
    globalThis.run = async (seconds, batch = 4) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 32 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    let last = null;
    globalThis.look = async () => {
      const snap = await sim.snapshot(),
        p = new Float32Array(snap.particles),
        words = new Uint32Array(p.buffer),
        pressure = new Float32Array(snap.pressure),
        litre = dx ** 3 / 8 / 1e-3,
        layers = []; // particles of the vessel in each layer of cells
      let digest = 0x811c9dc5,
        [water, trapped, vessel, crest, fall] = [0, 0, 0, 0, 0];
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        water++;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dx);
        if (inside(x, 1e-3)) trapped++;
        if (x[0] < S.vesselX) {
          vessel++;
          const layer = Math.floor((x[1] - min[1]) / dx + 1e-4);
          layers[layer] = (layers[layer] ?? 0) + 1;
        } else if (x[2] > S.pipeZ[0]) {
          if (x[0] > S.riseX[1] && x[0] < S.fallX[0] && x[1] > S.crestMetres && x[1] < S.roofMetres) crest++;
          if (x[0] > S.fallX[0] && x[0] < S.fallX[1] && x[1] < S.crestMetres) fall++;
        }
      }
      const deep = S.pipeZ[1] - S.pipeZ[0],
        full = Array.from(
          { length: dims[1] },
          (_, y) => ((layers[y] ?? 0) * dx ** 2) / ((S.vesselX - min[0]) * (max[2] - min[2])) / 8,
        ),
        top = full.findLastIndex((share) => share >= 0.5),
        level = min[1] + (top + Math.min(1, full[top] ?? 0) + Math.min(1, full[top + 1] ?? 0)) * dx;
      // Pressure in the middle of the passage over the crest, Pa over the air's (cells²/s² in the solver).
      const at = [
          (S.riseX[1] + S.fallX[0]) / 2,
          (S.crestMetres + S.roofMetres) / 2,
          (S.pipeZ[0] + S.pipeZ[1]) / 2,
        ],
        [i, j, k] = at.map((v, a) => Math.floor((v - originMetres[a]) / dx)),
        time = sim.completedTicks * sim.quantumSeconds,
        litres = vessel * litre;
      const seen = {
        time: +time.toFixed(2),
        digest: digest >>> 0,
        water,
        trapped,
        levelCm: +(level * 100).toFixed(1),
        /** Shares of the passage and of the falling leg that hold water. */
        crest: +(
          (crest * litre * 1e-3) /
          ((S.fallX[0] - S.riseX[1]) * (S.roofMetres - S.crestMetres) * deep)
        ).toFixed(2),
        fall: +(
          (fall * litre * 1e-3) /
          ((S.fallX[1] - S.fallX[0]) * (S.crestMetres - S.sillMetres) * deep)
        ).toFixed(2),
        crestPa: Math.round(pressure[i + dims[0] * (j + dims[1] * k)] * dx ** 2 * 998.2),
        /** Out of the vessel since the last look, L/s: what the pump gave less what the vessel gained. */
        outLps: last ? +(S.pumpLps - (litres - last.litres) / (time - last.time)).toFixed(3) : 0,
      };
      last = { litres, time };
      return seen;
    };
  });
  return page;
}
async function shot(page, name) {
  if (!shots) return;
  mkdirSync(path.resolve(shots), { recursive: true });
  const data = await page.evaluate(async () => {
    const { value } = await globalThis.__water2dDev.runtime.captureImage(),
      reader = new FileReader();
    reader.readAsDataURL(value);
    await new Promise((done) => (reader.onload = done));
    return reader.result;
  });
  writeFileSync(path.join(path.resolve(shots), `${name}.png`), Buffer.from(data.split(',')[1], 'base64'));
}
/** The column runs: the falling leg full, more out than the pump gives. */
const pulls = (s) => s.fall > 0.7 && s.outLps > 0.13;

const cases = {
  async cycle() {
    const page = await open(),
      seen = [],
      primed = [],
      broken = [];
    const { crestCm, lipCm } = await page.evaluate(() => ({
      crestCm: S.crestMetres * 100,
      lipCm: S.lipMetres * 100,
    }));
    await page.evaluate(() => look());
    while (broken.length < 2 && seen.length < 70) {
      const now = await page.evaluate(async () => (await run(1), look())),
        running = primed.length > broken.length;
      seen.push(now);
      if (!running && pulls(now)) primed.push(now);
      else if (running && now.crest < 0.4) broken.push(now);
      else if (running && now.levelCm < crestCm - 3 && !seen.shown) {
        seen.shown = true;
        await shot(page, 'tire');
      }
    }
    if (!seen.shown || broken.length) await shot(page, 'rompu');
    // Two seconds after the break, the pipe's last drops are out.
    const empty = seen.filter(
        (s) =>
          broken[0] &&
          primed[1] &&
          s.time > broken[0].time + 2 &&
          s.time < primed[1].time &&
          s.levelCm < crestCm - 1,
      ),
      hanging = seen.filter((s) => pulls(s) && s.levelCm < crestCm - 2);
    expect(
      'it primes, holds and breaks twice with nothing to command it',
      primed.length >= 2 &&
        broken.length >= 2 &&
        broken.every((s) => s.levelCm < lipCm + 1.5) &&
        empty.length >= 3 &&
        empty.every((s) => s.outLps < 0.05) &&
        seen.every((s) => s.trapped < 5 && s.water === seen[0].water),
      { primed, broken, periodSeconds: primed[1] && +(primed[1].time - primed[0].time).toFixed(1) },
    );
    expect(
      'the water crosses the crest from a vessel that stands lower, under suction at the top',
      hanging.length >= 4 && hanging.every((s) => s.crestPa < -100),
      hanging.map(({ time, levelCm, outLps, crestPa, crest }) => [time, levelCm, outLps, crestPa, crest]),
    );
    await page.close();
  },
  async gate() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev,
        open = S.openingsMetres.length - 1;
      await look();
      let running;
      for (let i = 0; i < 25; i++) {
        await run(1);
        running = await look();
        if (running.fall > 0.7 && running.levelCm < S.crestMetres * 100 - 2) break;
      }
      runtime.setValve(0, 0);
      await run(1);
      await look();
      await run(3);
      const shut = await look();
      runtime.setValve(open, 0);
      await run(1);
      await look();
      await run(1.5);
      return { running, shut, again: await look(), crestCm: S.crestMetres * 100 };
    });
    await shot(page, 'rouvert');
    expect(
      'shut, the column hangs; opened, it pulls at once from a vessel still below the crest',
      seen.shut.crest > 0.7 &&
        seen.shut.fall > 0.8 &&
        Math.abs(seen.shut.outLps) < 0.03 &&
        seen.again.levelCm < seen.crestCm &&
        pulls(seen.again),
      seen,
    );
    await page.close();
  },
  async rewind() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev;
      await run(8);
      runtime.setValve(1, 0);
      await run(1.2, 5);
      const first = await look(),
        back = runtime.rewind(2).ok;
      await run(2, 7);
      return { first, back, again: await look() };
    });
    expect(
      'a rewind across a move of the gate gives the same bits, whatever the batches',
      seen.back && seen.first.digest === seen.again.digest,
      seen,
    );
    await page.close();
  },
};
try {
  for (const name of only) await cases[name]();
} finally {
  await browser.close();
  release(lock, 'siphon-check');
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
