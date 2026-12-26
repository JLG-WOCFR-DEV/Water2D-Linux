#!/usr/bin/env node
// « L'écluse » (GPU, headless, about a minute) on the live product:
// - Left alone, the pump and the weir hold the upper level; the shut gate holds the water; nothing enters a solid.
// - One passage: the duck is led into the chamber, the lower gate shut, the upper one cracked open, the chamber filled,
//   the gate opened wide, the duck led out above. It floats at the upper level, and that level comes back.
// - A gate let down on the duck neither swallows it nor throws it out.
// - Rewinding across moves of both gates gives the same particle bits, whatever the batches.
//   node scripts/lock-check.mjs --base=http://127.0.0.1:4534 [--shots=folder] [--only=rest,passage,duck,rewind]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', ''),
  only = option('only', 'rest,passage,duck,rewind').split(',');

const lock = defaultLockPath();
if (!acquire(lock, 'lock-check', { ttlMinutes: 10 }).ok) {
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
  await page.goto(`${base}/?paused=1&opening=0#/play/ecluse`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { LOCK } = await import('/src/next/content/scenes/lockScene.ts'),
      sim = runtime.sim,
      { originMetres, dxMetres: dx } = sim.layout,
      centimetres = (v) => Math.round(v * 1e4) / 100;
    const inside = (x, margin) =>
      runtime.renderer.obstacles.some((b) =>
        x.every((v, a) => Math.abs(v - b.centreMetres[a]) < b.halfExtentMetres[a] - margin),
      );
    globalThis.LOCK = LOCK;
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 32 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    globalThis.look = async () => {
      const [snap, [duck]] = await Promise.all([sim.snapshot(), sim.readBodies()]),
        p = new Float32Array(snap.particles),
        words = new Uint32Array(p.buffer),
        { min, max } = runtime.options.scene.tank.bounds,
        layers = { upper: [], chamber: [], lower: [] }; // particles in each layer of cells
      let digest = 0x811c9dc5,
        trapped = 0,
        water = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        water++;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dx);
        if (inside(x, 1e-3)) trapped++;
        const layer = Math.floor((x[1] - min[1]) / dx + 1e-4),
          reach =
            x[0] < LOCK.upperX[0]
              ? layers.upper
              : x[0] > LOCK.lowerX[1]
                ? layers.lower
                : x[0] > LOCK.upperX[1] && x[0] < LOCK.lowerX[0] && x[2] > LOCK.chamberZ[0]
                  ? layers.chamber
                  : null;
        if (reach) reach[layer] = (reach[layer] ?? 0) + 1;
      }
      // The surface, not the volume: air the falling water drags under would lower the reach below. Eight a cell at rest.
      const level = (counts, area) => {
        const full = Array.from({ length: 40 }, (_, y) => ((counts[y] ?? 0) * dx ** 2) / area / 8),
          top = full.findLastIndex((share) => share >= 0.5);
        return min[1] + (top + Math.min(1, full[top] ?? 0) + Math.min(1, full[top + 1] ?? 0)) * dx;
      };
      const depth = max[2] - min[2];
      return {
        digest: digest >>> 0,
        water,
        trapped,
        /** Levels, cm above the tank's floor. */
        upper: centimetres(level(layers.upper, (LOCK.upperX[0] - min[0]) * depth)),
        chamber: centimetres(
          level(layers.chamber, (LOCK.lowerX[0] - LOCK.upperX[1]) * (LOCK.chamberZ[1] - LOCK.chamberZ[0])),
        ),
        lower: centimetres(level(layers.lower, (max[0] - LOCK.lowerX[1]) * depth)),
        duck: duck.centerMetres.map(centimetres),
        duckInWall: inside(duck.centerMetres, 0),
        gates: [0, 1].map((gate) => sim.valveNow(gate).shown),
      };
    };
    /** Holds the duck and leads it to x (m) at its own height, as a hand does, then lets it go. */
    globalThis.lead = async (to, seconds) => {
      const from = (await sim.readBodies())[0].centerMetres,
        steps = Math.round(seconds * 20);
      await sim.updateBody(0, { grabMetres: from });
      for (let i = 1; i <= steps; i++) {
        sim.moveGrab(0, [
          from[0] + ((to - from[0]) * i) / steps,
          from[1],
          from[2] + ((0.02 - from[2]) * i) / steps,
        ]);
        await run(0.05);
      }
      sim.releaseGrab(0);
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

const cases = {
  async rest() {
    const page = await open(),
      seen = [];
    for (let i = 0; i < 4; i++) {
      seen.push(await page.evaluate(async () => (await run(2, 4), look())));
    }
    await shot(page, 'repos');
    const [, , before, last] = seen;
    expect(
      'left alone, both levels hold and the shut gate keeps the water',
      seen.every((s) => s.trapped < 5) &&
        Math.abs(last.upper - before.upper) < 0.35 &&
        last.upper - last.chamber > 4 &&
        last.lower > 4 &&
        Math.abs(last.chamber - last.lower) < 0.7,
      seen,
    );
    await page.close();
  },
  async passage() {
    const page = await open(),
      seen = {};
    const step = async (name, act) => {
      seen[name] = await page.evaluate(act);
      await shot(page, name);
    };
    await step('1-bas', async () => (await run(3, 4), look()));
    await step('2-dans-le-sas', async () => (await lead(0, 2.5), await run(0.3), look()));
    await step('3-porte-aval-fermee', async () => {
      globalThis.__water2dDev.runtime.setValve(0, 1);
      await run(3, 4);
      return look();
    });
    await step('4-sas-rempli', async () => {
      const { runtime } = globalThis.__water2dDev,
        rise = [];
      runtime.setValve(2, 0);
      for (let i = 0; i < 8; i++) {
        await run(1, 4);
        rise.push((await look()).chamber);
      }
      return { ...(await look()), rise };
    });
    await step('5-porte-amont-ouverte', async () => {
      globalThis.__water2dDev.runtime.setValve(9, 0);
      await run(3, 4);
      return look();
    });
    await step('6-en-haut', async () => (await lead(-0.14, 2.5), await run(3, 4), look()));
    const all = Object.values(seen),
      full = seen['4-sas-rempli'],
      end = seen['6-en-haut'];
    expect(
      'the duck goes up through the lock on the water alone, and the upper level comes back',
      all.every((s) => s.trapped < 5 && !s.duckInWall) &&
        Math.abs(full.chamber - full.upper) < 0.7 &&
        full.lower > 2.5 && // the duck still floats below
        full.duck[1] - seen['3-porte-aval-fermee'].duck[1] > 4 &&
        end.duck[0] < -7 &&
        end.duck[1] > seen['1-bas'].duck[1] + 4 &&
        Math.abs(end.upper - seen['1-bas'].upper) < 0.8,
      seen,
    );
    await page.close();
  },
  async duck() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev;
      await run(1.5, 4);
      await lead((LOCK.lowerX[0] + LOCK.lowerX[1]) / 2, 1.6);
      runtime.setValve(0, 1);
      const under = [];
      for (let i = 0; i < 8; i++) {
        await run(0.5, 2);
        under.push(await look());
      }
      return under;
    });
    await shot(page, 'porte-sur-le-canard');
    expect(
      'a gate let down on the duck neither swallows it nor throws it out',
      seen.every(
        ({ duckInWall, duck, trapped }) => !duckInWall && trapped < 5 && duck[1] > 1 && duck[1] < 16,
      ),
      seen.map(({ duck, duckInWall, gates }) => ({ duck, duckInWall, gates })),
    );
    await page.close();
  },
  async rewind() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev;
      await run(0.5, 2);
      runtime.setValve(0, 1);
      await run(1, 2);
      runtime.setValve(4, 0);
      await run(1.2, 5);
      const first = await look(),
        back = runtime.rewind(1.8).ok,
        mid = [0, 1].map((gate) => runtime.sim.valveNow(gate));
      await run(1.8, 7);
      return { first, back, mid, again: await look() };
    });
    expect(
      'a rewind across moves of both gates gives the same bits, whatever the batches',
      seen.back && seen.mid[0].target === 0 && seen.first.digest === seen.again.digest,
      seen,
    );
    await page.close();
  },
};
try {
  for (const name of only) await cases[name]();
} finally {
  await browser.close();
  release(lock, 'lock-check');
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
