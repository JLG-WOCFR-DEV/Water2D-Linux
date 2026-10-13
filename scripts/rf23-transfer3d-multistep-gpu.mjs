#!/usr/bin/env node
// RF-23 bounded 3D GPU candidate/rejection and multistep oracle probe.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output') {
  throw Error('Usage: rf23-transfer3d-multistep-gpu.mjs --base http://localhost:4186 --output output/path.json');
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
  const page = await browser.newPage({ viewport: { width: 950, height: 620 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf23-transfer3d-multistep', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-23 MPM 3D multistep</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf23-transfer3d-multistep', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { MpmReference } = await import('/tests/oracles/mpmReference.ts');
    const { params } = await import('/src/next/params/index.ts');
    const { validateSceneDoc4 } = await import('/src/next/scene-v2/codec.ts');
    const { freshPreviewGravityScene } = await import('/src/next/water/previewGravityScene.ts');
    const { packTransfer3d } = await import('/src/next/mpm/transfer3d.ts');
    const { mpm3dStabilityBound } = await import('/src/next/mpm/stability3d.ts');
    const { runMpm3dTimePlan } = await import('/src/next/mpm/time3d.ts');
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
      const scene = checked.value, dt = 0.005, steps = 12, identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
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
      const transferParticles = initial.map(particle => ({
        positionMetres: particle.position, velocityMPerSecond: particle.velocity, massKg: particle.mass,
        restVolumeM3: particle.restVolume, J: particle.J,
        affine: particle.affine, deformation: particle.deformation }));
      const transfer = packTransfer3d(scene, params, grid, dt, transferParticles, limits);
      const faultPacket = packTransfer3d(scene, params, grid, dt, transferParticles,
        { ...limits, nodeOccupancyMax: 1 });
      const radial = packRadialGridForce3d(scene, params, grid, dt);
      check(transfer.ok && faultPacket.ok && radial.ok, 'Scene/transfer packing failed');
      const oracle = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
        gravity: [0, 0, 0], bulkModulus: 1000, jBounds: [0.5, 1.5], volumeUpdate: 'determinant',
        openRimNode: true,
        walls: { min: tank.min, max: tank.max, openTop: true }, radialScene: scene }, initial);
      const particleBytes = transfer.value.particles.byteLength, slots = transfer.value.slots;
      const transferModule = device.createShaderModule({ code: transferShader, label: 'next.mpm.p2g3d' });
      const radialModule = device.createShaderModule({ code: fieldShader, label: 'next.mpm.radialGridForce3d' });
      const shaderWarnings = [];
      for (const module of [transferModule, radialModule]) {
        shaderWarnings.push(...(await module.getCompilationInfo()).messages.filter(message => message.type !== 'info'));
      }
      check(!shaderWarnings.length, JSON.stringify(shaderWarnings));
      const transferLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        ...[3, 4, 5, 6, 7, 8].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'storage' } })),
      ] });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [transferLayout] });
      const pipelines = {};
      for (const name of ['clear', 'countOccupancy', 'p2g', 'normalize', 'g2p']) {
        pipelines[name] = await device.createComputePipelineAsync({ layout: pipelineLayout,
          compute: { module: transferModule, entryPoint: name } });
      }
      const radialPipeline = await device.createComputePipelineAsync({ layout: 'auto',
        compute: { module: radialModule, entryPoint: 'apply' } });
      const particleBuffers = [0, 1].map(() => make(particleBytes,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST));
      const gridBuffer = make(slots * 16, GPUBufferUsage.STORAGE);
      const transferParams = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const radialParams = make(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const masses = make(slots * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const velocities = make(slots * 16, GPUBufferUsage.STORAGE);
      const fields = make(radial.value.fields.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const ledger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const wallLedger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const particleWallLedger = make(initial.length * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const occupancy = make(slots * 4, GPUBufferUsage.STORAGE);
      const candidateRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const sourceRead = make(particleBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const massRead = make(slots * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const ledgerRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const wallRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const particleWallRead = make(initial.length * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(particleBuffers[0], 0, transfer.value.particles);
      device.queue.writeBuffer(radialParams, 0, radial.value.uniform);
      device.queue.writeBuffer(fields, 0, radial.value.fields);
      const transferGroups = [0, 1].map(index => device.createBindGroup({ layout: transferLayout,
        entries: [particleBuffers[index], gridBuffer, transferParams, velocities, particleBuffers[1 - index],
          status, occupancy, masses, particleWallLedger]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) }));
      const radialGroup = device.createBindGroup({ layout: radialPipeline.getBindGroupLayout(0),
        entries: [radialParams, masses, velocities, fields, ledger, status, wallLedger]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const dispatch = (encoder, pipeline, group, count) => {
        const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
      };
      const run = async (sourceIndex, uniform) => {
        device.queue.writeBuffer(transferParams, 0, uniform);
        const encoder = device.createCommandEncoder(), group = transferGroups[sourceIndex];
        dispatch(encoder, pipelines.clear, group, slots * 4);
        dispatch(encoder, pipelines.countOccupancy, group, initial.length);
        dispatch(encoder, pipelines.p2g, group, initial.length);
        dispatch(encoder, pipelines.normalize, group, slots);
        dispatch(encoder, radialPipeline, radialGroup, slots);
        dispatch(encoder, pipelines.g2p, group, initial.length);
        encoder.copyBufferToBuffer(particleBuffers[1 - sourceIndex], 0, candidateRead, 0, particleBytes);
        encoder.copyBufferToBuffer(particleBuffers[sourceIndex], 0, sourceRead, 0, particleBytes);
        encoder.copyBufferToBuffer(masses, 0, massRead, 0, slots * 4);
        encoder.copyBufferToBuffer(ledger, 0, ledgerRead, 0, slots * 16);
        encoder.copyBufferToBuffer(wallLedger, 0, wallRead, 0, slots * 16);
        encoder.copyBufferToBuffer(particleWallLedger, 0, particleWallRead, 0, initial.length * 16);
        encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await Promise.all([candidateRead, sourceRead, massRead, ledgerRead, wallRead, particleWallRead, statusRead]
          .map(buffer => buffer.mapAsync(GPUMapMode.READ)));
        const candidate = new Float32Array(candidateRead.getMappedRange().slice(0));
        const published = new Float32Array(sourceRead.getMappedRange().slice(0));
        const nodeMass = new Float32Array(massRead.getMappedRange().slice(0));
        const external = new Float32Array(ledgerRead.getMappedRange().slice(0));
        const nodeWalls = new Float32Array(wallRead.getMappedRange().slice(0));
        const particleWalls = new Float32Array(particleWallRead.getMappedRange().slice(0));
        const code = new Uint32Array(statusRead.getMappedRange())[0];
        candidateRead.unmap(); sourceRead.unmap(); massRead.unmap(); ledgerRead.unmap();
        wallRead.unmap(); particleWallRead.unmap(); statusRead.unmap();
        return { candidate, published, nodeMass, external, nodeWalls, particleWalls, code };
      };
      let publishedIndex = 0;
      const fault = await run(publishedIndex, faultPacket.value.uniform);
      check((fault.code & 16) !== 0, 'Injected occupancy overflow was not rejected');
      check(fault.published.every((value, index) => Object.is(value, transfer.value.particles[index])),
        'Rejected candidate changed published particles');
      const faultCode = fault.code, rejectedSeconds = dt;
      const impulse = [0, 0, 0], cpuImpulse = [0, 0, 0];
      let maxPositionError = 0, maxVelocityError = 0, maxJError = 0, maxDeformationError = 0;
      let maxStepMomentumResidual = 0, maxImpulseError = 0, maxGridMassError = 0;
      let acceptedSteps = 0, last = null, minStabilityDt = Infinity;
      const transferState = packed => initial.map((_, index) => {
        const offset = index * 36;
        const matrix = start => [0, 1, 2].flatMap(row =>
          Array.from(packed.slice(offset + start + 4 * row, offset + start + 4 * row + 3)));
        return { positionMetres: Array.from(packed.slice(offset, offset + 3)),
          velocityMPerSecond: Array.from(packed.slice(offset + 4, offset + 7)),
          massKg: packed[offset + 8], restVolumeM3: packed[offset + 9], J: packed[offset + 10],
          affine: matrix(12), deformation: matrix(24) };
      });
      let currentParticles = transferParticles;
      for (let step = 0; step < steps; step++) {
        const stability = mpm3dStabilityBound(scene, grid, currentParticles, limits);
        check(stability.ok && dt <= stability.value.stabilityDtSeconds,
          'Step ' + step + ' exceeds refreshed physical bound: ' + JSON.stringify(stability));
        minStabilityDt = Math.min(minStabilityDt, stability.value.stabilityDtSeconds);
        const result = await run(publishedIndex, transfer.value.uniform);
        check(result.code === 0, 'Accepted step ' + step + ' status ' + result.code);
        check(!gpuErrors.length, 'GPU errors: ' + gpuErrors.join('; '));
        const cpuStep = oracle.step(dt), expected = oracle.snapshot();
        check(Math.max(...cpuStep.wallImpulse.map(Math.abs)) < 1e-12,
          'Fixture met wall not represented in GPU step at ' + step);
        const gridMass = Array.from(result.nodeMass).reduce((sum, value) => sum + value, 0);
        maxGridMassError = Math.max(maxGridMassError, Math.abs(gridMass - expected.mass));
        const stepImpulse = [0, 0, 0];
        for (let slot = 0; slot < slots; slot++) {
          for (let axis = 0; axis < 3; axis++) stepImpulse[axis] += result.external[slot * 4 + axis];
        }
        const beforeMomentum = [0, 0, 0], afterMomentum = [0, 0, 0];
        for (let p = 0; p < initial.length; p++) {
          const offset = p * 36, particle = expected.particles[p];
          for (let axis = 0; axis < 3; axis++) {
            beforeMomentum[axis] += result.published[offset + 8] * result.published[offset + 4 + axis];
            afterMomentum[axis] += result.candidate[offset + 8] * result.candidate[offset + 4 + axis];
            maxPositionError = Math.max(maxPositionError,
              Math.abs(result.candidate[offset + axis] - particle.position[axis]));
            maxVelocityError = Math.max(maxVelocityError,
              Math.abs(result.candidate[offset + 4 + axis] - particle.velocity[axis]));
          }
          maxJError = Math.max(maxJError, Math.abs(result.candidate[offset + 10] - particle.J));
          for (let row = 0; row < 3; row++) for (let axis = 0; axis < 3; axis++) {
            maxDeformationError = Math.max(maxDeformationError,
              Math.abs(result.candidate[offset + 24 + 4 * row + axis]
                - particle.deformation[3 * row + axis]));
          }
        }
        for (let axis = 0; axis < 3; axis++) {
          impulse[axis] += stepImpulse[axis];
          cpuImpulse[axis] += cpuStep.radialFieldImpulse[axis];
          maxImpulseError = Math.max(maxImpulseError,
            Math.abs(stepImpulse[axis] - cpuStep.radialFieldImpulse[axis]));
          maxStepMomentumResidual = Math.max(maxStepMomentumResidual,
            Math.abs(afterMomentum[axis] - beforeMomentum[axis] - stepImpulse[axis]));
        }
        currentParticles = transferState(result.candidate);
        publishedIndex = 1 - publishedIndex;
        acceptedSteps++;
        last = { candidate: result.candidate, expected };
      }
      let totalMass = 0, outsideMass = 0;
      for (let p = 0; p < initial.length; p++) {
        const offset = 36 * p, mass = last.candidate[offset + 8];
        totalMass += mass;
        if ([0, 1, 2].some(axis => last.candidate[offset + axis] < tank.min[axis]
          || last.candidate[offset + axis] > tank.max[axis])) outsideMass += mass;
      }
      const runCadence = async (frameSeconds, frames) => {
        device.queue.writeBuffer(particleBuffers[0], 0, transfer.value.particles);
        const reference = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
          gravity: [0, 0, 0], bulkModulus: 1000, jBounds: [0.5, 1.5], volumeUpdate: 'determinant',
          openRimNode: true,
          walls: { min: tank.min, max: tank.max, openTop: true }, radialScene: scene }, initial);
        let state = transferParticles, debt = 0, stepsTaken = 0;
        let encoded = 0, maximumVelocityError = 0, maximumWallImpulseError = 0;
        let maximumMomentumResidual = 0, particleContacts = 0, oracleParticleContacts = 0;
        const totalWallImpulse = [0, 0, 0]; let wallSteps = 0;
        for (let frame = 0; frame < frames; frame++) {
          const execution = await runMpm3dTimePlan(scene, params, grid, state, limits,
            frameSeconds + debt, 8, async (packet, _source, stepIndex) => {
              const stepDt = new Float32Array(packet.uniform)[5];
              const radialStep = packRadialGridForce3d(scene, params, grid, stepDt);
              check(radialStep.ok, 'Dynamic radial packet failed');
              device.queue.writeBuffer(radialParams, 0, radialStep.value.uniform);
              const stepResult = await run((stepsTaken + stepIndex) % 2, packet.uniform);
              if (stepResult.code !== 0) return { ok: false, code: 'faulted',
                detail: 'Dynamic GPU step status ' + stepResult.code };
              const cpuStep = reference.step(stepDt), expectedStep = reference.snapshot();
              const externalImpulse = [0, 0, 0], wallImpulse = [0, 0, 0];
              const beforeMomentum = [0, 0, 0], afterMomentum = [0, 0, 0];
              for (let slot = 0; slot < slots; slot++) for (let axis = 0; axis < 3; axis++) {
                externalImpulse[axis] += stepResult.external[slot * 4 + axis];
                wallImpulse[axis] += stepResult.nodeWalls[slot * 4 + axis];
              }
              for (let p = 0; p < initial.length; p++) {
                particleContacts += stepResult.particleWalls[p * 4 + 3];
                for (let axis = 0; axis < 3; axis++) {
                  wallImpulse[axis] += stepResult.particleWalls[p * 4 + axis];
                  beforeMomentum[axis] += stepResult.published[p * 36 + 8]
                    * stepResult.published[p * 36 + 4 + axis];
                  afterMomentum[axis] += stepResult.candidate[p * 36 + 8]
                    * stepResult.candidate[p * 36 + 4 + axis];
                }
              }
              oracleParticleContacts += cpuStep.particleWallContacts;
              if (Math.max(...wallImpulse.map(Math.abs)) > 1e-10) wallSteps++;
              for (let axis = 0; axis < 3; axis++) {
                totalWallImpulse[axis] += wallImpulse[axis];
                maximumWallImpulseError = Math.max(maximumWallImpulseError,
                  Math.abs(wallImpulse[axis] - cpuStep.wallImpulse[axis]));
                maximumMomentumResidual = Math.max(maximumMomentumResidual,
                  Math.abs(afterMomentum[axis] - beforeMomentum[axis]
                    - externalImpulse[axis] - wallImpulse[axis]));
              }
              for (let p = 0; p < initial.length; p++) for (let axis = 0; axis < 3; axis++) {
                maximumVelocityError = Math.max(maximumVelocityError,
                  Math.abs(stepResult.candidate[p * 36 + 4 + axis] - expectedStep.particles[p].velocity[axis]));
              }
              return { ok: true, value: transferState(stepResult.candidate) };
            });
          check(execution.ok && !execution.value.stop,
            'Dynamic frame stopped: ' + JSON.stringify(execution.ok ? execution.value.stop : execution));
          state = execution.value.particles;
          debt = execution.value.plan.returnedSeconds;
          stepsTaken += execution.value.plan.substeps;
          encoded += execution.value.plan.encodedSeconds;
        }
        check(Math.abs(encoded + debt - frameSeconds * frames) < 1e-12,
          'Dynamic time balance failed');
        check(maximumVelocityError < 0.02 && maximumWallImpulseError < 0.003
          && maximumMomentumResidual < 0.003 && particleContacts === oracleParticleContacts,
        'Dynamic GPU/oracle wall or momentum mismatch: '
          + JSON.stringify({ maximumVelocityError, maximumWallImpulseError,
            maximumMomentumResidual, particleContacts, oracleParticleContacts }));
        return { frames, frameSeconds, acceptedSteps: stepsTaken, encodedSeconds: encoded,
          returnedSeconds: debt, maximumVelocityError, maximumWallImpulseError,
          maximumMomentumResidual, particleContacts, oracleParticleContacts,
          totalWallImpulse, wallSteps, state };
      };
      const cadence60 = await runCadence(1 / 60, 6);
      const cadence120 = await runCadence(1 / 120, 12);
      check(cadence60.acceptedSteps === cadence120.acceptedSteps
        && Math.abs(cadence60.encodedSeconds - cadence120.encodedSeconds) < 1e-12,
      'Display cadence changed simulated steps or elapsed simulation time');
      let maximumCadenceStateDifference = 0;
      for (let p = 0; p < initial.length; p++) {
        for (const key of ['positionMetres', 'velocityMPerSecond', 'affine', 'deformation']) {
          for (let i = 0; i < cadence60.state[p][key].length; i++) {
            maximumCadenceStateDifference = Math.max(maximumCadenceStateDifference,
              Math.abs(cadence60.state[p][key][i] - cadence120.state[p][key][i]));
          }
        }
        maximumCadenceStateDifference = Math.max(maximumCadenceStateDifference,
          Math.abs(cadence60.state[p].J - cadence120.state[p].J));
      }
      check(maximumCadenceStateDifference < 1e-6,
        'Display cadence changed final particle state: ' + maximumCadenceStateDifference);
      const wallCases = [];
      const wallTank = { min: tank.min, max: [1.53, 1.53, tank.max[2]] };
      const wallScene = { ...scene, tank: { ...scene.tank, bounds: wallTank }, gravityFields: [] };
      const wallLimits = { ...limits, nodeOccupancyMax: 1, speedMaxMPerSecond: 10 };
      for (const fixture of [
        { name: 'inside-outward', position: [1.5298, 1, 1], velocity: [8, 0, 0] },
        { name: 'outside-inward', position: [1.5302, 1, 1], velocity: [-8, 0, 0] },
        { name: 'rim-support', position: [1.529, 1.55, 1], velocity: [8, 0, 0], maxAffine: 100 },
        { name: 'above-open-rim', position: [1.529, 1.66, 1], velocity: [8, 0, 0] },
        { name: 'closed-top', position: [1, 1.5298, 1], velocity: [0, 8, 0], closedTop: true },
      ]) {
        const wallDt = 0.003;
        const caseScene = fixture.closedTop ? { ...wallScene,
          world: { ...wallScene.world, tankTopBoundary: 'closed' } } : wallScene;
        const caseLimits = fixture.maxAffine
          ? { ...wallLimits, affineMaxPerSecond: fixture.maxAffine } : wallLimits;
        const initialWall = { position: fixture.position, velocity: fixture.velocity, mass: 0.216,
          restVolume: 0.000216, J: 1, affine: Array(9).fill(0), deformation: identity };
        const wallParticle = { positionMetres: fixture.position,
          velocityMPerSecond: fixture.velocity, massKg: initialWall.mass,
          restVolumeM3: initialWall.restVolume, J: 1,
          affine: initialWall.affine, deformation: identity };
        const packet = packTransfer3d(caseScene, params, grid, wallDt, [wallParticle], caseLimits);
        const forcePacket = packRadialGridForce3d(caseScene, params, grid, wallDt);
        check(packet.ok && forcePacket.ok,
          'Wall fixture packet failed: ' + fixture.name + ' ' + JSON.stringify(packet));
        device.queue.writeBuffer(particleBuffers[0], 0, packet.value.particles);
        device.queue.writeBuffer(radialParams, 0, forcePacket.value.uniform);
        const gpu = await run(0, packet.value.uniform);
        check(gpu.code === 0, fixture.name + ' GPU status ' + gpu.code + ' '
          + JSON.stringify({ velocity: Array.from(gpu.candidate.slice(4, 7)),
            affine: Array.from(gpu.candidate.slice(12, 24)) }));
        const reference = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
          gravity: [0, 0, 0], bulkModulus: 1000, jBounds: [0.5, 1.5], volumeUpdate: 'determinant',
          openRimNode: true,
          walls: { min: wallTank.min, max: wallTank.max, openTop: !fixture.closedTop },
          radialScene: caseScene }, [initialWall]);
        const audit = reference.step(wallDt), expected = reference.snapshot().particles[0];
        const wallImpulse = [0, 0, 0];
        for (let slot = 0; slot < slots; slot++) for (let axis = 0; axis < 3; axis++) {
          wallImpulse[axis] += gpu.nodeWalls[slot * 4 + axis];
        }
        for (let axis = 0; axis < 3; axis++) wallImpulse[axis] += gpu.particleWalls[axis];
        const positionError = Math.max(...expected.position.map((value, axis) =>
          Math.abs(gpu.candidate[axis] - value)));
        const velocityError = Math.max(...expected.velocity.map((value, axis) =>
          Math.abs(gpu.candidate[4 + axis] - value)));
        const wallError = Math.max(...wallImpulse.map((value, axis) =>
          Math.abs(value - audit.wallImpulse[axis])));
        const contacts = gpu.particleWalls[3];
        check(positionError < 1e-4 && velocityError < 0.02 && wallError < 0.003
          && contacts === audit.particleWallContacts,
        fixture.name + ' GPU/oracle contact mismatch: '
          + JSON.stringify({ positionError, velocityError, wallError, contacts,
            oracleContacts: audit.particleWallContacts, wallImpulse, cpuWallImpulse: audit.wallImpulse }));
        const finalPosition = Array.from(gpu.candidate.slice(0, 3));
        const outsideMassKg = finalPosition.some((value, axis) =>
          value < wallTank.min[axis] || value > wallTank.max[axis]) ? gpu.candidate[8] : 0;
        wallCases.push({ name: fixture.name, positionError, velocityError, wallError,
          contacts, oracleContacts: audit.particleWallContacts,
          wallImpulse, cpuWallImpulse: audit.wallImpulse,
          position: finalPosition, outsideMassKg,
          aboveTopMassKg: finalPosition[1] > wallTank.max[1] ? gpu.candidate[8] : 0 });
      }
      const evidence = { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        fallback: !!adapter.info.isFallbackAdapter }, dt, attemptedSeconds: (steps + 1) * dt,
        publishedSeconds: acceptedSteps * dt, rejectedSeconds,
        particles: initial.length, steps, rejectedCandidates: 1, faultCode, acceptedSteps,
        minStabilityDt, cadence60: { ...cadence60, state: undefined },
        cadence120: { ...cadence120, state: undefined }, maximumCadenceStateDifference, wallCases,
        maxPositionError, maxVelocityError, maxJError, maxDeformationError,
        maxImpulseError, maxStepMomentumResidual, maxGridMassError, impulse, cpuImpulse,
        totalMass, cpuMass: last.expected.mass, outsideMass, cpuOutsideMass: last.expected.tankMass.outside,
        gpuErrors, shaderWarnings };
      check(acceptedSteps === steps && Math.abs(totalMass - last.expected.mass) < 1e-5,
        'Mass/step mismatch: ' + JSON.stringify(evidence));
      check(maxPositionError < 0.005 && maxVelocityError < 0.02 && maxJError < 0.03
        && maxDeformationError < 0.03 && maxImpulseError < 0.003
        && maxStepMomentumResidual < 0.003 && maxGridMassError < 1e-4,
      'Multistep oracle mismatch: ' + JSON.stringify(evidence));
      document.body.style.cssText = 'margin:32px;background:#f4f7f8;color:#182d33;font:18px system-ui';
      const title = document.createElement('h1'); title.textContent = 'RF-23 · MPM 3D multipas borné';
      const pre = document.createElement('pre'); pre.style.cssText = 'font:16px/1.7 ui-monospace,monospace';
      pre.textContent = 'Pas publiés : ' + acceptedSteps + ' / ' + steps
        + '\nRefus injectés : 1 (statut ' + faultCode + ')'
        + '\nErreur vitesse max : ' + maxVelocityError.toExponential(2) + ' m/s'
        + '\nRésidu impulsion max : ' + maxStepMomentumResidual.toExponential(2) + ' kg·m/s';
      document.body.append(title, pre);
      return evidence;
    } finally {
      const scopeErrors = [];
      for (let i = 0; i < 3; i++) { const error = await device.popErrorScope(); if (error) scopeErrors.push(error.message); }
      for (const buffer of buffers) buffer.destroy(); device.destroy();
      if (scopeErrors.length) throw Error('GPU scopes: ' + scopeErrors.join('; '));
    }
  });
  assert.deepEqual(pageErrors, []);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
  await page.screenshot({ path: output.replace(/\.json$/, '.png') });
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
