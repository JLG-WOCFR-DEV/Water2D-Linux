#!/usr/bin/env node
// RF-30: export actual legacy GPU PBF states via the managed Water2D Vite origin.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
const outputDir = option('--output-dir', 'output/snapshots/rf30-2026-10-11');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.protocol !== 'http:') {
  throw Error('A local Portly-managed HTTP server is required');
}
for (let index = 0; index < args.length; index += 2) {
  if (!['--base', '--output-dir'].includes(args[index]) || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw Error('Unknown or incomplete option');
  }
}
const fixtures = [
  { sceneId: 'rest-12k', kind: 'rest', target: 12_000, boxScale: 1.4, steps: 30, seed: 0x30_1201 },
  { sceneId: 'pour-12k', kind: 'pour', target: 12_000, boxScale: 1.4, steps: 60, seed: 0x30_1202,
    initialFraction: 0.95, emissionRate: 1200 },
  { sceneId: 'impact-12k', kind: 'impact', target: 12_000, boxScale: 1.4, steps: 60, seed: 0x30_1203 },
  { sceneId: 'rest-100k', kind: 'rest', target: 100_000, boxScale: 2.2, steps: 15, seed: 0x30_1001 },
  { sceneId: 'pour-100k', kind: 'pour', target: 100_000, boxScale: 2.2, steps: 50, seed: 0x30_1002,
    initialFraction: 0.99, emissionRate: 2400 },
  { sceneId: 'jet-100k', kind: 'jet', target: 100_000, boxScale: 2.2, steps: 50, seed: 0x30_1003,
    initialFraction: 0.99, emissionRate: 2400 },
];
const sha256 = data => createHash('sha256').update(data).digest('hex');
const sources = await Promise.all([
  ['src/sim3d.ts', '../src/sim3d.ts'],
  ['src/shaders/3d/kernels.ts', '../src/shaders/3d/kernels.ts'],
  ['src/render3d.ts', '../src/render3d.ts'],
  ['src/next/dev/particleSnapshot.ts', '../src/next/dev/particleSnapshot.ts'],
  ['scripts/rf30-snapshots.mjs', './rf30-snapshots.mjs'],
].map(async ([path, location]) => ({ path, sha256: sha256(await readFile(new URL(location, import.meta.url))) })));
await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'] });
const browserVersion = browser.version();
const pageErrors = [], consoleErrors = [], networkErrors = [];
const entries = [];
let adapterIdentity;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__rf30-snapshots', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body>RF-30 particle snapshots</body></html>' }));
  await page.goto(new URL('/__rf30-snapshots', base).href, { waitUntil: 'load', timeout: 15000 });
  for (const fixture of fixtures) {
    const captured = await page.evaluate(async fixture => {
      const [{ Sim3D, TUNE3 }, { gpuDeviceDescriptor }, { encodeParticleSnapshot, decodeParticleSnapshot }] =
        await Promise.all([import('/src/sim3d.ts'), import('/src/renderSafety.ts'),
          import('/src/next/dev/particleSnapshot.ts')]);
      if (!navigator.gpu) throw Error('WebGPU unavailable');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw Error('GPU adapter unavailable');
      const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
      const gpuErrors = [];
      device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
      device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
      let scopes = 2, positionRead, velocityRead;
      const dt = 1 / 120;
      const random = state => () => {
        state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
        return (state >>> 0) / 0x1_0000_0000;
      };
      try {
        const sim = await Sim3D.create(device, { capacity: fixture.target, aniso: false });
        if (sim.CAP < fixture.target) throw Error(`GPU capacity ${sim.CAP} < ${fixture.target}`);
        await sim.setBoxScale(fixture.boxScale);
        if (sim.lastErr) throw Error(sim.lastErr);
        sim.maxN = fixture.target;
        const original = Math.random;
        Math.random = random(fixture.seed);
        try {
          if (fixture.kind === 'rest' || fixture.kind === 'impact') sim.configureCanonicalScene(fixture.kind);
          else sim.spawn(fixture.initialFraction);
        } finally { Math.random = original; }
        const initiallySpawned = sim.N;
        if (fixture.kind === 'pour') { sim.tap.on = true; sim.tap.rate = fixture.emissionRate; }
        if (fixture.kind === 'jet') { sim.pour = { x: 0, y: sim.boxMax[1] - 30, z: 0 };
          sim.tap.rate = fixture.emissionRate; }
        for (let tick = 1; tick <= fixture.steps; tick++) {
          sim.step(dt, false, false);
          if (tick % 10 === 0) await device.queue.onSubmittedWorkDone();
          if (sim.lastErr) throw Error(`${fixture.sceneId} tick ${tick}: ${sim.lastErr}`);
        }
        await device.queue.onSubmittedWorkDone();
        if (sim.N !== fixture.target) throw Error(`${fixture.sceneId}: ${sim.N} particles, expected ${fixture.target}`);
        await sim.syncTelemetry();
        const bytes = sim.N * 16;
        positionRead = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        velocityRead = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(sim.pvBuf, 0, positionRead, 0, bytes);
        encoder.copyBufferToBuffer(sim.velBuf, 0, velocityRead, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await Promise.all([positionRead.mapAsync(GPUMapMode.READ), velocityRead.mapAsync(GPUMapMode.READ)]);
        const positions = new Float32Array(positionRead.getMappedRange().slice(0));
        const velocities = new Float32Array(velocityRead.getMappedRange().slice(0));
        positionRead.unmap(); velocityRead.unmap();
        const pointRadius = 15;
        const bounds = { min: [...sim.boxMin], max: [...sim.boxMax] };
        for (let particle = 0; particle < sim.N; particle++) {
          for (let axis = 0; axis < 3; axis++) {
            const value = positions[particle * 4 + axis];
            bounds.min[axis] = Math.min(bounds.min[axis], value - pointRadius);
            bounds.max[axis] = Math.max(bounds.max[axis], value + pointRadius);
          }
        }
        const snapshot = encodeParticleSnapshot({ sceneId: fixture.sceneId,
          simulatedSeconds: fixture.steps * dt, particleSpacing: 16, pointRadius,
          bounds }, positions, velocities, sim.N);
        const parsed = decodeParticleSnapshot(snapshot);
        if (parsed.particleCount !== sim.N || parsed.sceneId !== fixture.sceneId) throw Error('Snapshot round-trip failed');
        const physical = await sim.getPhysicalDiagnostics();
        const validation = await device.popErrorScope(); scopes--;
        const memory = await device.popErrorScope(); scopes--;
        for (const error of [validation, memory]) if (error) gpuErrors.push(error.message);
        if (physical.particleCount !== sim.N || !physical.finitePositions || !physical.finiteVelocities
          || gpuErrors.length || sim.lastErr) throw Error(JSON.stringify({ physical, gpuErrors, solverError: sim.lastErr }));
        const raw = new Uint8Array(snapshot);
        let binary = '';
        for (let offset = 0; offset < raw.length; offset += 0x8000)
          binary += String.fromCharCode(...raw.subarray(offset, offset + 0x8000));
        return { base64: btoa(binary), bytes: raw.length,
          adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
            device: adapter.info.device, description: adapter.info.description },
          fixture: { ...fixture, initiallySpawned, finalParticles: sim.N, dtSeconds: dt,
            tankBounds: { min: sim.boxMin, max: sim.boxMax }, snapshotBounds: bounds, gravity: TUNE3.grav,
            vorticity: TUNE3.vortEps, cohesion: TUNE3.cohK }, physical, gpuErrors };
      } finally {
        await device.queue.onSubmittedWorkDone();
        positionRead?.destroy(); velocityRead?.destroy();
        while (scopes) { await device.popErrorScope(); scopes--; }
        device.destroy();
      }
    }, fixture);
    const bytes = Buffer.from(captured.base64, 'base64');
    if (bytes.byteLength !== captured.bytes) throw Error(`Transfer truncated: ${fixture.sceneId}`);
    if (adapterIdentity && JSON.stringify(adapterIdentity) !== JSON.stringify(captured.adapter)) {
      throw Error('GPU adapter changed during RF-30 capture');
    }
    adapterIdentity = captured.adapter;
    const file = `${fixture.sceneId}.bin`;
    await writeFile(join(outputDir, file), bytes, { flag: 'wx' });
    entries.push({ file, sha256: sha256(bytes), byteLength: bytes.byteLength,
      fixture: captured.fixture, physical: captured.physical, gpuErrors: captured.gpuErrors });
    console.log(JSON.stringify({ file, particles: captured.fixture.finalParticles,
      bytes: bytes.byteLength, sha256: entries.at(-1).sha256 }));
  }
  const report = { schemaVersion: 1, measurementStatus: 'captured', renderingValidation: 'pending',
    adapter: adapterIdentity, userAgent: await page.evaluate(() => navigator.userAgent), browserVersion,
    entries, pageErrors, consoleErrors, networkErrors, sources,
    observedAt: new Date().toISOString(), base: base.origin,
    limits: ['Legacy world units have no declared SI conversion.',
      'A stored SSFR point radius of 15 is a rendering parameter, not a particle physical volume.',
      'RF-30 capture alone does not qualify a surface or GPU performance.'] };
  await writeFile(join(outputDir, 'manifest.json'), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  if (pageErrors.length || consoleErrors.length || networkErrors.length) throw Error('Browser errors during snapshot capture');
  console.log(JSON.stringify({ outputDir, snapshots: entries.length, adapter: adapterIdentity }));
} finally { await browser.close(); }
