#!/usr/bin/env node
// What a rewind must give back, on the live product runtime (GPU, headless, about a minute):
//  - the resizable box: its walls with its water, and the same bits when the gesture is replayed;
//  - a box squeezed to its water, then poured into: it opens instead of overfilling;
//  - an object carried when time is taken back: a new action lets it go, it does not hang in mid-air;
//  - the render scale: automatic at one pixel per CSS pixel whatever the screen, fixed when the user fixed it.
//   node scripts/time-travel-check.mjs --base=http://127.0.0.1:4394
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4186';
const lock = defaultLockPath();
if (!acquire(lock, 'time-travel-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [];
/** Opens a route paused, with the helpers `run`, `look` and `idle` on the page. */
async function open(route, deviceScaleFactor = 1) {
  const context = await browser.newContext({ viewport: { width: 640, height: 480 }, deviceScaleFactor });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0${route}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev,
      sim = runtime.sim,
      dt = sim.quantumSeconds;
    const idle = () => sim.device.queue.onSubmittedWorkDone();
    const run = async (seconds) => {
      const end = sim.completedTicks + Math.round(seconds / dt);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(2, end - sim.completedTicks));
        if (sim.completedTicks % 16 < 2) await idle();
      }
      await idle();
    };
    /** Particles behind the right wall, and a digest of every position. */
    const look = async () => {
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer),
        { originMetres, dxMetres } = sim.layout,
        wall = (sim.liveTankBounds().max[0] - originMetres[0]) / dxMetres;
      let behind = 0,
        digest = 0x811c9dc5;
      for (let i = 0; i < sim.count; i++) {
        if (p[i * 20 + 3] < 0) continue;
        if (p[i * 20] > wall + 0.01) behind++;
        for (let k = 0; k < 3; k++) digest = Math.imul(digest ^ words[i * 20 + k], 0x01000193);
      }
      return { width: sim.box().widthFraction, behind, digest: digest >>> 0 };
    };
    Object.assign(globalThis, { check: { runtime, sim, idle, run, look } });
  });
  return { page, close: () => context.close() };
}
const results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
try {
  {
    const { page, close } = await open('#/atelier');
    const r = await page.evaluate(async () => {
      const { runtime, run, look, idle } = globalThis.check;
      await run(1);
      runtime.setBox({ widthFraction: 0.5, depthFraction: 1 });
      await run(1);
      runtime.setBox({ widthFraction: 0.7, depthFraction: 0.8 });
      await run(2);
      const first = await look();
      const back = runtime.rewind(3.5);
      await idle();
      const rewound = await look();
      await run(3.5);
      return { ok: back.ok, first, rewound, replayed: await look() };
    });
    expect(
      'the rewind gives the walls back with the water',
      r.ok && r.rewound.width === 1 && !r.rewound.behind,
      r,
    );
    expect('the replay of a moving wall has the same bits', r.first.digest === r.replayed.digest, r);
    await close();
  }
  {
    const { page, close } = await open('#/atelier');
    const r = await page.evaluate(async () => {
      const { runtime, sim, run } = globalThis.check;
      const filled = () => {
        const { min, max } = sim.liveTankBounds();
        const volume = max.reduce((product, value, a) => product * (value - min[a]), 1);
        return ((sim.count / 8) * sim.layout.dxMetres ** 3) / volume;
      };
      runtime.setBox({ widthFraction: 0.42, depthFraction: 0.42 });
      await run(3);
      const before = filled(),
        slots = sim.count,
        { min, max } = sim.liveTankBounds();
      const poured = runtime.pour({
        materialId: 'eau',
        positionMetres: [(min[0] + max[0]) / 2, max[1] - 0.03, (min[2] + max[2]) / 2],
        rateLitresPerSecond: 0.2,
      });
      await run(5);
      return { poured: poured.ok, added: sim.count - slots, before, after: filled() };
    });
    expect('water poured in a squeezed box opens it', r.poured && r.added > 0 && r.after < 0.91, r);
    await close();
  }
  {
    const { page, close } = await open('#/play/canard');
    const listed = await page.evaluate(async () => {
      const { runtime, run } = globalThis.check,
        count = () => runtime.status().bodies.length;
      const reach = async (wanted) => {
        const start = performance.now();
        while (count() < wanted && performance.now() - start < 5000) {
          await runtime.pollBodies(performance.now()); // the paused bench draws no frame that would ask for it
          await new Promise((done) => setTimeout(done, 20));
        }
      };
      await run(0.5);
      await reach(1); // the scene's duck
      const before = count();
      runtime.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: 500 });
      await run(0.2);
      await reach(2);
      const added = count();
      runtime.rewind(0.5);
      return { before, added, after: count() }; // read at once, before the card answers
    });
    expect(
      'an object undone leaves the list at once',
      listed.before === 1 && listed.added === 2 && listed.after === 1,
      listed,
    );
    const r = await page.evaluate(async () => {
      const { runtime, sim, run, idle } = globalThis.check;
      await run(1);
      const { slot, centerMetres: at } = (await sim.readBodies())[0];
      await sim.updateBody(slot, { grabMetres: at });
      await run(0.5);
      sim.moveGrab(slot, [at[0], at[1] + 0.08, at[2]]);
      await run(1);
      sim.releaseGrab(slot);
      await run(1);
      runtime.rewind(1.5);
      await idle();
      const carried = sim.isHeld(slot);
      sim.impulse([0, 0.05, 0], 0.03, [0.2, 0, 0]);
      const held = sim.isHeld(slot);
      await run(1.5);
      const height = (await sim.readBodies()).find((body) => body.slot === slot).centerMetres[1];
      return { carried, held, risen: height - at[1], again: runtime.rewind(1).ok };
    });
    expect('an object carried when time was taken back is let go', r.carried && !r.held && r.risen < 0.04, r);
    expect('the branch so made can be rewound', r.again, r);
    await close();
  }
  {
    const { page, close } = await open('#/atelier', 3);
    const read = () =>
      page.evaluate(() => {
        const { runtime } = globalThis.check;
        return { scale: runtime.renderScale, automatic: runtime.dynamicScale !== null };
      });
    await page.waitForTimeout(500);
    const automatic = await read();
    expect(
      'a phone at three pixels per point traces one pixel per point',
      automatic.scale === 0.5,
      automatic,
    );
    await page.evaluate(() => globalThis.check.runtime.setGraphics({ renderScale: 0.75 }));
    await page.setViewportSize({ width: 700, height: 480 });
    await page.waitForTimeout(300);
    const fixed = await read();
    expect('a fixed scale survives a resize', fixed.scale === 0.75 && !fixed.automatic, fixed);
    await close();
  }
  expect('no error', errors.length === 0, errors);
  for (const { name, ok, detail } of results)
    console.log(`${ok ? 'OK ' : 'NOT'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
  if (results.some(({ ok }) => !ok)) process.exitCode = 1;
} finally {
  await browser.close();
  release(lock, 'time-travel-check');
}
