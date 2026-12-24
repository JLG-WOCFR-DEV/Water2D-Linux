#!/usr/bin/env node
// S2, S3, V3 (docs/refonte-2026-10/journal/opus-eau-surfaces.md): the table aquarium with a pebble in it, before the water
// calms (`?calm=0`). Development server only, headless, under the GPU lock, about five minutes; `--cases=brim,half`
// runs some of them.
//   node scripts/still-tank-check.mjs --base=http://127.0.0.1:4394
//   brim    the pebble lowered at 4 cm/s and held, water at the brim: nothing in the tank may pass 0.2 m/s from 8 to 24 s
//           (a jet left the corner at 4 m/s), and the drawn surface stays flat;
//   pocket  the pebble let go beside a pane: no voxel may be drawn dry under the surface (an air pocket hung there);
//   half    the pebble held half out of the water: the slosh must not grow by itself (it reached 25 mm/s);
//   drop    the pebble dropped in the middle, High quality: 8 s later the slosh has died (it went on at 45 mm/s for ever);
//   high    `brim` at the High quality, where every surface trembled, and the fine ripples wove a pattern over it.
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { launchHeadless } from './headless-gpu.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4394';
const LIMITS = { fastest: 0.2, bumpsMm: 0.8, dryVoxels: 0, sloshMmPerS: 4, weaveMm: 0.02 };
const CASES = {
  brim: { speed: 0.04, at: [0, 0], hold: true, from: 8, until: 24 },
  pocket: { speed: 0.03, at: [0.05, 0.02], hold: false, from: 12, until: 12 },
  // The surface is read around the pebble too, which stands out of it: no bump limit.
  half: {
    speed: 0.04,
    at: [0, 0],
    low: 0.105,
    hold: true,
    from: 11,
    until: 13,
    limits: { bumpsMm: Infinity },
  },
  // Water has left over the brim: the surface may stand lower than where the bumps and the dry voxels are read.
  drop: {
    tier: 'high',
    speed: 0.02,
    at: [0, 0],
    low: 0.155,
    hold: false,
    from: 8,
    until: 8,
    limits: { sloshMmPerS: 15, bumpsMm: 1.5, dryVoxels: Infinity },
  },
  high: { tier: 'high', speed: 0.04, at: [0, 0], hold: true, from: 8, until: 12 },
};

/** In the page: the gesture, then the fastest particle between the panes and what the density volume draws. */
async function play({ speed, at, hold, from, until, low = 0.04 }) {
  const { runtime } = globalThis.__water2dDev,
    sim = runtime.sim,
    { originMetres: o, dxMetres: dx } = sim.layout,
    perSecond = Math.round(1 / sim.quantumSeconds);
  const HALF = [0.108, 0.072]; // the opening between the panes
  let fastest = 0,
    slosh = 0,
    released = false;
  while (sim.completedTicks < until * perSecond) {
    const tick = sim.completedTicks,
      height = 0.16 - (speed * tick) / perSecond;
    if (hold || height > low) await sim.updateBody(0, { grabMetres: [at[0], Math.max(low, height), at[1]] });
    else if (!released) {
      released = true;
      await sim.updateBody(0, { grabMetres: null });
    }
    runtime.benchFrame(1);
    if (tick % 4 === 0) await sim.device.queue.onSubmittedWorkDone();
    if (sim.completedTicks < from * perSecond || sim.completedTicks % (perSecond / 20)) continue;
    const q = new Float32Array((await sim.snapshot()).particles);
    let squares = 0,
      inside = 0;
    for (let i = 0; i < sim.count; i++) {
      const k = i * 20;
      if (!(q[k + 3] >= 0)) continue;
      if (Math.abs(o[0] + q[k] * dx) > HALF[0] || Math.abs(o[2] + q[k + 2] * dx) > HALF[1]) continue;
      const metresPerSecond = Math.hypot(q[k + 4], q[k + 5], q[k + 6]) * dx;
      fastest = Math.max(fastest, metresPerSecond);
      squares += metresPerSecond ** 2;
      inside++;
    }
    slosh = Math.sqrt(squares / inside); // of the last sample
  }
  const volume = runtime.renderer.volume,
    [nx, ny, nz] = volume.dims,
    bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
  const staging = sim.device.createBuffer({ size: bytesPerRow * ny * nz, usage: 9 }),
    encoder = sim.device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture: volume.texture },
    { buffer: staging, bytesPerRow, rowsPerImage: ny },
    [nx, ny, nz],
  );
  sim.device.queue.submit([encoder.finish()]);
  await staging.mapAsync(1);
  const halves = new Uint16Array(staging.getMappedRange().slice(0));
  staging.destroy();
  const half = (u) => {
    const exponent = (u >> 10) & 31;
    return (u >> 15 ? -1 : 1) * (exponent ? 2 ** (exponent - 15) * (1 + (u & 1023) / 1024) : 0);
  };
  const density = (i, j, k) => half(halves[(k * bytesPerRow * ny + j * bytesPerRow) / 2 + i * 4]);
  const centre = (index, axis) => volume.min[axis] + (index + 0.5) * volume.voxel;
  const heights = [];
  let dryVoxels = 0;
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const x = Math.abs(centre(i, 0)),
        z = Math.abs(centre(k, 2));
      if (x > HALF[0] || z > HALF[1]) continue;
      for (let j = 0; j < ny; j++) {
        const y = centre(j, 1);
        // The surface stands at 101 mm or more: 85 mm leaves it two voxels.
        if (y > 0 && y < 0.085 && density(i, j, k) < 0.5) dryVoxels++;
        if (x > HALF[0] - 0.015 || z > HALF[1] - 0.015 || y < 0.085) continue; // the surface, off the panes
        const here = density(i, j, k),
          below = density(i, j - 1, k);
        if (here < 0.5 && below >= 0.5)
          heights.push(1000 * (y - volume.voxel + ((below - 0.5) / (below - here)) * volume.voxel));
      }
    }
  // The fine ripples (07-ripples.wgsl): the height step from one texel to the next.
  const { fields, current } = runtime.renderer.ripple,
    ripples = fields[current],
    rowBytes = Math.ceil((ripples.width * 8) / 256) * 256;
  const copy = sim.device.createBuffer({ size: rowBytes * ripples.height, usage: 9 }),
    second = sim.device.createCommandEncoder();
  second.copyTextureToBuffer({ texture: ripples }, { buffer: copy, bytesPerRow: rowBytes }, [
    ripples.width,
    ripples.height,
  ]);
  sim.device.queue.submit([second.finish()]);
  await copy.mapAsync(1);
  const texels = new Uint16Array(copy.getMappedRange().slice(0));
  copy.destroy();
  let steps = 0,
    free = 0;
  for (let k = 0; k < ripples.height; k++)
    for (let i = 1; i < ripples.width; i++) {
      const at = (k * rowBytes) / 2 + i * 4;
      if (half(texels[at + 2]) < 0.5 || half(texels[at - 2]) < 0.5) continue;
      steps += (half(texels[at]) - half(texels[at - 4])) ** 2;
      free++;
    }
  const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
  const bumpsMm = Math.sqrt(heights.reduce((a, b) => a + (b - mean) ** 2, 0) / heights.length);
  return {
    fastest: +fastest.toFixed(3),
    sloshMmPerS: +(1000 * slosh).toFixed(1),
    levelMm: +mean.toFixed(1),
    bumpsMm: +bumpsMm.toFixed(2),
    dryVoxels,
    weaveMm: +Math.sqrt(steps / free).toFixed(3),
  };
}

const wanted =
  process.argv
    .find((arg) => arg.startsWith('--cases='))
    ?.slice(8)
    .split(',') ?? Object.keys(CASES);
const lock = defaultLockPath();
if (!acquire(lock, 'still-tank-check', { ttlMinutes: 20 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
let failed = false;
const browser = await launchHeadless();
try {
  for (const name of wanted) {
    const { limits, tier = 'default', ...options } = CASES[name];
    const allowed = { ...LIMITS, ...limits };
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error).slice(0, 400)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 400)));
    await page.goto(`${base}/?tier=${tier}&calm=0&paused=1&dynamicScale=0#/play/aquarium-table`);
    await page.waitForFunction(() => Boolean(globalThis.__water2dDev?.runtime?.sim), null, {
      timeout: 120_000,
    });
    const result = await page.evaluate(play, options);
    const over = Object.keys(allowed).filter((key) => !(result[key] <= allowed[key]));
    if (over.length || errors.length) failed = true;
    console.log(
      over.length || errors.length ? 'ECHEC' : 'OK',
      name,
      JSON.stringify(result),
      over.join(' '),
      ...errors,
    );
    await page.close();
  }
} finally {
  await browser.close();
  release(lock, 'still-tank-check');
}
process.exit(failed ? 1 : 0);
