#!/usr/bin/env node
// Run only through a bounded Portly job, against an existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2), options = { headed: false, output: '.tmp/next-runtime-smoke.json' };
for (let index = 0; index < args.length; index++) {
  const flag = args[index];
  if (flag === '--headed') options.headed = true;
  else if (['--base', '--chromium', '--output'].includes(flag)) {
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    options[flag.slice(2)] = value;
  } else throw new Error(`Unknown option: ${flag}`);
}
if (!options.base) throw new Error('Pass --base URL for an existing Portly-managed Vite server');
const base = new URL(options.base);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) throw new Error('Smoke requires a local server');
const browser = await chromium.launch({ headless: !options.headed,
  executablePath: options.chromium || process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'],
});
let deadline;
const pageErrors = [], consoleErrors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  // Keep the Vite origin for module imports, without initializing any product simulation.
  await page.route('**/__next-runtime-smoke', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><title>Next runtime GPU smoke</title>' }));
  await page.goto(new URL('/__next-runtime-smoke', base).href, { waitUntil: 'load', timeout: 15000 });
  const result = await Promise.race([
    page.evaluate(async () => {
      const { ComputePipelineCache } = await import('/src/next/runtime/ComputePipelineCache.ts');
      const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
      if (!navigator.gpu) throw new Error('WebGPU unavailable');
      const errors = [];
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const take = result => { check(result.ok, JSON.stringify(result)); return result.value; };
      const source = 'override FACTOR: u32 = 7u; @group(0) @binding(0) var<storage, read_write> output: array<u32>;'
        + '@compute @workgroup_size(1) fn main() { output[0] = FACTOR; }';
      async function exercise(testLoss) {
        // Dawn may consume an adapter after requestDevice; reacquire for the second device.
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) throw new Error('GPU adapter unavailable');
        const device = await adapter.requestDevice(), cache = new ComputePipelineCache(device);
        const pool = new ResourcePool(device, { residentBytes: 128, peakBytes: 256 });
        const buffers = [];
        device.addEventListener('uncapturederror', event => errors.push(event.error.message));
        try {
          device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
          const request = { source, entryPoint: 'main', constants: { FACTOR: 7 } };
          const first = cache.get(request), concurrent = cache.get({ ...request, label: 'shared' });
          check(first === concurrent, 'Concurrent compile was not deduplicated');
          const pipeline = take(await first);
          check(take(await cache.get(request)) === pipeline, 'Ready pipeline was not reused');
          const variant = take(await cache.get({ ...request, constants: { FACTOR: 11 } }));
          check(variant !== pipeline, 'Constants did not create a separate pipeline');
          const warmed = take(await cache.warm([request, { ...request, constants: { FACTOR: 11 } }]));
          check(warmed[0] === pipeline && warmed[1] === variant, 'Warmup did not reuse pipelines');
          const outputLease = take(await pool.create([{ kind: 'buffer', descriptor:
            { size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC } }] ))[0];
          const output = take(outputLease.read());
          const readback = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          buffers.push(readback);
          const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
          pass.setPipeline(variant);
          pass.setBindGroup(0, device.createBindGroup({ layout: variant.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: output } }] }));
          pass.dispatchWorkgroups(1); pass.end();
          encoder.copyBufferToBuffer(output, 0, readback, 0, 4); device.queue.submit([encoder.finish()]);
          const replacement = take(await pool.create([{ kind: 'buffer', descriptor:
            { size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC } }], { retire: [outputLease] }))[0];
          check(outputLease.read().code === 'stale' && pool.stats().retiredBytes === 4,
            'Retired buffer was not retained and revoked');
          await readback.mapAsync(GPUMapMode.READ);
          const value = new Uint32Array(readback.getMappedRange())[0]; readback.unmap();
          check(value === 11, `GPU output ${value}, expected 11`);
          await device.queue.onSubmittedWorkDone();
          outputLease.release(); replacement.release();
          check(pool.stats().residentBytes === 0 && pool.stats().retiredBytes === 0,
            'Pool did not release completed buffers');
          const descriptor = { size: [4, 4, 1], format: 'r32float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST };
          const texture = take(await pool.acquireTransientTexture('smoke', descriptor));
          const textureResource = take(texture.read()); texture.release();
          const reused = take(await pool.acquireTransientTexture('smoke', descriptor));
          check(take(reused.read()) === textureResource, 'Transient texture was not reused');
          reused.release(); check(pool.trimTransient() === 1 && pool.stats().residentBytes === 0,
            'Transient texture did not trim');
          const validation = await device.popErrorScope(), memory = await device.popErrorScope();
          check(!validation && !memory, JSON.stringify({ validation: validation?.message, memory: memory?.message }));
          const compiled = cache.stats();
          check(compiled.compilations === 2 && compiled.cacheHits === 4 && compiled.ready === 2
            && compiled.pending === 0 && compiled.failures === 0, `Unexpected stats: ${JSON.stringify(compiled)}`);
          if (testLoss) {
            device.destroy(); await device.lost;
            check((await cache.get(request)).code === 'device-lost', 'Destroyed device did not close cache');
            check((await pool.create([{ kind: 'buffer', descriptor: { size: 4, usage: GPUBufferUsage.STORAGE } }])).code === 'device-lost',
              'Destroyed device did not close pool');
          } else {
            cache.dispose(); pool.dispose();
            check((await cache.get(request)).code === 'disposed', 'Disposed cache accepted a new request');
            check((await pool.create([{ kind: 'buffer', descriptor: { size: 4, usage: GPUBufferUsage.STORAGE } }])).code === 'disposed',
              'Disposed pool accepted a new request');
          }
          return { value, compiled, terminal: cache.stats(), pool: pool.stats(), forcedDeviceLoss: testLoss,
            adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
              device: adapter.info.device, description: adapter.info.description } };
        } finally {
          for (const buffer of buffers.reverse()) buffer.destroy();
          cache.dispose(); pool.dispose(); device.destroy();
        }
      }
      const initial = await exercise(true), freshDevice = await exercise(false);
      check(errors.length === 0, JSON.stringify(errors));
      return { passed: true, adapter: initial.adapter,
        userAgent: navigator.userAgent, initial, freshDevice, gpuErrors: errors,
        scope: 'ComputePipelineCache + ResourcePool smoke; explicit device.destroy loss; no full RF-12 or hardware qualification' };
    }),
    new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('GPU smoke exceeded 30 seconds')), 30000); }),
  ]);
  const report = { ...result, pageErrors, consoleErrors, observedAt: new Date().toISOString(), base: base.origin };
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
  if (pageErrors.length || consoleErrors.length) throw new Error(JSON.stringify({ pageErrors, consoleErrors }));
  console.log(JSON.stringify({ passed: report.passed, output: options.output, adapter: report.adapter,
    initial: report.initial.compiled, freshDevice: report.freshDevice.compiled }));
} finally {
  clearTimeout(deadline);
  await browser.close();
}
