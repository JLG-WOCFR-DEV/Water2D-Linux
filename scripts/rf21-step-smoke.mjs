#!/usr/bin/env node
// Bounded RF-21 GPU step; run via Portly against the existing managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4186';
const output = process.argv[3] ?? 'output/refonte-w1/rf21-step/smoke.json';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw new Error('Local managed Vite URL required');
const browser = await chromium.launch({ headless: true,
  executablePath: process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined,
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [], consoleErrors = [];
let result;
try {
  const page = await browser.newPage();
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(hardware.devices))) {
    throw new Error('Apple Metal hardware adapter not confirmed');
  }
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/__rf21-p2g', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body></body></html>' }));
  await page.goto(`${base}/__rf21-p2g`, { waitUntil: 'load', timeout: 15000 });
  result = await page.evaluate(async () => {
    const { packMpmP2gFixture } = await import('/src/next/mpm/fixedPoint.ts');
    const { MpmReference } = await import('/tests/oracles/mpmReference.ts');
    const { GpuPassProfiler } = await import('/src/gpuProfiler.ts');
    const { default: shader } = await import('/src/next/mpm/p2g.wgsl?raw');
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const fixture = {
      width: 21, height: 21, origin: [0, 0], gravity: [0, -9.81],
      limits: { particleCapacity: 3, massMax: 2, speedMax: 2, affineMax: 1,
        restVolumeMax: 0.002, bulkModulus: 1000, jBounds: [0.5, 1.5], dx: 0.1, dt: 0.001 },
      particles: [
        { position: [0.875, 1.125], velocity: [0.25, -0.125], mass: 1,
          restVolume: 0.001, J: 0.875, affine: [0.5, 0.125, -0.25, 0.25] },
        { position: [1.125, 1.125], velocity: [-0.125, 0.25], mass: 1.5,
          restVolume: 0.0015, J: 1.125, affine: [-0.25, 0, 0.125, 0.5] },
        { position: [1, 0.875], velocity: [0, 0], mass: 0.75,
          restVolume: 0.00075, J: 1, affine: [0, 0, 0, 0] },
      ],
    };
    const packed = packMpmP2gFixture(fixture);
    check(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter, 'GPU adapter unavailable');
    const timestampSupported = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({ requiredFeatures: timestampSupported ? ['timestamp-query'] : [] });
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    const scopes = ['out-of-memory', 'validation', 'internal'];
    scopes.forEach(filter => device.pushErrorScope(filter));
    const buffers = [];
    let populationProfiler;
    let scopesOpen = true;
    try {
      const module = device.createShaderModule({ code: shader, label: 'rf21.p2g' });
      const messages = (await module.getCompilationInfo()).messages
        .filter(message => message.type !== 'info').map(message => `${message.type}: ${message.message}`);
      check(messages.length === 0, JSON.stringify(messages));
      const bgl = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      const clear = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'clear' } });
      const countOccupancy = await device.createComputePipelineAsync({ layout,
        compute: { module, entryPoint: 'countOccupancy' } });
      const p2g = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'p2g' } });
      const updateGrid = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'updateGrid' } });
      const g2p = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'g2p' } });
      const make = (size, usage) => {
        const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer;
      };
      const particleBuffer = make(packed.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const paramBuffer = make(packed.params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const gridBytes = fixture.width * fixture.height * 2 * 3 * 4;
      const gridBuffer = make(gridBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const readBuffer = make(gridBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const velocityBuffer = make(fixture.width * fixture.height * 2 * 8, GPUBufferUsage.STORAGE);
      const nextBuffer = make(packed.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
      const nextReadBuffer = make(packed.particles.byteLength, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const statusBuffer = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const statusReadBuffer = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const occupancyBytes = fixture.width * fixture.height * 2 * 4;
      const occupancyBuffer = make(occupancyBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const occupancyReadBuffer = make(occupancyBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(particleBuffer, 0, packed.particles);
      device.queue.writeBuffer(paramBuffer, 0, packed.params);
      const bindGroupFor = (source, destination) => device.createBindGroup({ layout: bgl, entries: [
        { binding: 0, resource: { buffer: source } },
        { binding: 1, resource: { buffer: gridBuffer } },
        { binding: 2, resource: { buffer: paramBuffer } },
        { binding: 3, resource: { buffer: velocityBuffer } },
        { binding: 4, resource: { buffer: destination } },
        { binding: 5, resource: { buffer: statusBuffer } },
        { binding: 6, resource: { buffer: occupancyBuffer } },
      ] });
      const run = async (particleCount = fixture.particles.length,
        source = particleBuffer, destination = nextBuffer) => {
        const bindGroup = bindGroupFor(source, destination);
        const encoder = device.createCommandEncoder();
        const clearPass = encoder.beginComputePass();
        clearPass.setPipeline(clear); clearPass.setBindGroup(0, bindGroup);
        clearPass.dispatchWorkgroups(Math.ceil(gridBytes / 4 / 64)); clearPass.end();
        const occupancyPass = encoder.beginComputePass();
        occupancyPass.setPipeline(countOccupancy); occupancyPass.setBindGroup(0, bindGroup);
        occupancyPass.dispatchWorkgroups(Math.ceil(particleCount / 64)); occupancyPass.end();
        const transferPass = encoder.beginComputePass();
        transferPass.setPipeline(p2g); transferPass.setBindGroup(0, bindGroup);
        transferPass.dispatchWorkgroups(Math.ceil(particleCount / 64)); transferPass.end();
        const gridPass = encoder.beginComputePass();
        gridPass.setPipeline(updateGrid); gridPass.setBindGroup(0, bindGroup);
        gridPass.dispatchWorkgroups(Math.ceil(fixture.width * fixture.height * 2 / 64)); gridPass.end();
        const particlePass = encoder.beginComputePass();
        particlePass.setPipeline(g2p); particlePass.setBindGroup(0, bindGroup);
        particlePass.dispatchWorkgroups(Math.ceil(particleCount / 64)); particlePass.end();
        encoder.copyBufferToBuffer(gridBuffer, 0, readBuffer, 0, gridBytes);
        encoder.copyBufferToBuffer(destination, 0, nextReadBuffer, 0, packed.particles.byteLength);
        encoder.copyBufferToBuffer(statusBuffer, 0, statusReadBuffer, 0, 4);
        encoder.copyBufferToBuffer(occupancyBuffer, 0, occupancyReadBuffer, 0, occupancyBytes);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await Promise.all([readBuffer, nextReadBuffer, statusReadBuffer, occupancyReadBuffer]
          .map(buffer => buffer.mapAsync(GPUMapMode.READ)));
        const values = Array.from(new Int32Array(readBuffer.getMappedRange()));
        const nextBytes = nextReadBuffer.getMappedRange().slice(0);
        const next = Array.from(new Float32Array(nextBytes));
        const nextBits = Array.from(new Uint32Array(nextBytes));
        const status = new Uint32Array(statusReadBuffer.getMappedRange())[0];
        const occupancy = Array.from(new Uint32Array(occupancyReadBuffer.getMappedRange()));
        readBuffer.unmap();
        nextReadBuffer.unmap(); statusReadBuffer.unmap(); occupancyReadBuffer.unmap();
        return { grid: values, next, nextBits, status, occupancy };
      };
      const firstRun = await run(), secondRun = await run();
      const first = firstRun.grid;
      const maxOccupancy = Math.max(...firstRun.occupancy);
      check(maxOccupancy <= fixture.limits.particleCapacity, `Invalid occupancy ${maxOccupancy}`);
      check(firstRun.status === 0 && secondRun.status === 0,
        `J or stencil rejected: ${firstRun.status}/${secondRun.status}`);
      check(first.every((value, index) => value === secondRun.grid[index]),
        'Fixed-point grid differs across identical runs');
      check(firstRun.nextBits.every((value, index) => value === secondRun.nextBits[index]),
        'Particle state differs across identical runs');
      const oracle = new Float64Array(first.length), dx = fixture.limits.dx;
      for (const particle of fixture.particles) {
        const relative = particle.position.map(value => value / dx);
        const base = relative.map(value => Math.floor(value - 0.5));
        const fx = relative.map((value, axis) => value - base[axis]);
        const w = value => [0.5 * (1.5 - value) ** 2, 0.75 - (value - 1) ** 2,
          0.5 * (value - 0.5) ** 2];
        const wx = w(fx[0]), wy = w(fx[1]);
        const pressure = -fixture.limits.dt * 4 / (dx * dx) * particle.restVolume
          * fixture.limits.bulkModulus * (particle.J - 1);
        for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
          const slot = ((base[1] + oy) * fixture.width + base[0] + ox) * 6;
          const weight = wx[ox] * wy[oy], dpos = [(ox - fx[0]) * dx, (oy - fx[1]) * dx];
          oracle[slot] += weight * particle.mass;
          for (let row = 0; row < 2; row++) {
            oracle[slot + row + 1] += weight * (particle.mass * particle.velocity[row]
              + particle.mass * (particle.affine[row * 2] * dpos[0]
                + particle.affine[row * 2 + 1] * dpos[1]) + pressure * dpos[row]);
          }
        }
      }
      let maxMassError = 0, maxMomentumError = 0, activeNodes = 0;
      for (let slot = 0; slot < first.length; slot += 3) {
        if (oracle[slot] > 0) activeNodes++;
        maxMassError = Math.max(maxMassError, Math.abs(first[slot] / packed.plan.massScale - oracle[slot]));
        for (let axis = 1; axis < 3; axis++) maxMomentumError = Math.max(maxMomentumError,
          Math.abs(first[slot + axis] / packed.plan.momentumScale - oracle[slot + axis]));
      }
      check(maxMassError <= packed.plan.massQuantizationError + 0.00001, `Mass error ${maxMassError}`);
      check(maxMomentumError <= packed.plan.momentumQuantizationError + 0.00001,
        `Momentum error ${maxMomentumError}`);
      const gridMass = first.filter((_, index) => index % 3 === 0)
        .reduce((sum, value) => sum + value / packed.plan.massScale, 0);
      const gridMomentum = [1, 2].map(axis => first.filter((_, index) => index % 3 === axis)
        .reduce((sum, value) => sum + value / packed.plan.momentumScale, 0));
      const particleMass = fixture.particles.reduce((sum, particle) => sum + particle.mass, 0);
      const particleMomentum = [0, 1].map(axis => fixture.particles.reduce((sum, particle) =>
        sum + particle.mass * particle.velocity[axis], 0));
      check(Math.abs(gridMass - particleMass) < 0.00001, `Grid mass residual ${gridMass - particleMass}`);
      check(gridMomentum.every((value, axis) => Math.abs(value - particleMomentum[axis]) < 0.00001),
        `Grid momentum residual ${JSON.stringify(gridMomentum)}`);
      const reference = new MpmReference({ dimension: 2, cells: [20, 20], origin: fixture.origin,
        dx, gravity: fixture.gravity, bulkModulus: fixture.limits.bulkModulus,
        jBounds: fixture.limits.jBounds }, fixture.particles.map(particle => ({
        position: particle.position, velocity: particle.velocity, mass: particle.mass,
        restVolume: particle.restVolume, J: particle.J, affine: particle.affine,
      })));
      const referenceAudit = reference.step(fixture.limits.dt);
      const referenceParticles = reference.snapshot().particles;
      let maxPositionError = 0, maxVelocityError = 0, maxAffineError = 0, maxJError = 0;
      for (let index = 0; index < referenceParticles.length; index++) {
        const expected = referenceParticles[index], offset = index * 12;
        for (let axis = 0; axis < 2; axis++) {
          maxPositionError = Math.max(maxPositionError,
            Math.abs(firstRun.next[offset + axis] - expected.position[axis]));
          maxVelocityError = Math.max(maxVelocityError,
            Math.abs(firstRun.next[offset + 2 + axis] - expected.velocity[axis]));
        }
        maxJError = Math.max(maxJError, Math.abs(firstRun.next[offset + 6] - expected.J));
        for (let component = 0; component < 4; component++) maxAffineError = Math.max(maxAffineError,
          Math.abs(firstRun.next[offset + 8 + component] - expected.affine[component]));
      }
      check(maxPositionError < 0.0001 && maxVelocityError < 0.0001
        && maxAffineError < 0.001 && maxJError < 0.0001,
      `MPM f64 mismatch ${JSON.stringify({ maxPositionError, maxVelocityError, maxAffineError, maxJError })}`);
      const rejectedJ = packMpmP2gFixture({ ...fixture,
        limits: { ...fixture.limits, jBounds: [0.5, 1] },
        particles: [{ position: [1, 1], velocity: [0, 0], mass: 1,
          restVolume: 0.001, J: 1, affine: [1, 0, 0, 1] }],
      });
      device.queue.writeBuffer(particleBuffer, 0, rejectedJ.particles);
      device.queue.writeBuffer(paramBuffer, 0, rejectedJ.params);
      const jRejection = await run(1);
      check((jRejection.status & 1) !== 0, `Out-of-range J was accepted: ${jRejection.status}`);
      const rejectedStencil = packMpmP2gFixture({ ...fixture,
        limits: { ...fixture.limits, dt: 0.1, bulkModulus: 0 },
        particles: [{ position: [1.8, 1], velocity: [2, 0], mass: 1,
          restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] }],
      });
      device.queue.writeBuffer(particleBuffer, 0, rejectedStencil.particles);
      device.queue.writeBuffer(paramBuffer, 0, rejectedStencil.params);
      const stencilRejection = await run(1);
      check((stencilRejection.status & 2) !== 0,
        `Out-of-grid particle was accepted: ${stencilRejection.status}`);
      const rejectedCrowd = packMpmP2gFixture({ ...fixture,
        limits: { ...fixture.limits, nodeOccupancyMax: 1 },
      });
      device.queue.writeBuffer(particleBuffer, 0, rejectedCrowd.particles);
      device.queue.writeBuffer(paramBuffer, 0, rejectedCrowd.params);
      const crowdRejection = await run();
      check((crowdRejection.status & 16) !== 0,
        `Overoccupied node was accepted: ${crowdRejection.status}`);
      const flow = { ...fixture,
        gravity: [0, -1],
        limits: { ...fixture.limits, bulkModulus: 0, dt: 0.01 },
        particles: [[0.875, 0.875], [1, 1], [1.125, 1.125]].map(position => ({
          position, velocity: [0.25, 0.125], mass: 1, restVolume: 0.001,
          J: 1, affine: [0, 0, 0, 0],
        })),
      };
      const flowPacked = packMpmP2gFixture(flow);
      const runSequence = async () => {
        device.queue.writeBuffer(particleBuffer, 0, flowPacked.particles);
        device.queue.writeBuffer(paramBuffer, 0, flowPacked.params);
        let final;
        for (let step = 0; step < 20; step++) {
          final = await run(flow.particles.length,
            step % 2 === 0 ? particleBuffer : nextBuffer,
            step % 2 === 0 ? nextBuffer : particleBuffer);
          check(final.status === 0, `Multi-step state rejected at ${step}: ${final.status}`);
        }
        return final;
      };
      const flowFirst = await runSequence(), flowSecond = await runSequence();
      check(flowFirst.nextBits.every((value, index) => value === flowSecond.nextBits[index]),
        '20-step particle state differs across identical runs');
      const flowReference = new MpmReference({ dimension: 2, cells: [20, 20],
        origin: flow.origin, dx: flow.limits.dx, gravity: flow.gravity,
        bulkModulus: 0, jBounds: flow.limits.jBounds }, flow.particles.map(particle => ({
        position: particle.position, velocity: particle.velocity, mass: particle.mass,
        restVolume: particle.restVolume, J: particle.J, affine: particle.affine,
      })));
      for (let step = 0; step < 20; step++) flowReference.step(flow.limits.dt);
      const flowExpected = flowReference.snapshot().particles;
      let maxFlowStateError = 0;
      for (let index = 0; index < flowExpected.length; index++) {
        const expected = flowExpected[index], offset = index * 12;
        const values = [...expected.position, ...expected.velocity,
          expected.mass, expected.restVolume, expected.J, 0, ...expected.affine];
        values.forEach((value, component) => {
          maxFlowStateError = Math.max(maxFlowStateError,
            Math.abs(flowFirst.next[offset + component] - value));
        });
      }
      check(maxFlowStateError < 0.001, `20-step f64 mismatch ${maxFlowStateError}`);
      const basin = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true };
      const wallFixture = {
        ...fixture, walls: basin, gravity: [0, 0],
        limits: { ...fixture.limits, bulkModulus: 0, dt: 0.01,
          speedMax: 3, affineMax: 50, jBounds: [0.1, 3] },
      };
      const inside = { position: [0.52, 1], velocity: [0, 1], mass: 1,
        restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] };
      const outside = { position: [0.48, 1], velocity: [0, -1], mass: 1,
        restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] };
      const wallRun = async (particles, overrides = {}) => {
        const admitted = packMpmP2gFixture({ ...wallFixture, ...overrides, particles });
        device.queue.writeBuffer(particleBuffer, 0, admitted.particles);
        device.queue.writeBuffer(paramBuffer, 0, admitted.params);
        const result = await run(particles.length);
        check(result.status === 0, `Wall fixture rejected: ${result.status}`);
        const masses = [0, 0];
        for (let node = 0; node < fixture.width * fixture.height; node++) {
          for (let channel = 0; channel < 2; channel++) {
            masses[channel] += result.grid[node * 6 + channel * 3] / admitted.plan.massScale;
          }
        }
        return { result, masses };
      };
      const insideAlone = await wallRun([inside]);
      const outsideAlone = await wallRun([outside]);
      const opposedPair = await wallRun([inside, outside]);
      const sameBits = (a, aOffset, b, bOffset) =>
        Array.from({ length: 12 }, (_, index) => a[aOffset + index] === b[bOffset + index])
          .every(Boolean);
      check(sameBits(opposedPair.result.nextBits, 0, insideAlone.result.nextBits, 0),
        'Inside tangential motion leaked through side wall');
      check(sameBits(opposedPair.result.nextBits, 12, outsideAlone.result.nextBits, 0),
        'Outside tangential motion leaked through side wall');
      check(opposedPair.masses.every(value => Math.abs(value - 1) < 0.00001),
        `Wall channel mass ${opposedPair.masses}`);
      const rimParticle = { position: [1, 1.49], velocity: [0, 2], mass: 1,
        restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] };
      const rimStep = await wallRun([rimParticle]);
      check(rimStep.result.next[1] > basin.max[1] &&
        Math.abs(rimStep.masses[0] - 1) < 0.00001,
      `Open rim failed: ${rimStep.result.next[1]}`);
      const closedStep = await wallRun([rimParticle], {
        walls: { ...basin, openTop: false },
      });
      check(closedStep.result.next[1] <= basin.max[1],
        `Closed rim leaked: ${closedStep.result.next[1]}`);
      const impactParticle = { position: [0.52, 1], velocity: [-2, 0], mass: 1,
        restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] };
      const impactStep = await wallRun([impactParticle]);
      check(impactStep.result.next[0] >= basin.min[0],
        `Side-wall penetration: ${impactStep.result.next[0]}`);
      const spillParticle = { position: [1.6, 1.51], velocity: [0, -2], mass: 1,
        restVolume: 0.001, J: 1, affine: [0, 0, 0, 0] };
      const spillFixture = { ...wallFixture, particles: [spillParticle] };
      const spillAdmitted = packMpmP2gFixture(spillFixture);
      device.queue.writeBuffer(particleBuffer, 0, spillAdmitted.particles);
      device.queue.writeBuffer(paramBuffer, 0, spillAdmitted.params);
      const spillAbove = await run(1, particleBuffer, nextBuffer);
      check(spillAbove.status === 0 && spillAbove.next[0] > basin.max[0]
        && spillAbove.next[1] < basin.max[1],
      `Rim-to-exterior transition failed: ${JSON.stringify(spillAbove.next.slice(0, 4))}`);
      const spillOutside = await run(1, nextBuffer, particleBuffer);
      check(spillOutside.status === 0 && spillOutside.next[0] > basin.max[0]
        && spillOutside.next[1] < spillAbove.next[1],
      `Exterior continuation failed: ${JSON.stringify(spillOutside.next.slice(0, 4))}`);
      const spillChannelMass = runResult => [0, 1].map(channel => {
        let mass = 0;
        for (let node = 0; node < fixture.width * fixture.height; node++) {
          mass += runResult.grid[node * 6 + channel * 3] / spillAdmitted.plan.massScale;
        }
        return mass;
      });
      const aboveMass = spillChannelMass(spillAbove), exteriorMass = spillChannelMass(spillOutside);
      check(Math.abs(aboveMass[0] - 1) < 0.00001 && Math.abs(aboveMass[1]) < 0.00001
        && Math.abs(exteriorMass[0]) < 0.00001 && Math.abs(exteriorMass[1] - 1) < 0.00001,
      `Spill channel transition ${JSON.stringify({ aboveMass, exteriorMass })}`);
      const compareWall = (particles, walls, steps, gpuState) => {
        const solver = new MpmReference({ dimension: 2, cells: [20, 20],
          origin: wallFixture.origin, dx: wallFixture.limits.dx,
          gravity: wallFixture.gravity, bulkModulus: 0,
          jBounds: wallFixture.limits.jBounds, walls }, particles);
        const expectedWallImpulse = [0, 0];
        for (let step = 0; step < steps; step++) {
          const audit = solver.step(wallFixture.limits.dt);
          for (let axis = 0; axis < 2; axis++) expectedWallImpulse[axis] += audit.wallImpulse[axis];
        }
        const reference = solver.snapshot().particles;
        const errors = { position: 0, velocity: 0, J: 0, affine: 0, wallImpulse: 0 };
        reference.forEach((particle, index) => {
          const offset = index * 12;
          for (let axis = 0; axis < 2; axis++) {
            errors.position = Math.max(errors.position,
              Math.abs(gpuState[offset + axis] - particle.position[axis]));
            errors.velocity = Math.max(errors.velocity,
              Math.abs(gpuState[offset + 2 + axis] - particle.velocity[axis]));
          }
          errors.J = Math.max(errors.J, Math.abs(gpuState[offset + 6] - particle.J));
          for (let component = 0; component < 4; component++) {
            errors.affine = Math.max(errors.affine,
              Math.abs(gpuState[offset + 8 + component] - particle.affine[component]));
          }
        });
        for (let axis = 0; axis < 2; axis++) {
          const beforeMomentum = particles.reduce((sum, particle) =>
            sum + particle.mass * particle.velocity[axis], 0);
          const afterMomentum = particles.reduce((sum, particle, index) =>
            sum + particle.mass * gpuState[index * 12 + 2 + axis], 0);
          const gravityImpulse = steps * wallFixture.limits.dt *
            particles.reduce((sum, particle) => sum + particle.mass, 0) * wallFixture.gravity[axis];
          errors.wallImpulse = Math.max(errors.wallImpulse,
            Math.abs(afterMomentum - beforeMomentum - gravityImpulse - expectedWallImpulse[axis]));
        }
        check(errors.position < 0.001 && errors.velocity < 0.001 &&
          errors.J < 0.001 && errors.affine < 0.02 && errors.wallImpulse < 0.001,
        `Wall f64 mismatch ${JSON.stringify(errors)}`);
        return errors;
      };
      const oracleErrors = {
        opposedPair: compareWall([inside, outside], basin, 1, opposedPair.result.next),
        openRim: compareWall([rimParticle], basin, 1, rimStep.result.next),
        closedRim: compareWall([rimParticle], { ...basin, openTop: false }, 1,
          closedStep.result.next),
        impact: compareWall([impactParticle], basin, 1, impactStep.result.next),
        spill: compareWall([spillParticle], basin, 2, spillOutside.next),
      };
      const walls2d = { pairMassByChannel: opposedPair.masses,
        isolatedTangentialMotion: true, openRimY: rimStep.result.next[1],
        closedRimY: closedStep.result.next[1], spillAboveMassByChannel: aboveMass,
        spillExteriorMassByChannel: exteriorMass,
        exteriorFinalPosition: spillOutside.next.slice(0, 2), oracleErrors };
      const populationFixture = {
        width: 384, height: 384, origin: [0, 0], gravity: [0, -9.81],
        limits: { particleCapacity: 100_000, nodeOccupancyMax: 16,
          massMax: 0.0001, speedMax: 1, affineMax: 1, restVolumeMax: 0.0001,
          bulkModulus: 1000, jBounds: [0.5, 1.5], dx: 0.01, dt: 0.001 },
        particles: Array.from({ length: 100_000 }, (_, index) => ({
          position: [0.3 + (index % 320) * 0.01,
            0.3 + Math.floor(index / 320) * 0.01],
          velocity: [0, 0], mass: 0.0001, restVolume: 0.0001,
          J: 1, affine: [0, 0, 0, 0],
        })),
      };
      const population = packMpmP2gFixture(populationFixture);
      const populationNodes = populationFixture.width * populationFixture.height;
      const populationGridBytes = populationNodes * 24;
      const populationParticles = make(population.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const populationNext = make(population.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const populationNextRead = make(population.particles.byteLength,
        GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const populationParams = make(population.params.byteLength,
        GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const populationGrid = make(populationGridBytes,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const populationVelocity = make(populationNodes * 2 * 8, GPUBufferUsage.STORAGE);
      const populationOccupancy = make(populationNodes * 2 * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const populationStatus = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const populationStatusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const populationGridRead = make(populationGridBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const populationOccupancyRead = make(populationNodes * 2 * 4,
        GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(populationParticles, 0, population.particles);
      device.queue.writeBuffer(populationParams, 0, population.params);
      const populationBindGroup = device.createBindGroup({ layout: bgl, entries: [
        { binding: 0, resource: { buffer: populationParticles } },
        { binding: 1, resource: { buffer: populationGrid } },
        { binding: 2, resource: { buffer: populationParams } },
        { binding: 3, resource: { buffer: populationVelocity } },
        { binding: 4, resource: { buffer: populationNext } },
        { binding: 5, resource: { buffer: populationStatus } },
        { binding: 6, resource: { buffer: populationOccupancy } },
      ] });
      populationProfiler = new GpuPassProfiler(device, 5);
      await populationProfiler.allocate();
      const passes = [
        { name: 'clear', pipeline: clear, groups: Math.ceil(populationGridBytes / 4 / 64) },
        { name: 'occupancy', pipeline: countOccupancy, groups: Math.ceil(100_000 / 64) },
        { name: 'p2g', pipeline: p2g, groups: Math.ceil(100_000 / 64) },
        { name: 'grid', pipeline: updateGrid, groups: Math.ceil(populationNodes * 2 / 64) },
        { name: 'g2p', pipeline: g2p, groups: Math.ceil(100_000 / 64) },
      ];
      const populationRun = async (profile, capture) => {
        if (profile) populationProfiler.beginFrame();
        const encoder = device.createCommandEncoder();
        for (const pass of passes) {
          const descriptor = profile ? populationProfiler.computePassDescriptor(pass.name) : undefined;
          const compute = encoder.beginComputePass(descriptor ?? {});
          compute.setPipeline(pass.pipeline); compute.setBindGroup(0, populationBindGroup);
          compute.dispatchWorkgroups(pass.groups); compute.end();
        }
        if (profile) populationProfiler.resolve(encoder);
        encoder.copyBufferToBuffer(populationStatus, 0, populationStatusRead, 0, 4);
        if (capture) {
          encoder.copyBufferToBuffer(populationGrid, 0, populationGridRead, 0, populationGridBytes);
          encoder.copyBufferToBuffer(populationOccupancy, 0,
            populationOccupancyRead, 0, populationNodes * 2 * 4);
          encoder.copyBufferToBuffer(populationNext, 0, populationNextRead, 0,
            population.particles.byteLength);
        }
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await populationStatusRead.mapAsync(GPUMapMode.READ);
        const status = new Uint32Array(populationStatusRead.getMappedRange())[0];
        populationStatusRead.unmap();
        check(status === 0, `100k step rejected: ${status}`);
        let census, stateWords;
        if (capture) {
          await Promise.all([populationGridRead.mapAsync(GPUMapMode.READ),
            populationOccupancyRead.mapAsync(GPUMapMode.READ),
            populationNextRead.mapAsync(GPUMapMode.READ)]);
          const grid = new Int32Array(populationGridRead.getMappedRange());
          const counts = new Uint32Array(populationOccupancyRead.getMappedRange());
          let gridMass = 0, maxOccupancy = 0, occupiedNodes = 0;
          for (let index = 0; index < populationNodes; index++) {
            gridMass += grid[index * 6] / population.plan.massScale;
            maxOccupancy = Math.max(maxOccupancy, counts[index * 2]);
            if (counts[index * 2] > 0) occupiedNodes++;
          }
          census = { gridMass, nominalMass: 10, maxOccupancy, occupiedNodes,
            relativeMassError: Math.abs(gridMass - 10) / 10 };
          stateWords = new Uint32Array(populationNextRead.getMappedRange().slice(0));
          populationGridRead.unmap(); populationOccupancyRead.unmap(); populationNextRead.unmap();
          check(maxOccupancy <= populationFixture.limits.nodeOccupancyMax,
            `100k node occupancy ${maxOccupancy}`);
          check(census.relativeMassError < 0.001,
            `100k fixed-point mass error ${census.relativeMassError}`);
        }
        return { census, stateWords, timings: profile ? await populationProfiler.read() : null };
      };
      const populationFirst = await populationRun(false, true);
      for (let warmup = 0; warmup < 3; warmup++) await populationRun(false, false);
      const timingRuns = [];
      for (let sample = 0; sample < 10; sample++) {
        const measurement = await populationRun(true, false);
        if (timestampSupported) {
          check(measurement.timings?.length === 5, 'Missing 100k GPU pass timestamps');
          timingRuns.push(measurement.timings);
        }
      }
      const populationRepeat = await populationRun(false, true);
      check(populationFirst.stateWords.every((value, index) =>
        value === populationRepeat.stateWords[index]),
      '100k particle state differs across identical runs');
      const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
      const populationTimings = timestampSupported ? Object.fromEntries(passes.map((pass, index) => [
        pass.name, median(timingRuns.map(run => run[index].ms)),
      ])) : null;
      const populationTotal = timestampSupported ? timingRuns.map(run =>
        run.reduce((sum, pass) => sum + pass.ms, 0)).sort((a, b) => a - b) : [];
      const population100k = { particleCount: 100_000, gridNodes: populationNodes,
        occupancyCap: populationFixture.limits.nodeOccupancyMax,
        plan: population.plan, census: populationFirst.census,
        binaryRepeat: true, stateBytesCompared: population.particles.byteLength,
        profile: timestampSupported ? { passMedianMs: populationTimings,
          totalMedianMs: median(populationTotal),
          totalP95Ms: populationTotal[Math.ceil(populationTotal.length * 0.95) - 1],
          samples: timingRuns.length } : { status: 'timestamp-query unavailable' },
        nominalBufferBytes: buffers.reduce((sum, buffer) => sum + buffer.size, 0),
        scope: 'One-step fixed initial state; upload, compilation, mapping, presentation and full-frame cost excluded' };
      scopesOpen = false;
      const captured = await Promise.all([...scopes].reverse().map(() => device.popErrorScope()));
      captured.forEach(error => { if (error) gpuErrors.push(error.message); });
      check(gpuErrors.length === 0, JSON.stringify(gpuErrors));
      return { passed: true, adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        device: adapter.info.device, description: adapter.info.description },
        activeNodes, particleCount: fixture.particles.length,
        maxOccupancy,
        gridNodes: fixture.width * fixture.height, plan: packed.plan, maxMassError, maxMomentumError,
        gridMass, particleMass, gridMomentum, particleMomentum,
        maxPositionError, maxVelocityError, maxAffineError, maxJError,
        minimumJ: Math.min(...referenceParticles.map(particle => particle.J)),
        maximumJ: Math.max(...referenceParticles.map(particle => particle.J)),
        referenceAudit, status: firstRun.status,
        rejectionChecks: { outOfRangeJ: jRejection.status, outOfGrid: stencilRejection.status,
          overoccupiedNode: crowdRejection.status },
        flow20: { binaryRepeat: true, maxStateError: maxFlowStateError,
          finalParticles: flowFirst.next },
        walls2d,
        population100k,
        binaryRepeat: true, gpuErrors,
        scope: 'One pressure/APIC step and 20 uniform-flow steps; no volume correction, walls, full RF-20 scenarios or performance qualification' };
    } finally {
      await device.queue.onSubmittedWorkDone().catch(() => {});
      if (scopesOpen) {
        const captured = await Promise.all([...scopes].reverse().map(() => device.popErrorScope()));
        captured.forEach(error => { if (error) gpuErrors.push(error.message); });
      }
      buffers.forEach(buffer => buffer.destroy());
      populationProfiler?.destroy();
      device.destroy();
    }
  });
  if (result.passed) {
    const screenshot = output.replace(/\.json$/, '.png');
    await mkdir(dirname(screenshot), { recursive: true });
    await page.setContent(`<main style="font:16px system-ui;padding:32px;max-width:760px">
      <h1>RF-21 · un pas MLS-MPM 2D</h1><pre id="result"></pre></main>`);
    await page.locator('#result').evaluate((element, value) => { element.textContent = value; },
      JSON.stringify({ adapter: result.adapter, activeNodes: result.activeNodes,
        maxOccupancy: result.maxOccupancy,
        gridMass: result.gridMass, gridMomentum: result.gridMomentum,
        maxMassError: result.maxMassError, maxMomentumError: result.maxMomentumError,
        maxPositionError: result.maxPositionError, maxVelocityError: result.maxVelocityError,
        maxAffineError: result.maxAffineError, maxJError: result.maxJError,
        rejectionChecks: result.rejectionChecks,
        flow20: { binaryRepeat: result.flow20.binaryRepeat,
          maxStateError: result.flow20.maxStateError },
        population100k: { census: result.population100k.census,
          binaryRepeat: result.population100k.binaryRepeat,
          profile: result.population100k.profile },
        walls2d: result.walls2d,
        binaryRepeat: result.binaryRepeat }, null, 2));
    await page.screenshot({ path: screenshot, fullPage: true });
    result.screenshot = screenshot;
  }
} catch (error) { result = { passed: false, error: String(error) }; }
finally { await browser.close(); }
const report = { ...result, hardware: result?.passed ? {
  renderer: 'Apple Metal confirmed by Chrome SystemInfo',
} : undefined, pageErrors, consoleErrors, observedAt: new Date().toISOString() };
report.passed = report.passed && pageErrors.length === 0 && consoleErrors.length === 0;
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
if (!report.passed) throw new Error(JSON.stringify(report));
console.log(JSON.stringify({ passed: true, output, adapter: report.adapter,
  activeNodes: report.activeNodes, maxMassError: report.maxMassError,
  maxMomentumError: report.maxMomentumError, maxPositionError: report.maxPositionError,
  maxVelocityError: report.maxVelocityError, maxAffineError: report.maxAffineError,
  maxJError: report.maxJError, binaryRepeat: report.binaryRepeat,
  flow20: report.flow20 && { maxStateError: report.flow20.maxStateError,
    binaryRepeat: report.flow20.binaryRepeat },
  population100k: report.population100k && { census: report.population100k.census,
    binaryRepeat: report.population100k.binaryRepeat,
    profile: report.population100k.profile }, walls2d: report.walls2d }));
