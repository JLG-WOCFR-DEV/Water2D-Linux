#!/usr/bin/env node
// A5 (Lot 5, docs/refonte-2026-10/roadmap-atelier-2026-12.md): verifies water sliding on the four outer vertical glass
// faces and joining the desk puddle:
//  1) Bit-for-bit GPU (apic/spillGlass.ts) vs CPU (spill/glass.ts) parity under Earth gravity (-9.81, foot-to-desk
//     transfer & overflow clamping) and inverted gravity (+9.81, upward slide), plus a mutant check;
//  2) Live `aquarium-table` (?spill=transfer): captures water on outer glass, slides into desk puddle, 0 conservation
//     residual across active + flight + table + glass + exited, and bit-exact rewind;
//  3) Visual verification from front AND seen from behind through the tank (wet outer cells change the picture, dry
//     glass unchanged), plus GPU step timing (budget <= 0.5 ms/frame).
//   node scripts/glass-water-check.mjs --base=http://127.0.0.1:4394
import { createServer } from 'vite';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? true];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4394';

const lock = defaultLockPath();
if (!acquire(lock, 'glass-water-check', { ttlMinutes: 15 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

/** Part 1: standalone GPU vs CPU bit-exact parity (and mutant check) on default 8-storage-buffer device. */
async function runParity(browser, wrong) {
  const server = await createServer({
    configFile: false,
    logLevel: 'error',
    cacheDir: 'node_modules/.vite-glass-water',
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
          if (!wrong || !id.includes('spillGlass.wgsl')) return null;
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
    return await page.evaluate(async () => {
      const [
        { SpillGlass },
        { aquariumTableScene },
        { tableSurface, createSurfaceState },
        { glassSurface, glassLaw, createGlassState, glassDeposit, glassStep, glassUnits },
        { createLedger },
      ] = await Promise.all([
        import('/src/next/liquid/apic/spillGlass.ts'),
        import('/src/next/content/scenes/aquariumTableScene.ts'),
        import('/src/next/liquid/spill/surface.ts'),
        import('/src/next/liquid/spill/glass.ts'),
        import('/src/next/liquid/spill/ledger.ts'),
      ]);
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('No WebGPU adapter');
      const device = await adapter.requestDevice(); // default 8 storage buffers
      const errors = [];
      device.onuncapturederror = (e) => errors.push(e.error.message.slice(0, 300));

      const DX = 0.0072,
        CELL = DX / 2,
        DT = 1 / 240;
      const scene = aquariumTableScene('large');
      const desk = tableSurface(scene, { cellMetres: CELL, marginMetres: 0.25, edge: 'open' }).value;
      const glass = glassSurface(scene, desk);
      const interleave = (mu, mv) => {
        const out = new Int32Array(mu.length * 2);
        for (let i = 0; i < mu.length; i++) {
          out[i * 2] = mu[i];
          out[i * 2 + 1] = mv[i];
        }
        return out;
      };
      const getBuf = async (buf) => {
        const staging = device.createBuffer({
          size: buf.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const enc = device.createCommandEncoder();
        enc.copyBufferToBuffer(buf, 0, staging, 0, buf.size);
        device.queue.submit([enc.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const copy = staging.getMappedRange().slice(0);
        staging.destroy();
        return copy;
      };
      const makeBuf = (data) => {
        const buf = device.createBuffer({
          size: data.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        });
        device.queue.writeBuffer(buf, 0, data);
        return buf;
      };

      const runCase = async (name, gravityY, setup, steps) => {
        const law = glassLaw({ dxMetres: DX, cellMetres: CELL, stepSeconds: DT, gravityY });
        let gA = createGlassState(glass);
        let gB = createGlassState(glass);
        const dState = createSurfaceState(desk);
        const initialUnits = setup(gA, dState);
        const gInit = glassUnits(gA);
        const dInit = dState.volume.reduce((s, v) => s + v, 0);
        const ledger = {
          ...createLedger(initialUnits),
          active: 0,
          films: gInit,
          table: dInit,
        };

        const countersInit = new Uint32Array(16);
        countersInit[1] = dInit;
        countersInit[13] = gInit;
        const deskBufs = {
          volume: makeBuf(dState.volume),
          momentum: makeBuf(interleave(dState.momentumU, dState.momentumV)),
          counters: makeBuf(countersInit),
        };
        const gpu = new SpillGlass(
          device,
          glass,
          law,
          0,
          DT,
          1 / 120,
          { originMetres: [0, 0, 0], dxMetres: DX },
          deskBufs,
        );
        await gpu.compile();
        device.queue.writeBuffer(gpu.volumeBuf, 0, gA.volume);
        device.queue.writeBuffer(gpu.momBuf, 0, interleave(gA.momentumU, gA.momentumV));

        let wrong = null;
        let toDeskTotal = 0;
        for (let step = 1; step <= steps && !wrong; step++) {
          toDeskTotal += glassStep(glass, gA, gB, dState, law, ledger);
          [gA, gB] = [gB, gA];
          const enc = device.createCommandEncoder();
          gpu.encodeStep(enc);
          device.queue.submit([enc.finish()]);
          if (step === steps || step % 30 === 0) {
            const [gvRaw, gmRaw, dvRaw, dmRaw, cRaw] = await Promise.all(
              [gpu.volumeBuf, gpu.momBuf, deskBufs.volume, deskBufs.momentum, deskBufs.counters].map(getBuf),
            );
            const gv = new Uint32Array(gvRaw);
            const gm = new Int32Array(gmRaw);
            const dv = new Uint32Array(dvRaw);
            const dm = new Int32Array(dmRaw);
            const c = new Uint32Array(cRaw);
            const gMom = interleave(gA.momentumU, gA.momentumV);
            const dMom = interleave(dState.momentumU, dState.momentumV);
            const gBad = gA.volume.findIndex(
              (v, i) => v !== gv[i] || gMom[i * 2] !== gm[i * 2] || gMom[i * 2 + 1] !== gm[i * 2 + 1],
            );
            const dBad = dState.volume.findIndex(
              (v, i) => v !== dv[i] || dMom[i * 2] !== dm[i * 2] || dMom[i * 2 + 1] !== dm[i * 2 + 1],
            );
            if (gBad >= 0) wrong = { step, where: 'glass', cell: gBad, cpu: gA.volume[gBad], gpu: gv[gBad] };
            else if (dBad >= 0) wrong = { step, where: 'desk', cell: dBad, cpu: dState.volume[dBad], gpu: dv[dBad] };
            else if (c[1] !== ledger.table || c[13] !== ledger.films || c[14] !== toDeskTotal) {
              wrong = { step, where: 'counters', gpu: [c[1], c[13], c[14]], cpu: [ledger.table, ledger.films, toDeskTotal] };
            }
          }
        }
        gpu.dispose();
        Object.values(deskBufs).forEach((b) => b.destroy());
        return { name, steps, toDeskTotal, filmsLeft: ledger.films, wrong };
      };

      const cases = [
        await runCase(
          'earth-slide-and-foot',
          -9.81,
          (g, d) => {
            const l = { ...createLedger(5120), active: 0, pending: 5120 };
            glassDeposit(glass, g, l, { face: 3, uLocal: 22, v: 22, units: 2048, vvMps: -0.05 });
            glassDeposit(glass, g, l, { face: 0, uLocal: 14, v: 18, units: 1024, vuMps: 0.1 });
            glassDeposit(glass, g, l, { face: 2, uLocal: 30, v: 1, units: 2048 });
            const foot = glass.footCells[glass.faceOffset[2] + 30];
            d.volume[foot] = 2 ** 20 - 200; // tests atomic desk capacity clamp
            return 5120 + d.volume[foot];
          },
          360,
        ),
        await runCase(
          'inverted-gravity',
          +9.81,
          (g) => {
            const l = { ...createLedger(2048), active: 0, pending: 2048 };
            glassDeposit(glass, g, l, { face: 1, uLocal: 16, v: 4, units: 2048 });
            return 2048;
          },
          240,
        ),
      ];
      return { errors, cases };
    });
  } finally {
    await page.close();
    await server.close();
  }
}

const browser = await launchHeadless();
try {
  const parity = await runParity(browser, null);
  const mutant = await runParity(browser, ['select(dv, -dv, gSign < 0)', 'select(-dv, dv, gSign < 0)']);
  const mutantCaught = mutant.errors.length === 0 && mutant.cases.every((c) => Boolean(c.wrong));

  // Part 2: live aquarium-table scene check (capture, slide, desk join, conservation, rewind, front & back visuals, perf).
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const liveErrors = [];
  page.on('console', (m) => m.type() === 'error' && liveErrors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => liveErrors.push(String(e).slice(0, 400)));

  await page.goto(`${base}/?calm=0&paused=1&dynamicScale=0&spill=transfer#/play/aquarium-table`);
  await page.waitForFunction(() => Boolean(globalThis.__water2dDev?.runtime?.sim), null, { timeout: 90_000 });

  const live = await page.evaluate(async () => {
    const { runtime, renderer } = globalThis.__water2dDev;
    const sim = runtime.sim;
    const device = sim.device;
    const UNITS_PER_PARTICLE = 1024;
    const hashU32 = (arr) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < arr.length; i++) h = Math.imul(h ^ arr[i], 0x01000193);
      return (h >>> 0).toString(16).padStart(8, '0');
    };
    let initialActive = 0;
    const inspect = async (label) => {
      const snap = await sim.snapshot();
      const tr = await sim.readSpillTransfer();
      const p = new Float32Array(snap.particles);
      let activeParticles = 0;
      for (let i = 0; i < sim.count; i++) if (p[i * 20 + 3] >= 0) activeParticles++;
      if (label === 't=0') initialActive = activeParticles;
      const tableUnits = tr.volume.reduce((s, v) => s + v, 0);
      const glassUnits = tr.glassVolume ? tr.glassVolume.reduce((s, v) => s + v, 0) : 0;
      const glassWetCells = tr.glassVolume ? tr.glassVolume.filter((v) => v > 0).length : 0;
      const residualUnits =
        initialActive * UNITS_PER_PARTICLE -
        (activeParticles * UNITS_PER_PARTICLE + tr.pooledFlightUnits + tableUnits + glassUnits + tr.exitedUnits);
      return {
        label,
        tick: sim.completedTicks,
        activeParticles,
        glassCapturedParticles: tr.glassCapturedParticles,
        glassUnits,
        glassToTableUnits: tr.glassToTableUnits,
        glassWetCells,
        tableUnits,
        residualUnits,
        countersOk:
          tr.glassUnits === glassUnits &&
          tr.glassUnits === tr.glassCapturedParticles * UNITS_PER_PARTICLE - tr.glassToTableUnits &&
          tr.tableUnits === tableUnits &&
          tr.tableUnits === tr.transferredParticles * UNITS_PER_PARTICLE + tr.glassToTableUnits - tr.runOffUnits,
        hash:
          hashU32(tr.volume) +
          hashU32(tr.momU) +
          hashU32(tr.momV) +
          (tr.glassVolume ? hashU32(tr.glassVolume) + hashU32(tr.glassMomU) + hashU32(tr.glassMomV) : ''),
      };
    };

    const to = async (seconds) => {
      while (sim.completedTicks < Math.round(seconds * 120)) {
        if (sim.completedTicks === 120) runtime.releaseBody('body-0');
        runtime.benchFrame(1);
        if (sim.completedTicks % 4 === 0) await device.queue.onSubmittedWorkDone();
      }
      await device.queue.onSubmittedWorkDone();
    };

    const checkpoints = [await inspect('t=0')];
    for (const sec of [1.5, 2.0, 3.0, 4.5]) {
      await to(sec);
      checkpoints.push(await inspect(`t=${sec}`));
    }

    // Rewind to t=2.0 and replay to t=4.5: must match bit-for-bit.
    const back = runtime.rewind(2.5);
    if (back && back.ok === false) throw new Error(back.detail);
    await device.queue.onSubmittedWorkDone();
    const rewound = await inspect('rewound@2');
    await to(4.5);
    const replayed = await inspect('replayed@4.5');

    // Visual check on front (+z) and back (looking through the tank from -z at +z outer pane):
    // Deposit a known clear streak on face 3 (+z) if already mostly drained, then compare with glass water on vs off.
    const glass = sim.spill.transfer.glass;
    const { nuZ, nuX, nuTotal, nv } = glass.surface;
    const savedVol = new Uint32Array(nuTotal * nv);
    {
      const st = device.createBuffer({
        size: glass.volumeBuf.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const enc = device.createCommandEncoder();
      enc.copyBufferToBuffer(glass.volumeBuf, 0, st, 0, glass.volumeBuf.size);
      device.queue.submit([enc.finish()]);
      await st.mapAsync(GPUMapMode.READ);
      savedVol.set(new Uint32Array(st.getMappedRange()));
      st.destroy();
    }
    const testVol = new Uint32Array(savedVol);
    const face3Start = 2 * nuZ + nuX;
    for (let v = 10; v <= 20; v++) {
      for (let u = Math.floor(nuX / 2) - 2; u <= Math.floor(nuX / 2) + 2; u++) {
        testVol[v * nuTotal + face3Start + u] = 1500;
      }
    }
    device.queue.writeBuffer(glass.volumeBuf, 0, testVol);

    const origView = sim.deskWaterView.bind(sim);
    const capture = async (withGlass) => {
      sim.deskWaterView = () => {
        const v = origView();
        return v ? { ...v, glass: withGlass ? v.glass : null } : v;
      };
      renderer.bloom = false;
      renderer.resetTemporal();
      renderer.restartFrameCount();
      const shot = await runtime.captureImage();
      if (!shot.ok) throw new Error(shot.detail);
      const bmp = await createImageBitmap(shot.value);
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      return ctx.getImageData(0, 0, bmp.width, bmp.height);
    };
    const diffCount = (a, b) => {
      let changed = 0;
      let maxDiff = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        const d = Math.max(
          Math.abs(a.data[i] - b.data[i]),
          Math.abs(a.data[i + 1] - b.data[i + 1]),
          Math.abs(a.data[i + 2] - b.data[i + 2]),
        );
        if (d > 2) changed++;
        if (d > maxDiff) maxDiff = d;
      }
      return { changed, maxDiff };
    };

    // Front view facing +z pane.
    Object.assign(runtime.camera, { yaw: 0, pitch: 0.15, distance: 0.45 });
    runtime.camera.target = [0, 0.055, 0.077];
    const front = diffCount(await capture(true), await capture(false));

    // Back view looking from -z through the tank toward +z outer pane.
    Object.assign(runtime.camera, { yaw: Math.PI, pitch: 0.15, distance: 0.55 });
    runtime.camera.target = [0, 0.055, 0.0];
    const backView = diffCount(await capture(true), await capture(false));

    // Restore original buffer and measure glass step GPU cost (wall time of 120 glass steps).
    device.queue.writeBuffer(glass.volumeBuf, 0, savedVol);
    sim.deskWaterView = origView;

    // Timing: 240 glass steps (120 frames x 2 substeps) with active water on the glass.
    device.queue.writeBuffer(glass.volumeBuf, 0, testVol);
    device.queue.writeBuffer(sim.spill.transfer.counters, 13 * 4, new Uint32Array([1500 * 55]));
    await device.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    {
      const enc = device.createCommandEncoder();
      for (let s = 0; s < 240; s++) glass.encodeStep(enc);
      device.queue.submit([enc.finish()]);
      await device.queue.onSubmittedWorkDone();
    }
    const glassStepMsPerFrame = +(((performance.now() - t0) / 120)).toFixed(4);

    return { checkpoints, rewound, replayed, front, backView, glassStepMsPerFrame };
  });

  const last = live.checkpoints.at(-1);
  const ok =
    parity.errors.length === 0 &&
    parity.cases.every((c) => !c.wrong) &&
    parity.cases[0].toDeskTotal > 2000 &&
    parity.cases[1].toDeskTotal === 0 &&
    mutantCaught &&
    liveErrors.length === 0 &&
    live.checkpoints.every((c) => c.residualUnits === 0 && c.countersOk) &&
    last.glassCapturedParticles > 0 &&
    last.glassToTableUnits > 0 &&
    live.rewound.residualUnits === 0 &&
    live.replayed.residualUnits === 0 &&
    live.replayed.hash === last.hash &&
    live.front.changed > 50 &&
    live.front.maxDiff > 10 &&
    live.backView.changed > 50 &&
    live.backView.maxDiff > 8 &&
    live.glassStepMsPerFrame <= 0.5;

  console.log(JSON.stringify({ parity, mutantCaught, liveErrors, live, ok }, null, 2));
  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
  release(lock, 'glass-water-check');
}
