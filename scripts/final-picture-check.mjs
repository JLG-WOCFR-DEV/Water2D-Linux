#!/usr/bin/env node
/**
 * The final picture is compiled for what a scene uses (src/next/render/core/finalPicture.ts): each experience is drawn
 * twice from the same water, by the program it opens with and by the whole one, and the two images are compared.
 *
 *   node scripts/final-picture-check.mjs [--url http://127.0.0.1:4534] [--only crique,moulin] [--parallel 2]
 *
 * Then, in « calme »: a duck, a jet, a lamp, a view of the solver's values and the desk view, each of which needs a wider
 * program. Fails when a level of a colour differs by more than two, on more than one pixel in ten thousand beyond what two
 * images of the same program differ by.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4534' },
    only: { type: 'string', default: '' },
    parallel: { type: 'string', default: '2' },
  },
});
const catalogue = JSON.parse(
    readFileSync(new URL('../src/next/content/experiences.json', import.meta.url), 'utf8'),
  ),
  all = (Array.isArray(catalogue) ? catalogue : catalogue.experiences).map((e) => e.id),
  ids = values.only ? values.only.split(',') : all;

/** In the page: the same instant by the narrowest program and by the whole one. */
const compare = async (extra) => {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    picture = renderer.finalPicture;
  if (extra) {
    const light = runtime.light();
    if (extra === 'duck') {
      const added = runtime.addBody({
        shape: 'sphere',
        sizeMetres: 0.05,
        densityKgPerM3: 300,
        drawnAs: 'duck',
      });
      if (!added.ok) throw new Error(added.detail);
    }
    if (extra === 'lamp') runtime.setLight({ ...light, milk: 0.5 });
    if (extra === 'view') runtime.setView({ viz: 'velocity' });
    if (extra === 'desk') runtime.setView({ viz: 'water', diorama: true });
  }
  const until = sim.completedTicks + Math.round((extra ? 0.3 : 1.5) / sim.quantumSeconds);
  while (sim.completedTicks < until) {
    runtime.benchFrame(Math.max(1, Math.round(1 / 60 / sim.quantumSeconds)));
    await renderer.device.queue.onSubmittedWorkDone();
  }
  renderer.taa = false;
  const shot = async () => {
    renderer.restartFrameCount();
    const image = await runtime.captureImage();
    if (!image.ok) throw new Error(image.detail);
    const bitmap = await createImageBitmap(image.value),
      canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
      context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  };
  const uses = renderer.uses(),
    own = picture.ready,
    narrow = [...own.compositeFs.keys()].filter((mask) => (mask & uses) === uses).sort((a, b) => a - b)[0],
    lean = await shot(),
    again = await shot(); // drops drawn over one another do not always land in the same order: what that alone changes
  picture.ready = Object.fromEntries(
    Object.entries(own).map(([name, programs]) => [
      name,
      new Map([...programs].filter(([mask]) => mask === 127)),
    ]),
  );
  const whole = await shot();
  picture.ready = own;
  renderer.taa = true;
  let most = 0,
    off = 0,
    noise = 0,
    light = 0;
  const gap = (a, b, i) => Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c])));
  for (let i = 0; i < lean.length; i += 4) {
    const between = gap(lean, whole, i);
    most = Math.max(most, between);
    off += Number(between > 2);
    noise += Number(gap(lean, again, i) > 2);
    light += whole[i + 1];
  }
  return { uses, narrow, most, off, noise, pixels: lean.length / 4, light: (4 * light) / lean.length };
};

const lock = defaultLockPath(),
  who = 'final-picture-check';
while (!acquire(lock, who, { ttlMinutes: 15 }).ok) await new Promise((r) => setTimeout(r, 1000));
const browser = await launchHeadless();
let failed = 0;
async function check(id, extras) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }),
    log = new Set();
  page.on('pageerror', (e) => log.add(String(e).slice(0, 300)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.add(m.text().slice(0, 300)));
  try {
    await page.goto(`${values.url}/?paused=1&dynamicScale=0#/play/${id}`);
    await page.waitForFunction(
      () => ['ready', 'fault'].includes(globalThis.__water2dDev?.runtime?.status?.().phase),
      null,
      { timeout: 90_000, polling: 50 },
    );
    for (const extra of extras) {
      const seen = await page.evaluate(compare, extra),
        bad = seen.off > seen.pixels / 10_000 + 2 * seen.noise || seen.light < 5 || log.size > 0;
      failed += Number(bad);
      console.log(
        `${bad ? 'FAIL' : 'ok  '} ${id}${extra ? ` + ${extra}` : ''}: program ${seen.narrow} for ${seen.uses}, ${seen.off} pixels differ (${seen.noise} between two images of the same program), at most ${seen.most} levels` +
          (log.size ? `\n     ${[...log].slice(0, 4).join('\n     ')}` : ''),
      );
    }
  } catch (error) {
    failed++;
    console.log(`FAIL ${id}: ${String(error).slice(0, 300)}`);
  } finally {
    await page.close();
  }
}
try {
  const queue = ids.map((id) => [id, [null]]);
  if (!values.only) queue.push(['calme', ['view', 'desk', 'lamp', 'duck']]);
  await Promise.all(
    Array.from({ length: Math.max(1, Number(values.parallel) || 1) }, async () => {
      while (queue.length) await check(...queue.shift());
    }),
  );
  console.log(failed ? `${failed} failed` : 'all the same');
} finally {
  await browser.close();
  release(lock, who);
}
process.exit(failed ? 1 : 0);
