#!/usr/bin/env node
// A1 (Lot 3, docs/refonte-2026-10/roadmap-atelier-2026-12.md): verifies conservative GPU particle-to-table transfer
// on the live wide pilot (`?spill=transfer`), independently recounting active particles, table cell units, blocked
// cells, and exited units at every checkpoint, plus a rewind + replay check.
//   node scripts/spill-transfer-check.mjs --base=http://127.0.0.1:4399
import { chromium } from 'playwright';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? true];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4399';

const lock = defaultLockPath();
if (!acquire(lock, 'spill-transfer-check', { ttlMinutes: 15 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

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
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));

  await page.goto(`${base}/?calm=0&paused=1&dynamicScale=0&spill=transfer#/play/aquarium-table`);
  await page.waitForFunction(() => Boolean(globalThis.__water2dDev?.runtime?.sim), undefined, { timeout: 90_000 });

  const report = await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev;
    const sim = runtime.sim;
    const UNITS_PER_PARTICLE = 1024;
    const dx = sim.layout.dxMetres;
    const mlPerParticle = (dx ** 3 / 8) * 1e6;

    const hashU32 = (arr) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < arr.length; i++) h = Math.imul(h ^ arr[i], 0x01000193);
      return (h >>> 0).toString(16).padStart(8, '0');
    };

    let initialActive = 0;
    const inspect = async (label) => {
      const snap = await sim.snapshot();
      const tr = await sim.readSpillTransfer();
      if (!tr) throw new Error('readSpillTransfer() returned null in transfer mode');
      const p = new Float32Array(snap.particles);
      let activeParticles = 0;
      for (let i = 0; i < sim.count; i++) {
        if (p[i * 20 + 3] >= 0) activeParticles++;
      }
      if (label === 't=0') initialActive = activeParticles;

      let tableUnitsFromCells = 0;
      let blockedUnits = 0;
      let wetCells = 0;
      let maxCellUnits = 0;
      for (let c = 0; c < tr.volume.length; c++) {
        const u = tr.volume[c];
        if (u > 0) {
          wetCells++;
          tableUnitsFromCells += u;
          if (u > maxCellUnits) maxCellUnits = u;
          if (tr.blocked[c] !== 0) blockedUnits += u;
        }
      }
      let glassUnitsFromCells = 0;
      let glassWetCells = 0;
      if (tr.glassVolume) {
        for (let c = 0; c < tr.glassVolume.length; c++) {
          const u = tr.glassVolume[c];
          if (u > 0) {
            glassWetCells++;
            glassUnitsFromCells += u;
          }
        }
      }
      const initialUnits = initialActive * UNITS_PER_PARTICLE;
      const activeUnits = activeParticles * UNITS_PER_PARTICLE;
      const totalAccounted =
        activeUnits + tr.pooledFlightUnits + tableUnitsFromCells + glassUnitsFromCells + tr.exitedUnits;
      const residualUnits = initialUnits - totalAccounted;
      return {
        label,
        tick: sim.completedTicks,
        initialActive,
        activeParticles,
        activeFlightParticles: tr.activeFlightParticles,
        transferredParticles: tr.transferredParticles,
        glassCapturedParticles: tr.glassCapturedParticles,
        glassUnitsFromCells,
        glassToTableUnits: tr.glassToTableUnits,
        glassWetCells,
        deskLandedParticles: tr.deskLandedParticles,
        exitedParticles: tr.exitedParticles,
        tableUnitsFromCells,
        tableUnitsCounterMatch:
          tr.tableUnits === tableUnitsFromCells &&
          tr.tableUnits === tr.transferredParticles * UNITS_PER_PARTICLE + tr.glassToTableUnits - tr.runOffUnits,
        glassUnitsCounterMatch:
          tr.glassUnits === glassUnitsFromCells &&
          tr.glassUnits === tr.glassCapturedParticles * UNITS_PER_PARTICLE - tr.glassToTableUnits,
        flightCounterMatch:
          tr.activeFlightUnits === tr.activeFlightParticles * UNITS_PER_PARTICLE &&
          tr.pooledFlightUnits === tr.activeFlightUnits,
        exitedCounterMatch: tr.exitedUnits === tr.exitedParticles * UNITS_PER_PARTICLE + tr.runOffUnits,
        tableMl: +(tr.transferredParticles * mlPerParticle).toFixed(2),
        deskMl: +(tr.deskLandedParticles * mlPerParticle).toFixed(2),
        exitedMl: +(tr.exitedParticles * mlPerParticle).toFixed(2),
        wetCells,
        maxCellUnits,
        blockedUnits,
        refusedCapacity: tr.refusedCapacity,
        refusedBlocked: tr.refusedBlocked,
        residualUnits,
        volumeHash: hashU32(tr.volume),
        momentumHash: hashU32(tr.momU) + hashU32(tr.momV),
        glassHash: tr.glassVolume
          ? hashU32(tr.glassVolume) + hashU32(tr.glassMomU) + hashU32(tr.glassMomV)
          : '',
      };
    };

    const to = async (seconds) => {
      while (sim.completedTicks < Math.round(seconds * 120)) {
        const tick = sim.completedTicks;
        if (tick === 120) runtime.releaseBody('body-0');
        runtime.benchFrame(1);
        if (tick % 4 === 0) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };

    const checkpoints = [];
    checkpoints.push(await inspect('t=0'));
    for (const sec of [1, 1.5, 2, 3, 4]) {
      await to(sec);
      checkpoints.push(await inspect(`t=${sec}`));
    }

    // Rewind to t=2 and replay to t=4 (note: surface restarts from checkpoint tick on rewind in A1)
    const back = runtime.rewind(2);
    if (back && back.ok === false) throw new Error(back.detail);
    await sim.device.queue.onSubmittedWorkDone();
    const afterRewind = await inspect('rewound@2');
    await to(4);
    const afterReplay = await inspect('replayed@4');

    return { checkpoints, afterRewind, afterReplay };
  });

  console.log(JSON.stringify({ errors, ...report }, null, 2));
  const last = report.checkpoints.at(-1);
  const ok =
    errors.length === 0 &&
    report.checkpoints.every(
      (c) =>
        c.residualUnits === 0 &&
        c.blockedUnits === 0 &&
        c.tableUnitsCounterMatch &&
        c.glassUnitsCounterMatch &&
        c.flightCounterMatch &&
        c.exitedCounterMatch &&
        c.refusedCapacity === 0,
    ) &&
    last.transferredParticles > 500 &&
    last.deskLandedParticles > 100 &&
    last.wetCells > 50 &&
    report.afterRewind.residualUnits === 0 &&
    report.afterReplay.residualUnits === 0 &&
    report.afterReplay.volumeHash === last.volumeHash &&
    report.afterReplay.momentumHash === last.momentumHash &&
    report.afterReplay.glassHash === last.glassHash;
  if (!ok) process.exit(1);
} finally {
  await browser.close();
  release(lock, 'spill-transfer-check');
}
