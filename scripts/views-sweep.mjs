#!/usr/bin/env node
// Lot 1 of 27 December: every experience seen through the debug views, with a count of packed water (GPU, headless).
// Each scene plays its own opening, paused and stepped by the script, so two runs show the same water. At 0, 1, 2, 4, 6
// and 9 simulated seconds: water kept, positions that are not numbers, cells above five times the rest count (8).
// At the chosen instant: the plain picture, Clay and Particles, one JPEG each, read by eye from a sheet.
//   node scripts/views-sweep.mjs [--base=http://127.0.0.1:4186] [--tier=standard] [--only=crique,moulin] [--parallel=3]
//     [--shot=4] [--out=output/views-sweep] [--no-shots]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  shotAt = Number(option('shot', '4')),
  shots = !process.argv.includes('--no-shots'),
  out = path.resolve(option('out', 'output/views-sweep')),
  catalogue = JSON.parse(readFileSync('src/next/content/experiences.json', 'utf8')),
  every = (Array.isArray(catalogue) ? catalogue : catalogue.experiences).map((e) => e.id),
  only = option('only', '');
const ids = only ? only.split(',') : every;
/** Packed: more than five times the eight particles of a cell at rest. */
const PACKED = 40;
const TIMES = [...new Set([0, 1, 2, 4, 6, 9, shotAt])].sort((a, b) => a - b);

mkdirSync(out, { recursive: true });
const lock = defaultLockPath(),
  mission = `views-sweep:${process.pid}`;
// The card is shared with other sessions: wait for a turn (ten minutes at most).
for (let tries = 0; !acquire(lock, mission, { ttlMinutes: 10 }).ok; tries++) {
  if (tries >= 300) {
    console.error('GPU busy');
    process.exit(3);
  }
  await new Promise((done) => setTimeout(done, 2000));
}
const browser = await launchHeadless();

async function visit(id) {
  const errors = [],
    context = await browser.newContext({ viewport: { width: 800, height: 500 }, locale: 'fr-FR' }),
    page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  const row = { id, errors, samples: [] };
  try {
    await page.goto(`${base}/?paused=1&calm=0&dynamicScale=0&tier=${tier}#/play/${id}`);
    await page.waitForFunction(
      () => ['ready', 'fault'].includes(globalThis.__water2dDev?.runtime?.status?.().phase),
      null,
      { timeout: 90_000 },
    );
    await page.evaluate(
      ([limit]) => {
        const { runtime } = globalThis.__water2dDev;
        if (runtime.status().phase === 'fault') throw new Error(runtime.status().error);
        const sim = runtime.sim,
          { originMetres, dxMetres: dx, dims } = sim.layout;
        globalThis.runTo = async (seconds) => {
          const end = Math.round(seconds / sim.quantumSeconds);
          while (sim.completedTicks < end) {
            runtime.benchFrame(Math.min(6, end - sim.completedTicks));
            if (sim.completedTicks % 18 < 6) await sim.device.queue.onSubmittedWorkDone();
          }
          await sim.device.queue.onSubmittedWorkDone();
        };
        globalThis.look = async () => {
          const p = new Float32Array((await sim.snapshot()).particles),
            cells = new Uint16Array(dims[0] * dims[1] * dims[2]);
          let water = 0,
            lost = 0,
            outside = 0;
          for (let i = 0; i < sim.count; i++) {
            const o = i * 20;
            if (p[o + 3] < 0) continue;
            water++;
            const c = [p[o], p[o + 1], p[o + 2]];
            if (!c.every(Number.isFinite)) {
              lost++;
              continue;
            }
            const [x, y, z] = c.map(Math.floor);
            if (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2]) outside++;
            else cells[x + dims[0] * (y + dims[1] * z)]++;
          }
          const full = [];
          let filled = 0,
            crowded = 0;
          cells.forEach((n, k) => {
            if (n >= 4) filled++;
            if (n > 16) crowded += n;
            if (n > limit) full.push([n, k]);
          });
          full.sort((a, b) => b[0] - a[0]);
          return {
            seconds: +(sim.completedTicks * sim.quantumSeconds).toFixed(2),
            water,
            lost,
            outside,
            filled,
            crowdedShare: +(crowded / Math.max(1, water)).toFixed(4),
            packedCells: full.length,
            packedWater: full.reduce((sum, [n]) => sum + n, 0),
            fullest: cells.reduce((a, b) => Math.max(a, b), 0),
            /** The fullest cells, by index and by the centimetres of their centre. */
            where: full.slice(0, 4).map(([n, k]) => {
              const cell = [
                k % dims[0],
                Math.floor(k / dims[0]) % dims[1],
                Math.floor(k / dims[0] / dims[1]),
              ];
              return {
                n,
                cell,
                cm: cell.map((v, a) => +((originMetres[a] + (v + 0.5) * dx) * 100).toFixed(1)),
              };
            }),
          };
        };
        globalThis.picture = async (viz) => {
          runtime.setView({ ...runtime.view(), viz });
          // The first debug view compiles its pipelines; the plain water shows until then.
          const compiled = () => viz === 'water' || runtime.renderer.inspectPipelines;
          for (let i = 0, settled = 0; settled < 20 && i < 1200; i++) {
            runtime.benchFrame(0);
            if (compiled()) settled++;
            await new Promise((done) => setTimeout(done, 25));
          }
          if (!compiled()) throw new Error(`the ${viz} view never compiled`);
          const { value } = await runtime.captureImage(),
            bitmap = await createImageBitmap(value),
            canvas = new OffscreenCanvas(560, 350);
          canvas.getContext('2d').drawImage(bitmap, 0, 0, 560, 350);
          const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 }),
            bytes = new Uint8Array(await blob.arrayBuffer());
          let text = '';
          for (const byte of bytes) text += String.fromCharCode(byte);
          return btoa(text);
        };
      },
      [PACKED],
    );
    row.grid = await page.evaluate(() => {
      const { dims, dxMetres } = globalThis.__water2dDev.runtime.sim.layout;
      return { dims, dxMm: +(dxMetres * 1000).toFixed(2) };
    });
    for (const seconds of TIMES) {
      row.samples.push(await page.evaluate(async (at) => (await runTo(at), look()), seconds));
      if (shots && seconds === shotAt)
        for (const viz of ['water', 'clay', 'particles'])
          writeFileSync(
            path.join(out, `${id}-${viz}.jpg`),
            Buffer.from(await page.evaluate((mode) => picture(mode), viz), 'base64'),
          );
      if (shots && seconds === shotAt)
        await page.evaluate(() => {
          const { runtime } = globalThis.__water2dDev;
          runtime.setView({ ...runtime.view(), viz: 'water' });
        });
    }
  } catch (error) {
    errors.push(String(error).slice(0, 300));
  }
  await context.close();
  const worst = (key) => Math.max(0, ...row.samples.map((s) => s[key]));
  console.log(
    `${errors.length || worst('lost') ? 'ERR ' : worst('fullest') > PACKED ? 'PACK' : 'ok  '} ${id.padEnd(20)} fullest ${row.samples.map((s) => s.fullest).join(' ')} · packed cells ${worst('packedCells')} · crowded ${(100 * worst('crowdedShare')).toFixed(1)} %${errors.length ? ` · ${errors[0]}` : ''}`,
  );
  return row;
}

const rows = [];
try {
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Number(option('parallel', '3')) }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) rows.push(await visit(id));
    }),
  );
} finally {
  await browser.close();
  release(lock, mission);
}
rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
writeFileSync(path.join(out, 'report.json'), JSON.stringify(rows, null, 1) + '\n');
if (shots) {
  // One sheet per eight scenes, a row each: plain, Clay, Particles.
  const drawn = rows.filter((row) => row.samples.some((s) => s.seconds >= shotAt)).map((row) => row.id);
  for (let i = 0; i < drawn.length; i += 8) {
    const files = drawn
      .slice(i, i + 8)
      .flatMap((id) => ['water', 'clay', 'particles'].map((viz) => path.join(out, `${id}-${viz}.jpg`)));
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-y',
      ...files.flatMap((file) => ['-i', file]),
      '-filter_complex',
      `${files.map((_, k) => `[${k}]`).join('')}xstack=inputs=${files.length}:layout=${files
        .map((_, k) => `${(k % 3) * 560}_${Math.floor(k / 3) * 350}`)
        .join('|')}`,
      path.join(out, `planche-${i / 8 + 1}.jpg`),
    ]); // prettier-ignore
  }
}
process.exitCode = rows.some(
  (row) => row.errors.length || row.samples.some((s) => s.lost || s.fullest > PACKED),
)
  ? 1
  : 0;
