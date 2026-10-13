#!/usr/bin/env node
// Bounded L1 probe against an existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const base = option('--base'), output = option('--output');
if (!base || !output || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(base)) {
  throw Error('Usage: --base http://localhost:<Portly-port> --output <local-json>');
}
const browser = await chromium.launch({ headless: true,
  executablePath: process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined,
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [], consoleErrors = [];
let result, screenshotPath;
let timeout;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/__next-framegraph-executor', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,"><title>Frame graph executor</title>' }));
  await page.goto(new URL('/__next-framegraph-executor', base).href, { waitUntil: 'load' });
  result = await Promise.race([page.evaluate(async () => {
    const { GpuContext } = await import('/src/next/runtime/GpuContext.ts');
    const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
    const { ComputePipelineCache } = await import('/src/next/runtime/ComputePipelineCache.ts');
    const { FrameGraphExecutor } = await import('/src/next/runtime/FrameGraphExecutor.ts');
    const { createFivePassDemoGraph, FIVE_PASS_DEMO_SHADER } = await import('/src/next/runtime/FrameGraphDemo.ts');
    const { GpuPassProfiler } = await import('/src/gpuProfiler.ts');
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const take = value => { check(value.ok, JSON.stringify(value)); return value.value; };
    const context = take(await GpuContext.create(navigator.gpu, { deviceGeneration: 1,
      optionalFeatures: ['timestamp-query'],
      adapterOptions: { powerPreference: 'high-performance' } }));
    const device = take(context.readDevice());
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const pool = new ResourcePool(device, { residentBytes: 128, peakBytes: 128 });
    const cache = new ComputePipelineCache(device);
    const runner = new FrameGraphExecutor(context, pool);
    const profiler = new GpuPassProfiler(device, 5);
    let input, readback;
    const rounds = [], ticketIds = new Set();
    try {
      const layout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: 'unfilterable-float', viewDimension: '2d', multisampled: false } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: 'write-only', format: 'r32float', viewDimension: '2d' } },
      ] });
      const pipeline = take(await cache.get({ source: FIVE_PASS_DEMO_SHADER, entryPoint: 'main',
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }) }));
      input = device.createTexture({ size: [4, 4, 1], format: 'r32float',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING });
      readback = device.createBuffer({ size: 1024, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const pixels = Float32Array.from({ length: 16 }, (_, index) => index / 4 - 2);
      device.queue.writeTexture({ texture: input }, pixels, { bytesPerRow: 16, rowsPerImage: 4 }, [4, 4, 1]);
      await profiler.allocate();
      for (let round = 0; round < 2; round++) {
        const plan = take(createFivePassDemoGraph(pipeline));
        check(plan.passes.length === 5 && plan.textureSlots.length === 2, 'Invalid alias plan');
        const activeProfile = profiler.beginFrame();
        check(activeProfile === profiler.supported, 'Timestamp availability changed across frames');
        device.pushErrorScope('validation');
        const submitted = take(await runner.submit(plan, {
          importedTextures: new Map([['input', input]]),
          makeContext: (gpu, encoder, textures) => ({ device: gpu, encoder, textures,
            profiler: activeProfile ? profiler : undefined }),
          encodeTail: (_gpu, encoder, textures) => {
            profiler.resolve(encoder);
            encoder.copyTextureToBuffer({ texture: textures.get('output') },
              { buffer: readback, bytesPerRow: 256, rowsPerImage: 4 }, [4, 4, 1]);
          },
        }));
        check(submitted.ticket.deviceGeneration === context.deviceGeneration
          && !ticketIds.has(submitted.ticket.id), 'Frame graph ticket was reused or has the wrong device');
        ticketIds.add(submitted.ticket.id);
        const during = pool.stats();
        check(during.activeLeases === 2 && during.residentBytes === 128,
          `Alias owners not retained before fence: ${JSON.stringify(during)}`);
        const scope = device.popErrorScope();
        const outputs = take(await submitted.completed);
        check((await submitted.ticket.completed).ok, 'Frame graph ticket did not complete');
        const validation = await scope;
        check(!validation, validation?.message ?? 'Validation error');
        const timings = await profiler.read();
        if (profiler.supported) {
          check(timings?.length === 5, `Expected five timestamp pairs: ${JSON.stringify(timings)}`);
          timings.forEach((timing, index) => check(timing.name === plan.passes[index].profileLabel
            && Number.isFinite(timing.ms) && timing.ms >= 0,
          `Invalid pass timing ${index}: ${JSON.stringify(timing)}`));
        } else check(timings === null, 'Unavailable timestamps must remain explicit');
        check(outputs.size === 1 && outputs.has('output') && pool.stats().activeLeases === 1,
          'Fenced output publication failed');
        const published = take(outputs.get('output').read());
        check(published !== input, 'Output aliases imported input');
        await readback.mapAsync(GPUMapMode.READ);
        let observed;
        try {
          const rows = new Float32Array(readback.getMappedRange());
          observed = Array.from({ length: 16 }, (_, index) => rows[Math.floor(index / 4) * 64 + index % 4]);
        } finally { readback.unmap(); }
        observed.forEach((value, index) => check(value === pixels[index] + 5,
          `Round ${round}, texel ${index}: ${value} != ${pixels[index] + 5}`));
        outputs.get('output').release();
        rounds.push({ round, texelsChecked: observed.length, beforeFence: during,
          afterRelease: pool.stats(), output: observed,
          profile: { status: profiler.supported ? 'measured' : 'unavailable', timings } });
      }
      check(pool.stats().peakBytes === 128 && pool.stats().resources === 2,
        'Physical alias slots were not reused across frames');
      const trimmed = pool.trimTransient();
      check(trimmed === 2 && pool.stats().residentBytes === 0, 'Transient owners remained resident');
      check(errors.length === 0 && !context.diagnosticError(), JSON.stringify(errors));
      return { passed: true, device: context.capabilities.info, generation: context.deviceGeneration,
        rounds, physicalSlots: 2, nominalPeakBytes: pool.stats().peakBytes,
        afterCleanup: pool.stats(), gpuErrors: errors,
        profilerBufferBytesOutsidePool: profiler.supported ? 160 : 0,
        scope: 'Five-pass execution/fences/alias reuse/timestamps on this device; no backend or performance qualification' };
    } finally {
      try { readback?.unmap(); } catch { /* may already be unmapped */ }
      readback?.destroy(); input?.destroy(); profiler.destroy(); cache.dispose(); pool.dispose(); context.dispose();
    }
  }), new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Executor smoke exceeded 30 seconds')), 30_000); })]);
  if (result.passed) {
    await page.evaluate(summary => {
      document.body.style.cssText = 'font:16px/1.5 ui-monospace,monospace;background:#10202a;color:#e5f5f3;padding:32px';
      document.body.textContent = [
        'RF-12 FrameGraphExecutor · Apple Metal',
        `Device: ${summary.device.vendor}/${summary.device.architecture}`,
        `Five passes · ${summary.rounds.length} recompiled frames · ${summary.physicalSlots} alias slots`,
        ...summary.rounds.map(row => `Frame ${row.round}: ${row.texelsChecked}/16 texels; ${row.profile.status}; ${row.profile.timings?.length ?? 0} passes`),
        `Pool after cleanup: ${summary.afterCleanup.residentBytes} bytes, ${summary.afterCleanup.activeLeases} leases`,
      ].join('\n');
      document.body.style.whiteSpace = 'pre-wrap';
    }, result);
    screenshotPath = output.replace(/\.json$/i, '') + '.png';
    await mkdir(dirname(screenshotPath), { recursive: true });
    await page.screenshot({ path: screenshotPath, fullPage: true });
  }
} catch (error) {
  result = { passed: false, failure: String(error) };
} finally { clearTimeout(timeout); await browser.close(); }
const report = { ...result, base, screenshot: screenshotPath, pageErrors, consoleErrors,
  observedAt: new Date().toISOString() };
report.passed = report.passed && pageErrors.length === 0 && consoleErrors.length === 0;
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) throw Error(JSON.stringify(report));
console.log(JSON.stringify({ passed: true, output, device: report.device,
  physicalSlots: report.physicalSlots, nominalPeakBytes: report.nominalPeakBytes,
  rounds: report.rounds.map(row => ({ round: row.round, texelsChecked: row.texelsChecked,
    profile: row.profile })),
  afterCleanup: report.afterCleanup }));
