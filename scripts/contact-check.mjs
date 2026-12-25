#!/usr/bin/env node
// An object stops at the glass, in the hand or not (GPU, headless, about a minute): the pebble of the table aquarium pushed
// by hand against each pane, from inside and from outside, then dropped astride the rim; the duck pushed into the walls
// and the corner of the resting tank, thrown at one, then let go. Nothing may show on the other side of a pane; the duck, and it alone,
// flattens a little and takes its shape back.
//   node scripts/contact-check.mjs --base=http://127.0.0.1:4534 [--query=tier=high] [--shots=folder]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  query = option('query', ''),
  shots = option('shots', '');
/** Samples of a surface stand 7 mm apart on the pebble, and a contact is settled in eight sweeps: this much may show. */
const PAST_GLASS_MM = 1;
const lock = defaultLockPath();
if (!acquire(lock, 'contact-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${JSON.stringify(detail)}`);
};

/** In the page: `gesture` for `seconds`, then where the surface of body `slot` stands against the glass. */
async function act({ slot, to, letGo, seconds }) {
  const { runtime } = globalThis.__water2dDev,
    sim = runtime.sim;
  if (to) sim.moveGrab(slot, to);
  if (letGo) sim.releaseGrab(slot);
  const read = async (buffer) => {
    const staging = sim.device.createBuffer({ size: buffer.size, usage: 9 }),
      encoder = sim.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
    sim.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(1);
    const out = new Float32Array(staging.getMappedRange().slice(0));
    staging.destroy();
    return out;
  };
  const turn = ([x, y, z, w], v) => {
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [
      v[0] + w * t[0] + y * t[2] - z * t[1],
      v[1] + w * t[1] + z * t[0] - x * t[2],
      v[2] + w * t[2] + x * t[1] - y * t[0],
    ];
  };
  const { originMetres: o, dxMetres: dx } = sim.layout,
    boxes = runtime.options.scene.colliders.map((c) => [c.transform.position, c.shape.halfExtentMetres]),
    { min, max } = sim.layout.tank;
  const look = async () => {
    const b = await read(sim.bodyBuffer),
      p = await read(sim.poseBuffer),
      k = slot * 20,
      q = slot * 32,
      centre = [0, 1, 2].map((a) => o[a] + b[k + a] * dx),
      r = b[k + 3] * dx,
      shape = p[q + 7],
      squash = [...p.slice(q + 20, q + 23)],
      flat = Math.hypot(...squash);
    let past = 0;
    for (let s = 0; s < 256; s++) {
      // The samples of baked shape n stand after those of the ones before it (count x 256 x (position, area), (normal, 0)).
      const at = ((shape - 1) * 256 + s) * 8;
      let off = turn(
        [...p.slice(q, q + 4)],
        [0, 1, 2].map((a) => sim.shapes.samples[at + a] - p[q + 11 + 4 * a]),
      ).map((v) => v * r);
      if (flat > 1e-5) {
        const along = off.reduce((sum, v, a) => sum + (v * squash[a]) / flat, 0);
        off = off.map((v, a) => {
          const part = (along * squash[a]) / flat;
          return part * (1 - flat) + (v - part) * (1 + 0.5 * flat);
        });
      }
      const point = off.map((v, a) => centre[a] + v);
      // On the desk the domain's sides are no glass: above the tray's rims, nothing is there to be seen.
      past = Math.max(past, min[1] - point[1]);
      if (!boxes.length) for (const a of [0, 2]) past = Math.max(past, min[a] - point[a], point[a] - max[a]);
      for (const [c, half] of boxes) {
        // The segment from the centre to the point crosses the box: by how much the point passes the side the centre is on.
        let enter = 0,
          leave = 1,
          depth = Infinity;
        for (const a of [0, 1, 2]) {
          const from = centre[a] - c[a],
            step = off[a],
            t = [(-half[a] - from) / step, (half[a] - from) / step].sort((x, y) => x - y);
          enter = Math.max(enter, t[0]);
          leave = Math.min(leave, t[1]);
          if (Math.abs(from) > half[a]) depth = Math.min(depth, half[a] - Math.sign(from) * (from + step));
        }
        if (enter <= leave && depth < Infinity) past = Math.max(past, depth);
      }
    }
    return { centre, past: past * 1000, flat, speed: Math.hypot(b[k + 4], b[k + 5], b[k + 6]) * dx };
  };
  const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
  let worst = 0,
    flattest = 0,
    last;
  while (sim.completedTicks < end) {
    runtime.benchFrame(Math.min(6, end - sim.completedTicks)); // drawn one time in six: the water is not looked at
    last = await look();
    worst = Math.max(worst, last.past);
    flattest = Math.max(flattest, last.flat);
  }
  return {
    centre: last.centre.map((v) => +v.toFixed(4)),
    mm: +worst.toFixed(2),
    flattest: +flattest.toFixed(3),
    flat: +last.flat.toFixed(3),
    speed: +last.speed.toFixed(3),
  };
}

try {
  const open = async (route) => {
    const page = await (
      await browser.newContext({
        viewport: shots ? { width: 900, height: 640 } : { width: 320, height: 240 },
      })
    ).newPage();
    page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
    await page.goto(`${base}/?paused=1&opening=0&${query}#/play/${route}`);
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
      timeout: 60000,
    });
    return page;
  };
  const shoot = async (page, name, camera) => {
    if (!shots) return;
    await page.evaluate((camera) => {
      const { runtime } = globalThis.__water2dDev;
      Object.assign(runtime.camera, camera);
      for (let k = 0; k < 10; k++) runtime.benchFrame(0);
    }, camera);
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: `${shots}/${name}.png` });
  };

  const table = await open('aquarium-table');
  const glass = { target: [0.12, 0.07, 0], distance: 0.45, yaw: 0.9, pitch: 0.6 };
  await table.evaluate(act, { slot: 0, to: [0, 0.16, 0], seconds: 0.5 });
  // The hand goes on to 8 cm past the pane.
  for (const [name, start, to] of [
    ['right', [0.03, 0.07, 0], [0.19, 0.07, 0]],
    ['left', [-0.03, 0.07, 0], [-0.19, 0.07, 0]],
    ['front', [0, 0.07, 0.02], [0, 0.07, 0.15]],
    ['corner', [0.03, 0.07, 0.02], [0.19, 0.07, 0.15]],
  ]) {
    await table.evaluate(act, { slot: 0, to: start, seconds: 0.4 });
    const state = await table.evaluate(act, { slot: 0, to, seconds: 0.8 });
    if (name === 'corner') await shoot(table, 'pebble-corner', glass);
    expect(`pebble in the hand, ${name} pane, from inside`, state.mm < PAST_GLASS_MM, state);
  }
  await table.evaluate(act, { slot: 0, to: [0.03, 0.2, 0], seconds: 0.5 });
  await table.evaluate(act, { slot: 0, to: [0.17, 0.2, 0], seconds: 0.7 });
  await table.evaluate(act, { slot: 0, to: [0.17, 0.06, 0], seconds: 0.5 });
  const outside = await table.evaluate(act, { slot: 0, to: [0.05, 0.06, 0], seconds: 0.8 });
  await shoot(table, 'pebble-outside', glass);
  expect(
    'pebble in the hand, right pane, from outside',
    outside.mm < PAST_GLASS_MM && outside.centre[0] > 0.12,
    outside,
  );
  await table.evaluate(act, { slot: 0, to: [0.17, 0.2, 0], seconds: 0.4 });
  await table.evaluate(act, { slot: 0, to: [0.117, 0.2, 0], seconds: 0.6 });
  const fall = await table.evaluate(act, { slot: 0, letGo: true, seconds: 2 });
  await shoot(table, 'pebble-rim', glass);
  expect('pebble dropped astride the rim', fall.mm < 4, fall); // the blow itself, one step of a fall at 1.2 m/s

  const tank = await open('calme');
  const slot = await tank.evaluate(() => {
    const { sim } = globalThis.__water2dDev.runtime,
      added = sim.addBody(
        {
          centerMetres: [0, 0.26, 0],
          radiusMetres: 0.04,
          densityKgPerM3: 300,
          colourLinear: [0.9, 0.6, 0.05],
          visual: 1,
        },
        true,
      );
    if (!added.ok) throw new Error(added.detail);
    return added.value;
  });
  const { max } = await tank.evaluate(() => globalThis.__water2dDev.runtime.sim.layout.tank);
  const wall = await tank.evaluate(act, { slot, to: [max[0] - 0.03, 0.26, 0], seconds: 1 });
  await shoot(tank, 'duck-wall', { target: [max[0] - 0.05, 0.26, 0], distance: 0.4, yaw: 0.3, pitch: 0.15 });
  expect(
    'duck in the hand, wall: stopped, a little flat',
    wall.mm < PAST_GLASS_MM && wall.flat > 0.02 && wall.flat < 0.2,
    wall,
  );
  const corner = await tank.evaluate(act, { slot, to: [max[0] - 0.03, 0.26, max[2] - 0.03], seconds: 0.7 });
  expect('duck in the hand, corner', corner.mm < PAST_GLASS_MM, corner);
  await tank.evaluate(act, { slot, to: [0, 0.3, 0], seconds: 0.6 });
  await tank.evaluate(act, { slot, to: [0.27, 0.33, 0], seconds: 0.1 });
  const thrown = await tank.evaluate(act, { slot, letGo: true, seconds: 0.4 });
  expect('duck thrown at the wall: flattened by the blow', thrown.mm < 4 && thrown.flattest > 0.02, thrown);
  const loose = await tank.evaluate(act, { slot, letGo: true, seconds: 1.5 });
  expect('duck let go: its shape again', loose.mm < PAST_GLASS_MM && loose.flat < 0.005, loose);
} finally {
  await browser.close();
  release(lock, 'contact-check');
}
expect('no error in the page', errors.length === 0, errors);
process.exit(results.every(Boolean) ? 0 : 1);
