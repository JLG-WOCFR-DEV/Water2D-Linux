/**
 * The solver opens with the kernels its scene runs and compiles the others behind the first images
 * (src/next/liquid/apic/pipelineVariants.ts). This opens every experience as a visitor does and tells, for each: the time
 * to the first image, the kernels a quantum asked for before they were ready (each one holds a picture), the longest gap
 * between two pictures, and when the last kernel was compiled. The final picture likewise opens with the program for what
 * the scene uses (src/next/liquid/openingPicture.ts): told here, the uses it did not foresee, in the first four seconds.
 *
 *   node scripts/opening-check.mjs [--url http://127.0.0.1:4534] [--tier default] [--only crique,moulin] [--parallel 2]
 *
 * Fails on a fault, an error in the console, a late kernel, a picture that waited or programs never compiled.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:4534' },
    tier: { type: 'string', default: '' },
    only: { type: 'string', default: '' },
    parallel: { type: 'string', default: '2' },
  },
});
const catalogue = JSON.parse(
    readFileSync(new URL('../src/next/content/experiences.json', import.meta.url), 'utf8'),
  ),
  all = (Array.isArray(catalogue) ? catalogue : catalogue.experiences).map((e) => e.id),
  ids = values.only ? values.only.split(',') : all;
const unknown = ids.filter((id) => !all.includes(id));
if (unknown.length) throw new Error(`Unknown experiences: ${unknown.join(', ')}`);

const lock = defaultLockPath(),
  who = 'opening-check';
while (!acquire(lock, who, { ttlMinutes: 15 }).ok) await new Promise((r) => setTimeout(r, 1000));
const browser = await launchHeadless();
let failed = 0;
const times = [];
async function open(id) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }),
    log = new Set();
  page.on('pageerror', (e) => log.add(String(e).slice(0, 300)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.add(m.text().slice(0, 300)));
  try {
    await page.goto(`${values.url}/${values.tier ? `?tier=${values.tier}` : ''}#/play/${id}`);
    await page.waitForFunction(
      () => ['ready', 'fault'].includes(globalThis.__water2dDev?.runtime?.status?.().phase),
      null,
      { timeout: 60_000, polling: 30 },
    );
    const seen = await page.evaluate(async () => {
      const { runtime, renderer } = globalThis.__water2dDev,
        picture = renderer.finalPicture,
        foreseen = Number([...picture.asked.keys()][0].split(' ')[1]),
        ready = performance.now(),
        opened = runtime.sim?.pipelines.size ?? 0;
      let last = ready,
        gap = 0,
        done = 0,
        used = 0,
        waited = false;
      while (performance.now() - ready < 4000 || (!done && performance.now() - ready < 60_000)) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        gap = Math.max(gap, now - last);
        last = now;
        used |= renderer.uses();
        waited ||= runtime.awaitedPicture !== null;
        if (
          !done &&
          runtime.sim &&
          runtime.sim.pipelines.size === runtime.sim.descriptors.size &&
          picture.ready.compositeFs.has(127)
        )
          done = now - ready;
      }
      const { phase, error } = runtime.status();
      return {
        phase,
        error,
        ready: Math.round(ready),
        opened,
        total: runtime.sim?.descriptors.size ?? 0,
        done: Math.round(done),
        gap: Math.round(gap),
        foreseen,
        used,
        waited,
        late: runtime.sim?.lateCompiles ?? [],
      };
    });
    times.push(seen.ready);
    const bad = seen.phase !== 'ready' || seen.late.length > 0 || seen.waited || log.size > 0 || !seen.done;
    failed += Number(bad);
    console.log(
      `${bad ? 'FAIL' : 'ok  '} ${id}: ready ${seen.ready} ms with ${seen.opened} of ${seen.total}, rest after ${seen.done} ms, longest gap ${seen.gap} ms, picture ${seen.foreseen}` +
        (seen.used === seen.foreseen ? '' : ` for ${seen.used}`) +
        (seen.waited ? ', WAITED' : '') +
        (seen.late.length ? `, late: ${seen.late.join(' ')}` : '') +
        (seen.error ? `, ${seen.error}` : '') +
        (log.size ? `\n     ${[...log].slice(0, 4).join('\n     ')}` : ''),
    );
  } catch (error) {
    failed++;
    console.log(`FAIL ${id}: ${String(error).slice(0, 300)}`);
  } finally {
    await page.close();
  }
}
try {
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Math.max(1, Number(values.parallel) || 1) }, async () => {
      while (queue.length) await open(queue.shift());
    }),
  );
  times.sort((a, b) => a - b);
  console.log(
    `${ids.length - failed}/${ids.length}, median ${times[times.length >> 1]} ms, max ${times.at(-1)} ms`,
  );
} finally {
  await browser.close();
  release(lock, who);
}
process.exit(failed ? 1 : 0);
