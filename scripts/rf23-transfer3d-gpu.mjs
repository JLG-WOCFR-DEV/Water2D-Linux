#!/usr/bin/env node
// RF-23 bounded 3D P2G -> radial force -> G2P on local Apple Metal.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output') {
  throw Error('Usage: rf23-transfer3d-gpu.mjs --base http://localhost:4186 --output output/path.json');
}
const base = new URL(args[1]), output = args[3];
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
  || !output.startsWith('output/')) throw Error('Existing local Portly server and ignored output path required');
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  assert.match(hardware.auxAttributes?.glRenderer ?? '', /Metal/i);
  assert.match(JSON.stringify(hardware.devices), /Apple/i);
  const page = await browser.newPage({ viewport: { width: 950, height: 630 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf23-transfer3d', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-23 MPM 3D transfer</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf23-transfer3d', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { MpmReference } = await import('/tests/oracles/mpmReference.ts');
    const { params } = await import('/src/next/params/index.ts');
    const { validateSceneDoc4 } = await import('/src/next/scene-v2/codec.ts');
    const { freshPreviewGravityScene } = await import('/src/next/water/previewGravityScene.ts');
    const { packTransfer3d } = await import('/src/next/mpm/transfer3d.ts');
    const { packRadialGridForce3d } = await import('/src/next/mpm/radialGridForce3d.ts');
    const { default: transferShader } = await import('/src/next/mpm/p2g3d.wgsl?raw');
    const { default: fieldShader } = await import('/src/next/mpm/radialGridForce3d.wgsl?raw');
    const check = (condition, detail) => { if (!condition) throw Error(detail); };
    check(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter && !adapter.info?.isFallbackAdapter, 'Hardware GPU unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [], buffers = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const type of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(type);
    const make = (size, usage) => { const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer; };
    try {
      const grid = { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 };
      const tank = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] };
      const source = freshPreviewGravityScene();
      const field = { id: 'outward', kind: 'repulsor', centerMetres: [1.1, 1, 1], rangeMetres: 1,
        softeningMetres: 0.1, maxAccelerationMPerSecond2: 4, profile: 'softened-quadratic-v1',
        contribution: 'external', affectOutsideTank: true, affectFluid: true, affectBodies: false, enabled: true };
      const scenePacket = { ...source, gravityMPerSecond2: [0, 0, 0],
        tank: { ...source.tank, bounds: tank },
        world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] },
          boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] }, gravityFields: [field] };
      const checked = validateSceneDoc4(scenePacket, params);
      check(checked.ok, checked.detail ?? 'Scene invalid');
      const scene = checked.value, dt = 0.005, identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const initial = [];
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        const stressed = x === -1 && y === -1 && z === -1;
        initial.push({ position: [1.1 + 0.06 * x, 1.2 + 0.06 * y, 1 + 0.06 * z],
          velocity: [1.2, 0.4, 0], mass: 0.216, restVolume: 0.000216,
          J: stressed ? 1.04 : 1, affine: stressed ? [0.1, 0.05, 0, 0, 0, 0, 0, 0, 0] : Array(9).fill(0),
          deformation: stressed ? [1.04, 0, 0, 0, 1, 0, 0, 0, 1] : identity });
      }
      initial.push({ position: [1.8, 1, 1], velocity: [0.1, 0, 0], mass: 0.216,
        restVolume: 0.000216, J: 1, affine: Array(9).fill(0), deformation: identity });
      const limits = { bulkModulusPa: 1000, jBounds: [0.5, 1.5], nodeOccupancyMax: initial.length,
        massMaxKg: 0.216, restVolumeMaxM3: 0.000216, speedMaxMPerSecond: 3, affineMaxPerSecond: 10 };
      const transfer = packTransfer3d(scene, params, grid, dt, initial.map(particle => ({
        positionMetres: particle.position, velocityMPerSecond: particle.velocity, massKg: particle.mass,
        restVolumeM3: particle.restVolume, J: particle.J,
        affine: particle.affine, deformation: particle.deformation })), limits);
      const radial = packRadialGridForce3d(scene, params, grid, dt);
      check(transfer.ok && radial.ok, `${transfer.detail ?? ''} ${radial.detail ?? ''}`);
      const oracle = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
        gravity: [0, 0, 0], bulkModulus: 1000, jBounds: [0.5, 1.5], volumeUpdate: 'determinant',
        openRimNode: true,
        walls: { min: tank.min, max: tank.max, openTop: true }, radialScene: scene }, initial);
      const cpuStep = oracle.step(dt), cpu = oracle.snapshot();
      check(Math.max(...cpuStep.wallImpulse.map(Math.abs)) < 1e-12, 'Fixture has wall contact not covered by GPU spike');
      const slots = transfer.value.slots, particleBytes = transfer.value.particles.byteLength;
      const transferModule = device.createShaderModule({ code: transferShader, label: 'next.mpm.p2g3d' });
      const radialModule = device.createShaderModule({ code: fieldShader, label: 'next.mpm.radialGridForce3d' });
      const shaderWarnings = [];
      for (const module of [transferModule, radialModule]) {
        const messages = (await module.getCompilationInfo()).messages.filter(message => message.type !== 'info');
        shaderWarnings.push(...messages);
      }
      check(!shaderWarnings.length, JSON.stringify(shaderWarnings));
      const transferLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        ...[3, 4, 5, 6, 7, 8].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'storage' } })),
      ] });
      const transferPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [transferLayout] });
      const transferPipelines = {};
      for (const name of ['clear', 'countOccupancy', 'p2g', 'normalize', 'g2p']) {
        transferPipelines[name] = await device.createComputePipelineAsync({ layout: transferPipelineLayout,
          compute: { module: transferModule, entryPoint: name } });
      }
      const radialPipeline = await device.createComputePipelineAsync({ layout: 'auto',
        compute: { module: radialModule, entryPoint: 'apply' } });
      const sourceBuffer = make(particleBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const nextBuffer = make(particleBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const gridBuffer = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const transferParams = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const radialParams = make(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const masses = make(slots * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const velocities = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const fields = make(radial.value.fields.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const ledger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const wallLedger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const particleWallLedger = make(initial.length * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const occupancy = make(slots * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const nextRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const massRead = make(slots * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const ledgerRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const wallRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const particleWallRead = make(initial.length * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(sourceBuffer, 0, transfer.value.particles);
      device.queue.writeBuffer(transferParams, 0, transfer.value.uniform);
      device.queue.writeBuffer(radialParams, 0, radial.value.uniform);
      device.queue.writeBuffer(fields, 0, radial.value.fields);
      const transferGroup = device.createBindGroup({ layout: transferLayout,
        entries: [sourceBuffer, gridBuffer, transferParams, velocities, nextBuffer, status, occupancy, masses,
          particleWallLedger]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const radialGroup = device.createBindGroup({ layout: radialPipeline.getBindGroupLayout(0),
        entries: [radialParams, masses, velocities, fields, ledger, status, wallLedger]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const encoder = device.createCommandEncoder();
      const dispatch = (pipeline, group, count) => {
        const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
      };
      dispatch(transferPipelines.clear, transferGroup, slots * 4);
      dispatch(transferPipelines.countOccupancy, transferGroup, initial.length);
      dispatch(transferPipelines.p2g, transferGroup, initial.length);
      dispatch(transferPipelines.normalize, transferGroup, slots);
      dispatch(radialPipeline, radialGroup, slots);
      dispatch(transferPipelines.g2p, transferGroup, initial.length);
      encoder.copyBufferToBuffer(nextBuffer, 0, nextRead, 0, particleBytes);
      encoder.copyBufferToBuffer(masses, 0, massRead, 0, slots * 4);
      encoder.copyBufferToBuffer(ledger, 0, ledgerRead, 0, slots * 16);
      encoder.copyBufferToBuffer(wallLedger, 0, wallRead, 0, slots * 16);
      encoder.copyBufferToBuffer(particleWallLedger, 0, particleWallRead, 0, initial.length * 16);
      encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      await Promise.all([nextRead, massRead, ledgerRead, wallRead, particleWallRead, statusRead]
        .map(buffer => buffer.mapAsync(GPUMapMode.READ)));
      const next = new Float32Array(nextRead.getMappedRange()), nodeMass = new Float32Array(massRead.getMappedRange());
      const external = new Float32Array(ledgerRead.getMappedRange()), gpuStatus = new Uint32Array(statusRead.getMappedRange())[0];
      const nodalWalls = new Float32Array(wallRead.getMappedRange());
      const particleWalls = new Float32Array(particleWallRead.getMappedRange());
      let maxPositionError = 0, maxVelocityError = 0, maxJError = 0, maxAffineError = 0, maxDeformationError = 0;
      let gpuMass = 0, gpuOutsideMass = 0;
      const momentumBefore = [0, 0, 0], momentumAfter = [0, 0, 0];
      for (let p = 0; p < initial.length; p++) {
        const offset = p * 36, expected = cpu.particles[p];
        gpuMass += next[offset + 8];
        for (let axis = 0; axis < 3; axis++) {
          momentumBefore[axis] += initial[p].mass * initial[p].velocity[axis];
          momentumAfter[axis] += next[offset + 8] * next[offset + 4 + axis];
        }
        const position = Array.from(next.slice(offset, offset + 3));
        if (position.some((value, axis) => value < tank.min[axis] || value > tank.max[axis])) gpuOutsideMass += next[offset + 8];
        for (let axis = 0; axis < 3; axis++) {
          maxPositionError = Math.max(maxPositionError, Math.abs(position[axis] - expected.position[axis]));
          maxVelocityError = Math.max(maxVelocityError, Math.abs(next[offset + 4 + axis] - expected.velocity[axis]));
        }
        maxJError = Math.max(maxJError, Math.abs(next[offset + 10] - expected.J));
        for (let row = 0; row < 3; row++) for (let axis = 0; axis < 3; axis++) {
          maxAffineError = Math.max(maxAffineError,
            Math.abs(next[offset + 12 + row * 4 + axis] - expected.affine[row * 3 + axis]));
          maxDeformationError = Math.max(maxDeformationError,
            Math.abs(next[offset + 24 + row * 4 + axis] - expected.deformation[row * 3 + axis]));
        }
      }
      const gpuGridMass = Array.from(nodeMass).reduce((sum, value) => sum + value, 0);
      const gpuImpulse = [0, 0, 0], wallImpulse = [0, 0, 0]; let gpuWork = 0;
      for (let slot = 0; slot < slots; slot++) {
        for (let axis = 0; axis < 3; axis++) {
          gpuImpulse[axis] += external[slot * 4 + axis];
          wallImpulse[axis] += nodalWalls[slot * 4 + axis];
        }
        gpuWork += external[slot * 4 + 3];
      }
      for (let p = 0; p < initial.length; p++) for (let axis = 0; axis < 3; axis++) {
        wallImpulse[axis] += particleWalls[p * 4 + axis];
      }
      const impulseError = gpuImpulse.map((value, axis) => value - cpuStep.radialFieldImpulse[axis]);
      const workError = gpuWork - cpuStep.radialFieldWorkJoules;
      const momentumResidual = momentumAfter.map((value, axis) => value - momentumBefore[axis]
        - gpuImpulse[axis] - wallImpulse[axis]);
      const results = { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        fallback: !!adapter.info.isFallbackAdapter }, particles: initial.length, stressedParticles: 1, slots, dt,
        massScale: transfer.value.massScale, momentumScale: transfer.value.momentumScale,
        massBoundKg: transfer.value.maximumMassQuantizationKg,
        momentumBoundKgMPerSecond: transfer.value.maximumMomentumQuantizationKgMPerSecond,
        gpuStatus, shaderWarnings, gpuErrors, gpuMass, cpuMass: cpu.mass,
        gpuGridMass, cpuGridMass: cpuStep.gridMass, gpuOutsideMass, cpuOutsideMass: cpu.tankMass.outside,
        maxPositionError, maxVelocityError, maxJError, maxAffineError, maxDeformationError,
        gpuImpulse, cpuImpulse: cpuStep.radialFieldImpulse, impulseError,
        wallImpulse, cpuWallImpulse: cpuStep.wallImpulse,
        momentumBefore, momentumAfter, momentumResidual,
        gpuWork, cpuWork: cpuStep.radialFieldWorkJoules, workError };
      nextRead.unmap(); massRead.unmap(); ledgerRead.unmap(); wallRead.unmap(); particleWallRead.unmap(); statusRead.unmap();
      check(gpuStatus === 0 && !gpuErrors.length, `GPU status/errors: ${JSON.stringify(results)}`);
      check(Math.abs(gpuMass - cpu.mass) < 1e-5 && Math.abs(gpuGridMass - cpuStep.gridMass) < 1e-3,
        `Mass mismatch: ${JSON.stringify(results)}`);
      check(maxPositionError < 1e-4 && maxVelocityError < 1e-3 && maxJError < 1e-3
        && maxAffineError < 0.03 && maxDeformationError < 1e-3,
      `Particle mismatch: ${JSON.stringify(results)}`);
      check(Math.max(...impulseError.map(Math.abs)) < 1e-4 && Math.abs(workError) < 1e-4,
        `External ledger mismatch: ${JSON.stringify(results)}`);
      check(Math.max(...momentumResidual.map(Math.abs)) < 1e-4,
        `Particle momentum does not close against external force: ${JSON.stringify(results)}`);
      document.body.style.cssText = 'margin:32px;background:#f4f7f8;color:#182d33;font:18px system-ui';
      const title = document.createElement('h1'); title.textContent = 'RF-23 · Transfert MPM 3D et champ radial';
      const pre = document.createElement('pre'); pre.style.cssText = 'font:16px/1.7 ui-monospace,monospace';
      pre.textContent = `Particules : ${initial.length} · slots : ${slots}\nErreur position : ${maxPositionError.toExponential(2)} m\nErreur vitesse : ${maxVelocityError.toExponential(2)} m/s\nErreur J : ${maxJError.toExponential(2)}\nErreur impulsion externe : ${Math.max(...impulseError.map(Math.abs)).toExponential(2)} kg·m/s\nStatut GPU : ${gpuStatus}`;
      document.body.append(title, pre);
      return results;
    } finally {
      const scopeErrors = [];
      for (let i = 0; i < 3; i++) { const error = await device.popErrorScope(); if (error) scopeErrors.push(error.message); }
      for (const buffer of buffers) buffer.destroy(); device.destroy();
      if (scopeErrors.length) throw Error(`GPU scopes: ${scopeErrors.join('; ')}`);
    }
  });
  assert.deepEqual(pageErrors, []);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
  await page.screenshot({ path: output.replace(/\.json$/, '.png') });
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
