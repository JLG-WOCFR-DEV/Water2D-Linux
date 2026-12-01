#!/usr/bin/env node
// Flatness of still water: the solver's column heights and the rendered surface (0.5 iso-level of the density volume)
// read back after `--settle` seconds, column by column, in the middle of the tank and along the glass. Development server
// only (`globalThis.__water2dDev`), under the GPU lock. Usage: node scripts/surface-check.mjs [--route=calme] [--settle=12]
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const MISSION = `surface-check:${process.pid}`;
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const base = args.base ?? 'http://127.0.0.1:4186',
  route = args.route ?? 'calme',
  settle = Number(args.settle ?? 12);

const measure = async () => {
  const { renderer, runtime } = globalThis.__water2dDev,
    device = renderer.device,
    volume = renderer.volume;
  const [nx, ny, nz] = volume.dims,
    bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * ny * nz,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: volume.texture }, { buffer, bytesPerRow, rowsPerImage: ny }, [
    nx,
    ny,
    nz,
  ]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const halves = new Uint16Array(buffer.getMappedRange().slice(0));
  buffer.unmap();
  buffer.destroy();
  const half = (x) => {
    const s = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      f = x & 1023;
    return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15);
  };
  const rho = (i, j, k) => half(halves[((k * ny + j) * bytesPerRow) / 2 + i * 4]);
  // Rendered level per column: highest crossing of 0.5 from below, linearly between voxel centres.
  const rendered = [];
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      let level = null;
      for (let j = ny - 2; j >= 0; j--)
        if (rho(i, j, k) >= 0.5 && rho(i, j + 1, k) < 0.5) {
          const t = (rho(i, j, k) - 0.5) / (rho(i, j, k) - rho(i, j + 1, k));
          level = volume.min[1] + (j + 0.5 + t) * volume.voxel;
          break;
        }
      rendered.push({
        x: volume.min[0] + (i + 0.5) * volume.voxel,
        z: volume.min[2] + (k + 0.5) * volume.voxel,
        level,
      });
    }
  const snapshot = runtime.surfaceSnapshot,
    solver = [];
  if (snapshot)
    for (let k = 0; k < snapshot.dims[1]; k++)
      for (let i = 0; i < snapshot.dims[0]; i++) {
        const h = snapshot.heights[i + k * snapshot.dims[0]];
        if (h >= 0)
          solver.push({
            x: snapshot.originMetres[0] + (i + 0.5) * snapshot.dxMetres,
            z: snapshot.originMetres[2] + (k + 0.5) * snapshot.dxMetres,
            level: h,
          });
      }
  return { voxel: volume.voxel, tank: runtime.options.scene.tank.bounds, rendered, solver };
};

const lock = acquire(defaultLockPath(), MISSION);
if (!lock.ok) {
  console.error(`GPU lock held by ${lock.record?.mission}`);
  process.exit(3);
}
let browser;
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('water2d.tour', 'done');
    } catch {
      /* no storage */
    }
  });
  const page = await context.newPage();
  await page.bringToFront();
  await page.goto(`${base}/#/play/${route}`);
  await page.waitForFunction(() => !!globalThis.__water2dDev?.runtime?.surfaceSnapshot, undefined, {
    timeout: 90_000,
  });
  await page.waitForTimeout(settle * 1000);
  const data = await page.evaluate(measure);
  const { tank, voxel } = data;
  const wall = (p) => Math.min(p.x - tank.min[0], tank.max[0] - p.x, p.z - tank.min[2], tank.max[2] - p.z);
  const stats = (points, label) => {
    const values = points
      .map((p) => p.level)
      .filter((v) => v !== null)
      .sort((a, b) => a - b);
    if (!values.length) return { label, n: 0 };
    const mm = (v) => +(v * 1000).toFixed(2);
    return {
      label,
      n: values.length,
      meanMm: mm(values.reduce((a, b) => a + b, 0) / values.length),
      minMm: mm(values[0]),
      maxMm: mm(values.at(-1)),
      p5Mm: mm(values[Math.floor(values.length * 0.05)]),
      p95Mm: mm(values[Math.floor(values.length * 0.95)]),
    };
  };
  const rendered = data.rendered.filter(
    (p) => p.x > tank.min[0] && p.x < tank.max[0] && p.z > tank.min[2] && p.z < tank.max[2],
  );
  const nearestZ = rendered.reduce((best, p) => (Math.abs(p.z) < Math.abs(best) ? p.z : best), Infinity);
  const report = {
    route,
    settle,
    voxelMm: +(voxel * 1000).toFixed(2),
    results: [
      stats(data.solver, 'solveur, toutes colonnes'),
      stats(
        rendered.filter((p) => wall(p) > 2 * voxel),
        'rendu, à plus de 2 voxels du verre',
      ),
      stats(
        rendered.filter((p) => wall(p) <= 2 * voxel && wall(p) > voxel),
        'rendu, entre 1 et 2 voxels du verre',
      ),
      stats(
        rendered.filter((p) => wall(p) <= voxel),
        'rendu, voxel contre le verre',
      ),
    ],
    profileAcrossX: rendered
      .filter((p) => p.z === nearestZ)
      .map((p) => [+(p.x * 100).toFixed(1), p.level === null ? null : +(p.level * 1000).toFixed(1)]),
  };
  mkdirSync('output/surface-check', { recursive: true });
  writeFileSync(`output/surface-check/${route}.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  release(defaultLockPath(), MISSION);
}
