#!/usr/bin/env node
// Bounded RF-20 pre-correction observation of actual legacy GPU PBF particles.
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
const output = option('--output', 'output/refonte-w1/rf20-pbf-volume3d/diagnostic.json');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.protocol !== 'http:') {
  throw Error('A local Portly-managed HTTP server is required');
}
for (let index = 0; index < args.length; index += 2) {
  if (!['--base', '--output'].includes(args[index]) || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw Error('Unknown or incomplete option');
  }
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
const sources = await Promise.all([
  ['src/sim3d.ts', '../src/sim3d.ts'],
  ['src/shaders/3d/kernels.ts', '../src/shaders/3d/kernels.ts'],
  ['src/next/dev/particleVolume3d.ts', '../src/next/dev/particleVolume3d.ts'],
  ['scripts/rf20-pbf-volume3d.mjs', './rf20-pbf-volume3d.mjs'],
].map(async ([path, location]) => ({ path, sha256: sha256(await readFile(new URL(location, import.meta.url))) })));

const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'] });
const browserVersion = browser.version();
let deadline;
const pageErrors = [], consoleErrors = [], networkErrors = [];
let result;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__rf20-pbf-volume3d', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body>RF-20 PBF volume diagnostic</body></html>' }));
  await page.goto(new URL('/__rf20-pbf-volume3d', base).href, { waitUntil: 'load', timeout: 15000 });
  result = await Promise.race([page.evaluate(async () => {
    const [{ Sim3D, TUNE3 }, { estimateParticleVolume3D }] = await Promise.all([
      import('/src/sim3d.ts'), import('/src/next/dev/particleVolume3d.ts')]);
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw Error('GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
    let scopes = 2;
    const count = 6000, dt = 1 / 120, steps = 120, seed = 0x20_2026;
    const random = state => () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state >>> 0) / 0x1_0000_0000;
    };
    let readback;
    try {
      const sim = await Sim3D.create(device, { capacity: count, aniso: false });
      sim.maxN = count;
      readback = device.createBuffer({ size: count * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const capture = async (scene, tick) => {
        const n = sim.N, bytes = n * 16;
        await device.queue.onSubmittedWorkDone();
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(sim.pvBuf, 0, readback, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ, 0, bytes);
        const positions = new Float32Array(readback.getMappedRange(0, bytes).slice(0));
        readback.unmap();
        const tankBounds = { min: sim.boxMin, max: sim.boxMax };
        const paddedBounds = { min: sim.boxMin.map(value => value - 12),
          max: sim.boxMax.map(value => value + 12) };
        const volume8 = estimateParticleVolume3D(positions, n, tankBounds, 8, 16);
        const volume4 = estimateParticleVolume3D(positions, n, tankBounds, 4, 16);
        const unboundedVolume8 = estimateParticleVolume3D(positions, n, paddedBounds, 8, 16);
        const unboundedVolume4 = estimateParticleVolume3D(positions, n, paddedBounds, 4, 16);
        const physical = await sim.getPhysicalDiagnostics();
        const density = await sim.measurePostProjectionDensity();
        const minPosition = [Infinity, Infinity, Infinity], maxPosition = [-Infinity, -Infinity, -Infinity];
        for (let particle = 0; particle < n; particle++) for (let axis = 0; axis < 3; axis++) {
          minPosition[axis] = Math.min(minPosition[axis], positions[particle * 4 + axis]);
          maxPosition[axis] = Math.max(maxPosition[axis], positions[particle * 4 + axis]);
        }
        return { scene, tick, seconds: tick * dt, particleCount: n, volume8, volume4,
          unboundedVolume8, unboundedVolume4, physical, density,
          positionBounds: { min: minPosition, max: maxPosition }, solverError: sim.lastErr };
      };
      const cases = [];
      for (const scene of ['rest', 'dam-break']) {
        const original = Math.random;
        Math.random = random(seed);
        try { sim.configureCanonicalScene(scene); } finally { Math.random = original; }
        const initial = await capture(scene, 0);
        for (let tick = 1; tick <= steps; tick++) {
          sim.step(dt, false, false);
          if (tick % 30 === 0) await device.queue.onSubmittedWorkDone();
          if (sim.lastErr) throw Error(`${scene} tick ${tick}: ${sim.lastErr}`);
        }
        const final = await capture(scene, steps);
        cases.push({ scene, initial, final, change: {
          nominalVolume: final.physical.totalVolume - initial.physical.totalVolume,
          lowerBoundVolume8: final.volume8.lowerBoundVolume - initial.volume8.lowerBoundVolume,
          upperBoundVolume8: final.volume8.upperBoundVolume - initial.volume8.upperBoundVolume,
          lowerBoundVolume4: final.volume4.lowerBoundVolume - initial.volume4.lowerBoundVolume,
          upperBoundVolume4: final.volume4.upperBoundVolume - initial.volume4.upperBoundVolume,
          relativeLowerBoundVolume8: (final.volume8.lowerBoundVolume - initial.volume8.lowerBoundVolume)
            / initial.volume8.lowerBoundVolume,
          relativeLowerBoundVolume4: (final.volume4.lowerBoundVolume - initial.volume4.lowerBoundVolume)
            / initial.volume4.lowerBoundVolume,
          relativeUnboundedLowerVolume8: (final.unboundedVolume8.lowerBoundVolume
            - initial.unboundedVolume8.lowerBoundVolume) / initial.unboundedVolume8.lowerBoundVolume,
          relativeUnboundedLowerVolume4: (final.unboundedVolume4.lowerBoundVolume
            - initial.unboundedVolume4.lowerBoundVolume) / initial.unboundedVolume4.lowerBoundVolume } });
      }
      const validation = await device.popErrorScope(); scopes--;
      const memory = await device.popErrorScope(); scopes--;
      for (const error of [validation, memory]) if (error) gpuErrors.push(error.message);
      const validEstimate = value => Number.isFinite(value.lowerBoundVolume)
        && Number.isFinite(value.upperBoundVolume) && value.lowerBoundVolume > 0
        && value.upperBoundVolume + 1e-5 >= value.lowerBoundVolume
        && value.upperBoundVolume <= value.nominalVolume + 1e-5;
      const finite = cases.every(({ initial, final }) => [initial, final].every(sample =>
        sample.physical.finitePositions && sample.physical.finiteVelocities && sample.physical.finiteBodies
        && [sample.volume8, sample.volume4, sample.unboundedVolume8, sample.unboundedVolume4].every(validEstimate)
        && sample.unboundedVolume8.kernelClippedByBoundsCount === 0
        && sample.unboundedVolume4.kernelClippedByBoundsCount === 0 && !sample.solverError));
      if (gpuErrors.length) throw Error(JSON.stringify(gpuErrors));
      return { schemaVersion: 2, measurementStatus: finite ? 'preliminary' : 'invalid', physicsVerdict: 'not-assessed',
        adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
          device: adapter.info.device, description: adapter.info.description }, userAgent: navigator.userAgent,
        manifest: { solver: 'unchanged legacy GPU PBF 3D', scenes: ['rest', 'dam-break'],
          seed, particles: count, steps, dtSeconds: dt, physicalSeconds: steps * dt,
          boundsWorldUnits: { min: [-220, 0, -220], max: [220, 300, 220] },
          volumeDomains: ['tank bounds', 'tank bounds padded by 12 world units on each side'],
          nominalSpacingWorldUnits: 16, voxelSizesWorldUnits: [8, 4],
          occupancyKernel: 'axis-aligned 16-unit box per particle; voxel union bounded by maximum and capped sum of box-overlap fractions; fixed across checkpoints',
          legacyMetresPerWorldUnit: null, externalForces: { gravity: TUNE3.grav,
            vorticity: TUNE3.vortEps, cohesion: TUNE3.cohK, walls: true, emitters: false, drains: false },
          rendering: 'none' }, cases, gpuErrors,
        limits: ['One simulated second and two legacy scenes do not satisfy the seven RF-20 scenarios or long-run thresholds.',
          'Voxel bounds are independent, resolution-dependent bounds on box union occupancy, not an exact free-surface volume.',
          'The padded domain isolates kernel clipping at the tank walls; it does not assert that any water actually left the tank.',
          'Nominal particle volume is count times spacing cubed; it does not prove incompressibility.',
          'Kinetic energy from legacy telemetry omits particle mass and external work; no conservation claim follows.',
          'World units are not calibrated to SI. The two voxel resolutions test estimator sensitivity, not convergence of the solver.',
          'No G0 or G-SOLVER qualification follows from this bounded observation.'] };
    } finally {
      await device.queue.onSubmittedWorkDone();
      readback?.destroy();
      while (scopes) { await device.popErrorScope(); scopes--; }
      device.destroy();
    }
  }), new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('GPU PBF volume diagnostic exceeded 120 seconds')), 120000); })]);
} catch (error) { result = { schemaVersion: 2, measurementStatus: 'invalid', physicsVerdict: 'not-assessed', error: String(error) }; }
finally { clearTimeout(deadline); await browser.close(); }
const report = { ...result, pageErrors, consoleErrors, networkErrors,
  provenance: { runtime: { node: process.version, platform: process.platform, architecture: process.arch },
    browserVersion, sources }, observedAt: new Date().toISOString(), base: base.origin };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
if (report.measurementStatus === 'invalid' || pageErrors.length || consoleErrors.length || networkErrors.length) {
  throw Error(`RF-20 GPU PBF volume diagnostic failed; report: ${output}`);
}
console.log(JSON.stringify({ output, adapter: report.adapter, cases: report.cases.map(result => ({ scene: result.scene,
  initialBounds4: [result.initial.volume4.lowerBoundVolume, result.initial.volume4.upperBoundVolume],
  finalBounds4: [result.final.volume4.lowerBoundVolume, result.final.volume4.upperBoundVolume],
  relativeLowerChange4: result.change.relativeLowerBoundVolume4,
  relativeLowerChange8: result.change.relativeLowerBoundVolume8,
  relativeUnboundedLowerChange4: result.change.relativeUnboundedLowerVolume4 })) }));
