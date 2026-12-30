#!/usr/bin/env node
/**
 * Two builds of the product side by side, experience by experience, headless on the real GPU:
 *   pace   both open in one browser, paused, and draw the same simulated instants in turn, a short burst each: the
 *          milliseconds of a picture at 60 Hz (its share of the solver and the drawing, full size, default quality);
 *   solver both in one browser, the water alone, not drawn: the milliseconds of one of its steps, in turns, and whether
 *          the two end in the same state, bit for bit;
 *   open   each in a browser of its own, with no shader kept from an earlier visit: the milliseconds to the first image.
 * The builds need the development hook:
 *   NODE_ENV=development npx vite build --mode development --outDir <folder>
 *   node scripts/compare-builds.mjs --before <folder> --after <folder> [--mode pace,solver,open] [--only crique,moulin]
 *     [--query sun=1] [--from 1.5] [--rounds 4] [--out .tmp/builds.json]
 * An experience the older build does not know is measured in the newer one alone. The GPU lock is given back between two
 * experiences. Judge a difference under 5 % on a second run.
 */
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

if (!process.argv.includes('--warm')) process.env.__GL_SHADER_DISK_CACHE = '0'; // the driver's own cache would hide a first visit's compiling
const { values } = parseArgs({
  options: {
    before: { type: 'string' },
    after: { type: 'string' },
    mode: { type: 'string', default: 'pace' },
    only: { type: 'string', default: '' },
    query: { type: 'string', default: '' },
    from: { type: 'string', default: '1.5' },
    rounds: { type: 'string', default: '4' },
    out: { type: 'string', default: '' },
    warm: { type: 'boolean', default: false },
  },
});
const TYPES = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  jpg: 'image/jpeg',
  wasm: 'application/wasm',
};
const serve = (folder) =>
  new Promise((done) => {
    const root = path.resolve(folder);
    const server = createServer((request, response) => {
      const asked = decodeURIComponent(new URL(request.url, 'http://x').pathname),
        file = path.join(root, asked === '/' ? 'index.html' : asked);
      try {
        if (!file.startsWith(root)) throw new Error('outside');
        const body = readFileSync(file);
        response.writeHead(200, {
          'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream',
        });
        response.end(body);
      } catch {
        response.writeHead(404).end();
      }
    });
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
const builds = {};
for (const side of ['before', 'after']) if (values[side]) builds[side] = await serve(values[side]);
/** The experiences are written in the build's own scripts. */
const scripts = (folder) =>
  readdirSync(path.join(folder, 'assets'))
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(path.join(folder, 'assets', name), 'utf8'))
    .join('');
for (const side of Object.keys(builds)) builds[side].scripts = scripts(values[side]);
const sidesOf = (id) => Object.keys(builds).filter((side) => builds[side].scripts.includes(id));
const catalogue = JSON.parse(
    readFileSync(new URL('../src/next/content/experiences.json', import.meta.url), 'utf8'),
  ),
  all = (catalogue.experiences ?? catalogue).map((e) => e.id),
  ids = values.only ? values.only.split(',') : all,
  modes = values.mode.split(',');

async function openPage(browser, side, id, query) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => console.error(`${id} (${side}): ${String(e).slice(0, 200)}`));
  await page.goto(`${builds[side].url}?${[values.query, query].filter(Boolean).join('&')}#/play/${id}`);
  const phase = await (
    await page.waitForFunction(
      () => {
        const phase = globalThis.__water2dDev?.runtime?.status?.().phase;
        return phase === 'ready' || phase === 'fault' ? `${phase} ${Math.round(performance.now())}` : null;
      },
      null,
      { timeout: 90_000, polling: 15 },
    )
  ).jsonValue();
  return { page, phase: phase.split(' ')[0], at: Number(phase.split(' ')[1]) };
}
/** Draws up to `seconds` of simulated time, or `groups` groups of pictures, a sixtieth of a second each. A group is sent whole
 * and waited for once: the browser tells the end of the work with a few milliseconds' delay. Milliseconds a picture. */
const draw = async ({ seconds, groups }) => {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    queue = renderer.device.queue,
    quanta = Math.max(1, Math.round(1 / 60 / sim.quantumSeconds)),
    times = [],
    giveUp = performance.now() + 25_000;
  while (groups ? times.length < groups : sim.completedTicks * sim.quantumSeconds < seconds) {
    if (performance.now() > giveUp) throw new Error('the water does not advance');
    const start = performance.now();
    let sent = 0;
    for (let i = 0; i < 12; i++) sent += Number(runtime.benchFrame(quanta));
    await queue.onSubmittedWorkDone();
    if (sent) times.push((performance.now() - start) / sent);
    else await new Promise((r) => setTimeout(r, 10));
  }
  return times;
};
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

let shared = null; // one browser for all the paces: the programs the scenes have in common are compiled once
async function pace(id) {
  const browser = (shared ??= await launchHeadless()),
    pages = {},
    times = {};
  try {
    for (const side of sidesOf(id)) {
      const opened = await openPage(
        browser,
        side,
        id,
        'paused=1&calm=0&dynamicScale=0&opening=0&tier=default',
      );
      if (opened.phase === 'ready') pages[side] = opened.page;
      else if (opened.phase === 'fault') console.error(`${id} (${side}): fault`);
    }
    for (const [side, page] of Object.entries(pages)) {
      times[side] = [];
      await page.evaluate(draw, { seconds: Number(values.from) });
    }
    for (let round = 0; round < Number(values.rounds); round++)
      for (const [side, page] of Object.entries(pages))
        times[side].push(median((await page.evaluate(draw, { groups: 4 })).slice(1)));
    return Object.fromEntries(
      Object.entries(times).map(([side, list]) => [
        side,
        { ms: median(list), spread: Math.max(...list) - Math.min(...list) },
      ]),
    );
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
}
/** Steps the water alone, each quantum sent by itself as in the product. Milliseconds a quantum. */
const step = async (quanta) => {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    { device } = renderer,
    start = performance.now();
  for (let i = 0; i < quanta; i++) {
    const encoder = device.createCommandEncoder();
    sim.encodeQuanta(encoder, 1);
    device.queue.submit([encoder.finish()]);
    if (i % 8 === 7) await device.queue.onSubmittedWorkDone();
  }
  await device.queue.onSubmittedWorkDone();
  return (performance.now() - start) / quanta;
};
const stateHash = async () => {
  const { sim } = globalThis.__water2dDev.runtime,
    { particles } = await sim.snapshot(),
    digest = await crypto.subtle.digest('SHA-256', particles);
  return `${sim.ticks}:${[...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
};
async function solver(id) {
  const browser = (shared ??= await launchHeadless()),
    pages = {},
    out = {};
  try {
    for (const side of sidesOf(id)) {
      const { page, phase } = await openPage(
        browser,
        side,
        id,
        'paused=1&calm=0&dynamicScale=0&opening=0&tier=default',
      );
      if (phase !== 'ready') throw new Error(`${side}: ${phase}`);
      pages[side] = page;
      out[side] = [];
      await page.evaluate(step, Math.round(Number(values.from) * 120));
    }
    for (let round = 0; round < Number(values.rounds); round++)
      for (const side of round % 2 ? Object.keys(pages).reverse() : Object.keys(pages))
        out[side].push(await pages[side].evaluate(step, 40));
    const states = {};
    for (const [side, page] of Object.entries(pages)) states[side] = await page.evaluate(stateHash);
    return Object.fromEntries(
      Object.entries(out).map(([side, list]) => [
        side,
        { ms: median(list), least: Math.min(...list), state: states[side] },
      ]),
    );
  } finally {
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
}
async function opening(id) {
  const out = {};
  for (const side of sidesOf(id)) {
    const browser = await launchHeadless();
    try {
      const { phase, at } = await openPage(browser, side, id, '');
      if (phase === 'ready') out[side] = { ms: at };
    } finally {
      await browser.close();
    }
  }
  return out;
}

const lock = defaultLockPath(),
  mission = `compare-builds:${process.pid}`,
  report = {};
process.on('exit', () => release(lock, mission));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
for (const mode of modes) {
  for (const id of ids) {
    while (!acquire(lock, mission, { ttlMinutes: 5 }).ok) await new Promise((r) => setTimeout(r, 500));
    try {
      const seen = await { open: opening, pace, solver }[mode](id),
        { before, after } = seen;
      (report[id] ??= {})[mode] = seen;
      const show = (side) =>
        side ? side.ms.toFixed({ open: 0, pace: 1, solver: 2 }[mode]).padStart(6) : '     –';
      console.log(
        `${mode} ${id.padEnd(20)} ${show(before)} → ${show(after)} ms` +
          (before && after ? ` ${((after.ms / before.ms - 1) * 100).toFixed(0).padStart(4)} %` : '') +
          (before?.state && after?.state
            ? `  least ${((after.least / before.least - 1) * 100).toFixed(1)} %, ${before.state === after.state ? 'same state' : 'ANOTHER STATE'}`
            : ''),
      );
    } catch (error) {
      console.log(`${mode} ${id}: ${String(error).slice(0, 200)}`);
      process.exitCode = 1;
    } finally {
      release(lock, mission);
    }
    await new Promise((r) => setTimeout(r, 600)); // let another session take the GPU
    if (values.out) {
      mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
      writeFileSync(values.out, JSON.stringify(report, null, 1));
    }
  }
}
await shared?.close();
for (const { server } of Object.values(builds)) server.close();
