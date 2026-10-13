#!/usr/bin/env node
// One bounded Chromium smoke. Invoke only through Portly, against its managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2), options = { output: 'output/refonte-w1/gpucontext-smoke.json', headed: false };
for (let index = 0; index < args.length; index++) {
  const flag = args[index];
  if (flag === '--headed') options.headed = true;
  else if (['--base', '--chromium', '--output'].includes(flag)) {
    const value = args[++index];
    if (!value || value.startsWith('--')) throw Error(`Missing value for ${flag}`);
    options[flag.slice(2)] = value;
  } else throw Error(`Unknown option: ${flag}`);
}
if (!options.base) throw Error('Pass --base for an existing Portly-managed Vite server');
const base = new URL(options.base);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !['http:', 'https:'].includes(base.protocol)) {
  throw Error('A local Vite origin is required');
}
const screenshot = options.output.replace(/(?:\.json)?$/, '.png');
const browser = await chromium.launch({ headless: !options.headed,
  executablePath: options.chromium || process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'],
});
let deadline;
let page;
const pageErrors = [], consoleErrors = [];
try {
  page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/__next-gpucontext-smoke', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>Next GPU context smoke</title><style>body{font:16px system-ui;background:#f3f5f7;color:#17212b;padding:36px}pre{white-space:pre-wrap;font:14px ui-monospace}</style><h1>Next GPU context smoke</h1><p id="status">Running a bounded startup calibration and recovery check…</p><pre id="result"></pre>' }));
  await page.goto(new URL('/__next-gpucontext-smoke', base).href, { waitUntil: 'load', timeout: 15000 });
  const result = await Promise.race([
    page.evaluate(async () => {
      const { GpuContext } = await import('/src/next/runtime/GpuContext.ts');
      const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
      const { ComputePipelineCache } = await import('/src/next/runtime/ComputePipelineCache.ts');
      const check = (condition, detail) => { if (!condition) throw Error(detail); };
      const take = result => { check(result.ok, JSON.stringify(result)); return result.value; };
      const gpuErrors = [], generations = [];
      const progress = { stage: 'initializing', generations, gpuErrors };
      window.__gpuContextSmoke = progress;
      let allocationCalls = 0, destructionCalls = 0, scratchResidentBytes = 0, scratchPeakBytes = 0;
      // Independent startup reservation. This is nominal scratch storage, not driver memory.
      const scratchReservationBytes = 65536;
      const recordReservation = () => {
        progress.reservation = { nominalBytes: scratchReservationBytes, peakNominalBytes: scratchPeakBytes,
          finalNominalBytes: scratchResidentBytes, allocations: allocationCalls, destroys: destructionCalls };
      };
      recordReservation();
      async function exercise(deviceGeneration, forceLoss) {
        progress.stage = `create-generation-${deviceGeneration}`;
        const context = take(await GpuContext.create(navigator.gpu, { deviceGeneration,
          adapterOptions: { powerPreference: 'high-performance' },
          optionalFeatures: ['timestamp-query', 'subgroups', 'shader-f16', 'immediates'],
          limits: { maxBufferSize: 65536, maxStorageBufferBindingSize: 65536 } }));
        const device = take(context.readDevice(deviceGeneration));
        progress.current = { deviceGeneration, capabilities: context.capabilities, forcedLoss: forceLoss };
        const cache = new ComputePipelineCache(device), pool = new ResourcePool(device, { residentBytes: 64, peakBytes: 128 });
        const stopOwners = context.onTerminal(() => { cache.dispose(); pool.dispose(); });
        const originalCreate = device.createBuffer.bind(device);
        // Observe the real allocation and destruction; do not allocate a fictitious reservation.
        Object.defineProperty(device, 'createBuffer', { configurable: true, value: descriptor => {
          check(descriptor.size === scratchReservationBytes, `Unexpected calibration allocation ${descriptor.size}`);
          check(scratchResidentBytes + descriptor.size <= scratchReservationBytes, 'Startup scratch reservation exceeded');
          const buffer = originalCreate(descriptor), originalDestroy = buffer.destroy.bind(buffer);
          allocationCalls++; scratchResidentBytes += descriptor.size; scratchPeakBytes = Math.max(scratchPeakBytes, scratchResidentBytes);
          recordReservation();
          let released = false;
          Object.defineProperty(buffer, 'destroy', { configurable: true, value: () => {
            if (!released) { released = true; destructionCalls++; scratchResidentBytes -= descriptor.size; recordReservation(); }
            originalDestroy();
          } });
          return buffer;
        } });
        device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
        try {
          progress.stage = `calibrate-generation-${deviceGeneration}`;
          const calibrationResult = await context.calibrate();
          progress.current.calibrationResult = calibrationResult;
          const calibration = take(calibrationResult);
          check(calibration.metric === 'submission-fence-wall', 'Calibration metric was not wall/fence');
          check(calibration.deviceGeneration === deviceGeneration, 'Calibration belongs to another device generation');
          check(calibration.elapsedMs >= 200 && calibration.elapsedMs <= 250 && calibration.samples > 0,
            `Unexpected bounded window ${JSON.stringify(calibration)}`);
          check(scratchResidentBytes === 0, 'Scratch buffer retained after calibration');
          check(!context.diagnosticError(), `Uncaptured diagnostic: ${context.diagnosticError()}`);
          check(context.capabilities.qualification === 'unqualified', 'Smoke fabricated hardware qualification');
          const capabilities = context.capabilities;
          progress.stage = `terminal-generation-${deviceGeneration}`;
          if (forceLoss) {
            device.destroy(); await device.lost;
            check(context.readDevice().code === 'device-lost', 'Lost context retained its device');
            check((await context.calibrate()).code === 'device-lost', 'Lost context accepted calibration');
            check(cache.stats().state !== 'open' && pool.stats().state !== 'open', 'Dependent owners stayed open after loss');
          } else {
            check(context.readDevice(deviceGeneration - 1).code === 'stale', 'Fresh context accepted old generation');
            context.dispose();
            check(context.readDevice().code === 'disposed', 'Disposed context retained device');
          }
          check(pool.stats().residentBytes === 0 && pool.stats().reservedBytes === 0, 'Dependent pool retained bytes');
          return { deviceGeneration, forcedLoss: forceLoss, capabilities, calibration, terminal: context.status(),
            cache: cache.stats(), pool: pool.stats(), scratchResidentBytes };
        } finally {
          stopOwners(); cache.dispose(); pool.dispose(); context.dispose();
          delete device.createBuffer;
        }
      }
      generations.push(await exercise(1, true));
      generations.push(await exercise(2, false));
      progress.stage = 'complete';
      check(allocationCalls === 2 && destructionCalls === 2 && scratchResidentBytes === 0, 'Scratch lifetime census mismatch');
      check(gpuErrors.length === 0, JSON.stringify(gpuErrors));
      const report = { passed: true, generations, gpuErrors, reservation: { nominalBytes: scratchReservationBytes,
        peakNominalBytes: scratchPeakBytes, finalNominalBytes: scratchResidentBytes, allocations: allocationCalls, destroys: destructionCalls },
        metric: 'submission-fence-wall; includes browser/queue/error-scope overhead; no exclusive GPU time',
        qualification: 'unqualified', tier: null,
        scope: 'GpuContext startup capability/lifetime/calibration smoke; forced device.destroy loss and fresh recovery; no full RF-12 acceptance',
        userAgent: navigator.userAgent };
      document.querySelector('#status').textContent = 'Passed: two device generations, forced loss and recovery, scratch released.';
      document.querySelector('#result').textContent = JSON.stringify({ family: generations[0].capabilities.family,
        calibration: generations.map(generation => generation.calibration), reservation: report.reservation,
        gpuErrors, qualification: report.qualification, tier: report.tier }, null, 2);
      return report;
    }),
    new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('GPU context smoke exceeded 30 seconds')), 30000); }),
  ]);
  const report = { ...result, pageErrors, consoleErrors, observedAt: new Date().toISOString(), base: base.origin, screenshot };
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
  await page.screenshot({ path: screenshot, fullPage: true });
  if (pageErrors.length || consoleErrors.length) throw Error(JSON.stringify({ pageErrors, consoleErrors }));
  console.log(JSON.stringify({ passed: true, output: options.output, screenshot,
    family: report.generations[0].capabilities.family, generations: report.generations.map(generation => ({
      deviceGeneration: generation.deviceGeneration, elapsedMs: generation.calibration.elapsedMs,
      samples: generation.calibration.samples, metric: generation.calibration.metric })), reservation: report.reservation,
    qualification: report.qualification, tier: report.tier }));
} catch (error) {
  // Preserve the refused result and actual partial counters before propagating failure.
  // A failed smoke is evidence, even when evaluate never returned a success report.
  let progress = null;
  try { progress = await page?.evaluate(() => window.__gpuContextSmoke ?? null); } catch { /* Browser may have terminated. */ }
  const report = { passed: false, failure: { name: error?.name ?? 'Error', message: error?.message ?? String(error), stack: error?.stack ?? null },
    progress, pageErrors, consoleErrors, observedAt: new Date().toISOString(), base: base.origin,
    metric: 'submission-fence-wall', qualification: 'unqualified', tier: null, screenshot };
  await mkdir(dirname(options.output), { recursive: true });
  await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`);
  try { await page?.screenshot({ path: screenshot, fullPage: true, timeout: 5000 }); } catch { /* JSON remains usable when capture fails. */ }
  console.error(JSON.stringify({ passed: false, output: options.output, stage: progress?.stage ?? null, failure: report.failure.message }));
  throw error;
} finally {
  clearTimeout(deadline);
  await browser.close();
}
