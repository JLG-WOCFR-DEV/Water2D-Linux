#!/usr/bin/env node
// Lot 1 of 27 December: a failure of the card while a scene opens is told to the visitor, never an endless « chargement »
// (GPU, headless, about two minutes: the two silent cases wait for the thirty seconds of STALL_SECONDS). Each case breaks
// one thing in the browser before the page loads, then reads the page:
//   binding-solver, binding-renderer   a bind group made without its last resource;
//   pipeline-refused                   a pipeline the browser refuses;
//   pipeline-silent, frame-silent      an answer that never comes;
//   lost                               the device destroyed while the scene opens;
//   healthy                            nothing broken: the scene opens and says nothing.
//   node scripts/startup-fault-check.mjs [--base=http://127.0.0.1:4186] [--only=lost,healthy] [--scene=calme]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  scene = option('scene', 'calme'),
  waitMs = Number(option('wait', '100000'));
const CASES = [
  'binding-solver',
  'binding-renderer',
  'pipeline-refused',
  'pipeline-silent',
  'frame-silent',
  'lost',
  'healthy',
];
const only = option('only', CASES.join(',')).split(',');

const lock = defaultLockPath(),
  mission = `startup-fault-check:${process.pid}`;
for (let tries = 0; !acquire(lock, mission, { ttlMinutes: 10 }).ok; tries++) {
  if (tries >= 300) {
    console.error('GPU busy');
    process.exit(3);
  }
  await new Promise((done) => setTimeout(done, 2000));
}
const browser = await launchHeadless();

/** Runs in the page before any of its code. */
function sabotage(kind) {
  const device = GPUDevice.prototype,
    dropLast = (matches) => {
      const make = device.createBindGroup;
      let done = false;
      device.createBindGroup = function (descriptor) {
        const entries = [...descriptor.entries];
        if (!done && entries.length > 1 && matches(new Error().stack)) {
          done = true;
          entries.pop();
        }
        return make.call(this, { ...descriptor, entries });
      };
    };
  if (kind === 'binding-solver') dropLast((stack) => stack.includes('ApicSim3d'));
  if (kind === 'binding-renderer') dropLast((stack) => stack.includes('WaterRenderer'));
  if (kind.startsWith('pipeline-')) {
    const make = device.createComputePipelineAsync;
    let count = 0;
    device.createComputePipelineAsync = function (descriptor) {
      if (++count !== 20) return make.call(this, descriptor);
      return kind === 'pipeline-refused'
        ? Promise.reject(new Error('Refused on purpose'))
        : new Promise(() => {});
    };
  }
  if (kind === 'frame-silent') GPUQueue.prototype.onSubmittedWorkDone = () => new Promise(() => {});
  if (kind === 'lost') {
    const ask = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const made = await ask.apply(this, args);
      setTimeout(() => made.destroy(), 400);
      return made;
    };
  }
}

async function run(kind) {
  const context = await browser.newContext({ viewport: { width: 800, height: 500 }, locale: 'fr-FR' }),
    page = await context.newPage();
  await page.addInitScript(sabotage, kind);
  const from = performance.now();
  await page.goto(`${base}/?tier=low#/play/${scene}`);
  await page
    .waitForFunction(
      () =>
        document.querySelector('.loading-actions') ||
        (globalThis.__water2dDev?.runtime?.status?.().phase === 'ready' &&
          !document.querySelector('.loading-view')),
      null,
      { timeout: waitMs, polling: 100 },
    )
    .catch(() => {});
  const seen = await page.evaluate(() => {
    const status = globalThis.__water2dDev?.runtime?.status?.();
    return {
      told: document.querySelector('.loading-panel h1')?.textContent ?? null,
      detail: document.querySelector('.loading-panel')?.innerText.replace(/\s+/g, ' ').slice(0, 260) ?? null,
      retry: !!document.querySelector('.loading-actions button'),
      phase: status?.phase ?? null,
      error: status?.error?.slice(0, 160),
    };
  });
  await context.close();
  const seconds = +((performance.now() - from) / 1000).toFixed(1),
    ok = kind === 'healthy' ? seen.phase === 'ready' && !seen.told : seen.retry;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${kind} (${seconds} s) ${JSON.stringify(seen)}`);
  return ok;
}
let failed = 0;
try {
  const queue = [...only];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let kind = queue.shift(); kind; kind = queue.shift()) failed += (await run(kind)) ? 0 : 1;
    }),
  );
} finally {
  await browser.close();
  release(lock, mission);
}
process.exit(failed ? 1 : 0);
