#!/usr/bin/env node
// RF-20 pre-correction observation of the actual GPU guide; run via Portly.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw Error(`Missing ${name} value`);
  return value;
};
const base = new URL(option('--base', 'http://127.0.0.1:4186'));
const output = option('--output', 'output/refonte-w1/rf20-wave-field/diagnostic.json');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.protocol !== 'http:') {
  throw Error('A local Portly-managed HTTP server is required');
}
const allowed = new Set(['--base', '--output']);
for (let index = 0; index < args.length; index += 2) {
  if (!allowed.has(args[index]) || !args[index + 1] || args[index + 1].startsWith('--')) throw Error('Unknown or incomplete option');
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
const sources = await Promise.all([
  ['src/heightfieldSurface3d.ts', '../src/heightfieldSurface3d.ts'],
  ['src/gpuProfiler.ts', '../src/gpuProfiler.ts'],
  ['scripts/rf20-wave-field.mjs', './rf20-wave-field.mjs'],
].map(async ([path, location]) => ({ path, sha256: sha256(await readFile(new URL(location, import.meta.url))) })));
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'] });
let page;
const pageErrors = [], consoleErrors = [], networkErrors = [];
let result;
try {
  page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__rf20-wave-field', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body>RF-20 GPU guide diagnostic</body></html>' }));
  await page.goto(new URL('/__rf20-wave-field', base).href, { waitUntil: 'load', timeout: 15000 });
  let timeout;
  try { result = await Promise.race([page.evaluate(async () => {
    const { HeightfieldSurface3D } = await import('/src/heightfieldSurface3d.ts');
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw Error('GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    device.pushErrorScope('validation');
    const dt = 1 / 120, speed = 42, damping = 0.85;
    const sampleEvery = 12, modeSteps = 1200, reflectionSteps = 240, reflectionEvery = 3;
    const bounds = { minX: -44, maxX: 44, minZ: -44, maxZ: 44 };
    const indexOf = (x, z, n, domain) => {
      const i = Math.round((x - domain.minX) / (domain.maxX - domain.minX) * (n - 1));
      const j = Math.round((z - domain.minZ) / (domain.maxZ - domain.minZ) * (n - 1));
      return (j * n + i) * 2;
    };
    const boundaryMaximum = (state, n) => {
      let maximum = 0;
      for (let j = 0; j < n; j++) for (const i of [0, n - 1]) {
        const offset = (j * n + i) * 2;
        maximum = Math.max(maximum, Math.abs(state[offset]), Math.abs(state[offset + 1]));
      }
      for (let i = 0; i < n; i++) for (const j of [0, n - 1]) {
        const offset = (j * n + i) * 2;
        maximum = Math.max(maximum, Math.abs(state[offset]), Math.abs(state[offset + 1]));
      }
      return maximum;
    };
    const createInitial = (n, domain, shape) => {
      const state = new Float32Array(n * n * 2);
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
        const u = i / (n - 1), v = j / (n - 1);
        const x = domain.minX + u * (domain.maxX - domain.minX);
        const z = domain.minZ + v * (domain.maxZ - domain.minZ);
        state[(j * n + i) * 2] = shape === 'mode'
          ? Math.sin(Math.PI * u) * Math.sin(Math.PI * v)
          : Math.exp(-((x - 10) ** 2 + z ** 2) / (2 * 5 ** 2));
      }
      return state;
    };
    const run = async (n, domain, shape, steps, every, sensor) => {
      const surface = await HeightfieldSurface3D.create(device, { resolution: n, ...domain, waterLevel: 0 });
      try {
        const initial = createInitial(n, domain, shape);
        device.queue.writeBuffer(surface.stateBuffer, 0, initial);
        const series = [];
        for (let tick = 0; tick <= steps; tick++) {
          if (tick > 0) surface.step(dt);
          if (tick % every !== 0) continue;
          const state = await surface.readState();
          let signedMeanHeight = 0, rmsHeight = 0, finite = true;
          for (let offset = 0; offset < state.length; offset += 2) {
            const h = state[offset], v = state[offset + 1];
            finite &&= Number.isFinite(h) && Number.isFinite(v);
            signedMeanHeight += h; rmsHeight += h * h;
          }
          series.push({ seconds: tick * dt, heightAtSensor: state[indexOf(sensor[0], sensor[1], n, domain)],
            signedMeanHeight: signedMeanHeight / (n * n), rmsHeight: Math.sqrt(rmsHeight / (n * n)),
            boundaryMaxAbsHeightOrVelocity: boundaryMaximum(state, n), finite });
        }
        return { resolution: n, domain, shape, steps, dtSeconds: dt, sampleEverySteps: every, sensor,
          nominalCellSize: (domain.maxX - domain.minX) / (n - 1), series };
      } finally { await device.queue.onSubmittedWorkDone(); surface.destroy(); }
    };
    let scopeOpen = true;
    try {
      const mode = await run(128, bounds, 'mode', modeSteps, sampleEvery, [0, 0]);
      const wide = { minX: -44, maxX: 132, minZ: -44, maxZ: 132 };
      const short = await run(128, bounds, 'gaussian', reflectionSteps, reflectionEvery, [25, 0]);
      const control = await run(255, wide, 'gaussian', reflectionSteps, reflectionEvery, [25, 0]);
      const peaks = mode.series.filter((sample, index, all) => index > 0 && index < all.length - 1
        && sample.seconds > 1 && sample.heightAtSensor > 0
        && sample.heightAtSensor >= all[index - 1].heightAtSensor
        && sample.heightAtSensor > all[index + 1].heightAtSensor);
      const observedPeriods = peaks.slice(1).map((peak, index) => peak.seconds - peaks[index].seconds);
      const omega = speed * Math.PI * Math.SQRT2 / (bounds.maxX - bounds.minX);
      const continuousPeriod = 2 * Math.PI / Math.sqrt(omega * omega - (damping / 2) ** 2);
      const difference = short.series.map((sample, index) => ({ seconds: sample.seconds,
        shortHeight: sample.heightAtSensor, wideHeight: control.series[index].heightAtSensor,
        shortMinusWide: sample.heightAtSensor - control.series[index].heightAtSensor }));
      const early = difference.filter(sample => sample.seconds <= 0.75);
      const late = difference.filter(sample => sample.seconds >= 0.95 && sample.seconds <= 1.75);
      const negativeReturn = late.reduce((min, sample) => sample.shortMinusWide < min.shortMinusWide ? sample : min);
      const allFinite = [...mode.series, ...short.series, ...control.series].every(sample => sample.finite);
      const maxBoundary = Math.max(...[...mode.series, ...short.series, ...control.series]
        .map(sample => sample.boundaryMaxAbsHeightOrVelocity));
      const error = await device.popErrorScope();
      scopeOpen = false;
      if (error) gpuErrors.push(error.message);
      if (gpuErrors.length) throw Error(JSON.stringify(gpuErrors));
      return { measurementStatus: allFinite ? 'preliminary' : 'invalid', physicsVerdict: 'not-assessed',
        adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
          device: adapter.info.device, description: adapter.info.description }, gpuErrors,
        manifest: { solver: 'existing HeightfieldSurface3D GPU guide only', initialMode: 'sin(pi*u)sin(pi*v), unit height, zero velocity',
          reflectionInitial: 'Gaussian height centered at x=10,z=0, sigma=5, zero velocity',
          shortDomain: bounds, wideControlDomain: wide, shortResolution: 128, wideResolution: 255,
          cellSizeWorldUnits: 88 / 127, speedWorldUnitsPerSecond: speed, dampingPerSecond: damping,
          boundary: 'h=0 and vertical guide velocity=0 on all edges', heightClampWorldUnits: [-32, 32],
          dtSeconds: dt, externalWork: 'none after initial state', depthMetres: null, gravityMPerSecond2: null,
          legacyMetresPerWorldUnit: null },
        mode: { continuousDirichletPeriodSeconds: continuousPeriod,
          observedPositivePeakTimesSeconds: peaks.map(peak => peak.seconds),
          observedPeriodsSeconds: observedPeriods,
          observedMeanPeriodSeconds: observedPeriods.length
            ? observedPeriods.reduce((sum, period) => sum + period, 0) / observedPeriods.length : null,
          initialSignedMeanHeight: mode.series[0].signedMeanHeight,
          finalSignedMeanHeight: mode.series.at(-1).signedMeanHeight, samples: mode.series },
        reflection: { shortDomain: short.domain, wideControlDomain: control.domain,
          directTravelSeconds: (25 - 10) / speed, shortWallReturnTravelSeconds: ((44 - 10) + (44 - 25)) / speed,
          earlyMaxAbsShortMinusWide: Math.max(...early.map(sample => Math.abs(sample.shortMinusWide))),
          lateMostNegativeShortMinusWide: negativeReturn, samples: difference },
        maximumBoundaryHeightOrVelocity: maxBoundary,
        limits: ['These are guide-state measurements, not particle-fluid wave or mass/volume conservation.',
          'The wide-domain control has matching cell pitch but a larger z domain; compare before other boundaries can return.',
          'A negative short-minus-wide return isolates the fixed-height boundary response, not a physical no-flux wall.',
          'No fluid depth/gravity input, reaction force, piston work or dynamic body impulse is available in this guide.',
          'Continuous PDE period is an independent reference for the declared Dirichlet guide, not a seiche oracle for real water.',
          'No RF-20 threshold or G-SOLVER/G0 qualification follows from this bounded observation.'] };
    } finally {
      if (scopeOpen) await device.popErrorScope();
      device.destroy();
    }
  }), new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('GPU diagnostic exceeded 60 seconds')), 60000); })]);
  } finally { clearTimeout(timeout); }
} catch (error) { result = { measurementStatus: 'invalid', physicsVerdict: 'not-assessed', error: String(error) }; }
finally { await browser.close(); }
const report = { schemaVersion: 1, ...result, pageErrors, consoleErrors, networkErrors,
  provenance: { runtime: { node: process.version, platform: process.platform, architecture: process.arch }, sources },
  observedAt: new Date().toISOString(), base: base.origin };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
if (report.measurementStatus === 'invalid' || pageErrors.length || consoleErrors.length || networkErrors.length) {
  throw Error(`RF-20 GPU guide diagnostic failed; report: ${output}`);
}
console.log(JSON.stringify({ output, adapter: report.adapter, mode: {
  continuousPeriodSeconds: report.mode.continuousDirichletPeriodSeconds,
  observedMeanPeriodSeconds: report.mode.observedMeanPeriodSeconds,
  peaks: report.mode.observedPositivePeakTimesSeconds },
reflection: { early: report.reflection.earlyMaxAbsShortMinusWide,
  late: report.reflection.lateMostNegativeShortMinusWide }, boundary: report.maximumBoundaryHeightOrVelocity }));
