#!/usr/bin/env node
// Bounded L1 device-loss/recovery probe against an existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const base = option('--base'), output = option('--output');
if (!base || !output || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(base)) {
  throw Error('Usage: --base http://localhost:<Portly-port> --output <local-json>');
}
const screenshot = output.replace(/\.json$/i, '') + '.png';
const browser = await chromium.launch({ headless: true,
  executablePath: process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined,
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [], consoleErrors = [];
let result, timeout;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/__next-framegraph-recovery', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,"><title>Frame graph recovery</title>' }));
  await page.goto(new URL('/__next-framegraph-recovery', base).href, { waitUntil: 'load' });
  result = await Promise.race([page.evaluate(async () => {
    const { GpuContext } = await import('/src/next/runtime/GpuContext.ts');
    const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
    const { ComputePipelineCache } = await import('/src/next/runtime/ComputePipelineCache.ts');
    const { FrameGraphExecutor } = await import('/src/next/runtime/FrameGraphExecutor.ts');
    const { createFivePassDemoGraph, FIVE_PASS_DEMO_SHADER } = await import('/src/next/runtime/FrameGraphDemo.ts');
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const take = value => { check(value.ok, JSON.stringify(value)); return value.value; };
    const errors = [], generations = [];
    let oldOutput;
    async function exercise(generation, forceLoss) {
      const context = take(await GpuContext.create(navigator.gpu, { deviceGeneration: generation,
        adapterOptions: { powerPreference: 'high-performance' } }));
      const device = take(context.readDevice(generation));
      device.addEventListener('uncapturederror', event => errors.push(event.error.message));
      const pool = new ResourcePool(device, { residentBytes: 128, peakBytes: 128 });
      const cache = new ComputePipelineCache(device);
      const runner = new FrameGraphExecutor(context, pool);
      const stopOwners = context.onTerminal(() => { cache.dispose(); pool.dispose(); });
      let input, readback, output;
      try {
        const layout = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE,
            texture: { sampleType: 'unfilterable-float', viewDimension: '2d', multisampled: false } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE,
            storageTexture: { access: 'write-only', format: 'r32float', viewDimension: '2d' } },
        ] });
        const pipeline = take(await cache.get({ source: FIVE_PASS_DEMO_SHADER, entryPoint: 'main',
          layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }) }));
        const plan = take(createFivePassDemoGraph(pipeline));
        input = device.createTexture({ size: [4, 4, 1], format: 'r32float',
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING });
        readback = device.createBuffer({ size: 1024, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const pixels = Float32Array.from({ length: 16 }, (_, index) => generation + index / 4);
        device.queue.writeTexture({ texture: input }, pixels, { bytesPerRow: 16, rowsPerImage: 4 }, [4, 4, 1]);
        device.pushErrorScope('validation');
        const submitted = take(await runner.submit(plan, {
          importedTextures: new Map([['input', input]]),
          makeContext: (gpu, encoder, textures) => ({ device: gpu, encoder, textures }),
          encodeTail: (_gpu, encoder, textures) => encoder.copyTextureToBuffer(
            { texture: textures.get('output') }, { buffer: readback, bytesPerRow: 256, rowsPerImage: 4 }, [4, 4, 1]),
        }));
        check(submitted.deviceGeneration === generation && pool.stats().activeLeases === 2,
          'Submission did not retain two owners in the expected generation');
        output = take(await submitted.completed).get('output');
        check(output && take(output.read()) !== input, 'Fenced output lease missing');
        const validation = await device.popErrorScope();
        check(!validation, validation?.message ?? 'Validation error');
        await readback.mapAsync(GPUMapMode.READ);
        const rows = new Float32Array(readback.getMappedRange());
        const observed = Array.from({ length: 16 }, (_, index) => rows[Math.floor(index / 4) * 64 + index % 4]);
        readback.unmap();
        observed.forEach((value, index) => check(value === pixels[index] + 5,
          `Generation ${generation}, texel ${index}: ${value} != ${pixels[index] + 5}`));
        const beforeTerminal = pool.stats();
        check(beforeTerminal.activeLeases === 1 && beforeTerminal.residentBytes === 128,
          'Published output was not kept alive after the fence');
        if (forceLoss) {
          oldOutput = output;
          device.destroy();
          await device.lost;
          check(context.status().state === 'device-lost', 'Context did not observe device loss');
          check(!oldOutput.read().ok, 'Old output remained readable after loss');
        } else {
          check(!oldOutput.read().ok, 'Recovery revived an old-generation lease');
          output.release();
          check(pool.trimTransient() === 2, 'Recovered pool left transient owners alive');
          context.dispose();
        }
        check(pool.stats().residentBytes === 0 && pool.stats().activeLeases === 0,
          'Terminal generation retained GPU owners');
        check(cache.stats().state !== 'open', 'Terminal generation retained pipeline cache');
        return { deviceGeneration: generation, forcedLoss: forceLoss, texelsChecked: observed.length,
          beforeTerminal, terminal: context.status(), pool: pool.stats(), cache: cache.stats() };
      } finally {
        try { readback?.unmap(); } catch { /* already unmapped or lost */ }
        output?.release(); readback?.destroy(); input?.destroy();
        stopOwners(); cache.dispose(); pool.dispose(); context.dispose();
      }
    }
    generations.push(await exercise(1, true));
    generations.push(await exercise(2, false));
    check(errors.length === 0, JSON.stringify(errors));
    return { passed: true, generations, gpuErrors: errors,
      scope: 'Five-pass graph after forced loss/recovery on one Metal adapter; no backend or cross-device qualification' };
  }), new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Recovery smoke exceeded 30 seconds')), 30_000); })]);
  if (result.passed) {
    await page.evaluate(summary => {
      document.body.style.cssText = 'font:16px/1.5 ui-monospace,monospace;background:#10202a;color:#e5f5f3;padding:32px;white-space:pre-wrap';
      document.body.textContent = [
        'RF-12 FrameGraphExecutor · loss and recovery',
        ...summary.generations.map(row => `Generation ${row.deviceGeneration}: ${row.texelsChecked}/16 texels; ${row.terminal.state}; ${row.pool.residentBytes} bytes left`),
        `GPU errors: ${summary.gpuErrors.length}`,
      ].join('\n');
    }, result);
    await mkdir(dirname(screenshot), { recursive: true });
    await page.screenshot({ path: screenshot, fullPage: true });
  }
} catch (error) {
  result = { passed: false, failure: String(error) };
} finally { clearTimeout(timeout); await browser.close(); }
const report = { ...result, base, screenshot, pageErrors, consoleErrors, observedAt: new Date().toISOString() };
report.passed = report.passed && pageErrors.length === 0 && consoleErrors.length === 0;
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) throw Error(JSON.stringify(report));
console.log(JSON.stringify({ passed: true, output, screenshot,
  generations: report.generations.map(row => ({ deviceGeneration: row.deviceGeneration,
    texelsChecked: row.texelsChecked, terminal: row.terminal.state,
    residentBytes: row.pool.residentBytes, activeLeases: row.pool.activeLeases })) }));
