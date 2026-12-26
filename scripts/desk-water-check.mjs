#!/usr/bin/env node
// G1a: the water drawn on the desk is the water counted there. On the live wide pilot, seen from above, the same frame is
// taken with and without that water, and every cell of the desk grid is looked up in the picture:
//   - a cell that holds water changes the picture at its centre, a cell away from any water, on the desk or on its way
//     down in front of it, nor behind a drop of the tank's own spray, a lens that shows the puddle beside it, leaves it
//     as it was to one level of 255 (the bloom, which spreads the puddle's highlights around them, is switched off for
//     the pictures);
//   - a cell the water has left (A3b) stays darker than dry wood while it dries, never lighter;
//   - in flight, the drops' list holds one more drop per flight counted;
//   - after a rewind the desk is, bit for bit, the one of the first pass.
// --mutant draws the water three cells off: the check must then fail.
//   node scripts/desk-water-check.mjs --base=http://127.0.0.1:4394      about 30 seconds
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4394';
const lock = defaultLockPath();
if (!acquire(lock, 'desk-water-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
  await page.goto(`${base}/?calm=0&paused=1&dynamicScale=0&spill=transfer#/play/aquarium-table`);
  await page.waitForFunction(() => Boolean(globalThis.__water2dDev?.runtime?.sim), null, { timeout: 90000 });
  const report = await page.evaluate(async (mutant) => {
    const { runtime, renderer } = globalThis.__water2dDev,
      sim = runtime.sim,
      device = sim.device,
      { shownAcross } = await import('/src/next/liquid/shownGlass.ts');
    const view = sim.deskWaterView.bind(sim);
    const real = () => {
      const water = view();
      if (!mutant || !water) return water;
      return {
        ...water,
        originMetres: [water.originMetres[0] + 3 * water.cellMetres, water.originMetres[1]],
      };
    };
    const picture = async (shown) => {
      sim.deskWaterView = shown ? real : () => null;
      renderer.bloom = false; // the runtime sets it again with every frame
      // Two pictures of one frame differ by the smoothing over time and the noise of each frame: both start over.
      renderer.resetTemporal();
      renderer.restartFrameCount();
      const shot = await runtime.captureImage();
      if (!shot.ok) throw new Error(shot.detail);
      const bitmap = await createImageBitmap(shot.value),
        canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
        context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const staging = device.createBuffer({
        size: 80 + renderer.dropParticles.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(renderer.jetDraw, 0, staging, 0, 80);
      encoder.copyBufferToBuffer(renderer.dropParticles, 0, staging, 80, renderer.dropParticles.size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const read = staging.getMappedRange(),
        drops = new Uint32Array(read, 0, 20)[13],
        listed = new Float32Array(read.slice(80, 80 + 32 * drops)); // centre, fade, velocity, number
      staging.destroy();
      return { drops, listed, image: context.getImageData(0, 0, bitmap.width, bitmap.height) };
    };
    const to = async (seconds) => {
      sim.deskWaterView = real;
      while (sim.completedTicks < Math.round(seconds * 120)) {
        if (sim.completedTicks === 120) runtime.releaseBody('body-0');
        runtime.benchFrame(1);
        if (sim.completedTicks % 4 === 0) await device.queue.onSubmittedWorkDone();
      }
      await device.queue.onSubmittedWorkDone();
    };
    const above = () => {
      Object.assign(runtime.camera, { yaw: 0, pitch: 1.5, distance: 1.25 });
      runtime.camera.target = [0, 0, 0];
    };
    above();
    // The drops on their way: as many more in the list as there are flights.
    await to(1.5);
    const flying = (await sim.readSpillTransfer()).activeFlightParticles,
      listed = (await picture(true)).drops - (await picture(false)).drops;
    /** Where the drops still in the air are drawn. */
    const dropsInAir = async (project) => {
      const pool = sim.spill.transfer.flightsBuf,
        staging = device.createBuffer({
          size: pool.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(pool, 0, staging, 0, pool.size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const at = new Float32Array(staging.getMappedRange().slice(0)),
        units = new Uint32Array(at.buffer),
        drops = [];
      staging.destroy();
      for (let i = 0; i < at.length; i += 8)
        if (units[i + 3] > 0) drops.push(project([at[i], at[i + 1], at[i + 2], 1]));
      return drops;
    };
    /** How damp the wood of each cell is, 0 to 32767 (spillGlow.wgsl). */
    const dampness = async () => {
      const { shown } = sim.spill.transfer ?? sim.spill,
        staging = device.createBuffer({
          size: shown.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(shown, 0, staging, 0, shown.size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const damp = new Uint32Array(staging.getMappedRange().slice(0)).map((bits) => (bits >> 1) & 32767);
      staging.destroy();
      return damp;
    };
    const compare = async (seconds) => {
      await to(seconds);
      above();
      const damp = await dampness();
      const desk = await sim.readSpillTransfer(),
        [nu, nv] = desk.dims;
      const { width, height } = runtime.size,
        m = runtime.camera.matrices(width / height, 0.01, 20);
      const apply = (matrix, p) =>
        [0, 1, 2, 3].map((row) =>
          p.reduce((sum, value, column) => sum + matrix[column * 4 + row] * value, 0),
        );
      const [{ image: shown }, { image: hidden, listed: spray }] = [
        await picture(true),
        await picture(false),
      ];
      const difference = (x, y) => {
        const at = (y * width + x) * 4;
        return Math.max(...[0, 1, 2].map((k) => Math.abs(shown.data[at + k] - hidden.data[at + k])));
      };
      /** Levels the desk's water adds to a pixel, all three colours together. */
      const added = (x, y) => {
        const at = (y * width + x) * 4;
        return [0, 1, 2].reduce((sum, k) => sum + shown.data[at + k] - hidden.data[at + k], 0);
      };
      // Beside the aquarium the water is drawn against a pane thinner than the solver's (liquid/shownGlass.ts).
      const project = ([x, y, z, w]) => {
        const p = [shownAcross(x, 0, renderer.glassMap), y, shownAcross(z, 1, renderer.glassMap), w],
          clip = apply(m.proj, apply(m.view, p));
        return [(clip[0] / clip[3] / 2 + 0.5) * width, (0.5 - clip[1] / clip[3] / 2) * height];
      };
      const drops = await dropsInAir(project);
      // The tank's own drops, each a streak along its path; they are listed where they are drawn.
      const onScreen = (x, y, z) => {
        const clip = apply(m.proj, apply(m.view, [x, y, z, 1]));
        return [(clip[0] / clip[3] / 2 + 0.5) * width, (0.5 - clip[1] / clip[3] / 2) * height];
      };
      const EXPOSURE = 1 / 60; // 08-splashes.wgsl DROP_EXPOSURE
      const streaks = [];
      for (let i = 0; i < spray.length; i += 8) {
        const end = (s) => onScreen(...[0, 1, 2].map((k) => spray[i + k] + s * EXPOSURE * spray[i + 4 + k]));
        streaks.push([end(-0.5), end(0.5)]);
      }
      const behindSpray = (x, y) =>
        streaks.some(([[ax, ay], [bx, by]]) => {
          const [dx, dy] = [bx - ax, by - ay],
            t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(ax + t * dx - x, ay + t * dy - y) < 12;
        });
      const count = {
        wet: 0,
        wetSeen: 0,
        dry: 0,
        dryChanged: 0,
        damp: 0,
        dampDarker: 0,
        dampLighter: 0,
        behindSpray: 0,
      };
      const missed = [],
        changed = [],
        cells = [];
      for (let v = 0; v < nv; v++)
        for (let u = 0; u < nu; u++) {
          const p = [
            desk.originMetres[0] + (u + 0.5) * desk.cellMetres,
            0,
            desk.originMetres[1] + (v + 0.5) * desk.cellMetres,
            1,
          ];
          if (Math.abs(p[0]) < 0.25 && Math.abs(p[2]) < 0.22) continue; // the tray, its rims and the glass above it
          const [x, y] = project(p).map(Math.floor);
          if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue;
          cells.push((y * width + x) * 4);
          let near = 0,
            nearDamp = 0;
          for (let dv = -2; dv <= 2; dv++)
            for (let du = -2; du <= 2; du++)
              if (u + du >= 0 && v + dv >= 0 && u + du < nu && v + dv < nv) {
                near += desk.volume[(v + dv) * nu + u + du];
                nearDamp += damp[(v + dv) * nu + u + du];
              }
          const held = desk.volume[v * nu + u];
          if (held > 60) {
            count.wet++;
            if (difference(x, y) > 0) count.wetSeen++;
            else if (missed.length < 5) missed.push([u, v, held]);
          } else if (!near && !drops.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 12)) {
            if (behindSpray(x, y)) {
              count.behindSpray++;
              continue;
            }
            if (nearDamp) {
              // Its own cell damp, not only a neighbour's: the stain's rounded outline may leave the centre dry.
              if (damp[v * nu + u] > 8000) {
                count.damp++;
                if (added(x, y) < 0) count.dampDarker++;
                if (added(x, y) > 3) count.dampLighter++;
              }
              continue;
            }
            count.dry++;
            if (difference(x, y) > 1) {
              count.dryChanged++;
              if (changed.length < 5) changed.push([u, v, difference(x, y)]);
            }
          }
        }
      return {
        seconds,
        ...count,
        missed,
        changed,
        seen: cells.map((at) => [0, 1, 2].map((k) => shown.data[at + k])),
      };
    };
    const { seen: first, ...early } = await compare(2.5);
    const { seen: _, ...late } = await compare(5);
    const back = runtime.rewind(3);
    if (back && back.ok === false) throw new Error(back.detail);
    const landed = sim.completedTicks;
    const { seen: again } = await compare(2.5);
    const away = first.map((colour, i) =>
      Math.max(...colour.map((value, k) => Math.abs(value - again[i][k]))),
    );
    const afterRewind = {
      landed,
      ticks: sim.completedTicks,
      cells: away.length,
      changed: away.filter((d) => d > 0).length,
      most: Math.max(...away.filter(Number.isFinite)),
    };
    return { flying, listed, early, late, afterRewind };
  }, process.argv.includes('--mutant'));
  console.log(JSON.stringify({ errors, ...report }, null, 1));
  const ok =
    errors.length === 0 &&
    report.flying > 20 &&
    report.listed === report.flying &&
    [report.early, report.late].every(
      (c) => c.wet > 500 && c.wetSeen >= 0.98 * c.wet && c.dry > 10000 && c.dryChanged === 0,
    ) &&
    report.late.damp > 20 &&
    report.late.dampDarker >= 0.9 * report.late.damp &&
    report.late.dampLighter === 0 &&
    report.afterRewind.landed < report.afterRewind.ticks &&
    report.afterRewind.changed === 0;
  console.log(ok ? 'OK' : 'FAILED');
  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
  release(lock, 'desk-water-check');
}
