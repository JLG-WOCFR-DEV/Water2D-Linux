#!/usr/bin/env node
// RF-21 bounded SI rest diagnostic on the actual 2D MLS-MPM GPU step.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (![4, 6, 8, 10, 12].includes(args.length) || args[0] !== '--base' || args[2] !== '--output'
  || args.length >= 6 && args[4] !== '--seconds'
  || args.length >= 8 && args[6] !== '--occupancy'
  || args.length >= 10 && args[8] !== '--bulk'
  || args.length === 12 && args[10] !== '--resolution')
  throw Error('Usage: rf21-rest-gpu.mjs --base http://localhost:4186 --output path [--seconds 2|60 [--occupancy 16|32|64 [--bulk 50000|200000 [--resolution 32|64]]]]');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('An existing local Portly server is required');
const seconds = args.length >= 6 ? Number(args[5]) : 2;
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) throw Error('Seconds must be an integer in [1,60]');
const occupancyMax = args.length >= 8 ? Number(args[7]) : 16;
if (![16, 32, 64].includes(occupancyMax)) throw Error('Occupancy must be 16, 32 or 64');
const bulkModulusPa = args.length >= 10 ? Number(args[9]) : 50_000;
if (![50_000, 200_000].includes(bulkModulusPa)) throw Error('Bulk modulus must be 50000 or 200000 Pa');
const resolution = args.length === 12 ? Number(args[11]) : 32;
if (![32, 64].includes(resolution)) throw Error('Resolution must be 32 or 64');
const targetSteps = seconds * 1000 * resolution / 32;

const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(hardware.devices))) throw Error('Apple Metal hardware adapter not confirmed');
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf21-rest-gpu', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-21 GPU rest</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf21-rest-gpu', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async ({ targetSteps, occupancyMax, bulkModulusPa, resolution }) => {
    const { packMpmP2gFixture } = await import('/src/next/mpm/fixedPoint.ts');
    const { sampleParticleSurface2d } = await import('/src/next/dev/particleSurface2d.ts');
    const { particleLagrangianArea2d } = await import('/tests/oracles/particleLagrangianArea2d.ts');
    const { default: shader } = await import('/src/next/mpm/p2g.wgsl?raw');
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    assert(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    assert(adapter, 'GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [], buffers = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    const make = (size, usage) => {
      const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer;
    };
    try {
      const spacing = 1 / resolution, dt = 0.001 * 32 / resolution;
      const particles = Array.from({ length: resolution * resolution / 2 }, (_, index) => ({
        position: [(index % resolution + 0.5) * spacing,
          (Math.floor(index / resolution) + 0.5) * spacing],
        velocity: [0, 0], mass: 1000 * spacing ** 2, restVolume: spacing ** 2,
        J: 1, affine: [0, 0, 0, 0],
      }));
      const fixture = { width: resolution + 5, height: resolution + 5,
        origin: [-2 * spacing, -2 * spacing],
        gravity: [0, -9.81], walls: { min: [0, 0], max: [1, 1], openTop: true },
        limits: { particleCapacity: particles.length, nodeOccupancyMax: occupancyMax,
          massMax: resolution === 32 ? 1 : 0.25, speedMax: 5, affineMax: 100,
          restVolumeMax: resolution === 32 ? 0.001 : 0.00025,
          bulkModulus: bulkModulusPa, jBounds: [0.5, 1.5], dx: spacing, dt }, particles };
      const packed = packMpmP2gFixture(fixture);
      const module = device.createShaderModule({ code: shader, label: 'rf21.rest.mpm' });
      const compileErrors = (await module.getCompilationInfo()).messages
        .filter(message => message.type === 'error');
      assert(!compileErrors.length, JSON.stringify(compileErrors));
      const layout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
      const pipelines = Object.fromEntries(await Promise.all(['clear', 'countOccupancy', 'p2g', 'updateGrid', 'g2p']
        .map(async entry => [entry, await device.createComputePipelineAsync({ layout: pipelineLayout,
          compute: { module, entryPoint: entry } })])));
      const nodes = fixture.width * fixture.height, slots = nodes * 2;
      const gridBytes = slots * 3 * 4, particleBytes = packed.particles.byteLength;
      const source = make(particleBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const next = make(particleBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const grid = make(gridBytes, GPUBufferUsage.STORAGE);
      const params = make(packed.params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const velocity = make(slots * 8, GPUBufferUsage.STORAGE);
      const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const occupancy = make(slots * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const particleRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const occupancyRead = make(slots * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(params, 0, packed.params);
      const bind = (read, write) => device.createBindGroup({ layout, entries:
        [read, grid, params, velocity, write, status, occupancy]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const groups = [bind(source, next), bind(next, source)];
      const pass = (encoder, pipeline, group, count) => {
        const compute = encoder.beginComputePass();
        compute.setPipeline(pipeline); compute.setBindGroup(0, group);
        compute.dispatchWorkgroups(Math.ceil(count / 64)); compute.end();
      };
      const stats = values => {
        const items = particles.map((_, index) => {
          const offset = index * 12;
          return { position: [values[offset], values[offset + 1]],
            velocity: [values[offset + 2], values[offset + 3]],
            mass: values[offset + 4], restVolume: values[offset + 5], J: values[offset + 6] };
        });
        const surface = sampleParticleSurface2d({ particles: items,
          particleSpacing: spacing, sampleSpacing: spacing / 4,
          tank: { min: [0, 0], max: [1, 1] } });
        const sheet = particleLagrangianArea2d(items, resolution);
        const mass = items.reduce((sum, particle) => sum + particle.mass, 0);
        return { mass, nominalVolume: surface.nominalArea,
          materialVolumeFromJ: items.reduce((sum, particle) => sum + particle.restVolume * particle.J, 0),
          sheetSignedArea: sheet.signedArea, sheetAbsoluteArea: sheet.absoluteArea,
          sheetInvertedQuads: sheet.invertedQuads,
          sheetMinimumAdjacentDistance: sheet.minimumAdjacentDistance,
          sheetMaximumAdjacentDistance: sheet.maximumAdjacentDistance,
          reconstructedVolume: surface.reconstructedArea,
          reconstructedOutside: surface.outsideTankArea,
          reconstructedAboveRim: surface.aboveRimArea,
          centerOfMassY: items.reduce((sum, particle) => sum + particle.mass * particle.position[1], 0) / mass,
          jMin: Math.min(...items.map(particle => particle.J)),
          jMax: Math.max(...items.map(particle => particle.J)),
          extents: { minX: Math.min(...items.map(particle => particle.position[0])),
            maxX: Math.max(...items.map(particle => particle.position[0])),
            minY: Math.min(...items.map(particle => particle.position[1])),
            maxY: Math.max(...items.map(particle => particle.position[1])) },
          maxSpeed: Math.max(...items.map(particle => Math.hypot(...particle.velocity))),
          particleCentersOutside: items.filter(particle => particle.position[0] < 0
            || particle.position[0] > 1 || particle.position[1] < 0 || particle.position[1] > 1).length };
      };
      const checkpoints = new Set([0.25, 0.5, 1, 2, 5, 10, 20, 30, 45, 60]
        .map(seconds => Math.round(seconds / dt)).filter(step => step <= targetSteps));
      checkpoints.add(targetSteps);
      const run = async () => {
        device.queue.writeBuffer(source, 0, packed.particles);
        const observations = [{ step: 0, seconds: 0, ...stats(packed.particles) }];
        let rejection = null, finalBits = [];
        for (let step = 1; step <= targetSteps; step++) {
          const group = groups[(step - 1) % 2], destination = step % 2 ? next : source;
          const acceptedSource = step % 2 ? source : next;
          const encoder = device.createCommandEncoder();
          pass(encoder, pipelines.clear, group, slots * 3);
          pass(encoder, pipelines.countOccupancy, group, particles.length);
          pass(encoder, pipelines.p2g, group, particles.length);
          pass(encoder, pipelines.updateGrid, group, slots);
          pass(encoder, pipelines.g2p, group, particles.length);
          encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          if (checkpoints.has(step)) encoder.copyBufferToBuffer(destination, 0, particleRead, 0, particleBytes);
          device.queue.submit([encoder.finish()]);
          const reads = [statusRead.mapAsync(GPUMapMode.READ)];
          if (checkpoints.has(step)) reads.push(particleRead.mapAsync(GPUMapMode.READ));
          await Promise.all(reads);
          const stepStatus = new Uint32Array(statusRead.getMappedRange())[0];
          statusRead.unmap();
          if (stepStatus !== 0) {
            if (checkpoints.has(step)) particleRead.unmap();
            const diagnostic = device.createCommandEncoder();
            diagnostic.copyBufferToBuffer(occupancy, 0, occupancyRead, 0, slots * 4);
            diagnostic.copyBufferToBuffer(acceptedSource, 0, particleRead, 0, particleBytes);
            device.queue.submit([diagnostic.finish()]);
            await Promise.all([occupancyRead.mapAsync(GPUMapMode.READ), particleRead.mapAsync(GPUMapMode.READ)]);
            const occupancyValues = new Uint32Array(occupancyRead.getMappedRange());
            rejection = { step, seconds: step * dt, status: stepStatus,
              maxNodeOccupancy: Math.max(...occupancyValues),
              nodesAboveCap: Array.from(occupancyValues).filter(value => value > occupancyMax).length,
              lastAccepted: stats(new Float32Array(particleRead.getMappedRange())) };
            occupancyRead.unmap(); particleRead.unmap();
            break;
          }
          if (checkpoints.has(step)) {
            const bytes = particleRead.getMappedRange().slice(0);
            const values = new Float32Array(bytes);
            observations.push({ step, seconds: step * dt, ...stats(values) });
            if (step === targetSteps) finalBits = Array.from(new Uint32Array(bytes));
            particleRead.unmap();
          }
        }
        return { rejection, observations, finalBits };
      };
      const first = await run();
      const second = first.rejection ? null : await run();
      const deterministicBits = !!second && !second.rejection
        && first.finalBits.every((value, index) => value === second.finalBits[index])
        && JSON.stringify(first.observations) === JSON.stringify(second.observations);
      const scopeErrors = await Promise.all([device.popErrorScope(), device.popErrorScope(), device.popErrorScope()]);
      assert(!gpuErrors.length && scopeErrors.every(error => !error),
        JSON.stringify({ gpuErrors, scopeErrors: scopeErrors.map(error => error?.message) }));
      return { adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, String(adapter.info[key] ?? '')])),
      fixture: { particles: particles.length, grid: [fixture.width, fixture.height],
        dx: spacing, dt, bulkModulusPa: fixture.limits.bulkModulus, resolution,
        nodeOccupancyMax: occupancyMax,
        initialMassKg: 500, initialVolumeCubicMetres: 0.5,
        targetSeconds: targetSteps * dt,
        massScale: packed.plan.massScale, momentumScale: packed.plan.momentumScale },
      first: { rejection: first.rejection, observations: first.observations },
      repeat: second ? { rejection: second.rejection, observations: second.observations } : null,
      deterministicBits, gpuErrors };
    } finally {
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
    }
  }, { targetSteps, occupancyMax, bulkModulusPa, resolution });
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify({ ...result, pageErrors }, null, 2)}\n`);
  console.log(JSON.stringify({ output: args[3], rejection: result.first.rejection,
    checkpoints: result.first.observations.length, deterministicBits: result.deterministicBits,
    gpuErrors: result.gpuErrors, pageErrors }));
  if (pageErrors.length || result.first.rejection || !result.deterministicBits) process.exitCode = 1;
} finally { await browser.close(); }
