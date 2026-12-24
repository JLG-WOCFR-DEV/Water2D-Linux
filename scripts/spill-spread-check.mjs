#!/usr/bin/env node
// A3a: the spilled water on the GPU (apic/spillSpread.ts, as the product encodes it) against its TypeScript law
// (spill/spread.ts):
//  1) equal cells, momenta and exits after every step, on dams, obstacles, full cells and an open edge;
//  2) the same comparison catches a shader with a wrong line (otherwise it would prove nothing);
//  3) 1, 5 and 10 mL for 10 000 steps on the real desk grid: no unit lost, centre within a cell, still at the end,
//     and a second run gives the same bits.
//   node scripts/spill-spread-check.mjs      about 30 seconds, no dev server to start
import { createServer } from 'vite';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const lock = defaultLockPath();
if (!acquire(lock, 'spill-spread-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

/** Serves the sources to one page; `wrong` swaps a piece of the shader on the way. */
async function onPage(browser, wrong, job) {
  const server = await createServer({
    configFile: false,
    logLevel: 'error',
    cacheDir: 'node_modules/.vite-spill-spread',
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'blank page',
        configureServer: ({ middlewares }) => {
          middlewares.use('/blank', (_, res) => {
            res.setHeader('content-type', 'text/html');
            res.end('<!doctype html><html><body></body></html>');
          });
        },
      },
      {
        name: 'wrong shader',
        transform(code, id) {
          if (!wrong || !id.includes('spillSpread.wgsl')) return null;
          if (!code.includes(wrong[0])) throw new Error('Mutation not found');
          return code.replace(wrong[0], wrong[1]);
        },
      },
    ],
  });
  await server.listen();
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/blank`);
    return await page.evaluate(inPage, job);
  } finally {
    await page.close();
    await server.close();
  }
}

async function inPage(job) {
  const [{ SpillSpread }, { spreadLaw, spreadStep }, { createSurfaceState, deposit }, { createLedger }] =
    await Promise.all([
      import('/src/next/liquid/apic/spillSpread.ts'),
      import('/src/next/liquid/spill/spread.ts'),
      import('/src/next/liquid/spill/surface.ts'),
      import('/src/next/liquid/spill/ledger.ts'),
    ]);
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice(); // the default 8 storage buffers must do
  const errors = [];
  device.onuncapturederror = (event) => errors.push(event.error.message.slice(0, 300));
  const DX = 0.0072,
    CELL = DX / 2;
  const law = spreadLaw({ dxMetres: DX, cellMetres: CELL, stepSeconds: 1 / 240, gravity: 9.81 });
  const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const surfaceOf = (dims, edge, isBlocked = () => false) => ({
    id: 'check',
    originMetres: [0, 0, 0],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    normal: [0, 1, 0],
    cellMetres: CELL,
    dims,
    blocked: Uint8Array.from({ length: dims[0] * dims[1] }, (_, i) =>
      isBlocked(i % dims[0], Math.floor(i / dims[0])) ? 1 : 0,
    ),
    edge,
  });
  const interleave = (state) => {
    const out = new Int32Array(state.volume.length * 2);
    for (let i = 0; i < state.volume.length; i++) {
      out[i * 2] = state.momentumU[i];
      out[i * 2 + 1] = state.momentumV[i];
    }
    return out;
  };
  const sumOf = (array) => array.reduce((sum, value) => sum + value, 0);
  async function onGpu(surface, state) {
    const make = (data) => {
      const buffer = device.createBuffer({
        size: data.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      });
      device.queue.writeBuffer(buffer, 0, data);
      return buffer;
    };
    const counters = new Uint32Array(16);
    counters[1] = sumOf(state.volume);
    const desk = {
      blocked: make(Uint32Array.from(surface.blocked)),
      volume: make(state.volume),
      momentum: make(interleave(state)),
      counters: make(counters),
    };
    const spread = new SpillSpread(device, surface, law, desk);
    await spread.compile();
    const get = async (buffer) => {
      const staging = device.createBuffer({
        size: buffer.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const copy = staging.getMappedRange().slice(0);
      staging.destroy();
      return copy;
    };
    return {
      steps(count) {
        const encoder = device.createCommandEncoder();
        for (let s = 0; s < count; s++) spread.encode(encoder);
        device.queue.submit([encoder.finish()]);
      },
      async read() {
        const [volume, momentum, counts] = await Promise.all(
          [desk.volume, desk.momentum, desk.counters].map(get),
        );
        return {
          volume: new Uint32Array(volume),
          momentum: new Int32Array(momentum),
          counts: new Uint32Array(counts),
        };
      },
      dispose() {
        spread.dispose();
        Object.values(desk).forEach((buffer) => buffer.destroy());
      },
    };
  }

  const same = [];
  if (job.equality) {
    const cases = {
      'pours and jets around boxes': () => {
        const surface = surfaceOf(
          [44, 36],
          'open',
          (u, v) => (u > 12 && u < 18 && v > 9 && v < 25) || (u === 30 && v !== 14),
        );
        const state = createSurfaceState(surface),
          draw = random(7);
        for (let k = 0; k < 90; k++) {
          const cell = [Math.floor(draw() * 44), Math.floor(draw() * 36)],
            i = cell[1] * 44 + cell[0];
          if (surface.blocked[i]) continue;
          const units = Math.floor(draw() ** 3 * 9000) + 1;
          state.volume[i] += units;
          state.momentumU[i] += Math.round((draw() - 0.5) * 2 * 1024 * units);
          state.momentumV[i] += Math.round((draw() - 0.5) * 2 * 1024 * units);
        }
        return [surface, state, 240];
      },
      'full cells': () => {
        const surface = surfaceOf([20, 18], 'open', (u, v) => u === 9 && v > 3);
        const state = createSurfaceState(surface),
          draw = random(11);
        for (let i = 0; i < 360; i++) {
          if (surface.blocked[i] || draw() < 0.2) continue;
          state.volume[i] = 2 ** 20 - Math.floor(draw() ** 6 * 2 ** 20);
          state.momentumU[i] = Math.round((draw() - 0.5) * 2 * 1024 * state.volume[i]);
          state.momentumV[i] = Math.round((draw() - 0.5) * 2 * 1024 * state.volume[i]);
        }
        return [surface, state, 120];
      },
      'an oblique landing in a walled tray': () => {
        const surface = surfaceOf([40, 40], 'closed');
        const state = createSurfaceState(surface),
          ledger = { ...createLedger(80000), active: 0, pending: 80000 };
        for (let k = 0; k < 40; k++)
          deposit(surface, state, ledger, {
            tick: 0,
            substep: 0,
            particle: k,
            units: 2000,
            uvMetres: [(12 + (k % 8)) * CELL, (14 + Math.floor(k / 8)) * CELL],
            velocityMPerSecond: [1.4, -0.6],
            consumed: false,
          });
        return [surface, state, 240];
      },
    };
    for (const [name, build] of Object.entries(cases)) {
      const [surface, start, steps] = build();
      const units = sumOf(start.volume),
        ledger = { ...createLedger(units), active: 0, table: units };
      const gpu = await onGpu(surface, start);
      let state = start,
        other = createSurfaceState(surface),
        wrong = null,
        step = 0;
      while (step < steps && !wrong) {
        spreadStep(surface, state, other, law, ledger);
        [state, other] = [other, state];
        gpu.steps(1);
        step++;
        const read = await gpu.read(),
          momentum = interleave(state);
        const cell = state.volume.findIndex(
          (v, i) =>
            v !== read.volume[i] ||
            momentum[i * 2] !== read.momentum[i * 2] ||
            momentum[i * 2 + 1] !== read.momentum[i * 2 + 1],
        );
        if (cell >= 0)
          wrong = {
            step,
            cell,
            cpu: [state.volume[cell], momentum[cell * 2], momentum[cell * 2 + 1]],
            gpu: [read.volume[cell], read.momentum[cell * 2], read.momentum[cell * 2 + 1]],
          };
        else if (
          read.counts[1] !== ledger.table ||
          read.counts[3] !== ledger.exited ||
          read.counts[12] !== ledger.exited
        )
          wrong = { step, counts: [...read.counts], ledger };
      }
      gpu.dispose();
      same.push({
        name,
        steps: step,
        wet: state.volume.filter(Boolean).length,
        exited: ledger.exited,
        wrong,
      });
    }
  }

  const long = [];
  for (const ml of job.long) {
    const dims = [256, 236],
      surface = surfaceOf(dims, 'open'),
      centre = [120, 110];
    const start = createSurfaceState(surface),
      radius = 2.3 * Math.cbrt(ml), // a blob about as high as wide
      at = [];
    for (let v = -9; v <= 9; v++)
      for (let u = -9; u <= 9; u++) if (Math.hypot(u, v) <= radius) at.push([u, v]);
    const each = Math.round((219_479 * ml) / 10 / at.length);
    for (const [u, v] of at) start.volume[(centre[1] + v) * dims[0] + centre[0] + u] = each;
    const units = each * at.length;
    const look = ({ volume, momentum }) => {
      let wet = 0,
        u = 0,
        v = 0,
        top = 0,
        fastest = 0;
      volume.forEach((held, i) => {
        if (!held) return;
        wet++;
        u += held * (i % dims[0]);
        v += held * Math.floor(i / dims[0]);
        top = Math.max(top, held);
        fastest = Math.max(fastest, Math.hypot(momentum[i * 2], momentum[i * 2 + 1]) / held / 256);
      });
      return {
        cm2: +(wet * CELL * CELL * 1e4).toFixed(1),
        offCentre: +Math.hypot(u / units - centre[0], v / units - centre[1]).toFixed(3),
        topMm: +(((top * DX ** 3) / 8 / 1024 / CELL ** 2) * 1e3).toFixed(2),
        fastestMmPerS: +(fastest * 1e3).toFixed(2),
      };
    };
    const runs = [];
    for (let run = 0; run < 2; run++) {
      const gpu = await onGpu(surface, start);
      let before = null,
        last = null;
      const ages = [];
      for (const steps of [120, 720, 9160]) {
        for (let left = steps; left > 0; left -= 40) {
          gpu.steps(Math.min(40, left));
          if (left % 400 === 0) await device.queue.onSubmittedWorkDone();
        }
        before = last;
        last = await gpu.read();
        ages.push(look(last));
      }
      gpu.steps(240);
      const later = await gpu.read();
      runs.push({
        ages,
        lost: units - sumOf(later.volume) - later.counts[3],
        exited: later.counts[3],
        // Over the last second: cells gained or dried, and water that changed cell.
        cellsChanged: later.volume.filter((held, i) => !held !== !last.volume[i]).length,
        moved: sumOf(later.volume.map((held, i) => Math.abs(held - last.volume[i]))),
        bits:
          [...later.volume, ...later.momentum].reduce((h, x) => Math.imul(h ^ x, 0x01000193), 0x811c9dc5) >>>
          0,
      });
      gpu.dispose();
    }
    long.push({ ml, ...runs[0], sameBits: runs[0].bits === runs[1].bits });
  }
  return { errors, same, long };
}

const browser = await launchHeadless();
try {
  const report = await onPage(browser, null, { equality: true, long: [1, 5, 10] });
  // The smoothing of the level rounded down.
  const mutant = await onPage(browser, ['smoothing.y != 0u && ', 'false && '], { equality: true, long: [] });
  const caught = mutant.errors.length === 0 && mutant.same.every((one) => one.wrong);
  console.log(JSON.stringify({ ...report, mutantCaught: caught }, null, 1));
  const ok =
    report.errors.length === 0 &&
    report.same.every((one) => !one.wrong && one.wet > 0) &&
    report.same.some((one) => one.exited > 0) &&
    report.long.every(
      (one) =>
        one.lost === 0 &&
        one.exited === 0 &&
        one.sameBits &&
        one.cellsChanged === 0 &&
        one.ages.at(-1).offCentre < 1,
    ) &&
    caught;
  console.log(ok ? 'OK' : 'FAILED');
  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
  release(lock, 'spill-spread-check');
}
