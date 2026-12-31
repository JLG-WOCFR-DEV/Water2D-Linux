#!/usr/bin/env node
// Air drawn under the water against a rock or boxes set askew (GPU, headless, about a minute): once the waves stop and the sea is flat, every
// open place a cell and a half below its level must be drawn as water. A slot of the rock thinner than a solver cell holds
// no particle: left empty, it mirrors the window like a bubble.
//   node scripts/rock-gaps-check.mjs --base=http://127.0.0.1:4534 [--tier=standard] [--only=crique,souffleur,canal-essai,ile]
//     [--rest=8] [--shots=folder] [--most=1]   (cm³ of drawn air allowed)
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  rest = Number(option('rest', '8')),
  most = Number(option('most', '1')),
  shots = option('shots', ''),
  only = option('only', 'crique,souffleur,canal-essai,ile').split(',');

const lock = defaultLockPath(),
  mission = `rock-gaps-check:${process.pid}`,
  giveUp = Date.now() + 15 * 60_000;
while (!acquire(lock, mission, { ttlMinutes: 10 }).ok) {
  if (Date.now() > giveUp) {
    console.error('GPU busy');
    process.exit(1);
  }
  await new Promise((done) => setTimeout(done, 500));
}
const browser = await launchHeadless(),
  errors = [];
let failed = false;

async function measure(scene) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0&tier=${tier}#/play/${scene}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  const seen = await page.evaluate(async (rest) => {
    const { runtime, renderer } = globalThis.__water2dDev,
      { rockDistance } = await import('/src/next/liquid/apic/rockField.ts'),
      { fixedDistance } = await import('/src/next/liquid/apic/fixedObstacles.ts'),
      { sim } = runtime,
      { device } = sim,
      { originMetres: origin, dxMetres: dx } = sim.layout;
    runtime.setWaveMaker(null);
    const end = Math.round(rest / sim.quantumSeconds);
    while (sim.completedTicks < end) {
      runtime.benchFrame(Math.min(4, end - sim.completedTicks));
      await device.queue.onSubmittedWorkDone();
    }
    const { texture, dims, min, voxel } = renderer.volume,
      row = Math.ceil((dims[0] * 8) / 256) * 256,
      read = device.createBuffer({
        size: row * dims[1] * dims[2],
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
      encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: read, bytesPerRow: row, rowsPerImage: dims[1] }, dims);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const words = new Uint16Array(read.getMappedRange()),
      half = (bits) => {
        const e = (bits >> 10) & 31,
          part = (bits & 1023) / 1024;
        return (bits & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + part) : 2 ** -14 * part);
      },
      values = new Float32Array(dims[0] * dims[1] * dims[2]);
    for (let k = 0, at = 0; k < dims[2]; k++)
      for (let j = 0; j < dims[1]; j++)
        for (let i = 0; i < dims[0]; i++, at++)
          values[at] = half(words[(row * (j + dims[1] * k)) / 2 + 4 * i]);
    read.destroy();
    /** As the picture reads it: linear between the voxels' centres. */
    const density = (p) => {
      const g = p.map((v, a) => Math.min(Math.max((v - min[a]) / voxel - 0.5, 0), dims[a] - 1.001)),
        c = g.map(Math.floor);
      let sum = 0;
      for (let n = 0; n < 8; n++) {
        const o = [n & 1, (n >> 1) & 1, n >> 2];
        sum +=
          o.reduce((share, v, a) => share * (v ? g[a] - c[a] : 1 - g[a] + c[a]), 1) *
          values[c[0] + o[0] + dims[0] * (c[1] + o[1] + dims[1] * (c[2] + o[2]))];
      }
      return sum;
    };
    const level = 0.5, // LOOK.iso, WaterRenderer.ts
      { bounds } = sim.scene.tank,
      lo = origin.map((v, a) => Math.max(v, bounds.min[a])),
      hi = bounds.max,
      step = 0.004,
      open = (p) => solid(p.map((v, a) => (v - origin[a]) / dx)) * dx,
      solid = (cell) => (sim.rock ? rockDistance(sim.rock, cell) : fixedDistance(sim.fixedBoxes, cell));
    // The level of the sea: the median, over the open columns, of the highest place still in the water.
    const tops = [],
      rim = Math.min(0.03, (hi[2] - lo[2]) / 4);
    for (let x = lo[0] + 0.05; x < hi[0] - 0.05; x += 0.02)
      for (let z = lo[2] + rim; z < hi[2] - rim; z += 0.02)
        for (let y = hi[1]; y > lo[1]; y -= 0.002)
          if (density([x, y, z]) >= level) {
            if (open([x, y - 0.02, z]) > 0.02) tops.push(y);
            break;
          }
    const sea = tops.sort((a, b) => a - b)[tops.length >> 1];
    const p = new Float32Array((await sim.snapshot()).particles),
      reach = 0.75,
      bins = new Map(),
      key = (c) => c[0] + 1024 * (c[1] + 1024 * c[2]);
    for (let i = 0; i < sim.count; i++) {
      const o = i * 20;
      if (p[o + 3] < 0) continue;
      const k = key([p[o], p[o + 1], p[o + 2]].map(Math.floor));
      (bins.get(k) ?? bins.set(k, []).get(k)).push(o);
    }
    const held = (q) => {
      const g = q.map((v, a) => (v - origin[a]) / dx),
        c = g.map(Math.floor);
      for (let n = 0; n < 27; n++)
        for (const o of bins.get(
          key([c[0] + (n % 3) - 1, c[1] + (Math.floor(n / 3) % 3) - 1, c[2] + Math.floor(n / 9) - 1]),
        ) ?? [])
          if ((p[o] - g[0]) ** 2 + (p[o + 1] - g[1]) ** 2 + (p[o + 2] - g[2]) ** 2 < reach * reach)
            return true;
      return false;
    };
    const drawn = [],
      cubic = (step * 100) ** 3;
    let empty = 0,
      water = 0;
    for (let z = lo[2] + step / 2; z < hi[2]; z += step)
      for (let y = lo[1] + step / 2; y < sea - 1.5 * dx; y += step)
        for (let x = lo[0] + step / 2; x < hi[0]; x += step) {
          const at = [x, y, z],
            d = open(at);
          if (d <= 0.0005) continue;
          water++;
          if (!held(at)) empty++;
          if (density(at) < level) drawn.push([...at, d]);
        }
    // Gathered in balls of 6 cm, the fullest first.
    const groups = [];
    for (const at of drawn) {
      const g = groups.find((g) => Math.hypot(...g.first.map((v, a) => v - at[a])) < 0.06);
      if (!g) groups.push({ first: at.slice(0, 3), n: 1, sum: at.slice(0, 3), wide: at[3] });
      else {
        g.n++;
        g.sum = g.sum.map((v, a) => v + at[a]);
        g.wide = Math.max(g.wide, at[3]);
      }
    }
    return {
      cellMm: +(dx * 1000).toFixed(1),
      seaCm: +(sea * 100).toFixed(2),
      openCm3: Math.round(water * cubic),
      withoutParticlesCm3: +(empty * cubic).toFixed(1),
      drawnAirCm3: +(drawn.length * cubic).toFixed(1),
      places: groups
        .sort((a, b) => b.n - a.n)
        .slice(0, 6)
        .map((g) => ({
          cm3: +(g.n * cubic).toFixed(2),
          at: g.sum.map((v) => +(v / g.n).toFixed(3)),
          widestMm: +(2000 * g.wide).toFixed(1),
        })),
    };
  }, rest);
  if (shots) {
    mkdirSync(path.resolve(shots), { recursive: true });
    const views = [null, ...seen.places.slice(0, 3).map((g) => g.at)];
    for (const [n, target] of views.entries()) {
      const url = await page.evaluate(async (target) => {
        const { runtime } = globalThis.__water2dDev;
        if (target)
          runtime.setViewpoint({
            ...runtime.camera.save(),
            nearest: 0.1,
            target,
            distance: 0.34,
            yaw: 0.25,
            pitch: 0.12,
          });
        for (let i = 0; i < 40; i++) {
          runtime.benchFrame(0);
          await new Promise((done) => setTimeout(done, 20));
        }
        const { value } = await runtime.captureImage(),
          reader = new FileReader();
        reader.readAsDataURL(value);
        await new Promise((done) => (reader.onload = done));
        return reader.result;
      }, target);
      writeFileSync(
        path.join(path.resolve(shots), `${scene}-${n}.png`),
        Buffer.from(url.split(',')[1], 'base64'),
      );
    }
  }
  await page.close();
  return seen;
}
try {
  const seen = await Promise.all(only.map((scene) => measure(scene)));
  seen.forEach((s, i) => {
    const ok = s.seaCm !== null && s.drawnAirCm3 <= most;
    failed ||= !ok;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${only[i]}\n     ${JSON.stringify(s)}`);
  });
} finally {
  await browser.close();
  release(lock, mission);
}
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(failed || errors.length ? 1 : 0);
