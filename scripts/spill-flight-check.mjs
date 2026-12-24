#!/usr/bin/env node
// The real spillTransfer.wgsl on the GPU, fed with written records instead of a simulation, against the analytic fall:
//  1) a drop that crosses the rim part-way through a substep lands at the date and place of its own parabola: the rest
//     of the substep is flown once, not once at the launch and again by the flights' step;
//  2) wave after wave of drops, the flight pool gives its places back: it is never used up by flights already landed;
//  3) every unit is recounted from the buffers themselves (particles, pool, cells, exits), not from the counters.
//   node scripts/spill-flight-check.mjs [--root=<checkout>]      about 5 seconds, no dev server
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const root = process.argv.find((arg) => arg.startsWith('--root='))?.slice(7) ?? '.';
const read = (file) => readFileSync(join(root, 'src/next/liquid', file), 'utf8');
const shader = `${read('spill/units.wgsl')}\n${read('apic/spillTransfer.wgsl')}`;

const lock = defaultLockPath();
if (!acquire(lock, 'spill-flight-check', { ttlMinutes: 5 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const server = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><html><body></body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await launchHeadless();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const report = await page.evaluate(async (code) => {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter');
    const device = await adapter.requestDevice({
      requiredLimits: {
        maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage),
      },
    });
    const errors = [];
    device.onuncapturederror = (event) => errors.push(event.error.message.slice(0, 300));
    const COUNT = 48,
      FLIGHTS = 64,
      DIMS = [200, 200],
      CELL = 0.0036,
      DT = 1 / 240,
      G = -9.81,
      UNITS = 1024;
    const origin = [-0.36, -0.36];
    const make = (size, usage = GPUBufferUsage.STORAGE) =>
      device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    const params = make(64, GPUBufferUsage.UNIFORM);
    const data = new ArrayBuffer(64);
    new Float32Array(data, 0, 4).set([...origin, CELL, DT]);
    new Uint32Array(data, 16, 4).set([...DIMS, COUNT, FLIGHTS]);
    new Float32Array(data, 32, 4).set([0, G, 0, 0]);
    new Float32Array(data, 48, 4).set([-0.2, -0.2, 0.2, 0.2]);
    device.queue.writeBuffer(params, 0, data);
    const cells = DIMS[0] * DIMS[1];
    const particles = make(COUNT * 64),
      records = make(COUNT * 64),
      codes = make(COUNT * 4),
      overflow = make(32),
      blocked = make(cells * 4),
      volume = make(cells * 4),
      momentum = make(cells * 8),
      counters = make(64 + FLIGHTS * 4),
      flights = make(FLIGHTS * 32);
    const module = device.createShaderModule({ code });
    const pipe = (entryPoint) =>
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
    const [transfer, step] = [await pipe('spillTransfer'), await pipe('stepFlights')];
    const all = [params, particles, records, codes, overflow, blocked, volume, momentum, counters];
    const group = (pipeline, index, bindings) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(index),
        entries: bindings.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
      });
    const pick = (list) => list.map((binding) => [binding, all[binding]]);
    const groups = {
      transfer: [group(transfer, 0, pick([0, 1, 2, 3, 4, 5, 6, 7, 8])), group(transfer, 1, [[0, flights]])],
      step: [group(step, 0, pick([0, 5, 6, 7, 8])), group(step, 1, [[0, flights]])],
    };
    const order = ['transfer', 'step']; // as SpillTransfer.commit
    const substep = () => {
      const encoder = device.createCommandEncoder(),
        pass = encoder.beginComputePass();
      for (const name of order) {
        pass.setPipeline(name === 'step' ? step : transfer);
        groups[name].forEach((g, i) => pass.setBindGroup(i, g));
        pass.dispatchWorkgroups(1);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    };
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
    // `drops`: { frac, at (m), v (m/s, end of the substep) } leaving the tray during the next substep.
    const launch = (drops) => {
      const p = new Float32Array(COUNT * 16),
        r = new ArrayBuffer(COUNT * 64),
        u = new Uint32Array(r),
        f = new Float32Array(r),
        c = new Uint32Array(COUNT);
      for (let i = 0; i < COUNT; i++) {
        const drop = drops[i];
        p[i * 16 + 3] = drop ? 1 : -1;
        if (!drop) continue;
        c[i] = 1;
        u[i * 16] = 4; // HIT_EXIT
        f.set([drop.frac, ...drop.at, ...drop.v], i * 16 + 1);
      }
      device.queue.writeBuffer(particles, 0, p);
      device.queue.writeBuffer(records, 0, r);
      device.queue.writeBuffer(codes, 0, c);
      device.queue.writeBuffer(overflow, 16, new Uint32Array([drops.length]));
    };
    const recount = async () => {
      const [p, pool, v, c] = [
        new Float32Array(await get(particles)),
        new Uint32Array(await get(flights)),
        new Uint32Array(await get(volume)),
        new Uint32Array(await get(counters)),
      ];
      let active = 0,
        flying = 0;
      for (let i = 0; i < COUNT; i++) if (p[i * 16 + 3] >= 0) active++;
      for (let i = 0; i < FLIGHTS; i++) flying += pool[i * 8 + 3];
      const table = v.reduce((sum, units) => sum + units, 0);
      return {
        active,
        flying: flying / UNITS,
        table: table / UNITS,
        exited: c[3] / UNITS,
        refused: c[4] + c[5],
        v,
      };
    };

    // 1. One drop per crossing date. Its velocity record is the one at the end of the substep (gravity included).
    const timing = [];
    for (const frac of [0, 0.25, 0.5, 0.9, 1]) {
      const at = [0.21, 0.05, 0.01],
        vEnd = [0.8, 0.1, 0.05],
        left = (1 - frac) * DT;
      launch([{ frac, at, v: vEnd }]);
      const v0 = vEnd[1] - G * left; // at the crossing
      const fall = (-v0 - Math.sqrt(v0 * v0 - 2 * G * at[1])) / G;
      const expected = Math.ceil((fall - left) / DT) + 1; // substeps, the launching one included
      let substeps = 0;
      const before = (await recount()).table;
      while (substeps < 200) {
        substep();
        substeps++;
        launch([]);
        if ((await recount()).table > before) break;
      }
      const after = await recount();
      const cell = [0, 2].map((a, k) => Math.floor((at[a] + vEnd[a] * fall - origin[k]) / CELL));
      timing.push({ frac, substeps, expected, rightCell: after.v[cell[1] * DIMS[0] + cell[0]] >= UNITS });
    }

    // 2. Twelve waves of 48 drops, nine times the pool's 64 places, a few leaving the desk.
    const start = await recount();
    let launched = 0;
    const waves = [];
    for (let wave = 0; wave < 12; wave++) {
      const drops = Array.from({ length: COUNT }, (_, i) => ({
        frac: (i % 8) / 8,
        at: [0.21, 0.03 + 0.0005 * i, -0.1 + 0.004 * i],
        v: [i % 12 === 0 ? 6 : 0.3 + 0.01 * i, 0, 0.1],
      }));
      launch(drops);
      launched += COUNT;
      for (let s = 0; s < 40; s++) {
        substep();
        if (s === 0) {
          const now = await recount(); // still refused here: no place left in the pool
          waves.push(now.active);
          launch([]);
          if (now.active) launched -= now.active; // refused drops stay particles; they are taken away with the wave
        }
      }
    }
    const end = await recount();
    return {
      timing,
      waves,
      launched,
      landed: end.table - start.table,
      exited: end.exited - start.exited,
      flying: end.flying,
      refused: end.refused,
      residual: launched - (end.table - start.table) - (end.exited - start.exited) - end.flying,
      errors,
    };
  }, shader);
  console.log(JSON.stringify(report));
  const ok =
    report.errors.length === 0 &&
    report.timing.every((drop) => drop.substeps === drop.expected && drop.rightCell) &&
    report.waves.every((left) => left === 0) &&
    report.exited > 0 &&
    report.flying === 0 &&
    report.residual === 0;
  console.log(ok ? 'OK' : 'FAILED');
  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  release(lock, 'spill-flight-check');
}
