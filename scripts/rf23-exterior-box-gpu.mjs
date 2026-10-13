#!/usr/bin/env node
// RF-23 bounded Metal proof for the exterior box passes, before full MPM chaining.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output') {
  throw Error('Usage: rf23-exterior-box-gpu.mjs --base http://localhost:4186 --output output/path.json');
}
const base = new URL(args[1]), output = args[3];
const bulkModulusPa = Number(process.env.RF23_EXTERIOR_BULK_PA ?? 10000);
const particleGrid = Number(process.env.RF23_EXTERIOR_PARTICLE_GRID ?? 1);
const traceVolumeSteps = process.env.RF23_EXTERIOR_TRACE_VOLUME_STEPS === '1';
const maxVolumeRelativeError = process.env.RF23_EXTERIOR_MAX_VOLUME_RELATIVE_ERROR === undefined
  ? null : Number(process.env.RF23_EXTERIOR_MAX_VOLUME_RELATIVE_ERROR);
const volumeControl = process.env.RF23_EXTERIOR_VOLUME_CONTROL === 'detached-tank';
const volumeControlSteps = Number(process.env.RF23_EXTERIOR_VOLUME_CONTROL_STEPS ?? 400);
const ablatePlateau = process.env.RF23_EXTERIOR_ABLATE_PLATEAU === '1';
const projectVolume = process.env.RF23_EXTERIOR_PROJECT_VOLUME === '1';
if (process.env.RF23_EXTERIOR_VOLUME_CONTROL && !volumeControl) {
  throw Error('RF23_EXTERIOR_VOLUME_CONTROL must be detached-tank when set');
}
if (!Number.isInteger(volumeControlSteps) || volumeControlSteps < 1 || volumeControlSteps > 1200) {
  throw Error('RF23_EXTERIOR_VOLUME_CONTROL_STEPS must be in [1, 1200]');
}
if (ablatePlateau && !volumeControl) {
  throw Error('RF23_EXTERIOR_ABLATE_PLATEAU requires detached-tank control');
}
if (!Number.isFinite(bulkModulusPa) || bulkModulusPa < 1000 || bulkModulusPa > 100000) {
  throw Error('RF23_EXTERIOR_BULK_PA must be in [1000, 100000] Pa');
}
if (![1, 2, 3, 4].includes(particleGrid)) throw Error('RF23_EXTERIOR_PARTICLE_GRID must be in [1, 4]');
if (maxVolumeRelativeError !== null && (!Number.isFinite(maxVolumeRelativeError)
  || maxVolumeRelativeError < 0 || maxVolumeRelativeError > 1)) {
  throw Error('RF23_EXTERIOR_MAX_VOLUME_RELATIVE_ERROR must be in [0, 1]');
}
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
  const page = await browser.newPage({ viewport: { width: 880, height: 620 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf23-exterior-box', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-23 exterior box</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf23-exterior-box', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async ({ bulkModulusPa, particleGrid, volumeControl,
    volumeControlSteps, traceVolumeSteps, ablatePlateau, projectVolume }) => {
    const { params } = await import('/src/next/params/index.ts');
    const { freshPreviewGravityScene } = await import('/src/next/water/previewGravityScene.ts');
    const { packExteriorMpm3d, projectExteriorBoxNode3d,
      collideExteriorBoxParticle3d, classifyWorldMass3d,
      projectClosedWorldNode3d, collideClosedWorldParticle3d } = await import('/src/next/mpm/exteriorBox3d.ts');
    const { default: shader } = await import('/src/next/mpm/exteriorBox3d.wgsl?raw');
    const { default: transferShader } = await import('/src/next/mpm/p2g3d.wgsl?raw');
    const volumeProjectionShader = projectVolume
      ? (await import('/src/next/mpm/apicVolumeProjection3d.wgsl?raw')).default : undefined;
    const { default: radialShader } = await import('/src/next/mpm/radialGridForce3d.wgsl?raw');
    const { mpm3dStabilityBound } = await import('/src/next/mpm/stability3d.ts');
    const { runExteriorMpm3dTimePlan } = await import('/src/next/mpm/time3d.ts');
    const { advanceExteriorMpm3dFrame } = await import('/src/next/mpm/frame3d.ts');
    const { createExteriorGpuPilot3d } = await import('/src/next/mpm/exteriorGpuPilot3d.ts');
    const { snapshotExteriorMpm3d, restoreExteriorMpm3d } = await import('/src/next/mpm/exteriorSnapshot3d.ts');
    const { ExteriorMpmPublication3d } = await import('/src/next/mpm/exteriorPublication3d.ts');
    const { GpuSubmissionOwner } = await import('/src/next/runtime/GpuSubmissionOwner.ts');
    const { createExteriorVolumeField3d } =
      await import('/src/next/mpm/exteriorVolumeField3d.ts');
    const { depositMaterialVolumeGrid3d } = await import('/src/next/mpm/materialVolumeGrid3d.ts');
    const { default: volumeShader } = await import('/src/next/mpm/exteriorVolumeField3d.wgsl?raw');
    const { success, refusal } = await import('/src/next/contracts/common.ts');
    const { validateTimePlan } = await import('/src/next/contracts/time.ts');
    const { sampleRf31Fields, summarizeRf31Field,
      volumeMatchRf31Potential } = await import('/src/next/dev/rf31Fields.ts');
    const { estimateParticleVolume3D } = await import('/src/next/dev/particleVolume3d.ts');
    const check = (condition, detail) => { if (!condition) throw Error(detail); };
    check(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter && !adapter.info?.isFallbackAdapter, 'Hardware GPU unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [], buffers = [];
    let gpuPilot = null, publicationPilot = null, publicationOwner = null, publicationField = null;
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const type of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(type);
    const make = (size, usage) => { const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer; };
    try {
      const source = freshPreviewGravityScene();
      const scene = { ...source, gravityMPerSecond2: [0, -9.81, 0],
        tank: { ...source.tank, bounds: volumeControl
          ? { min: [0.5, 0.8, 0.5], max: [0.9, 1.2, 0.9] }
          : { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
        world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] }, boundary: 'closed',
          tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
        colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
          transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
          friction: 0 }] };
      let grid = { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 };
      const sourceParticle = { positionMetres: [1.2, 0.48, 1.2], velocityMPerSecond: [0.5, -2.8, 0],
        massKg: 0.2, restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0),
        deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
      const limits = { bulkModulusPa, jBounds: [0.5, 1.5], nodeOccupancyMax: 1,
        massMaxKg: 0.3, restVolumeMaxM3: 0.0003, speedMaxMPerSecond: 4, affineMaxPerSecond: 10 };
      const packed = packExteriorMpm3d(scene, params, grid, 0.001, [sourceParticle], limits);
      check(packed.ok, packed.detail ?? 'Exterior packet invalid');
      const { box, transfer, colliderUniform } = packed.value;
      const module = device.createShaderModule({ code: shader, label: 'next.mpm.exteriorBox3d' });
      const warnings = (await module.getCompilationInfo()).messages.filter(message => message.type !== 'info');
      check(!warnings.length, JSON.stringify(warnings));
      const layout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        ...[1, 3].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' } })),
        ...[2, 4, 5, 6, 7].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'storage' } })),
      ] });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
      const pipelines = {};
      for (const entryPoint of ['projectNodes', 'collideParticles', 'collideWorldParticles']) {
        pipelines[entryPoint] = await device.createComputePipelineAsync({ layout: pipelineLayout,
          compute: { module, entryPoint } });
      }
      const nodeSlot = (x, y, z) => ((z * 25 + y) * 25 + x) * 2 + 1;
      const slot = nodeSlot(12, 5, 12), nodeMass = new Float32Array(transfer.slots);
      const nodeVelocity = new Float32Array(transfer.slots * 4);
      nodeMass[slot] = 0.2; nodeVelocity.set([0.5, -2, 0, 0], slot * 4);
      const sideSlot = nodeSlot(2, 3, 12);
      nodeMass[sideSlot] = 0.2; nodeVelocity.set([2, 0.3, 0, 0], sideSlot * 4);
      const worldSlot = nodeSlot(0, 10, 24);
      nodeMass[worldSlot] = 0.2; nodeVelocity.set([-2, 0.5, 3, 0], worldSlot * 4);
      const original = new Float32Array(transfer.particles);
      const candidate = new Float32Array(original);
      candidate.set([1.25, 0.2, 1.2], 0);
      candidate.set([0.5, -2.8, 0], 4);
      const run = async (entryPoint, particleSource, proposed, readSlot = slot) => {
        const uniform = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const masses = make(nodeMass.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const velocities = make(nodeVelocity.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const particles = make(particleSource.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const candidates = make(proposed.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const nodeLedger = make(nodeVelocity.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const particleLedger = make(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const reads = [make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ),
          make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ),
          make(144, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ),
          make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ),
          make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ)];
        for (const [buffer, data] of [[uniform, colliderUniform], [masses, nodeMass],
          [velocities, nodeVelocity], [particles, particleSource], [candidates, proposed]]) {
          device.queue.writeBuffer(buffer, 0, data);
        }
        device.queue.writeBuffer(nodeLedger, 0, new Float32Array(nodeVelocity.length));
        device.queue.writeBuffer(particleLedger, 0, new Float32Array(4));
        device.queue.writeBuffer(status, 0, new Uint32Array([0]));
        const group = device.createBindGroup({ layout, entries: [uniform, masses, velocities,
          particles, candidates, nodeLedger, particleLedger, status]
          .map((buffer, binding) => ({ binding, resource: { buffer } })) });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipelines[entryPoint]); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil((entryPoint === 'projectNodes' ? transfer.slots : 1) / 64)); pass.end();
        encoder.copyBufferToBuffer(velocities, readSlot * 16, reads[0], 0, 16);
        encoder.copyBufferToBuffer(nodeLedger, readSlot * 16, reads[1], 0, 16);
        encoder.copyBufferToBuffer(candidates, 0, reads[2], 0, 144);
        encoder.copyBufferToBuffer(particleLedger, 0, reads[3], 0, 16);
        encoder.copyBufferToBuffer(status, 0, reads[4], 0, 4);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await Promise.all(reads.map(buffer => buffer.mapAsync(GPUMapMode.READ)));
        const values = reads.slice(0, 4).map(buffer => Array.from(new Float32Array(buffer.getMappedRange().slice(0))));
        const code = new Uint32Array(reads[4].getMappedRange())[0];
        reads.forEach(buffer => buffer.unmap());
        return { velocity: values[0], nodeImpulse: values[1], candidate: values[2],
          particleImpulse: values[3], code };
      };
      const nodal = await run('projectNodes', original, original);
      const expectedNode = projectExteriorBoxNode3d(box, [1.2, 0.5, 1.2], [0.5, -2, 0], 0.2, 0.1);
      check(expectedNode.ok && nodal.code === 0, `Nodal status ${nodal.code}`);
      const nodeError = Math.max(...[0, 1, 2].flatMap(axis => [
        Math.abs(nodal.velocity[axis] - expectedNode.value.velocityMPerSecond[axis]),
        Math.abs(nodal.nodeImpulse[axis] - expectedNode.value.impulseKgMPerSecond[axis])]));
      check(nodeError < 1e-6, `Nodal CPU/GPU mismatch ${nodeError}`);
      const sideNode = await run('projectNodes', original, original, sideSlot);
      const expectedSide = projectExteriorBoxNode3d(box, [0.2, 0.3, 1.2], [2, 0.3, 0], 0.2, 0.1);
      check(expectedSide.ok && sideNode.code === 0, `Side nodal status ${sideNode.code}`);
      const sideError = Math.max(...[0, 1, 2].flatMap(axis => [
        Math.abs(sideNode.velocity[axis] - expectedSide.value.velocityMPerSecond[axis]),
        Math.abs(sideNode.nodeImpulse[axis] - expectedSide.value.impulseKgMPerSecond[axis])]));
      check(sideError < 1e-6, `Side nodal CPU/GPU mismatch ${sideError}`);
      const worldNodal = await run('projectNodes', original, original, worldSlot);
      const expectedWorldNode = projectClosedWorldNode3d(scene.world.bounds,
        [0, 1, 2.4], [-2, 0.5, 3], 0.2, 0.1);
      check(expectedWorldNode.ok && worldNodal.code === 0, `World nodal status ${worldNodal.code}`);
      const worldNodeError = Math.max(...[0, 1, 2].flatMap(axis => [
        Math.abs(worldNodal.velocity[axis] - expectedWorldNode.value.velocityMPerSecond[axis]),
        Math.abs(worldNodal.nodeImpulse[axis] - expectedWorldNode.value.impulseKgMPerSecond[axis])]));
      check(worldNodeError < 1e-6, `World nodal CPU/GPU mismatch ${worldNodeError}`);
      const worldSource = new Float32Array(original), worldCandidate = new Float32Array(original);
      worldSource.set([0.01, 1, 2.39], 0);
      worldCandidate.set([-0.02, 1.01, 2.42], 0);
      worldCandidate.set([-2, 1, 3], 4);
      const worldSwept = await run('collideWorldParticles', worldSource, worldCandidate);
      const expectedWorldSweep = collideClosedWorldParticle3d(scene.world.bounds,
        [0.01, 1, 2.39], [-0.02, 1.01, 2.42], [-2, 1, 3], 0.2, 0.1);
      check(expectedWorldSweep.ok && worldSwept.code === 0, `World sweep status ${worldSwept.code}`);
      const worldPositionError = Math.max(...[0, 1, 2].map(axis =>
        Math.abs(worldSwept.candidate[axis] - expectedWorldSweep.value.positionMetres[axis])));
      const worldImpulseError = Math.max(...[0, 1, 2].map(axis =>
        Math.abs(worldSwept.particleImpulse[axis] - expectedWorldSweep.value.impulseKgMPerSecond[axis])));
      check(worldPositionError < 1e-6 && worldImpulseError < 1e-6
        && worldSwept.particleImpulse[3] === expectedWorldSweep.value.contacts,
        `World sweep mismatch ${JSON.stringify({ worldPositionError, worldImpulseError })}`);
      const swept = await run('collideParticles', original, candidate);
      const expectedSweep = collideExteriorBoxParticle3d(box, sourceParticle.positionMetres,
        [1.25, 0.2, 1.2], [0.5, -2.8, 0], 0.2, 0.1);
      check(expectedSweep.ok && swept.code === 0 && expectedSweep.value.face === 'y-max',
        `Sweep status ${swept.code}`);
      const positionError = Math.max(...[0, 1, 2].map(axis =>
        Math.abs(swept.candidate[axis] - expectedSweep.value.positionMetres[axis])));
      const impulseError = Math.max(...[0, 1, 2].map(axis =>
        Math.abs(swept.particleImpulse[axis] - expectedSweep.value.impulseKgMPerSecond[axis])));
      check(positionError < 1e-6 && impulseError < 1e-6 && swept.particleImpulse[3] === 1,
        `Sweep mismatch ${JSON.stringify({ positionError, impulseError })}`);
      const cornerSource = new Float32Array(original), cornerCandidate = new Float32Array(candidate);
      cornerSource.set([0.1, 0.65, 1.2], 0); cornerCandidate.set([0.6, 0.15, 1.2], 0);
      const corner = await run('collideParticles', cornerSource, cornerCandidate);
      check(corner.code === 128 && corner.candidate.every((value, index) => Object.is(value, cornerCandidate[index])),
        `Corner not refused transactionally: ${corner.code}`);
      const insideSource = new Float32Array(original);
      insideSource.set([1.2, 0.35, 1.2], 0);
      const inside = await run('collideParticles', insideSource, candidate);
      check(inside.code === 64 && inside.candidate.every((value, index) => Object.is(value, candidate[index])),
        `Inside solid not refused transactionally: ${inside.code}`);

      // The same two passes now surround the actual G2P candidate of a bounded MPM step.
      if (ablatePlateau) scene.colliders[0] = { ...scene.colliders[0],
        shape: { kind: 'box', halfExtentMetres: [0.1, 0.1, 0.1] },
        transform: { ...scene.colliders[0].transform, position: [2, 0.35, 2] } };
      const dt = 0.003;
      const offsets = particleGrid === 1 ? [0] : particleGrid === 2
        ? [-0.03, 0.03] : particleGrid === 3 ? [-0.06, 0, 0.06]
          : [-0.09, -0.03, 0.03, 0.09];
      const particleMassKg = particleGrid === 1 ? 0.2 : 0.512 / particleGrid ** 3;
      const arc = offsets.flatMap(x => offsets.flatMap(y => offsets.map(z => ({
        ...sourceParticle, positionMetres: [1.45 + x, 1.45 + y, 1.2 + z],
        velocityMPerSecond: [0.7, 2, 0], massKg: particleMassKg,
        restVolumeM3: particleMassKg / 1000,
      }))));
      const initialMassKg = arc.reduce((sum, particle) => sum + particle.massKg, 0);
      const arcLimits = { ...limits, jBounds: [0.2, 2], speedMaxMPerSecond: 8,
        affineMaxPerSecond: 150, nodeOccupancyMax: arc.length };
      // Dense clouds reach the world edge; quadratic P2G needs guard nodes
      // beyond it so a valid world position keeps its full stencil.
      if (particleGrid > 2) grid = { nodeDimensions: [29, 29, 29],
        originMetres: [-0.2, -0.2, -0.2], cellSizeMetres: 0.1 };
      const arcPacket = packExteriorMpm3d(scene, params, grid, 0.001, arc, arcLimits);
      check(arcPacket.ok, arcPacket.detail ?? 'Arc packet invalid');
      const created = await createExteriorGpuPilot3d(device, arcPacket.value,
        { transfer: transferShader, radial: radialShader, exterior: shader,
          volumeProjection: volumeProjectionShader }, 16 * 1024 * 1024, 1);
      check(created.ok, created.detail ?? 'Exterior GPU pilot creation failed');
      gpuPilot = created.value;
      const seeded = gpuPilot.seed(arcPacket.value, 0);
      check(seeded.ok, seeded.detail ?? 'Exterior GPU pilot seed failed');
      const sourceBeforeCancel = await gpuPilot.readSource(0);
      check(sourceBeforeCancel.ok, sourceBeforeCancel.detail ?? 'Exterior GPU source read failed');
      const discardedEncoder = device.createCommandEncoder();
      const discarded = gpuPilot.encodeStep(arcPacket.value, 0, discardedEncoder);
      check(discarded.ok && discarded.value.candidateBytes === arcPacket.value.transfer.particles.byteLength,
        'Exterior GPU candidate was not encoded');
      check(gpuPilot.seed(arcPacket.value, 0).code === 'busy', 'In-flight candidate did not reserve source');
      const wrongTicket = await discarded.value.submit({ deviceGeneration: 2,
        id: 'wrong-device', completed: Promise.resolve(success(undefined)) });
      check(!wrongTicket.ok && wrongTicket.code === 'invalid-input', 'Wrong-device ticket was accepted');
      check(discarded.value.cancel().ok && discarded.value.cancel().code === 'stale',
        'Encoded candidate cancellation was not single-use');
      const sourceAfterCancel = await gpuPilot.readSource(0);
      check(sourceAfterCancel.ok && sourceAfterCancel.value.every((byte, index) =>
        byte === sourceBeforeCancel.value[index]), 'Cancelled encoding changed source');
      const state = packed => arc.map((_, particle) => {
        const start = particle * 36;
        return { positionMetres: Array.from(packed.slice(start, start + 3)),
          velocityMPerSecond: Array.from(packed.slice(start + 4, start + 7)),
          massKg: packed[start + 8], restVolumeM3: packed[start + 9], J: packed[start + 10],
          affine: [12, 16, 20].flatMap(offset => Array.from(packed.slice(start + offset, start + offset + 3))),
          deformation: [24, 28, 32].flatMap(offset => Array.from(packed.slice(start + offset, start + offset + 3))) };
      });
      const centerOfMass = particles => [0, 1, 2].map(axis =>
        particles.reduce((sum, particle) => sum + particle.massKg * particle.positionMetres[axis], 0)
        / particles.reduce((sum, particle) => sum + particle.massKg, 0));
      const surfaceBounds = particleGrid <= 2
        ? { min: [0.8, 0.4, 0.7], max: [2.2, 1.8, 1.7] }
        : scene.world.bounds;
      const fixedParticleSpacing = particleGrid === 1 ? Math.cbrt(0.0002) : 0.04;
      const targetWaterVolume = initialMassKg / scene.fluidMaterials[0].densityKgPerM3;
      const surface = particles => {
        const particleSpacing = fixedParticleSpacing;
        const surfaceVoxel = particleGrid <= 2 ? particleSpacing / 2 : 0.021;
        const records = particles.flatMap(particle => [
          ...particle.positionMetres, ...particle.velocityMPerSecond, 0]);
        const input = { particleSpacing, particleCount: particles.length,
          records, bounds: surfaceBounds };
        const sampled = sampleRf31Fields(input, surfaceVoxel);
        const proxy = summarizeRf31Field(sampled, sampled.sphereProxy, scene.tank.bounds);
        const density = summarizeRf31Field(sampled, sampled.densityPotential, scene.tank.bounds);
        const zhuBridson = summarizeRf31Field(sampled, sampled.zhuBridsonPotential, scene.tank.bounds);
        const densityMatch = volumeMatchRf31Potential(sampled, sampled.densityPotential, targetWaterVolume);
        const zhuMatch = volumeMatchRf31Potential(sampled, sampled.zhuBridsonPotential, targetWaterVolume);
        const matchedDensity = { isoThreshold: densityMatch.isoThreshold,
          targetCells: densityMatch.targetCells, insideCells: densityMatch.insideCells,
          ...summarizeRf31Field(sampled, densityMatch.signed, scene.tank.bounds) };
        const matchedZhu = { isoThreshold: zhuMatch.isoThreshold,
          targetCells: zhuMatch.targetCells, insideCells: zhuMatch.insideCells,
          ...summarizeRf31Field(sampled, zhuMatch.signed, scene.tank.bounds) };
        const positions = particles.flatMap(particle => [...particle.positionMetres, 0]);
        const volumeBounds = estimateParticleVolume3D(positions, particles.length,
          surfaceBounds, surfaceVoxel, particleSpacing);
        check(volumeBounds.centerOutsideBoundsCount === 0 && volumeBounds.kernelClippedByBoundsCount === 0,
          'Surface audit clipped a particle or kernel');
        return { particleSpacing, targetWaterVolume, proxy, density, zhuBridson,
          matchedDensity, matchedZhu, volumeBounds };
      };
      let gpuTicketId = 0, checkedSubmittedCandidate = false;
      const gpuStep = async (packet, inputIndex) => {
        const encoder = device.createCommandEncoder();
        const encoded = gpuPilot.encodeStep(packet, inputIndex, encoder);
        check(encoded.ok, encoded.detail ?? 'Exterior GPU pilot encoding failed');
        check(encoded.value.sealReadback().ok, 'Exterior GPU readback tail failed');
        check(encoded.value.reserveSubmission().ok, 'Exterior GPU buffers were not retained');
        try { device.queue.submit([encoder.finish()]); }
        catch (error) { encoded.value.abandonSubmission(); throw error; }
        const ticket = { deviceGeneration: 1,
          id: `rf23-exterior-${++gpuTicketId}`,
          completed: device.queue.onSubmittedWorkDone().then(() => success(undefined),
            error => refusal('faulted', String(error))) };
        const pending = encoded.value.submit(ticket);
        if (!checkedSubmittedCandidate) {
          check(encoded.value.cancel().code === 'unsupported', 'Submitted candidate was cancellable');
          const repeated = await encoded.value.submit(ticket);
          check(!repeated.ok && repeated.code === 'stale', 'Submission ticket was consumed twice');
          checkedSubmittedCandidate = true;
        }
        const result = await pending;
        check(result.ok, result.detail ?? 'Exterior GPU pilot step failed');
        return { next: result.value.candidate, code: result.value.status,
          stepWallY: result.value.wallImpulseYKgMPerSecond,
          wallImpulse: result.value.wallImpulseKgMPerSecond,
          particleContacts: result.value.particleContacts,
          projectionEnergy: result.value.projectionEnergy };
      };
      const initialSurface = surface(arc);
      const volumeState = particles => particles.map(particle => ({
        positionMetres: [...particle.positionMetres],
        currentVolumeM3: particle.restVolumeM3 * particle.J }));
      let current = arc, sourceIndex = 0, wallImpulseY = 0, maxMomentumResidual = 0;
      const maxMomentumResidualAxes = [0, 0, 0];
      let preImpactCadenceSeed = null;
      let elapsedSeconds = 0, minimumDtSeconds = Infinity;
      let requestedSeconds = 0, returnedSeconds = 0, acceptedSteps = 0;
      let aboveRimStep = null, exteriorStep = null, floorInfluenceStep = null;
      let landingStep = null, peakY = -Infinity, minimumY = Infinity;
      const minimumPosition = [Infinity, Infinity, Infinity];
      let totalParticleContacts = 0;
      let supportDurationSeconds = 0, longestSupportSeconds = 0;
      const trajectory = [], surfaceCheckpoints = [{ step: 0, elapsedSeconds: 0, surface: initialSurface }];
      const volumeTrace = [{ step: 0, elapsedSeconds: 0, particles: volumeState(arc) }];
      const volumeStepTrace = [];
      const energyStepTrace = [];
      for (let step = 0; step < 1200; step++) {
        const stability = mpm3dStabilityBound(scene, grid, current, arcLimits);
        check(stability.ok, `Step ${step} has no stability bound: ${JSON.stringify(stability)}`);
        const requestedStep = Math.min(dt, Math.fround(0.8 * stability.value.stabilityDtSeconds));
        check(requestedStep > 0, `Step ${step} has no representable timestep`);
        let readback = null;
        const execution = await runExteriorMpm3dTimePlan(scene, params, grid, current,
          arcLimits, requestedStep, 1, async packet => {
            readback = await gpuStep(packet, sourceIndex);
            return readback.code === 0 ? success(state(readback.next))
              : refusal('faulted', `GPU status ${readback.code}`);
          }, requestedStep);
        check(execution.ok && execution.value.stop === null
          && execution.value.plan.substeps === 1 && validateTimePlan(execution.value.plan).ok,
        `Step ${step} refused before publication: ${JSON.stringify({
          stop: execution.ok ? execution.value.stop : execution,
          gpuStatus: readback?.code, projectionEnergy: readback?.projectionEnergy,
          elapsedSeconds })}`);
        const stepDt = execution.value.plan.encodedSeconds;
        const { stepWallY, particleContacts } = readback;
        if (projectVolume) {
          const energy = readback.projectionEnergy;
          check(energy && Object.values(energy).every(Number.isFinite),
            `Step ${step} lacks finite nodal energy evidence`);
          energyStepTrace.push({ step: step + 1, ...energy,
            wallRemovalJ: energy.beforeWallJ - energy.afterWallJ,
            projectionRemovalJ: energy.afterWallJ - energy.afterProjectionJ,
            predictionErrorJ: energy.afterWallJ - energy.afterProjectionJ
              - energy.predictedProjectionRemovalJ - energy.activeWallRemovalJ });
        }
        const after = execution.value.particles;
        totalParticleContacts += particleContacts;
        if (traceVolumeSteps) volumeStepTrace.push({ step: step + 1,
          volumeM3: after.reduce((sum, particle) => sum + particle.restVolumeM3 * particle.J, 0),
          minY: Math.min(...after.map(particle => particle.positionMetres[1])),
          maxY: Math.max(...after.map(particle => particle.positionMetres[1])),
          affineTracePerSecond: after.map(particle => particle.affine[0]
            + particle.affine[4] + particle.affine[8]),
          wallImpulseY: stepWallY, particleContacts });
        for (const particle of after) for (let axis = 0; axis < 3; axis++) {
          minimumPosition[axis] = Math.min(minimumPosition[axis], particle.positionMetres[axis]);
        }
        const classification = classifyWorldMass3d(scene, after);
        check(classification.ok && Math.abs(classification.value.worldKg - initialMassKg) < 1e-5,
          `Step ${step} lost world mass`);
        const momentumY = particles => particles.reduce((sum, particle) =>
          sum + particle.massKg * particle.velocityMPerSecond[1], 0);
        const residual = momentumY(after) - momentumY(current)
          - classification.value.worldKg * scene.gravityMPerSecond2[1] * stepDt - stepWallY;
        maxMomentumResidual = Math.max(maxMomentumResidual, Math.abs(residual));
        const momentumAxis = (particles, axis) => particles.reduce((sum, particle) =>
          sum + particle.massKg * particle.velocityMPerSecond[axis], 0);
        for (let axis = 0; axis < 3; axis++) {
          const vectorResidual = momentumAxis(after, axis) - momentumAxis(current, axis)
            - classification.value.worldKg * scene.gravityMPerSecond2[axis] * stepDt
            - readback.wallImpulse[axis];
          maxMomentumResidualAxes[axis] = Math.max(maxMomentumResidualAxes[axis],
            Math.abs(vectorResidual));
        }
        if (projectVolume) {
          // Dense clouds have a larger f32 transfer floor even without projection.
          check(Math.max(...maxMomentumResidualAxes) <
            (particleGrid === 4 ? 3e-4 : particleGrid === 3 ? 2e-4 : 1e-4),
          `Step ${step} lost water/gravity/wall momentum: ${JSON.stringify(maxMomentumResidualAxes)}`);
          check(after.every(particle => Math.abs(particle.affine[0]
            + particle.affine[4] + particle.affine[8]) < 1e-3),
          `Step ${step} retained APIC divergence after projection`);
        }
        wallImpulseY += stepWallY;
        elapsedSeconds += stepDt;
        requestedSeconds += requestedStep;
        returnedSeconds += execution.value.plan.returnedSeconds;
        acceptedSteps++;
        minimumDtSeconds = Math.min(minimumDtSeconds, stepDt);
        const center = centerOfMass(after);
        const sideSpillKg = after.reduce((sum, particle) => sum + (
          particle.positionMetres[1] <= scene.tank.bounds.max[1]
          && (particle.positionMetres[0] < scene.tank.bounds.min[0]
            || particle.positionMetres[0] > scene.tank.bounds.max[0]
            || particle.positionMetres[2] < scene.tank.bounds.min[2]
            || particle.positionMetres[2] > scene.tank.bounds.max[2]) ? particle.massKg : 0), 0);
        peakY = Math.max(peakY, ...after.map(particle => particle.positionMetres[1]));
        minimumY = Math.min(minimumY, ...after.map(particle => particle.positionMetres[1]));
        if (aboveRimStep === null && classification.value.aboveRimKg > 0) aboveRimStep = step + 1;
        if (exteriorStep === null && sideSpillKg >= initialMassKg / 2) exteriorStep = step + 1;
        if (floorInfluenceStep === null && Math.min(...after.map(particle => particle.positionMetres[1])) < 0.6
          && stepWallY > 0) floorInfluenceStep = step + 1;
        const supportedMass = after.reduce((sum, particle) => sum + (
          particle.positionMetres[1] >= box.max[1] - 1e-6
          && particle.positionMetres[1] <= box.max[1] + grid.cellSizeMetres
          && Math.abs(particle.velocityMPerSecond[1]) <= 0.5 ? particle.massKg : 0), 0);
        const onPlateau = supportedMass >= initialMassKg / 2 && stepWallY > 0;
        supportDurationSeconds = onPlateau ? supportDurationSeconds + stepDt : 0;
        longestSupportSeconds = Math.max(longestSupportSeconds, supportDurationSeconds);
        if (landingStep === null && supportDurationSeconds >= 0.03) landingStep = step + 1;
        if (step % 25 === 0 || floorInfluenceStep === step + 1 || landingStep === step + 1) trajectory.push({ step: step + 1,
          elapsedSeconds,
          center, minY: Math.min(...after.map(particle => particle.positionMetres[1])),
          maxY: Math.max(...after.map(particle => particle.positionMetres[1])),
          exteriorKg: classification.value.exteriorKg, sideSpillKg, wallImpulseY: stepWallY,
          supportedMass, particleContacts });
        if ((step + 1) % 100 === 0 || landingStep === step + 1) {
          if (!ablatePlateau) surfaceCheckpoints.push({ step: step + 1, elapsedSeconds,
            surface: surface(after) });
          volumeTrace.push({ step: step + 1, elapsedSeconds,
            particles: volumeState(after) });
        }
        if (step + 1 === 300) preImpactCadenceSeed = after;
        current = after; sourceIndex = 1 - sourceIndex;
        if (volumeControl && acceptedSteps === volumeControlSteps) break;
        if (landingStep !== null && step > landingStep + 8) break;
      }
      if (volumeControl) {
        check(acceptedSteps === volumeControlSteps
          && Math.abs(requestedSeconds - elapsedSeconds - returnedSeconds) < 1e-9,
        'Detached-tank control did not admit and account for requested steps');
        const finalMass = classifyWorldMass3d(scene, current);
        check(finalMass.ok && Math.abs(finalMass.value.worldKg - initialMassKg) < 1e-5,
          'Detached-tank control lost world mass');
        check(!gpuErrors.length, `GPU errors: ${gpuErrors.join('; ')}`);
        const scopeErrors = [];
        for (let i = 0; i < 3; i++) {
          const error = await device.popErrorScope();
          if (error) scopeErrors.push(error.message);
        }
        check(!scopeErrors.length, `GPU scopes: ${scopeErrors.join('; ')}`);
        return { control: 'detached-tank', tankBounds: scene.tank.bounds,
          exteriorBox: arcPacket.value.box, route: { elapsedSeconds, acceptedSteps,
          requestedSeconds, returnedSeconds, maxMomentumResidual,
          maxMomentumResidualAxes, initialMassKg,
          finalMass: finalMass.value, minimumPosition, totalParticleContacts, wallImpulseY },
        volumeTrace, volumeStepTrace, energyStepTrace, trajectory, gpuErrors, scopeErrors };
      }
      check(aboveRimStep !== null && exteriorStep !== null && landingStep !== null,
        `No complete rim-to-floor route ${JSON.stringify({ aboveRimStep, exteriorStep,
          floorInfluenceStep, landingStep, elapsedSeconds, longestSupportSeconds, last: current })}`);
      check(Math.abs(requestedSeconds - elapsedSeconds - returnedSeconds) < 1e-9,
        'Exterior trajectory did not account for all requested time');
      const checkpointSource = await gpuPilot.readSource(sourceIndex);
      check(checkpointSource.ok, checkpointSource.detail ?? 'Exterior checkpoint readback failed');
      const checkpointPacked = new Float32Array(checkpointSource.value.buffer);
      const checkpoint = snapshotExteriorMpm3d({ scene, revision: { ownerId: 'rf23-metal',
        deviceGeneration: 1, epoch: 0, revision: acceptedSteps, allocationGeneration: 0 },
      capacity: arc.length + 2, completedSeconds: elapsedSeconds, tick: acceptedSteps,
      packed: checkpointPacked, identities: arc.map((_, index) => ({ id: index + 1,
        material: 0, dye: 0, colorLinear: [1, 1, 1, 1] })),
      state: { grid, limits: arcLimits, debtSeconds: 0,
        rngState: [scene.seed], nextParticleId: arc.length + 1 },
      bodyStates: [], emitterStates: [] }, params);
      check(checkpoint.ok, checkpoint.detail ?? 'Exterior checkpoint build failed');
      const restored = restoreExteriorMpm3d(checkpoint.value, params);
      check(restored.ok, restored.detail ?? 'Exterior checkpoint restore failed');
      check(restored.value.packed.every((value, index) => Object.is(value, checkpointPacked[index]))
        && restored.value.identities.length === arc.length,
      'Exterior checkpoint changed the accepted Metal particle state');
      const restartPacket = packExteriorMpm3d(scene, params, grid, 0.001,
        state(restored.value.packed), arcLimits);
      check(restartPacket.ok, restartPacket.detail ?? 'Restored MPM packet refused');
      check(restartPacket.value.transfer.particles.every((value, index) =>
        Object.is(value, checkpointPacked[index])), 'Restored packet changed packed f32 state');
      const continued = await gpuStep(restartPacket.value, sourceIndex);
      check(continued.code === 0, `Unrestored GPU continuation status ${continued.code}`);
      const restarted = gpuPilot.seed(restartPacket.value, sourceIndex);
      check(restarted.ok, restarted.detail ?? 'Restored GPU seed refused');
      const replayed = await gpuStep(restartPacket.value, sourceIndex);
      check(replayed.code === 0 && replayed.stepWallY === continued.stepWallY
        && replayed.particleContacts === continued.particleContacts
        && replayed.next.every((value, index) => Object.is(value, continued.next[index])),
      'Restored GPU continuation diverged from accepted source');
      const publicationInitial = snapshotExteriorMpm3d({ scene,
        revision: { ownerId: 'rf23-publication-metal', deviceGeneration: 1,
          epoch: 0, revision: acceptedSteps, allocationGeneration: 0 },
        capacity: arc.length, completedSeconds: elapsedSeconds, tick: acceptedSteps,
        packed: checkpointPacked, identities: arc.map((_, index) => ({ id: index + 1,
          material: 0, dye: (index + 1) / (arc.length + 1),
          colorLinear: [0.2, 0.4, 0.6, 1] })),
        state: { grid, limits: arcLimits, debtSeconds: 0,
          rngState: [scene.seed], nextParticleId: arc.length + 1 },
        bodyStates: [], emitterStates: [] }, params);
      check(publicationInitial.ok, publicationInitial.detail ?? 'Publication seed snapshot invalid');
      const publicationCreated = await createExteriorGpuPilot3d(device, restartPacket.value,
        { transfer: transferShader, radial: radialShader, exterior: shader,
          volumeProjection: volumeProjectionShader }, 16 * 1024 * 1024, 1);
      check(publicationCreated.ok, publicationCreated.detail ?? 'Publication GPU pilot creation failed');
      publicationPilot = publicationCreated.value;
      const submissions = GpuSubmissionOwner.create(device, 1);
      check(submissions.ok, submissions.detail ?? 'GPU submission owner unavailable');
      const publicationReady = ExteriorMpmPublication3d.create(publicationPilot, publicationInitial.value,
        params, submissions.value);
      check(publicationReady.ok, publicationReady.detail ?? 'Publication owner creation failed');
      publicationOwner = publicationReady.value;
      const held = publicationOwner.acquire();
      check(held.ok, held.detail ?? 'Initial publication lease failed');
      check(publicationOwner.encodeOneStep(device.createCommandEncoder(), 0.003).code === 'busy',
        'GPU publication advanced while source was leased');
      held.value.release();
      const cancelledPublication = publicationOwner.encodeOneStep(device.createCommandEncoder(), 0.003);
      check(cancelledPublication.ok,
        `Pre-submission publication encoding failed: ${JSON.stringify(cancelledPublication)}`);
      const cancelledResult = cancelledPublication.value.cancel();
      check(cancelledResult.ok,
        `Pre-submission publication cancellation failed: ${JSON.stringify(cancelledResult)}`);
      const publicationEncoder = device.createCommandEncoder();
      const publication = publicationOwner.encodeOneStep(publicationEncoder, 0.003);
      check(publication.ok,
        publication.detail ?? 'Exterior publication did not encode a candidate');
      const volumeGrid = { originMetres: [0.2, 0.1, 0.2],
        dimensions: [64, 64, 64], voxelSizeMetres: 0.035,
        supportRadiusMetres: 0.12 };
      const volumeReady = await createExteriorVolumeField3d(device, volumeGrid,
        arc.length, 4 * 1024 * 1024, volumeShader);
      check(volumeReady.ok, volumeReady.detail ?? 'Exterior candidate volume field unavailable');
      publicationField = volumeReady.value;
      const candidateLease = publication.value.acquireEncodedPacked();
      check(candidateLease.ok, candidateLease.detail ?? 'Exterior candidate lease unavailable');
      const candidateView = candidateLease.value.read();
      check(candidateView.ok && candidateView.value.publication === 'encoded'
        && candidateView.value.sourceRevision.revision === publicationOwner.revision.revision,
      candidateView.detail ?? 'Exterior candidate lease is stale');
      const fullCandidateLease = publication.value.acquireEncodedParticles();
      check(fullCandidateLease.ok, fullCandidateLease.detail ?? 'Full GPU particle channels unavailable');
      const fullCandidate = fullCandidateLease.value.read();
      check(fullCandidate.ok && fullCandidate.value.channels.position.buffer === candidateView.value.buffer
        && fullCandidate.value.channels.position.strideBytes === 144
        && fullCandidate.value.channels.id.strideBytes === 32
        && fullCandidate.value.channels.dye.byteOffset === 12,
      fullCandidate.detail ?? 'Candidate channel layout mismatch');
      const metadataRead = make(arc.length * 32, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      publicationEncoder.copyBufferToBuffer(fullCandidate.value.channels.id.buffer, 0,
        metadataRead, 0, arc.length * 32);
      check(publication.value.issueTicket().code === 'busy',
        'Exterior candidate was submitted while its GPU lease was held');
      const encodedVolume = publicationField.encode(publicationEncoder, candidateView.value.buffer);
      candidateLease.value.release(); fullCandidateLease.value.release();
      check(encodedVolume.ok, encodedVolume.detail ?? 'Exterior candidate volume field failed to encode');
      const volumeRead = make(64 * 64 * 64 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const volumeStatusRead = publicationField.statusBuffer
        ? make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ) : null;
      if (volumeStatusRead) publicationEncoder.copyBufferToBuffer(publicationField.statusBuffer,
        0, volumeStatusRead, 0, 4);
      publicationEncoder.copyTextureToBuffer({ texture: publicationField.texture },
        { buffer: volumeRead, bytesPerRow: 256, rowsPerImage: 64 },
        { width: 64, height: 64, depthOrArrayLayers: 64 });
      const directPacket = packExteriorMpm3d(scene, params, grid,
        publication.value.plan.substepSeconds, current, arcLimits);
      check(directPacket.ok, directPacket.detail ?? 'Direct publication comparison invalid');
      const direct = await gpuStep(directPacket.value, sourceIndex);
      check(direct.code === 0, `Direct publication comparison status ${direct.code}`);
      const publicationRevision = publicationOwner.revision.revision;
      const publicationTicket = publication.value.issueTicket();
      check(publicationTicket.ok, publicationTicket.detail ?? 'GPU publication ticket unavailable');
      const pendingPublication = publication.value.submit(publicationTicket.value);
      const balanceGrid = { originMetres: [0, 0, 0], dimensions: [48, 48, 48],
        voxelSizeMetres: 0.05, supportRadiusMetres: 0.15 };
      check(publicationOwner.materialBalance(balanceGrid).code === 'busy',
        'Pending GPU candidate exposed an unpublished water balance');
      check(publicationOwner.revision.revision === publicationRevision,
        'Exterior GPU publication advanced before its fence');
      const publishedReport = await pendingPublication;
      check(publishedReport.ok && publishedReport.value.revision.revision === publicationRevision + 1,
        publishedReport.detail ?? 'Exterior GPU publication failed');
      await metadataRead.mapAsync(GPUMapMode.READ);
      const metadataView = new DataView(metadataRead.getMappedRange().slice(0));
      for (let index = 0; index < arc.length; index++) {
        const at = index * 32;
        check(metadataView.getUint32(at, true) === 1
          && metadataView.getUint32(at + 4, true) === index + 1
          && metadataView.getUint32(at + 8, true) === 0
          && Math.abs(metadataView.getFloat32(at + 12, true)
            - (index + 1) / (arc.length + 1)) < 1e-7
          && Math.abs(metadataView.getFloat32(at + 16, true) - 0.2) < 1e-7,
        `Metal particle metadata differs at slot ${index}`);
      }
      metadataRead.unmap();
      const publishedGpuLease = publicationOwner.acquirePublishedPacked();
      check(publishedGpuLease.ok, publishedGpuLease.detail ?? 'Published GPU lease unavailable');
      const publishedGpuView = publishedGpuLease.value.read();
      check(publishedGpuView.ok && publishedGpuView.value.publication === 'published'
        && publishedGpuView.value.revision.revision === publishedReport.value.revision.revision
        && publishedGpuView.value.byteLength === arc.length * 144,
      publishedGpuView.detail ?? 'Published GPU lease has wrong revision or buffer length');
      const publishedFullLease = publicationOwner.acquireParticles();
      check(publishedFullLease.ok, publishedFullLease.detail ?? 'Published channels unavailable');
      const publishedFull = publishedFullLease.value.read();
      check(publishedFull.ok && publishedFull.value.revision.revision === publishedReport.value.revision.revision
        && publishedFull.value.channels.position.buffer === publishedGpuView.value.buffer
        && publishedFull.value.channels.id.strideBytes === 32,
      publishedFull.detail ?? 'Published GPU channels have wrong provenance');
      publishedFullLease.value.release();
      publishedGpuLease.value.release();
      const publishedSnapshot = await publicationOwner.snapshot();
      check(publishedSnapshot.ok, publishedSnapshot.detail ?? 'Published checkpoint unavailable');
      const publishedState = restoreExteriorMpm3d(publishedSnapshot.value, params);
      check(publishedState.ok && publishedState.value.packed.every((value, index) =>
        Object.is(value, direct.next[index])) && publishedState.value.packed.length === direct.next.length,
      'Published checkpoint differs from direct Metal candidate');
      const balance = publicationOwner.materialBalance(balanceGrid);
      check(balance.ok && balance.value.revision.revision === publishedReport.value.revision.revision
        && Math.abs(balance.value.totalMassKg - initialMassKg) < 1e-6,
      balance.detail ?? 'Published water balance has wrong source or mass');
      const materialVolume = publishedState.value.particles.reduce((total, particle) =>
        total + particle.restVolumeM3 * particle.J, 0);
      check(Math.abs(balance.value.totalMaterialVolumeCubicMetres - materialVolume) < 1e-10
        && Math.abs(balance.value.tankMaterialVolumeCubicMetres
          + balance.value.exteriorMaterialVolumeCubicMetres
          + balance.value.escapedWorldMaterialVolumeCubicMetres
          - balance.value.totalMaterialVolumeCubicMetres) < 1e-10,
      'Published material volume does not close across tank, exterior and world');
      let volumeFieldStatus = 0;
      if (volumeStatusRead) {
        await volumeStatusRead.mapAsync(GPUMapMode.READ);
        try { volumeFieldStatus = new Uint32Array(volumeStatusRead.getMappedRange())[0]; }
        finally { volumeStatusRead.unmap(); }
      }
      check(volumeFieldStatus === 0, `Shared candidate volume field status ${volumeFieldStatus}`);
      await volumeRead.mapAsync(GPUMapMode.READ);
      let volumeValues;
      try { volumeValues = new Float32Array(volumeRead.getMappedRange().slice(0)); }
      finally { volumeRead.unmap(); }
      check(volumeValues.length === 64 ** 3 && volumeValues.every(value => Number.isFinite(value) && value >= 0),
        'Shared candidate volume field is incomplete or nonfinite');
      const referenceField = packed => depositMaterialVolumeGrid3d({
        grid: volumeGrid, tank: scene.tank.bounds,
        particles: Array.from({ length: arc.length }, (_, particle) => {
          const slot = particle * 36;
          return { positionMetres: [packed[slot], packed[slot + 1], packed[slot + 2]],
            massKg: packed[slot + 8], restVolumeCubicMetres: packed[slot + 9],
            deformationDeterminant: packed[slot + 10] };
        }),
      });
      const volumeAt = (field, x, y, z) =>
        field.fillRatio[(z * 64 + y) * 64 + x];
      let maxSampleError = 0, staleSampleDifference = 0;
      const packedCandidate = publishedState.value.packed;
      const candidateField = referenceField(packedCandidate);
      const staleField = referenceField(checkpointPacked);
      for (let particle = 0; particle < arc.length; particle++) {
        const slot = particle * 36;
        const nearest = [0, 1, 2].map(axis => Math.floor((packedCandidate[slot + axis]
          - volumeGrid.originMetres[axis]) / volumeGrid.voxelSizeMetres));
        const points = [[0, 0, 0], [-1, 0, 0], [1, 0, 0], [0, -1, 0],
          [0, 1, 0], [0, 0, -1], [0, 0, 1]];
        for (const offset of points) {
          const [x, y, z] = nearest.map((value, axis) => value + offset[axis]);
          check([x, y, z].every(value => value >= 0 && value < 64),
            'Exterior candidate left the bounded volume grid');
          const gpu = volumeValues[(z * 64 + y) * 64 + x];
          const currentField = volumeAt(candidateField, x, y, z);
          const staleSample = volumeAt(staleField, x, y, z);
          maxSampleError = Math.max(maxSampleError, Math.abs(gpu - currentField));
          staleSampleDifference = Math.max(staleSampleDifference, Math.abs(gpu - staleSample));
        }
      }
      const expectedCurrentVolumeM3 = Array.from({ length: arc.length }, (_, index) =>
        packedCandidate[index * 36 + 9] * packedCandidate[index * 36 + 10])
        .reduce((sum, value) => sum + value, 0);
      const integratedVolumeM3 = volumeValues.reduce((sum, value) => sum + value, 0)
        * volumeGrid.voxelSizeMetres ** 3;
      const relativeVolumeError = Math.abs(integratedVolumeM3 / expectedCurrentVolumeM3 - 1);
      check(maxSampleError < 5e-5 && staleSampleDifference > 1e-5
        && relativeVolumeError < 0.03,
      `Shared volume diverged: ${JSON.stringify({ maxSampleError, staleSampleDifference,
        relativeVolumeError })}`);
      const sharedVolume = { voxelCount: volumeValues.length, status: volumeFieldStatus, ticketId: publicationTicket.value.id,
        expectedCurrentVolumeM3, integratedVolumeM3, relativeVolumeError,
        maxSampleError, staleSampleDifference };
      const pilotBound = mpm3dStabilityBound(scene, grid, current, arcLimits);
      check(pilotBound.ok, pilotBound.detail ?? 'Pilot stability bound unavailable');
      let pilotReadback = null;
      const pilot = await runExteriorMpm3dTimePlan(scene, params, grid, current, arcLimits,
        pilotBound.value.stabilityDtSeconds, 1, async (packet, source) => {
          check(source.length === current.length && packet.box.id === 'plateau',
            'Exterior pilot did not receive the complete scene packet');
          pilotReadback = await gpuStep(packet, sourceIndex);
          return pilotReadback.code === 0 ? success(state(pilotReadback.next))
            : refusal('faulted', `Pilot GPU status ${pilotReadback.code}`);
        });
      check(pilot.ok && pilot.value.stop === null && pilot.value.plan.substeps === 1
        && validateTimePlan(pilot.value.plan).ok,
      `Exterior time pilot refused a Metal step: ${JSON.stringify(pilot)}`);
      const pilotMass = classifyWorldMass3d(scene, pilot.value.particles);
      check(pilotMass.ok && Math.abs(pilotMass.value.worldKg - initialMassKg) < 1e-5,
        'Exterior time pilot lost water mass');
      const pilotMomentum = particles => particles.reduce((sum, particle) =>
        sum + particle.massKg * particle.velocityMPerSecond[1], 0);
      const pilotMomentumResidual = pilotMomentum(pilot.value.particles) - pilotMomentum(current)
        - pilotMass.value.worldKg * scene.gravityMPerSecond2[1] * pilot.value.plan.encodedSeconds
        - pilotReadback.stepWallY;
      check(Math.abs(pilotMomentumResidual) < 1e-4,
        `Exterior time pilot momentum residual ${pilotMomentumResidual}`);
      const readPublished = async () => {
        const result = await gpuPilot.readSource(sourceIndex);
        check(result.ok, result.detail ?? 'Exterior GPU source readback failed');
        return result.value;
      };
      const sourceBeforeRefusal = await readPublished();
      let refusedGpuStatus = null;
      const refusedPilot = await runExteriorMpm3dTimePlan(scene, params, grid, current, arcLimits,
        pilotBound.value.stabilityDtSeconds, 1, async packet => {
          const readback = await gpuStep(packet, sourceIndex);
          refusedGpuStatus = readback.code;
          return refusal('faulted', 'Injected post-GPU publication refusal');
        });
      const sourceAfterRefusal = await readPublished();
      const publishedUnchanged = sourceBeforeRefusal.length === sourceAfterRefusal.length
        && sourceBeforeRefusal.every((byte, index) => byte === sourceAfterRefusal[index]);
      check(refusedPilot.ok && refusedPilot.value.plan.substeps === 0
        && refusedPilot.value.plan.returnedSeconds === pilotBound.value.stabilityDtSeconds
        && refusedPilot.value.particles === current && refusedPilot.value.stop?.kind === 'step'
        && refusedGpuStatus === 0 && publishedUnchanged,
      `Exterior GPU refusal changed published state: ${JSON.stringify(refusedPilot)}`);
      const cadenceSeed = particleGrid <= 2 ? current : preImpactCadenceSeed;
      check(cadenceSeed, 'Dense-cloud cadence has no pre-impact accepted seed');
      const cadencePacket = packExteriorMpm3d(scene, params, grid, 0.001, cadenceSeed, arcLimits);
      check(cadencePacket.ok, cadencePacket.detail ?? 'Cadence seed invalid');
      const runCadence = async (frameSeconds, frames) => {
        const seededCadence = gpuPilot.seed(cadencePacket.value, 0);
        check(seededCadence.ok, seededCadence.detail ?? 'Cadence GPU seed failed');
        let frameState = { particles: cadenceSeed, debtSeconds: 0,
          completedSeconds: 0, tick: 0 };
        let maxDebtSeconds = 0, maxMomentumError = 0;
        for (let frame = 0; frame < frames; frame++) {
          const readbacks = [];
          const execution = await advanceExteriorMpm3dFrame(scene, params, grid,
            frameState, arcLimits, frameSeconds, 24, async (packet, _source, tick) => {
              const readback = await gpuStep(packet, tick % 2);
              readbacks.push(readback);
              return readback.code === 0 ? success(state(readback.next))
                : refusal('faulted', `Cadence GPU status ${readback.code}`);
            }, dt);
          check(execution.ok && execution.value.stop === null && !execution.value.budgetUsed,
            `Cadence frame ${frame} refused or exhausted its budget: ${JSON.stringify({
              stop: execution.ok ? execution.value.stop : execution,
              budgetUsed: execution.ok ? execution.value.budgetUsed : null,
              tick: execution.ok ? execution.value.state.tick : null })}`);
          for (const [index, accepted] of execution.value.accepted.entries()) {
            const classification = classifyWorldMass3d(scene, accepted.after);
            check(classification.ok && Math.abs(classification.value.worldKg - initialMassKg) < 1e-5,
              'Cadence step lost water mass');
            const momentum = sample => sample.reduce((sum, particle) =>
              sum + particle.massKg * particle.velocityMPerSecond[1], 0);
            const residual = momentum(accepted.after) - momentum(accepted.before)
              - classification.value.worldKg * scene.gravityMPerSecond2[1] * accepted.seconds
              - readbacks[index].stepWallY;
            maxMomentumError = Math.max(maxMomentumError, Math.abs(residual));
          }
          frameState = execution.value.state;
          maxDebtSeconds = Math.max(maxDebtSeconds, frameState.debtSeconds);
        }
        check(Math.abs(frameState.completedSeconds + frameState.debtSeconds
          - frames * frameSeconds) < 1e-12,
          'Cadence lost requested simulation time');
        return { frames, frameSeconds, steps: frameState.tick,
          encodedSeconds: frameState.completedSeconds, returnedSeconds: frameState.debtSeconds,
          maxDebtSeconds, maxMomentumError, final: frameState.particles };
      };
      const cadence60 = await runCadence(1 / 60, 6);
      const cadence120 = await runCadence(1 / 120, 12);
      check(cadence60.steps === cadence120.steps
        && cadence60.encodedSeconds === cadence120.encodedSeconds
        && JSON.stringify(cadence60.final) === JSON.stringify(cadence120.final),
      `Exterior GPU cadence changed the physics: ${JSON.stringify({ cadence60, cadence120 })}`);
      const finalSurface = surface(current);
      check(initialSurface.density.cells === finalSurface.density.cells
        && initialSurface.volumeBounds.grid.every((size, axis) => size === finalSurface.volumeBounds.grid[axis]),
      'Surface checkpoints must use the same voxel lattice');
      const finalMass = classifyWorldMass3d(scene, current);
      check(finalMass.ok, finalMass.detail ?? 'Final mass classification invalid');
      check(!gpuErrors.length, `GPU errors: ${gpuErrors.join('; ')}`);
      const scopeErrors = [];
      for (let i = 0; i < 3; i++) { const error = await device.popErrorScope(); if (error) scopeErrors.push(error.message); }
      check(!scopeErrors.length, `GPU scopes: ${scopeErrors.join('; ')}`);
      return { nodeError, sideError, positionError, impulseError,
        worldNodeError, worldPositionError, worldImpulseError,
        nodeImpulse: nodal.nodeImpulse.slice(0, 3), sideImpulse: sideNode.nodeImpulse.slice(0, 3),
        particleImpulse: swept.particleImpulse.slice(0, 3), cornerStatus: corner.code,
        insideStatus: inside.code, route: { aboveRimStep, exteriorStep, floorInfluenceStep,
          landingStep, elapsedSeconds, requestedSeconds, returnedSeconds, acceptedSteps,
          minimumDtSeconds, peakY, minimumY,
          longestSupportSeconds, wallImpulseY, initialMassKg,
          finalMass: finalMass.value, maxMomentumResidual, maxMomentumResidualAxes,
          totalParticleContacts, initialSurface, finalSurface,
          final: current, trajectory, surfaceCheckpoints },
        exteriorTimePilot: { plan: pilot.value.plan, worldMassKg: pilotMass.value.worldKg,
          exteriorMassKg: pilotMass.value.exteriorKg, momentumResidual: pilotMomentumResidual,
          gpuStatus: pilotReadback.code, refusedGpuStatus, publishedUnchanged,
          refusalPlan: refusedPilot.value.plan },
        sharedVolume, volumeTrace, volumeStepTrace, energyStepTrace,
        publishedMaterialBalance: balance.value,
        cadence: { hz60: cadence60, hz120: cadence120 },
        gpuErrors, scopeErrors };
    } finally { publicationField?.dispose(); publicationOwner?.dispose();
      publicationPilot?.dispose(); gpuPilot?.dispose();
      buffers.forEach(buffer => buffer.destroy()); device.destroy(); }
  }, { bulkModulusPa, particleGrid, volumeControl, volumeControlSteps,
    traceVolumeSteps, ablatePlateau, projectVolume });
  assert.deepEqual(pageErrors, []);
  await mkdir(dirname(output), { recursive: true });
  if (volumeControl) {
    await writeFile(output, JSON.stringify({ task: 'RF-23 detached-tank GPU volume control', hardware,
      bulkModulusPa, particleGrid, result, pageErrors }, null, 2) + '\n');
    console.log(JSON.stringify({ control: result.control, particleGrid, route: result.route,
      currentVolume: result.volumeTrace.map(entry => [entry.step,
        entry.particles.reduce((sum, particle) => sum + particle.currentVolumeM3, 0)]),
      gpuErrors: result.gpuErrors, scopeErrors: result.scopeErrors }));
  } else {
  await writeFile(output, JSON.stringify({ task: 'RF-23 exterior box GPU passes', hardware,
    bulkModulusPa, particleGrid,
    result, pageErrors, limits: ['Bounded MPM particle group and volume-field spike; no wave/surface/performance qualification.'] }, null, 2) + '\n');
  if (maxVolumeRelativeError !== null) {
    const restVolume = result.volumeTrace[0].particles.reduce((sum, particle) =>
      sum + particle.currentVolumeM3, 0);
    const samples = result.volumeTrace.map(entry => ({ step: entry.step,
      relativeError: Math.abs(entry.particles.reduce((sum, particle) =>
        sum + particle.currentVolumeM3, 0) / restVolume - 1) }));
    samples.push({ step: result.route.acceptedSteps,
      relativeError: Math.abs(result.publishedMaterialBalance.totalMaterialVolumeCubicMetres
        / restVolume - 1) });
    const worst = samples.reduce((left, right) => right.relativeError > left.relativeError ? right : left);
    assert.ok(worst.relativeError <= maxVolumeRelativeError,
      `RF-23 material-volume drift ${JSON.stringify({ worst, maxVolumeRelativeError })}`);
  }
  console.log(JSON.stringify({ nodeError: result.nodeError, sideError: result.sideError,
    positionError: result.positionError, impulseError: result.impulseError,
    worldNodeError: result.worldNodeError, worldPositionError: result.worldPositionError,
    worldImpulseError: result.worldImpulseError,
    cornerStatus: result.cornerStatus, insideStatus: result.insideStatus,
    route: { aboveRimStep: result.route.aboveRimStep, exteriorStep: result.route.exteriorStep,
      floorInfluenceStep: result.route.floorInfluenceStep, landingStep: result.route.landingStep,
      elapsedSeconds: result.route.elapsedSeconds, minimumDtSeconds: result.route.minimumDtSeconds,
      requestedSeconds: result.route.requestedSeconds,
      returnedSeconds: result.route.returnedSeconds, acceptedSteps: result.route.acceptedSteps,
      minimumY: result.route.minimumY, longestSupportSeconds: result.route.longestSupportSeconds,
      wallImpulseY: result.route.wallImpulseY,
      maxMomentumResidual: result.route.maxMomentumResidual,
      maxMomentumResidualAxes: result.route.maxMomentumResidualAxes,
      totalParticleContacts: result.route.totalParticleContacts },
    exteriorTimePilot: result.exteriorTimePilot,
    sharedVolume: result.sharedVolume,
    cadence: { hz60: { ...result.cadence.hz60, final: undefined },
      hz120: { ...result.cadence.hz120, final: undefined } },
    gpuErrors: result.gpuErrors, scopeErrors: result.scopeErrors }));
  }
} finally { await browser.close(); }
