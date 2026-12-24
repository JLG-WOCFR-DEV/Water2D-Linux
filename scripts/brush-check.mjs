#!/usr/bin/env node
// K3, the held gestures (GPU, headless, about a minute): each one through the product's own pointer path, in the resting
// tank and against a wall, at the smallest and largest sizes. The water rises, digs and turns as announced, stays in the
// tank, calms down by itself, and a rewind into the middle of a gesture gives the same bits back.
//   node scripts/brush-check.mjs --base=http://127.0.0.1:4534 [--query=tier=high]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  query = option('query', '');
const lock = defaultLockPath();
if (!acquire(lock, 'brush-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
try {
  const newPage = async () => {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
    page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
    return page;
  };
  const play = async (
    page,
    shape,
    { radiusMetres = 0.06, at = [0, 0.18, 0], hold = 1, rest = 1, replay = false, fresh = true } = {},
  ) => {
    if (fresh) {
      await page.goto('about:blank');
      await page.goto(`${base}/?paused=1&opening=0&${query}#/play/calme`);
      await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
        timeout: 60000,
      });
    }
    return page.evaluate(
      async ({ shape, radiusMetres, at, hold, rest, replay }) => {
        const { runtime } = globalThis.__water2dDev,
          sim = runtime.sim,
          dt = sim.quantumSeconds,
          { originMetres, dxMetres, tank } = sim.layout;
        const run = async (seconds) => {
          const end = sim.completedTicks + Math.round(seconds / dt);
          while (sim.completedTicks < end) {
            runtime.benchFrame(Math.min(2, end - sim.completedTicks));
            if (sim.completedTicks % 16 < 2) await sim.device.queue.onSubmittedWorkDone();
          }
        };
        const look = async () => {
          const p = new Float32Array((await sim.snapshot()).particles),
            words = new Uint32Array(p.buffer);
          let digest = 0x811c9dc5,
            outside = 0,
            fastest = 0,
            energy = 0,
            turning = 0,
            alive = 0;
          const near = [],
            all = [];
          for (let i = 0; i < sim.count; i++) {
            const o = i * 20;
            if (p[o + 3] < 0) continue;
            alive++;
            const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dxMetres),
              v = [4, 5, 6].map((k) => p[o + k] * dxMetres),
              speed = Math.hypot(...v);
            if (
              !x.every((c, a) => c >= tank.min[a] - 1e-3 && c <= tank.max[a] + 1e-3) ||
              !Number.isFinite(speed)
            )
              outside++;
            fastest = Math.max(fastest, speed);
            energy += speed * speed;
            turning += (x[2] - at[2]) * v[0] - (x[0] - at[0]) * v[2];
            all.push(x[1]);
            if (Math.hypot(x[0] - at[0], x[2] - at[2]) < 0.015) near.push(x[1]);
            for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
          }
          const peak = (list) => list.reduce((a, b) => Math.max(a, b), 0);
          const top = (list, share) => list.sort((a, b) => a - b)[Math.floor(list.length * share)];
          const round = (value) => Math.round(value * 1e4) / 1e4;
          return {
            alive,
            outside,
            fastest: round(fastest),
            energy: round(energy / alive),
            turning: round((1000 * turning) / alive),
            highest: round(peak(all)),
            middle: round(top(near, 0.97) ?? 0),
            digest: digest >>> 0,
          };
        };
        const css = () => runtime.screenPoint(at);
        const pointer = (phase) => runtime.pointer({ canvasCssPixels: css(), phase }, 'stir');
        runtime.setBrush({ shape, radiusMetres });
        await run(0.5);
        const before = await look();
        pointer('start');
        if (hold < 0.05) pointer('end');
        await run(Math.min(0.2, Math.max(hold, 0.1)));
        const early = await look();
        await run(Math.max(0, hold - 0.2));
        const during = await look();
        if (hold >= 0.05) pointer('end');
        await run(rest);
        const after = await look(),
          brushOver = sim.brushClock.save() === null;
        let again = null;
        if (replay) {
          const back = runtime.rewind(rest + hold / 2);
          await run(rest + hold / 2 + 1e-9);
          again = { ok: back.ok, ...(await look()) };
          // Back into the middle of the gesture, then another action: the hand of the past lets go.
          runtime.rewind(rest + hold / 2);
          const was = sim.brushClock.held;
          runtime.command({
            kind: 'impulse',
            centerMetres: at,
            radiusMetres: 0.03,
            deltaVelocityMPerSecond: [0, 0, 0],
          });
          again.letGo = !was || !sim.brushClock.held;
          again.wasHeld = was;
        }
        return { before, early, during, after, again, brushOver };
      },
      { shape, radiusMetres, at, hold, rest, replay },
    );
  };
  const inside = (r) =>
    [r.before, r.early, r.during, r.after].every((s) => !s.outside && s.alive === r.before.alive);
  const same = (r) => r.again?.ok && r.again.digest === r.after.digest;
  // Two pages side by side; in the corner the gestures follow one another in the same water.
  await Promise.all([
    (async () => {
      const page = await newPage();
      const swirl = await play(page, 'swirl', { hold: 1.5, rest: 4, replay: true });
      expect(
        'a whirl digs the surface and calms down',
        Math.min(swirl.early.middle, swirl.during.middle) < swirl.before.middle - 0.03 &&
          swirl.after.energy < 0.3 * swirl.during.energy,
        swirl,
      );
      expect('a whirl is replayed bit for bit', same(swirl) && inside(swirl) && swirl.brushOver, swirl.again);
      expect(
        'a new action after a rewind lets the gesture go',
        swirl.again.wasHeld && swirl.again.letGo,
        swirl.again,
      );
      const spout = await play(page, 'spout', { hold: 0.01, rest: 0.4, replay: true });
      expect(
        'a tap makes the water spout',
        spout.early.fastest > 1 && inside(spout) && spout.brushOver,
        spout,
      );
      expect('a spout is replayed bit for bit', same(spout), spout.again);
      const attract = await play(page, 'attract', { hold: 0.6, rest: 0.4, replay: true });
      expect(
        'the water rises to the finger',
        attract.during.middle > attract.before.middle + 0.02 && inside(attract),
        attract,
      );
      expect('the pull is replayed bit for bit', same(attract), attract.again);
    })(),
    (async () => {
      const page = await newPage();
      let fresh = true;
      for (const radiusMetres of [0.03, 0.1])
        for (const shape of ['spout', 'swirl', 'attract']) {
          const at = [0.27, 0.18, 0.15];
          const wall = await play(page, shape, { radiusMetres, at, hold: 0.7, rest: 0.1, fresh });
          fresh = false;
          expect(
            `${shape}, ${radiusMetres * 200} cm, in a corner: the water stays in the tank`,
            inside(wall),
            wall,
          );
        }
    })(),
  ]);
} catch (error) {
  expect('the check runs to its end', false, String(error).slice(0, 400));
} finally {
  await browser.close();
  release(lock, 'brush-check');
}
const compact = (detail) => JSON.stringify(detail).slice(0, 1500);
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${compact(detail)}`);
if (errors.length) console.log('errors', errors.slice(0, 5));
process.exit(results.every((r) => r.ok) && !errors.length ? 0 : 1);
