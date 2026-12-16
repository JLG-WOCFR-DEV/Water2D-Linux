#!/usr/bin/env node
// Water realism, wave 3 (docs/refonte-2026-10/roadmap-realisme-2026-12.md, R11–R13): one scene frozen at a fixed
// simulated time, rendered with renderer switches on or off (same physics: the switches are rendering only), then read
// back on the GPU. Development server only (`globalThis.__water2dDev`), headless, under the GPU lock.
//   node scripts/realism-bench.mjs --base=http://127.0.0.1:4394 --cases=rupture-barrage@0.45,calme@20 \
//     --modes=base:{},glass:{"wetGlass":true} [--out=output/realism-bench] [--shots]
//     [--camera={"target":[0,0.1,0.2],"distance":0.3,"yaw":0,"pitch":0.15}]   (OrbitCamera fields, for close-ups)
// Per case and mode:
//   density   wet voxels (ρ ≥ 0,5), interface band (0,15 ≤ ρ ≤ 0,85), 6-connected wet components and the largest one's
//             share, pinholes (dry voxels walled by water on both sides along two axes: holes torn in a sheet);
//   whitewater live diffuse particles by kind (spray, foam, bubble, mist), and bubbles in still water (speed < 5 cm/s);
//   cost      renderer GPU ms per frame over the last 1,5 s before the freeze (`?gpuProfile=1`, timestamp queries).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const base = args.base ?? 'http://127.0.0.1:4394',
  out = path.resolve(args.out ?? 'output/realism-bench');
const cases = (args.cases ?? 'rupture-barrage@0.45').split(',').map((spec) => {
  const [route, at] = spec.split('@');
  return { route, at: Number(at) };
});
// --modes=name:{json},name:{json} (the json may hold commas: split on ",name:{" boundaries)
const modes = [...(args.modes ?? 'base:{}').matchAll(/(\w+):(\{[^}]*\})/g)].map((m) => ({
  name: m[1],
  switches: JSON.parse(m[2]),
}));

async function measure() {
  const { renderer, runtime } = globalThis.__water2dDev,
    device = renderer.device,
    volume = renderer.volume;
  const [nx, ny, nz] = volume.dims,
    bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
  const vbuf = device.createBuffer({
    size: bytesPerRow * ny * nz,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const dbuf = device.createBuffer({
    size: renderer.diffuse.size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: volume.texture }, { buffer: vbuf, bytesPerRow, rowsPerImage: ny }, [
    nx,
    ny,
    nz,
  ]);
  encoder.copyBufferToBuffer(renderer.diffuse, 0, dbuf, 0, renderer.diffuse.size);
  device.queue.submit([encoder.finish()]);
  await Promise.all([vbuf.mapAsync(GPUMapMode.READ), dbuf.mapAsync(GPUMapMode.READ)]);
  const halves = new Uint16Array(vbuf.getMappedRange().slice(0));
  const diffuse = new Float32Array(dbuf.getMappedRange().slice(0));
  vbuf.unmap();
  dbuf.unmap();
  vbuf.destroy();
  dbuf.destroy();
  const half = (x) => {
    const s = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      f = x & 1023;
    return e === 0 ? s * f * 2 ** -24 : e === 31 ? NaN : s * (1 + f / 1024) * 2 ** (e - 15);
  };
  const stride = bytesPerRow / 2;
  const rho = new Float32Array(nx * ny * nz);
  let nan = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const v = half(halves[(z * ny + y) * stride + x * 4]);
        if (!Number.isFinite(v)) nan++;
        rho[(z * ny + y) * nx + x] = Number.isFinite(v) ? v : 0;
      }
  const at = (x, y, z) =>
    x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? 0 : rho[(z * ny + y) * nx + x];
  let wet = 0,
    band = 0,
    pinholes = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const r = at(x, y, z);
        if (r >= 0.5) wet++;
        if (r >= 0.15 && r <= 0.85) band++;
        if (r < 0.5) {
          const walled =
            (at(x - 1, y, z) >= 0.5 && at(x + 1, y, z) >= 0.5 ? 1 : 0) +
            (at(x, y - 1, z) >= 0.5 && at(x, y + 1, z) >= 0.5 ? 1 : 0) +
            (at(x, y, z - 1) >= 0.5 && at(x, y, z + 1) >= 0.5 ? 1 : 0);
          if (walled >= 2) pinholes++;
        }
      }
  // 6-connected components of wet voxels.
  const label = new Int32Array(nx * ny * nz).fill(-1);
  const sizes = [];
  const stack = new Int32Array(nx * ny * nz);
  for (let i = 0; i < rho.length; i++) {
    if (rho[i] < 0.5 || label[i] >= 0) continue;
    let top = 0,
      size = 0;
    stack[top++] = i;
    label[i] = sizes.length;
    while (top) {
      const j = stack[--top];
      size++;
      const x = j % nx,
        y = Math.floor(j / nx) % ny,
        z = Math.floor(j / (nx * ny));
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        const X = x + dx,
          Y = y + dy,
          Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const k = (Z * ny + Y) * nx + X;
        if (rho[k] >= 0.5 && label[k] < 0) {
          label[k] = label[i];
          stack[top++] = k;
        }
      }
    }
    sizes.push(size);
  }
  sizes.sort((a, b) => b - a);
  const kinds = { spray: 0, foam: 0, bubble: 0, mist: 0, other: 0 };
  let stillBubbles = 0;
  for (let i = 0; i < diffuse.length / 8; i++) {
    const life = diffuse[i * 8 + 3];
    if (!(life > 0)) continue;
    const kind = diffuse[i * 8 + 7];
    const name =
      kind === 0 ? 'spray' : kind === 1 ? 'foam' : kind === 2 ? 'bubble' : kind === 4 ? 'mist' : 'other';
    kinds[name]++;
    if (kind === 2 && Math.hypot(diffuse[i * 8 + 4], diffuse[i * 8 + 5], diffuse[i * 8 + 6]) < 0.05)
      stillBubbles++;
  }
  return {
    sim: runtime.status().simSeconds,
    dims: [nx, ny, nz],
    voxelMm: Math.round(volume.voxel * 1e4) / 10,
    nan,
    wet,
    band,
    pinholes,
    components: sizes.length,
    largestShare: sizes.length ? sizes[0] / wet : 0,
    smallComponents: sizes.filter((s) => s <= 3).length,
    whitewater: kinds,
    stillBubbles,
  };
}

const lockPath = defaultLockPath(),
  mission = `realism-bench:${process.pid}`;
if (!acquire(lockPath, mission, { ttlMinutes: 60 }).ok) {
  console.error('GPU lock held');
  process.exit(3);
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
const results = [];
try {
  for (const { route, at } of cases)
    for (const mode of modes) {
      const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error' || (m.type() === 'warning' && /Invalid|validation/i.test(m.text())))
          errors.push(m.text().slice(0, 200));
      });
      await page.goto(`${base}/?gpuProfile=1&calm=0#/play/${route}`);
      await page.waitForFunction(() => !!globalThis.__water2dDev?.runtime?.status, undefined, {
        timeout: 120_000,
      });
      await page.evaluate(
        ({ switches, camera }) => {
          const dev = globalThis.__water2dDev;
          Object.assign(dev.renderer, switches);
          if (camera) {
            Object.assign(dev.runtime.camera, camera);
            dev.runtime.zoom(1);
          }
        },
        { switches: mode.switches, camera: args.camera ? JSON.parse(args.camera) : null },
      );
      const sim = () => page.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
      // Cost over 1,5 s of live water, then the freeze lands on the same quantum in every mode: paused a little before,
      // then stepped one quantum at a time.
      while ((await sim()) < at - 1.75) await page.waitForTimeout(20);
      await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
      const frames0 = await page.evaluate(() => globalThis.__water2dDev.renderer.frameIndex ?? null);
      while ((await sim()) < at - 0.25) await page.waitForTimeout(10);
      const profile = await page.evaluate(() => globalThis.__water2dDev.runtime.takeGpuProfile());
      const frames1 = await page.evaluate(() => globalThis.__water2dDev.renderer.frameIndex ?? null);
      await page.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
      while ((await sim()) < at - 1e-6) {
        const before = await sim();
        await page.evaluate(() => globalThis.__water2dDev.runtime.step());
        while ((await sim()) === before) await page.waitForTimeout(5);
      }
      await page.waitForTimeout(400);
      const data = await page.evaluate(measure);
      if (args.shots !== undefined) {
        mkdirSync(out, { recursive: true });
        await page
          .locator('canvas')
          .first()
          .screenshot({ path: path.join(out, `${route}@${at}--${mode.name}.png`) });
      }
      const render = (profile?.kernels ?? []).filter((k) => k.label.startsWith('render'));
      const renderMs = render.reduce((sum, k) => sum + k.ms, 0);
      const frames = frames0 !== null && frames1 !== null ? frames1 - frames0 : null;
      const row = {
        route,
        at,
        mode: mode.name,
        ...data,
        renderMsTotal: Math.round(renderMs * 100) / 100,
        renderMsPerFrame: frames ? Math.round((renderMs / frames) * 100) / 100 : null,
        errors,
      };
      results.push(row);
      console.log(JSON.stringify(row));
      await page.close();
    }
} finally {
  await browser.close();
  release(lockPath, mission);
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
}
