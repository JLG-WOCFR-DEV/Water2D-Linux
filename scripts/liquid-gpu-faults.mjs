#!/usr/bin/env node
// Browser fault contract, including an actual owned GPUDevice.destroy() while the runtime is ready.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4198'),
  out = option('--out', 'output/p15/gpu-faults.json');
const mission = `liquid-gpu-faults:${process.pid}`,
  lockPath = defaultLockPath();
if (!acquire(lockPath, mission).ok) {
  console.error('GPU lock held');
  process.exit(3);
}
let browser;
const results = [];
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  for (const scenario of [
    'webgpu-unavailable',
    'adapter-unavailable',
    'device-request-failed',
    'device-lost',
  ]) {
    const context = await browser.newContext({ viewport: { width: 320, height: 180 } });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/p15-fault.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<html><body><canvas id="water"></canvas></body></html>',
      }),
    );
    await page.goto(`${base}/p15-fault.html`);
    await page.bringToFront();
    const row = await page.evaluate(async (scenario) => {
      if (scenario === 'webgpu-unavailable') Object.defineProperty(navigator, 'gpu', { value: undefined });
      if (scenario === 'adapter-unavailable')
        Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
      if (scenario === 'device-request-failed')
        Object.defineProperty(navigator, 'gpu', {
          value: {
            requestAdapter: async () => ({
              info: { isFallbackAdapter: false },
              limits: { maxStorageBufferBindingSize: 128 * 1024 ** 2 },
              requestDevice: async () => {
                throw new Error('P15 injected device refusal');
              },
            }),
          },
        });
      const { LiquidRuntime } = await import('/src/next/liquid/runtime.ts');
      const { default: scene } = await import('/src/next/content/scenes/vagues.json?import');
      const runtime = new LiquidRuntime({ canvas: document.getElementById('water'), scene });
      runtime.resize(320, 180, 1);
      await runtime.start();
      let readyBeforeLoss = null,
        tickBeforeLoss = null;
      if (scenario === 'device-lost') {
        await new Promise((resolve) => setTimeout(resolve, 100));
        readyBeforeLoss = runtime.status().phase === 'ready';
        tickBeforeLoss = runtime.status().tick;
        // TypeScript private field, inspected only by this development verification (not part of the UI API).
        runtime.device.destroy();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const status = runtime.status(),
        tick = status.tick;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const stopped = runtime.status().tick === tick && runtime.status().phase === 'fault';
      runtime.dispose();
      return {
        phase: status.phase,
        errorCode: status.errorCode,
        error: status.error,
        stopped,
        readyBeforeLoss,
        tickBeforeLoss,
      };
    }, scenario);
    results.push({
      scenario,
      ...row,
      errors,
      passed:
        row.phase === 'fault' &&
        row.errorCode === scenario &&
        row.stopped &&
        (scenario !== 'device-lost' || row.readyBeforeLoss) &&
        !errors.length,
    });
    await context.close();
  }
  writeFileSync(out, JSON.stringify({ browserVersion: browser.version(), results }, null, 2) + '\n');
  console.log(JSON.stringify(results));
} finally {
  try {
    await browser?.close();
  } finally {
    release(lockPath, mission);
  }
}
process.exitCode = results.every((r) => r.passed) ? 0 : 1;
