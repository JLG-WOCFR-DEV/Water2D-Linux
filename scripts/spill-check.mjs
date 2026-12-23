#!/usr/bin/env node
// Lot 2 of the spilled water (docs/refonte-2026-10/journal/opus-eau-surfaces.md): checks the observer of the wide pilot
// on the live solver. Development server only (`globalThis.__water2dDev`), headless, under the GPU lock, a minute a case.
//   node scripts/spill-check.mjs --base=http://127.0.0.1:4394 --case=impact|coin-droit|coin-gauche|bord|lent|suinte|rewind|all
//     [--until=9] [--no-bits]
// For each case: the solver's bits with the observer and with `?spill=off` at every reading, the GPU's classification
// against spill/impacts.ts for every particle of the last substep, and the totals. `suinte` (S1): the pebble lowered at
// 2 cm/s leaves the water 3 mm under the brim; less than 1 mL may cross it in 14 s (28 mL in 10 s before the fix).
import { chromium } from 'playwright';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? true];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4394';
const CASES = {
  impact: { until: 9 },
  'coin-droit': { until: 4, place: [0.058, 0.2, 0.022] },
  'coin-gauche': { until: 4, place: [-0.058, 0.2, 0.022] },
  bord: { until: 4, place: [0.115, 0.2, 0.02] },
  lent: { until: 8, slow: true },
  suinte: { until: 14, slow: true, maxOutsideMl: 1 },
  rewind: { until: 4, rewind: true },
};
const names = !args.case || args.case === 'all' ? Object.keys(CASES) : String(args.case).split(',');
for (const name of names) if (!CASES[name]) throw new Error(`Unknown case ${name}`);

/** In the page: one case from its first tick, read every second and at the moments of the first landings. */
async function play({ until, place, slow, rewind }) {
  const { runtime } = globalThis.__water2dDev,
    sim = runtime.sim;
  const { originMetres: o, dxMetres: dx } = sim.layout;
  const { firstHit, unpackHit, SPILL_COUNTERS } = await import('/src/next/liquid/spill/impacts.ts');
  const observer = sim.spill?.observer ?? null;
  const hash = (...buffers) => {
    let h = 0x811c9dc5;
    for (const buffer of buffers)
      for (const word of new Uint32Array(buffer)) h = Math.imul(h ^ word, 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  const copy = async (buffer) => {
    const staging = sim.device.createBuffer({ size: buffer.size, usage: 9 }),
      encoder = sim.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
    sim.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(1);
    const out = staging.getMappedRange().slice(0);
    staging.destroy();
    return out;
  };
  const readings = [],
    mismatches = [];
  const look = async () => {
    const state = await sim.snapshot();
    const row = { tick: sim.completedTicks, state: hash(state.particles, state.bodies) };
    if (observer) {
      const spill = await sim.readSpill(),
        traced = new Float32Array(await copy(observer.traced));
      const words = new Uint32Array(spill.records),
        floats = new Float32Array(spill.records);
      let hits = 0,
        wrong = 0,
        edge = 0;
      for (let i = 0; i < sim.count; i++) {
        const t = i * 16;
        if (row.tick === spill.sinceTick || !(traced[t + 3] >= 0)) continue; // nothing traced before the first substep
        const a = [traced[t + 7], traced[t + 8], traced[t + 9]],
          b = [traced[t], traced[t + 1], traced[t + 2]];
        const cpu = firstHit(observer.geometry, a, b),
          gpu = unpackHit(words[t], words[t] ? floats[t + 1] : 1);
        if (cpu.kind !== 'none') hits++;
        // The last bit of a float may put the end of a path on either side of a skin, or of « already in contact ».
        const atTheEnd =
          (cpu.kind === 'none' || gpu.kind === 'none') && Math.min(cpu.fraction, gpu.fraction) > 1 - 1e-4;
        const justTouching =
          cpu.kind === gpu.kind &&
          cpu.resting !== gpu.resting &&
          Math.abs(cpu.fraction - gpu.fraction) < 1e-3;
        // A path almost along a pane crosses it over a few float steps: where it does is known no better than one step.
        const alongTheFace = () => {
          const same = (h) => h.kind === gpu.kind && h.surface === gpu.surface && h.face === gpu.face;
          if (!same(cpu) || cpu.resting !== gpu.resting) return false;
          return [0, 1, 2].some((k) => {
            const step = 2 ** (Math.floor(Math.log2(Math.max(1, Math.abs(a[k])))) - 23);
            const shares = [-step, step].map((d) => {
              const moved = (p) => p.map((x, axis) => (axis === k ? x + d : x));
              const hit = firstHit(observer.geometry, moved(a), moved(b));
              return same(hit) ? hit.fraction : cpu.fraction;
            });
            return gpu.fraction >= Math.min(...shares) && gpu.fraction <= Math.max(...shares);
          });
        };
        if (atTheEnd && cpu.kind !== gpu.kind) edge++;
        else if (justTouching) edge++;
        else if (
          cpu.kind !== gpu.kind ||
          cpu.surface !== gpu.surface ||
          cpu.face !== gpu.face ||
          cpu.resting !== gpu.resting ||
          // The same point to a thousandth of a cell: the share itself means little on a path of no length.
          Math.abs(cpu.fraction - gpu.fraction) * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 1e-3
        ) {
          if (alongTheFace()) {
            edge++;
            continue;
          }
          wrong++;
          if (mismatches.length < 12) mismatches.push({ tick: row.tick, i, a, b, cpu, gpu });
        }
      }
      // Outside water within two cells of the floor (the band the bench calls « table »), and how much of it has landed.
      const p = new Float32Array(state.particles),
        g = observer.geometry,
        band = { water: 0, landed: 0 },
        columns = new Map();
      let outside = 0,
        flying = 0;
      for (let i = 0; i < sim.count; i++) {
        const x = p[i * 20],
          y = p[i * 20 + 1],
          z = p[i * 20 + 2];
        if (!(p[i * 20 + 3] >= 0)) continue;
        if (x >= g.outerLo[0] && x <= g.outerHi[0] && z >= g.outerLo[2] && z <= g.outerHi[2]) continue;
        outside++;
        const landed = words[i * 16 + 8] > 0 && (words[i * 16 + 9] & 15) === 1;
        if (!landed) flying++;
        if (y < g.domainLo[1] + 2) {
          band.water++;
          if (landed) band.landed++;
        }
        const key = Math.floor(x) * 4096 + Math.floor(z);
        columns.set(key, (columns.get(key) ?? 0) + 1);
      }
      Object.assign(row, {
        hits,
        wrong,
        edge,
        outside,
        flying,
        band,
        // Where a thin sheet would be wrong: columns deeper than one cell of water.
        deepColumns: [...columns.values()].filter((n) => n > 8).length,
        columns: columns.size,
        deepestMm: +((Math.max(0, ...columns.values()) * dx * 1000) / 8).toFixed(1),
        sinceTick: spill.sinceTick,
        counts: Object.fromEntries(SPILL_COUNTERS.map((k) => [k, spill.counts[k]])),
      });
    }
    readings.push(row);
  };
  const to = async (seconds) => {
    while (sim.completedTicks < Math.round(seconds * 120)) {
      const tick = sim.completedTicks;
      if (place && tick < 120) await sim.updateBody(0, { grabMetres: place });
      if (!slow && tick === 120) runtime.releaseBody('body-0');
      if (slow) {
        const done = sim.updateBody(0, {
          grabMetres: [0.05, Math.max(0.04, 0.16 - (0.02 * tick) / 120), 0.02],
        });
        if (done instanceof Promise) await done;
      }
      runtime.benchFrame(1);
      if (tick % 4 === 0) await sim.device.queue.onSubmittedWorkDone();
    }
  };
  await look();
  for (const at of [1, 1.5, 2, 3, 4, 6, 8, 9, 11, 14].filter((t) => t <= until)) {
    await to(at);
    await look();
  }
  let rewound = null;
  if (rewind) {
    const before = readings.at(-1);
    const back = runtime.rewind(2);
    if (back && back.ok === false) throw new Error(back.detail);
    await look();
    const middle = readings.at(-1);
    await to(until);
    await look();
    rewound = { to: middle.tick, sinceTick: middle.sinceTick, same: readings.at(-1).state === before.state };
  }
  return { litres: dx ** 3 / 8, origin: o[0], readings, mismatches, rewound };
}

const lock = defaultLockPath();
if (!acquire(lock, 'spill-check', { ttlMinutes: 20 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
let failed = false;
const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ],
});
try {
  for (const name of names) {
    const options = { ...CASES[name], ...(args.until ? { until: Number(args.until) } : {}) };
    const runs = [];
    for (const spill of args['no-bits'] ? ['on'] : ['on', 'off']) {
      const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
      page.on('pageerror', (error) => errors.push(String(error).slice(0, 400)));
      await page.goto(
        `${base}/?calm=0&paused=1&dynamicScale=0&spill=${spill === 'off' ? 'off' : 'observe'}#/play/aquarium-table`,
      );
      await page.waitForFunction(
        () =>
          globalThis.__water2dDev?.runtime?.status?.().phase === 'ready' &&
          globalThis.__water2dDev.runtime.timeControl?.paused,
        undefined,
        { timeout: 90_000 },
      );
      runs.push({ ...(await page.evaluate(play, options)), errors });
      await page.close();
    }
    const [on, off] = runs;
    for (const row of on.readings) {
      const { counts, ...rest } = row;
      console.log(name, JSON.stringify(rest), JSON.stringify(counts ?? {}));
    }
    const apart = off ? on.readings.findIndex((row, i) => row.state !== off.readings[i].state) : -1;
    const wrong = on.readings.reduce((sum, row) => sum + (row.wrong ?? 0), 0),
      leaks = on.readings.at(-1).counts?.throughWall ?? null;
    const outsideMl = on.readings.at(-1).outside * on.litres * 1e6;
    const dry = outsideMl < (options.maxOutsideMl ?? Infinity);
    const ok = dry && apart < 0 && wrong === 0 && leaks === 0 && runs.every((run) => run.errors.length === 0);
    failed ||= !ok;
    console.log(
      name,
      ok ? 'OK' : 'ECHEC',
      JSON.stringify({
        sameBits: off ? (apart < 0 ? true : `tick ${on.readings[apart].tick}`) : null,
        wrong,
        edge: on.readings.reduce((sum, row) => sum + (row.edge ?? 0), 0),
        compared: on.readings.reduce((sum, row) => sum + (row.hits ?? 0), 0),
        leaks,
        outsideMl: +outsideMl.toFixed(1),
        rewound: on.rewound,
        mismatches: on.mismatches,
        errors: runs.flatMap((run) => run.errors),
      }),
    );
  }
} finally {
  await browser.close();
  release(lock, 'spill-check');
}
process.exit(failed ? 1 : 0);
