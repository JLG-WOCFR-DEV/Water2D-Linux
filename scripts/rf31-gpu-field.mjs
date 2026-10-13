#!/usr/bin/env node
// RF-31: reconstruct Zhu–Bridson from RF-30 particles into a WebGPU 3D texture.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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
const directory = option('--snapshots', 'output/snapshots/rf30-2026-10-11-r2');
const output = option('--output', 'output/refonte-w1/rf31-gpu-field/probe.json');
const selected = option('--scene', 'all');
const selectedFormat = option('--format', 'r32float');
if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
  throw Error('A local Portly-managed HTTP server is required');
}
if (!['both', 'r32float', 'r16float'].includes(selectedFormat)) throw Error('Invalid RF-31 format');
for (let index = 0; index < args.length; index += 2) {
  if (!['--base', '--snapshots', '--output', '--scene', '--format'].includes(args[index])
    || !args[index + 1] || args[index + 1].startsWith('--')) throw Error('Unknown or incomplete RF-31 option');
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
const manifestBytes = await readFile(join(directory, 'manifest.json'));
const manifest = JSON.parse(manifestBytes.toString('utf8'));
if (manifest.schemaVersion !== 1 || manifest.entries?.length !== 6) throw Error('Expected six RF-30 snapshots');
const entries = manifest.entries.filter(entry => selected === 'all' || entry.fixture.sceneId === selected);
if (!entries.length) throw Error('Unknown RF-31 scene');
const files = new Map();
for (const entry of entries) {
  if (!/^[a-z0-9-]+\.bin$/.test(entry.file) || files.has(entry.file)) throw Error('Invalid RF-30 filename');
  const bytes = await readFile(join(directory, entry.file));
  if (bytes.byteLength !== entry.byteLength || sha256(bytes) !== entry.sha256) {
    throw Error(`RF-30 identity mismatch: ${entry.file}`);
  }
  files.set(entry.file, bytes);
}
const sourceFiles = ['src/next/dev/particleSnapshot.ts', 'src/next/dev/rf31Fields.ts',
  'src/next/dev/rf31GpuField.ts', 'scripts/rf31-gpu-field.mjs'];
const sources = await Promise.all(sourceFiles.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [], consoleErrors = [], networkErrors = [], observations = [];
let adapterIdentity;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__rf31-gpu', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body>RF-31 GPU field</body></html>' }));
  await page.route('**/__rf31-data/*', route => {
    const file = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));
    const bytes = files.get(file);
    return bytes ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: bytes })
      : route.fulfill({ status: 404, body: 'unknown snapshot' });
  });
  await page.goto(new URL('/__rf31-gpu', base).href, { waitUntil: 'load', timeout: 15000 });
  for (const entry of entries) {
    const observation = await page.evaluate(async ({ file, target, selectedFormat }) => {
      const [{ decodeParticleSnapshot }, { sampleRf31Fields }, { buildRf31GpuZhuField }] = await Promise.all([
        import('/src/next/dev/particleSnapshot.ts'), import('/src/next/dev/rf31Fields.ts'),
        import('/src/next/dev/rf31GpuField.ts'),
      ]);
      const response = await fetch(`/__rf31-data/${file}`);
      if (!response.ok) throw Error(`Cannot load ${file}`);
      const snapshot = decodeParticleSnapshot(await response.arrayBuffer());
      const grid = sampleRf31Fields(snapshot, target < 100000 ? 8 : 16);
      if (!navigator.gpu) throw Error('WebGPU unavailable');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw Error('GPU adapter unavailable');
      const requiredFeatures = adapter.features.has('timestamp-query') ? ['timestamp-query'] : [];
      const device = await adapter.requestDevice({ requiredFeatures });
      const gpuErrors = [];
      device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
      device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
      let scopes = 2;
      try {
        const formats = selectedFormat === 'both' ? ['r32float', 'r16float'] : [selectedFormat];
        const results = [];
        for (const format of formats) {
          const gpu = await buildRf31GpuZhuField(device, snapshot, grid, format, 5);
          const reference = grid.zhuBridsonPotential;
          let squaredError = 0, absoluteError = 0, maxAbsoluteError = 0;
          let signMismatch = 0, farSignMismatch = 0, nonfinite = 0;
          for (let index = 0; index < reference.length; index++) {
            const actual = gpu.values[index], expected = reference[index];
            if (!Number.isFinite(actual)) { nonfinite++; continue; }
            const difference = Math.abs(actual - expected);
            absoluteError += difference; squaredError += difference * difference;
            maxAbsoluteError = Math.max(maxAbsoluteError, difference);
            if ((actual < 0) !== (expected < 0)) {
              signMismatch++;
              if (Math.abs(expected) > 0.25) farSignMismatch++;
            }
          }
          results.push({ format, cells: reference.length, nonfinite, signMismatch, farSignMismatch,
            meanAbsoluteError: absoluteError / reference.length,
            rootMeanSquaredError: Math.sqrt(squaredError / reference.length), maxAbsoluteError,
            gpuPassMs: gpu.gpuPassMs, gpuConversionMs: gpu.gpuConversionMs,
            logicalBytes: gpu.logicalBytes });
        }
        const validation = await device.popErrorScope(); scopes--;
        const memory = await device.popErrorScope(); scopes--;
        for (const error of [validation, memory]) if (error) gpuErrors.push(error.message);
        if (gpuErrors.length) throw Error(JSON.stringify(gpuErrors));
        return { sceneId: snapshot.sceneId, particleCount: snapshot.particleCount,
          grid: { dimensions: grid.dimensions, voxelSize: grid.voxelSize },
          adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
            device: adapter.info.device, description: adapter.info.description },
          timestampQuery: device.features.has('timestamp-query'), results, gpuErrors };
      } finally {
        await device.queue.onSubmittedWorkDone();
        while (scopes) { await device.popErrorScope(); scopes--; }
        device.destroy();
      }
    }, { file: entry.file, target: entry.fixture.target, selectedFormat });
    if (adapterIdentity && JSON.stringify(adapterIdentity) !== JSON.stringify(observation.adapter)) {
      throw Error('RF-31 adapter changed during GPU run');
    }
    adapterIdentity = observation.adapter;
    observations.push({ ...observation, snapshotSha256: entry.sha256 });
    console.log(JSON.stringify({ sceneId: observation.sceneId, particleCount: observation.particleCount,
      results: observation.results.map(result => ({ format: result.format, cells: result.cells,
        maxAbsoluteError: result.maxAbsoluteError, farSignMismatch: result.farSignMismatch,
        gpuPassMs: result.gpuPassMs, gpuConversionMs: result.gpuConversionMs })) }));
  }
  const report = { schemaVersion: 1, status: 'measured', adapter: adapterIdentity,
    userAgent: await page.evaluate(() => navigator.userAgent), browserVersion: browser.version(),
    timestampQuery: observations.every(item => item.timestampQuery), observations,
    sourceManifestSha256: sha256(manifestBytes), sources, pageErrors, consoleErrors, networkErrors,
    observedAt: new Date().toISOString(), limits: [
      'GPU generates the isotropic Zhu–Bridson scalar field; CPU builds CSR particle bins and grid layout.',
      'This is a dev spike, not the versioned SurfaceField backend or a renderer of the surface.',
      'GPU timestamps cover compute passes only, not CSR upload, compilation, readback or driver memory.',
      'r16float uses a GPU pack buffer and copy into a sampled texture; it is not a storage texture.',
      'The r16float compact path has an r32float intermediate and a larger transient memory peak.',
      'No anisotropy, MPM grid, temporal stability, marching-cubes reference, band map or min/max mips.' ] };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  if (pageErrors.length || consoleErrors.length || networkErrors.length) throw Error('Browser errors in RF-31 GPU run');
  if (observations.some(item => item.results.some(result => result.nonfinite || result.farSignMismatch))) {
    throw Error('RF-31 GPU field differs materially from its f64 reference');
  }
  console.log(JSON.stringify({ output, scenes: observations.length, adapter: adapterIdentity }));
} finally { await browser.close(); }
