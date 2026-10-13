#!/usr/bin/env node
// RF-24 bounded bridge: actual 2D P2G -> body/node contact -> G2P on Metal.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf24-mpm-body-bridge.mjs --base http://localhost:4186 --output path');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('An existing local Portly server is required');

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
  await page.route('**/__rf24-mpm-body-bridge', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-24 P2G body bridge</title>' }));
  await page.goto(new URL('/__rf24-mpm-body-bridge', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { packMpmP2gFixture } = await import('/src/next/mpm/fixedPoint.ts');
    const { packBodyNodeGpuParams } = await import('/src/next/mpm/bodyNodeGpu.ts');
    const { default: mpmShader } = await import('/src/next/mpm/p2g.wgsl?raw');
    const { default: bodyShader } = await import('/src/next/mpm/bodyNodeGpu.wgsl?raw');
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    assert(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    assert(adapter, 'GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    const buffers = [];
    const make = (size, usage) => {
      const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer;
    };
    try {
      const particles = Array.from({ length: 16 }, (_, i) => {
        const angle = 2 * Math.PI * i / 16;
        return { position: [0.37 * Math.cos(angle), 0.37 * Math.sin(angle)],
          velocity: [0, 0], mass: 0.1, restVolume: 0.0001, J: 1,
          affine: [0, 0, 0, 0] };
      });
      const fixture = { width: 21, height: 21, origin: [-1, -1], gravity: [0, 0],
        limits: { particleCapacity: 16, nodeOccupancyMax: 16, massMax: 0.101,
          speedMax: 5, affineMax: 100, restVolumeMax: 0.0002,
          bulkModulus: 1000, jBounds: [0.5, 1.5], dx: 0.1, dt: 0.01 },
        particles };
      const packed = packMpmP2gFixture(fixture);
      const body = { center: [0, 0], radius: 0.3, mass: 1,
        inertia: 0.5 * 0.3 ** 2, velocity: [1, 0], angularVelocity: 0 };
      const bodyFixture = (maxContacts, currentBody = body) => ({ width: fixture.width, height: fixture.height,
        channel: 0, origin: fixture.origin, dx: fixture.limits.dx,
        massScale: packed.plan.massScale, impulseScale: 2 ** 18,
        maxContacts, maxImpulse: 8, tangentialDrag: 0.12,
        contactBand: 0.11, body: currentBody });
      const mpmModule = device.createShaderModule({ code: mpmShader, label: 'rf24.bridge.mpm' });
      const bodyModule = device.createShaderModule({ code: bodyShader, label: 'rf24.bridge.body' });
      for (const module of [mpmModule, bodyModule]) {
        const errors = (await module.getCompilationInfo()).messages.filter(message => message.type === 'error');
        assert(!errors.length, JSON.stringify(errors));
      }
      const mpmLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const bodyLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const mpmPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [mpmLayout] });
      const bodyPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bodyLayout] });
      const mpm = Object.fromEntries(await Promise.all(['clear', 'countOccupancy', 'p2g', 'updateGrid', 'g2p']
        .map(async entry => [entry, await device.createComputePipelineAsync({ layout: mpmPipelineLayout,
          compute: { module: mpmModule, entryPoint: entry } })])));
      const coupling = Object.fromEntries(await Promise.all(['clear', 'prepare', 'contact', 'publish', 'resolve']
        .map(async entry => [entry, await device.createComputePipelineAsync({ layout: bodyPipelineLayout,
          compute: { module: bodyModule, entryPoint: entry } })])));
      const nodes = fixture.width * fixture.height, slots = nodes * 2;
      const gridBytes = slots * 3 * 4, velocityBytes = slots * 8, occupancyBytes = slots * 4;
      const source = make(packed.particles.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const next = make(packed.particles.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const grid = make(gridBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const velocity = make(velocityBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const candidate = make(velocityBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const params = make(packed.params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const bodyParams = make(80, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const occupancy = make(occupancyBytes, GPUBufferUsage.STORAGE);
      const ledger = make(20, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const bodyNext = make(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const beforeRead = make(velocityBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const afterRead = make(velocityBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const gridRead = make(gridBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const particleRead = make(packed.particles.byteLength, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const ledgerRead = make(20, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const bodyRead = make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(source, 0, packed.particles);
      device.queue.writeBuffer(params, 0, packed.params);
      const bind = (layout, entries) => device.createBindGroup({ layout,
        entries: entries.map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const mpmGroupFor = (read, write) => bind(mpmLayout,
        [read, grid, params, velocity, write, status, occupancy]);
      const bodyGroup = bind(bodyLayout, [grid, velocity, bodyParams, ledger, bodyNext, candidate]);
      const pass = (encoder, pipeline, group, groups) => {
        const compute = encoder.beginComputePass();
        compute.setPipeline(pipeline); compute.setBindGroup(0, group);
        compute.dispatchWorkgroups(groups); compute.end();
      };
      const run = async (maxContacts, read = source, write = next, currentBody = body) => {
        const mpmGroup = mpmGroupFor(read, write);
        device.queue.writeBuffer(bodyParams, 0, packBodyNodeGpuParams(bodyFixture(maxContacts, currentBody)));
        const encoder = device.createCommandEncoder();
        pass(encoder, mpm.clear, mpmGroup, Math.ceil(gridBytes / 4 / 64));
        pass(encoder, mpm.countOccupancy, mpmGroup, Math.ceil(particles.length / 64));
        pass(encoder, mpm.p2g, mpmGroup, Math.ceil(particles.length / 64));
        pass(encoder, mpm.updateGrid, mpmGroup, Math.ceil(slots / 64));
        encoder.copyBufferToBuffer(velocity, 0, beforeRead, 0, velocityBytes);
        pass(encoder, coupling.clear, bodyGroup, 1);
        pass(encoder, coupling.prepare, bodyGroup, Math.ceil(slots / 64));
        pass(encoder, coupling.contact, bodyGroup, Math.ceil(slots / 64));
        pass(encoder, coupling.publish, bodyGroup, Math.ceil(slots / 64));
        pass(encoder, coupling.resolve, bodyGroup, 1);
        pass(encoder, mpm.g2p, mpmGroup, Math.ceil(particles.length / 64));
        encoder.copyBufferToBuffer(velocity, 0, afterRead, 0, velocityBytes);
        encoder.copyBufferToBuffer(grid, 0, gridRead, 0, gridBytes);
        encoder.copyBufferToBuffer(write, 0, particleRead, 0, packed.particles.byteLength);
        encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        encoder.copyBufferToBuffer(ledger, 0, ledgerRead, 0, 20);
        encoder.copyBufferToBuffer(bodyNext, 0, bodyRead, 0, 16);
        device.queue.submit([encoder.finish()]);
        const stages = [beforeRead, afterRead, gridRead, particleRead,
          statusRead, ledgerRead, bodyRead];
        await Promise.all(stages.map(buffer => buffer.mapAsync(GPUMapMode.READ)));
        const beforeBytes = beforeRead.getMappedRange().slice(0);
        const afterBytes = afterRead.getMappedRange().slice(0);
        const particleBytes = particleRead.getMappedRange().slice(0);
        const result = { before: Array.from(new Float32Array(beforeBytes)),
          beforeBits: Array.from(new Uint32Array(beforeBytes)),
          after: Array.from(new Float32Array(afterBytes)),
          afterBits: Array.from(new Uint32Array(afterBytes)),
          grid: Array.from(new Int32Array(gridRead.getMappedRange())),
          particles: Array.from(new Float32Array(particleBytes)),
          particleBits: Array.from(new Uint32Array(particleBytes)),
          status: new Uint32Array(statusRead.getMappedRange())[0],
          ledger: Array.from(new Int32Array(ledgerRead.getMappedRange())),
          body: Array.from(new Float32Array(bodyRead.getMappedRange())) };
        stages.forEach(buffer => buffer.unmap());
        return result;
      };
      const first = await run(128), second = await run(128);
      assert(first.status === 0 && second.status === 0
        && first.ledger[4] === 0 && second.ledger[4] === 0,
      `Valid step rejected: ${first.status}/${first.ledger[4]}`);
      assert(first.particleBits.every((value, index) => value === second.particleBits[index])
        && first.afterBits.every((value, index) => value === second.afterBits[index])
        && first.ledger.every((value, index) => value === second.ledger[index]),
      'Repeated coupled step differs bitwise');
      let gridImpulseX = 0, gridImpulseY = 0, gridImpulseTorque = 0, activeContactNodes = 0;
      for (let node = 0; node < nodes; node++) {
        const slot = node * 2, mass = first.grid[slot * 3] / packed.plan.massScale;
        if (mass <= 0) continue;
        const beforeX = first.before[slot * 2], beforeY = first.before[slot * 2 + 1];
        const afterX = first.after[slot * 2], afterY = first.after[slot * 2 + 1];
        const impulseX = mass * (afterX - beforeX);
        const impulseY = mass * (afterY - beforeY);
        gridImpulseX += impulseX;
        gridImpulseY += impulseY;
        const x = fixture.origin[0] + node % fixture.width * fixture.limits.dx;
        const y = fixture.origin[1] + Math.floor(node / fixture.width) * fixture.limits.dx;
        gridImpulseTorque += x * impulseY - y * impulseX;
        if (afterX !== beforeX || afterY !== beforeY) activeContactNodes++;
      }
      const bodyImpulse = [body.mass * (first.body[0] - body.velocity[0]),
        body.mass * (first.body[1] - body.velocity[1])];
      const residual = [gridImpulseX + bodyImpulse[0], gridImpulseY + bodyImpulse[1]];
      const angularResidual = gridImpulseTorque + body.inertia *
        (first.body[2] - body.angularVelocity);
      // Particle layout: pos x/y, velocity x/y, then mass at offset 4.
      const particleMomentum = [0, 1].map(axis => particles.reduce((sum, _, index) =>
        sum + first.particles[index * 12 + 4] * first.particles[index * 12 + 2 + axis], 0));
      const particleVelocityX = particles.map((_, index) => first.particles[index * 12 + 2]);
      const maxParticleSpeed = Math.max(...particles.map((_, index) =>
        Math.hypot(first.particles[index * 12 + 2], first.particles[index * 12 + 3])));
      const particleEnergy = particles.reduce((sum, _, index) => sum +
        0.5 * first.particles[index * 12 + 4] *
        (first.particles[index * 12 + 2] ** 2 + first.particles[index * 12 + 3] ** 2), 0);
      const bodyEnergy = 0.5 * body.mass * (first.body[0] ** 2 + first.body[1] ** 2)
        + 0.5 * body.inertia * first.body[2] ** 2;
      assert(first.ledger[3] > 0 && activeContactNodes > 0
        && bodyImpulse[0] < 0 && gridImpulseX > 0 && maxParticleSpeed > 0.001,
      `No reciprocal body/particle response: ${JSON.stringify({ bodyImpulse, gridImpulseX, maxParticleSpeed })}`);
      assert(Math.max(...residual.map(Math.abs)) < 0.0001,
        `Coupled grid/body impulse residual ${residual}`);
      assert(Math.abs(angularResidual) < 0.0001,
        `Coupled grid/body angular impulse residual ${angularResidual}`);
      assert(Math.abs(particleMomentum[0] + bodyImpulse[0]) < 0.0001
        && Math.abs(particleMomentum[1] + bodyImpulse[1]) < 0.0001,
      `Coupled particle/body momentum residual ${particleMomentum}`);
      assert(particleEnergy + bodyEnergy <= 0.5 + 0.0001,
        `Coupled step creates kinetic energy ${particleEnergy + bodyEnergy}`);
      const refused = await run(1);
      assert(refused.status === 0 && (refused.ledger[4] & 1) !== 0
        && refused.afterBits.every((value, index) => value === refused.beforeBits[index])
        && particles.every((_, index) => refused.particles[index * 12 + 2] === 0
          && refused.particles[index * 12 + 3] === 0)
        && refused.body[0] === body.velocity[0] && refused.body[1] === body.velocity[1]
        && refused.body[2] === body.angularVelocity,
      `Rejected body contact published state: ${JSON.stringify({ status: refused.status,
        ledger: refused.ledger, body: refused.body })}`);
      const runSequence = async () => {
        device.queue.writeBuffer(source, 0, packed.particles);
        let state = { ...body, center: [...body.center], velocity: [...body.velocity] };
        let last, maxMomentumResidual = 0, contactSteps = 0;
        const history = [];
        for (let step = 0; step < 12; step++) {
          last = await run(128, step % 2 === 0 ? source : next,
            step % 2 === 0 ? next : source, state);
          assert(last.status === 0 && last.ledger[4] === 0,
            `Continuous step ${step} rejected: MPM ${last.status}, body ${last.ledger[4]}`);
          const momentum = [0, 1].map(axis => particles.reduce((sum, _, index) =>
            sum + last.particles[index * 12 + 4] * last.particles[index * 12 + 2 + axis],
          body.mass * last.body[axis]));
          maxMomentumResidual = Math.max(maxMomentumResidual,
            Math.abs(momentum[0] - body.mass * body.velocity[0]), Math.abs(momentum[1]));
          if (last.ledger[3] > 0) contactSteps++;
          state = { ...state,
            center: state.center.map((coordinate, axis) =>
              coordinate + fixture.limits.dt * last.body[axis]),
            velocity: last.body.slice(0, 2), angularVelocity: last.body[2] };
          history.push({ step: step + 1, contacts: last.ledger[3], center: state.center,
            velocity: state.velocity, angularVelocity: state.angularVelocity,
            momentum, maxJ: Math.max(...particles.map((_, index) =>
              last.particles[index * 12 + 6])) });
        }
        return { last, state, history, contactSteps, maxMomentumResidual };
      };
      const sequence = await runSequence(), repeatedSequence = await runSequence();
      assert(sequence.last.particleBits.every((value, index) =>
        value === repeatedSequence.last.particleBits[index])
        && JSON.stringify(sequence.history) === JSON.stringify(repeatedSequence.history),
      'Repeated 12-step body/MPM sequence differs');
      assert(sequence.contactSteps >= 2 && sequence.state.center[0] > 0.05,
        `Continuous body motion not demonstrated: ${JSON.stringify(sequence.history)}`);
      assert(sequence.maxMomentumResidual < 0.001,
        `Continuous body/particle momentum residual ${sequence.maxMomentumResidual}`);
      const scopeErrors = await Promise.all([device.popErrorScope(), device.popErrorScope(), device.popErrorScope()]);
      assert(!gpuErrors.length && scopeErrors.every(error => !error),
        JSON.stringify({ gpuErrors, scopeErrors: scopeErrors.map(error => error?.message) }));
      return { adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, String(adapter.info[key] ?? '')])),
      fixture: { particles: particles.length, grid: [fixture.width, fixture.height],
        dx: fixture.limits.dx, body, massScale: packed.plan.massScale,
        momentumScale: packed.plan.momentumScale },
      valid: { mpmStatus: first.status, bodyStatus: first.ledger[4],
        contactNodes: first.ledger[3], changedNodes: activeContactNodes,
        bodyAfter: first.body, bodyImpulse, gridImpulse: [gridImpulseX, gridImpulseY],
        residual, angularResidual, particleMomentum, particleEnergy, bodyEnergy,
        maxParticleSpeed, particleVelocityX },
      refused: { mpmStatus: refused.status, bodyStatus: refused.ledger[4],
        attemptedContacts: refused.ledger[3], gridUnchanged: true, bodyUnchanged: true },
      sequence: { steps: sequence.history.length, seconds: sequence.history.length * fixture.limits.dt,
        contactSteps: sequence.contactSteps, maxMomentumResidual: sequence.maxMomentumResidual,
        finalCenter: sequence.state.center, finalVelocity: sequence.state.velocity,
        history: sequence.history, deterministicBits: true },
      deterministicBits: true, gpuErrors };
    } finally {
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
    }
  });
  if (pageErrors.length) throw Error(JSON.stringify({ pageErrors }));
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify({ ...result, pageErrors }, null, 2)}\n`);
  console.log(JSON.stringify({ passed: true, output: args[3], adapter: result.adapter,
    valid: { contacts: result.valid.contactNodes, bodyImpulse: result.valid.bodyImpulse,
      gridImpulse: result.valid.gridImpulse, residual: result.valid.residual,
      maxParticleSpeed: result.valid.maxParticleSpeed }, refused: result.refused,
    sequence: { steps: result.sequence.steps, contactSteps: result.sequence.contactSteps,
      maxMomentumResidual: result.sequence.maxMomentumResidual,
      finalCenter: result.sequence.finalCenter } }));
} finally { await browser.close(); }
