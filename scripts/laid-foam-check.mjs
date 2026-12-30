#!/usr/bin/env node
// 30 December: the foam a wave leaves on the sand and on the rock (20-laid-foam.wgsl) and the sheet of water that runs down a
// pane before it breaks into beads (18-glass-drops.wgsl). GPU, headless, under the GPU lock, about a minute.
//   node scripts/laid-foam-check.mjs [--base=http://127.0.0.1:4534] [--only=plage,crique,ile,pane] [--shots=folder]
// Each scene plays quantum by quantum. Passes when the wave leaves foam where the water has gone, when that foam goes in the
// time foam lasts, when a pause keeps it, and when the sheet appears, falls and leaves the pane.
import { mkdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4534'),
  shots = option('shots', ''),
  only = option('only', 'plage,crique,ile,pane').split(',');
if (shots) mkdirSync(shots, { recursive: true });
// Floats of the renderer's wetMap: objects, panes, beach, two states of drops, then what a scene with a rock or sand adds.
const DROPS = 8 * 32 * 16 + 4 * 96 * 64 + 256 * 8,
  DROP_FLOATS = 4 * 256 * 160 * 4,
  AFTER = DROPS + 2 * DROP_FLOATS,
  ROCK = 96 * 36 * 64,
  SAND = [256, 32],
  TOPS = [128, 128];
const lock = defaultLockPath(),
  holder = `laid-foam-check:${process.pid}`;
while (!acquire(lock, holder, { ttlMinutes: 8 }).ok) await new Promise((done) => setTimeout(done, 1500));
const browser = await launchHeadless();
let failed = false;
const check = (ok, text) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};

async function open(scene) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () =>
      document.head.append(
        Object.assign(document.createElement('style'), {
          textContent: 'body * { visibility: hidden !important } canvas { visibility: visible !important }',
        }),
      ),
    ),
  );
  page.on('pageerror', (error) => check(false, `page error ${String(error).slice(0, 300)}`));
  page.on('console', (message) => message.type() === 'error' && check(false, message.text().slice(0, 500)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0#/play/${scene}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  await page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev,
      { sim, renderer } = runtime,
      device = sim.device;
    globalThis.play = async (seconds) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        const before = sim.completedTicks;
        runtime.benchFrame(Math.min(2, end - before));
        if (sim.completedTicks % 16 < 2) await device.queue.onSubmittedWorkDone();
        if (sim.completedTicks === before) throw new Error(`stopped: ${JSON.stringify(runtime.status())}`);
      }
    };
    globalThis.films = async (first, count) => {
      const copy = device.createBuffer({
          size: count * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        }),
        encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(renderer.wetMap, first * 4, copy, 0, count * 4);
      device.queue.submit([encoder.finish()]);
      await copy.mapAsync(GPUMapMode.READ);
      const values = new Float32Array(copy.getMappedRange().slice(0));
      copy.destroy();
      return values;
    };
  });
  return page;
}
// Two pictures of the same water: as it is, and without what this check is about.
const shoot = async (page, name, first, count) => {
  if (!shots) return;
  const picture = async (suffix) => {
    await page.evaluate(() => {
      for (let i = 0; i < 12; i++) globalThis.__water2dDev.runtime.benchFrame(0); // the smoothing over images settles
    });
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: `${shots}/${name}${suffix}.png` });
  };
  await picture('');
  await page.evaluate(
    async ([first, count, sheet]) => {
      const { runtime } = globalThis.__water2dDev,
        values = await globalThis.films(first, count),
        without = values.slice();
      if (!sheet) without.fill(0);
      // Among the drops, only the sheet goes.
      for (let i = 0; sheet && i < count; i += 4)
        if (values[i + 2] <= 0 && values[i + 3] < -1.5) without[i + 3] = 0;
      globalThis.putBack = () =>
        runtime.sim.device.queue.writeBuffer(runtime.renderer.wetMap, first * 4, values);
      runtime.sim.device.queue.writeBuffer(runtime.renderer.wetMap, first * 4, without);
    },
    [first, count, first === DROPS],
  );
  await picture('-without');
  await page.evaluate(() => globalThis.putBack());
};
const aim = (page, view) =>
  page.evaluate((text) => {
    const { runtime } = globalThis.__water2dDev,
      chosen = JSON.parse(text);
    if (!chosen) return;
    runtime.cameraMoved = true; // no framing by itself any more
    runtime.camera.nearest = 0.1;
    Object.assign(runtime.camera, chosen);
  }, view);
// What lies where the water has gone: the film of the same place (`wide` by `deep` places) is no longer full there.
const laid = (page, first, [wide, deep], [film, filmWide, filmDeep]) =>
  page.evaluate(
    async ([first, wide, deep, film, filmWide, filmDeep]) => {
      const values = await globalThis.films(first, wide * deep),
        wet = await globalThis.films(film, filmWide * filmDeep);
      let sum = 0,
        places = 0,
        most = 0,
        old = 0; // the most where the water left ten seconds ago or more (beach: its film dries in 7 s)
      values.forEach((value, i) => {
        const x = i % wide,
          z = Math.floor(((Math.floor(i / wide) + 0.5) * filmDeep) / deep);
        if (wet[z * filmWide + x] >= 1) return;
        sum += value;
        if (value > 0.05) places++;
        most = Math.max(most, value);
        if (wet[z * filmWide + x] < 0.24) old = Math.max(old, value);
      });
      return { sum: +sum.toFixed(3), places, most: +most.toFixed(3), old: +old.toFixed(3) };
    },
    [first, wide, deep, film, filmWide, filmDeep],
  );

async function shore(scene, first, size, film, times, start, camera) {
  const page = await open(scene);
  await aim(page, camera);
  await page.evaluate(start);
  const seen = [];
  let at = 0;
  for (const time of times) {
    await page.evaluate((seconds) => globalThis.play(seconds), time - at);
    at = time;
    seen.push(await laid(page, first, size, film));
    console.log(`${scene} ${time} s`, JSON.stringify(seen.at(-1)));
    await shoot(page, `${scene}-${time}`, first, size[0] * size[1]);
  }
  const before = await laid(page, first, size, film);
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) globalThis.__water2dDev.runtime.benchFrame(0);
  });
  check(
    JSON.stringify(await laid(page, first, size, film)) === JSON.stringify(before),
    `${scene}: a pause keeps what lies there`,
  );
  check(Math.max(...seen.map(({ places }) => places)) > 30, `${scene}: the wave leaves foam`);
  await page.context().close();
  return seen;
}

try {
  if (only.includes('plage')) {
    const seen = await shore(
      'plage',
      AFTER,
      SAND,
      [DROPS - 256 * 8, 256, 8],
      option('plage', '1.6,2.2,2.8,3.6,5,9,16').split(',').map(Number),
      () => {
        const result = globalThis.__water2dDev.runtime.pulseWaveMaker({
          strokeMetres: 0.06,
          durationSeconds: 0.3,
        });
        if (!result.ok) throw new Error(result.detail);
      },
      option('plage-camera', 'null'),
    );
    const peak = Math.max(...seen.map(({ most }) => most));
    check(peak > 0.2, 'plage: a white fringe is left at the top of the swash');
    check(seen.at(-1).old < 0.2 * peak, 'plage: next to nothing of it is left ten seconds after');
  }
  if (only.includes('crique')) {
    await shore(
      'crique',
      AFTER + ROCK,
      [ROCK, 1],
      [AFTER, ROCK, 1],
      option('crique', '3,4,5,6,7,8').split(',').map(Number),
      () => {},
      option('crique-camera', 'null'),
    );
  }
  if (only.includes('ile')) {
    const seen = await shore(
      'ile',
      AFTER,
      TOPS,
      [AFTER + TOPS[0] * TOPS[1], ...TOPS],
      option('ile', '0.8,1.2,1.8,2.6,4,18').split(',').map(Number),
      async () => {
        const { openingFor } = await import('/src/next/play/openings.ts');
        // A visitor's hard push from one side: the scene's own small wave neither foams nor lands.
        globalThis.__water2dDev.runtime.setOpening(
          openingFor('ile').map((action) => ({
            ...action,
            radiusMetres: 0.05,
            deltaVelocityMPerSecond: [4, 0, 0],
          })),
        );
      },
      option('ile-camera', 'null'),
    );
    const peak = Math.max(...seen.map(({ most }) => most));
    check(peak > 0.2, 'ile: the wave leaves a white patch on the island');
    check(seen.at(-1).old < 0.2 * peak, 'ile: next to nothing of it is left ten seconds after');
  }
  if (only.includes('pane')) {
    const scene = option('scene', 'rupture-barrage'),
      page = await open(scene),
      seen = [];
    await aim(page, option('pane-camera', 'null'));
    let at = 0;
    for (const time of option('pane', '0.6,0.8,1,1.2,1.4,1.7,2,3,40').split(',').map(Number)) {
      await page.evaluate((seconds) => globalThis.play(seconds), time - at);
      at = time;
      const state = await page.evaluate(
        async ([first, count]) => {
          const cells = await globalThis.films(first, count);
          let sheet = 0,
            drops = 0;
          for (let i = 0; i < count; i += 4) {
            if (cells[i + 2] > 0) drops++;
            else if (cells[i + 3] < -1.5) sheet++;
          }
          return { sheetCm2: +(sheet * 0.45 * 0.45).toFixed(0), drops };
        },
        [DROPS, DROP_FLOATS],
      );
      seen.push(state);
      console.log(`${scene} ${time} s`, JSON.stringify(state));
      await shoot(page, `${scene}-${time}`, DROPS, DROP_FLOATS);
    }
    const most = Math.max(...seen.map(({ sheetCm2 }) => sheetCm2));
    check(most > 40, `${scene}: the falling water leaves a sheet on the panes`);
    check(seen.at(-1).sheetCm2 < 0.1 * most, `${scene}: the sheet has gone at the end`);
  }
} finally {
  await browser.close();
  release(lock, holder);
}
process.exit(failed ? 1 : 0);
