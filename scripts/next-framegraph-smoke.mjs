#!/usr/bin/env node
// Run only through a bounded Portly job against an existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2), options = { headed: false, output: '.tmp/next-framegraph-smoke.json' };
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
const pageErrors = [], consoleErrors = [], networkErrors = [];
let result;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__next-framegraph-smoke', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html lang="en"><head><link rel="icon" href="data:,"><title>Next five-pass FrameGraph smoke</title></head><body></body></html>' }));
  await page.goto(new URL('/__next-framegraph-smoke', base).href, { waitUntil: 'load', timeout: 15000 });
  result = await Promise.race([
    page.evaluate(async () => {
      const { ComputePipelineCache } = await import('/src/next/runtime/ComputePipelineCache.ts');
      const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
      const { createFivePassDemoGraph, FIVE_PASS_DEMO_SHADER } = await import('/src/next/runtime/FrameGraphDemo.ts');
      const { GpuPassProfiler } = await import('/src/gpuProfiler.ts');
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const take = value => { check(value.ok, JSON.stringify(value)); return value.value; };
      check(navigator.gpu, 'WebGPU unavailable');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      check(adapter, 'GPU adapter unavailable');
      const timestampSupported = adapter.features.has('timestamp-query');
      const device = await adapter.requestDevice({ requiredFeatures: timestampSupported ? ['timestamp-query'] : [] });
      const gpuErrors = [];
      device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
      const cache = new ComputePipelineCache(device);
      const pool = new ResourcePool(device, { residentBytes: 4096, peakBytes: 4096 });
      const profiler = new GpuPassProfiler(device, 5);
      const scopes = ['out-of-memory', 'validation', 'internal'];
      for (const filter of scopes) device.pushErrorScope(filter);
      let scopesOpen = true, leases = [], fenceComplete = false;
      let report;
      try {
        const bindings = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE,
            texture: { sampleType: 'unfilterable-float', viewDimension: '2d', multisampled: false } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE,
            storageTexture: { access: 'write-only', format: 'r32float', viewDimension: '2d' } },
        ] });
        const pipeline = take(await cache.get({ source: FIVE_PASS_DEMO_SHADER, entryPoint: 'main',
          layout: device.createPipelineLayout({ bindGroupLayouts: [bindings] }), label: 'next.demo.increment' }));
        const plan = take(createFivePassDemoGraph(pipeline));
        check(plan.passes.length === 5 && plan.textureSlots.length === 2, 'Expected five passes and two physical alias slots');
        const inputDescriptor = { size: [4, 4, 1], format: 'r32float',
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING };
        const requests = [{ kind: 'texture', descriptor: inputDescriptor },
          ...plan.textureSlots.map(slot => ({ kind: 'texture', descriptor: slot.descriptor, transientKey: `demo-slot-${slot.slot}` })),
          { kind: 'buffer', descriptor: { size: 1024, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ } }];
        leases = [...take(await pool.create(requests))];
        const input = Float32Array.from({ length: 16 }, (_, index) => index / 4 - 2);
        device.queue.writeTexture({ texture: take(leases[0].read()) }, input, { bytesPerRow: 16, rowsPerImage: 4 }, [4, 4, 1]);
        await profiler.allocate();
        const active = profiler.beginFrame();
        check(active === timestampSupported, 'Profiler availability disagrees with requested device features');
        // Revalidate all owners after awaits; the graph encodes without awaiting or publishing.
        const textures = new Map([['input', take(leases[0].read())]]);
        for (const slot of plan.textureSlots) {
          const owner = take(leases[slot.slot + 1].read());
          for (const id of slot.resourceIds) textures.set(id, owner);
        }
        const readbackLease = leases[leases.length - 1];
        const encoder = device.createCommandEncoder({ label: 'next.demo.framegraph' });
        take(plan.encode({ device, encoder, textures, profiler }));
        profiler.resolve(encoder);
        encoder.copyTextureToBuffer({ texture: textures.get('output') },
          { buffer: take(readbackLease.read()), bytesPerRow: 256, rowsPerImage: 4 }, [4, 4, 1]);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        fenceComplete = true;
        check(pool.stats().activeLeases === 4, 'An owner was released before submitted-work completion');
        for (const lease of leases) take(lease.read());
        await take(readbackLease.read()).mapAsync(GPUMapMode.READ);
        const mapped = take(readbackLease.read());
        let output;
        try {
          const rows = new Float32Array(mapped.getMappedRange());
          output = Array.from({ length: 16 }, (_, index) => rows[Math.floor(index / 4) * 64 + index % 4]);
        } finally { mapped.unmap(); }
        for (let index = 0; index < input.length; index++) {
          check(output[index] === input[index] + 5, `Texel ${index}: ${output[index]}, expected ${input[index] + 5}`);
        }
        const timings = await profiler.read(), expectedLabels = plan.passes.map(pass => pass.profileLabel);
        if (timestampSupported) {
          check(timings?.length === 5, `Expected five timestamp pairs: ${JSON.stringify(timings)}`);
          check(timings.every((timing, index) => timing.name === expectedLabels[index]
            && Number.isFinite(timing.ms) && timing.ms >= 0), `Invalid labels/timings: ${JSON.stringify(timings)}`);
        } else check(timings === null, 'Unavailable timestamps must remain null');
        scopesOpen = false;
        // Pop every scope synchronously before awaiting any pop result.
        const captured = await Promise.all([...scopes].reverse().map(() => device.popErrorScope()));
        captured.forEach(error => { if (error) gpuErrors.push(error.message); });
        check(gpuErrors.length === 0, JSON.stringify(gpuErrors));
        report = { passed: true, texelsChecked: output.length, input: Array.from(input), output,
          expectedLabels, passes: plan.passes, textureLifetimes: plan.textureLifetimes,
          textureSlots: plan.textureSlots, poolBeforeCleanup: pool.stats(),
          profile: { status: timestampSupported ? 'measured' : 'unavailable', timings,
            scope: 'Single five-pass observation; no performance qualification or exclusive-cost claim' },
          profilerBufferBytesOutsidePool: timestampSupported ? 160 : 0, fenceComplete,
          adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
            device: adapter.info.device, description: adapter.info.description }, userAgent: navigator.userAgent,
          gpuErrors, scope: 'FrameGraph five-pass smoke on observed device only; no full RF-12 qualification' };
      } finally {
        if (!fenceComplete) await device.queue.onSubmittedWorkDone().catch(() => {});
        for (const lease of leases) {
          const owned = lease.read();
          if (owned.ok && 'mapState' in owned.value && owned.value.mapState !== 'unmapped') {
            try { owned.value.unmap(); } catch {}
          }
          lease.release();
        }
        pool.trimTransient();
        if (report) report.poolAfterCleanup = pool.stats();
        if (scopesOpen) {
          const captured = await Promise.all([...scopes].reverse().map(() => device.popErrorScope()));
          captured.forEach(error => { if (error) gpuErrors.push(error.message); });
        }
        profiler.destroy(); cache.dispose(); pool.dispose(); device.destroy();
      }
      check(report.poolAfterCleanup.activeLeases === 0 && report.poolAfterCleanup.residentBytes === 0
        && report.poolAfterCleanup.resources === 0 && report.poolAfterCleanup.pending === 0, 'GPU resource cleanup left pool owners');
      await new Promise(resolve => setTimeout(resolve, 0));
      check(gpuErrors.length === 0, JSON.stringify(gpuErrors));
      return report;
    }),
    new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('Five-pass GPU smoke exceeded 30 seconds')), 30000); }),
  ]);
} catch (error) {
  result = { passed: false, error: String(error) };
} finally {
  clearTimeout(deadline);
  await browser.close();
}
const report = { ...result, pageErrors, consoleErrors, networkErrors, observedAt: new Date().toISOString(), base: base.origin };
report.passed = report.passed && pageErrors.length === 0 && consoleErrors.length === 0 && networkErrors.length === 0;
await mkdir(dirname(options.output), { recursive: true });
await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) throw new Error(JSON.stringify(report));
console.log(JSON.stringify({ passed: report.passed, output: options.output, adapter: report.adapter,
  texelsChecked: report.texelsChecked, aliasSlots: report.textureSlots.length, profile: report.profile,
  fenceComplete: report.fenceComplete, residentBytesAfterCleanup: report.poolAfterCleanup.residentBytes }));
