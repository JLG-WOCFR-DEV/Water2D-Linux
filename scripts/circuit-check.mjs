#!/usr/bin/env node
// K8, « La vanne » (GPU, headless, about a minute), on the live product: what the gate lets through and the level it sets
// at each stop; no water left inside a solid while it shuts; a rewind through its moves gives the same bits back whatever
// the size of the batches; the handle, the keys, and « Recommencer ». Development server only.
//   node scripts/circuit-check.mjs --base=http://127.0.0.1:4534 [--shots=folder] [--only=flow,rewind,ui] [--stops=1,2,3,4,5]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  shots = option('shots', ''),
  tier = option('tier', ''),
  settle = Number(option('settle', 4)),
  only = option('only', 'flow,rewind,ui').split(',');
const lock = defaultLockPath();
if (!acquire(lock, 'circuit-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
async function open(paused = true, viewport = { width: 1280, height: 800 }) {
  const page = await (await browser.newContext({ viewport, locale: 'fr-FR' })).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?${paused ? 'paused=1&' : ''}opening=0${tier ? `&tier=${tier}` : ''}#/play/vanne`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 60000,
  });
  // Shared by the parts below: run, and read the water.
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev,
      sim = runtime.sim,
      { originMetres, dxMetres: dx } = sim.layout,
      litres = (dx ** 3 / 8) * 1000;
    const boxes = () =>
      runtime.renderer.obstacles.map((b) =>
        b.centreMetres.map((c, a) => [c - b.halfExtentMetres[a], c + b.halfExtentMetres[a]]),
      );
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 32 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
    };
    globalThis.look = async () => {
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer),
        solids = boxes(),
        gate = solids[5];
      let digest = 0x811c9dc5,
        inside = 0,
        flux = 0;
      const upper = [],
        lower = [];
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        const x = [0, 1, 2].map((a) => originMetres[a] + p[o + a] * dx);
        if (solids.some((b) => b.every(([lo, hi], a) => x[a] > lo + 1e-3 && x[a] < hi - 1e-3))) inside++;
        // Flow through the opening: the water between the gate's two faces, below the wall's foot, by its own speed.
        if (x[0] > gate[0][0] && x[0] < gate[0][1] && x[1] < 0.14 && x[2] > gate[2][0]) flux += p[o + 4] * dx;
        if (x[0] < -0.077 && x[1] > 0.154) upper.push(x[1]);
        if (x[0] > gate[0][1] + 0.05) lower.push(x[1]);
      }
      // A level: the volume over the floor, spread over the basin.
      return {
        digest: digest >>> 0,
        inside,
        upper: 0.154 + (upper.length * litres) / 1000 / (0.098 * 0.112),
        lower: (lower.length * litres) / 1000 / ((0.175 - gate[0][1] - 0.05) * 0.112),
        flow: (flux * litres) / (gate[0][1] - gate[0][0]),
        gate: sim.valveNow(),
      };
    };
  });
  return page;
}
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

if (only.includes('flow')) {
  const page = await open(true, { width: 480, height: 320 });
  const stops = [];
  for (const stop of [0, ...option('stops', '2,3,5').split(',').map(Number), 0]) {
    const seen = await page.evaluate(
      async ({ stop, settle }) => {
        globalThis.__water2dDev.runtime.setValve(stop);
        await run(1.5, 6);
        const { inside } = await look(); // just after the move
        await run(settle, 12);
        const over = [];
        for (let i = 0; i < 7; i++) {
          await run(0.25, 12);
          over.push(await look());
        }
        const mean = (key) => over.reduce((sum, v) => sum + v[key], 0) / over.length;
        return {
          stop,
          inside,
          insideAfter: over.at(-1).inside,
          flow: mean('flow'),
          upper: mean('upper'),
          lower: mean('lower'),
        };
      },
      { stop, settle },
    );
    stops.push(seen);
    await shot(page, `stop-${stops.length}-${stop}`);
  }
  expect(
    'the more open, the lower the high basin',
    stops.slice(1, -1).every((s, i) => s.upper < stops[i].upper - 0.002),
    stops.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]))),
  );
  expect('nothing passes a shut gate', Math.abs(stops[0].flow) < 0.01 && Math.abs(stops.at(-1).flow) < 0.01, [
    stops[0].flow,
    stops.at(-1).flow,
  ]);
  expect(
    'no water left inside a solid',
    stops.every((s) => s.inside < 5 && s.insideAfter < 5),
    stops.map((s) => [s.inside, s.insideAfter]),
  );
  await page.close();
}
if (only.includes('rewind')) {
  const page = await open(true, { width: 640, height: 480 });
  const seen = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev;
    await run(0.5);
    runtime.setValve(5);
    await run(2.1);
    runtime.setValve(1);
    await run(1.4, 5);
    const first = await look();
    const back = runtime.rewind(1.6).ok, // between the two commands, the gate up
      up = runtime.sim.valveNow();
    await run(1.6, 7);
    const again = await look();
    runtime.rewind(3.8);
    const start = runtime.sim.valveNow();
    await run(3.8, 3);
    return { first, back, up, again, start, third: await look() };
  });
  expect(
    'the same bits after a rewind through the moves of the gate',
    seen.back &&
      seen.up.target === 5 &&
      seen.start.target === 3 &&
      seen.first.digest === seen.again.digest &&
      seen.first.digest === seen.third.digest,
    seen,
  );
  await page.close();
}
if (only.includes('ui')) {
  const page = await open(false);
  const target = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().valves[0].target);
  const handle = page.getByRole('slider', { name: 'Vanne' });
  await handle.waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  const from = await handle.boundingBox();
  const at = [from.x + from.width / 2, from.y + from.height / 2];
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0], at[1] - 60, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  const dragged = await target();
  await page.waitForTimeout(1500);
  await shot(page, 'ui-open');
  await handle.press('Home');
  const home = await target();
  await handle.press('ArrowUp');
  const one = await target(),
    said = await handle.getAttribute('aria-valuetext');
  await page.evaluate(() => {
    globalThis.before = globalThis.__water2dDev.runtime;
  });
  await page.keyboard.press('Escape');
  const restart = page.getByRole('button', { name: /Recommencer/ }).first();
  await restart.click();
  await page.waitForFunction(
    () =>
      globalThis.__water2dDev.runtime !== globalThis.before &&
      globalThis.__water2dDev.runtime.status().phase === 'ready',
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(500);
  const kept = await target();
  expect(
    'dragged up, sent home, one key up, kept by « Recommencer »',
    dragged > 3 && home === 0 && one === 1 && kept === 1,
    {
      dragged,
      home,
      one,
      said,
      kept,
    },
  );
  await page.close();
}
await browser.close();
release(lock, 'circuit-check');
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
