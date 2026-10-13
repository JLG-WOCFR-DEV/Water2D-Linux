#!/usr/bin/env node
// RF-21: prepare and solve nodal pressure on Metal, then apply it to the
// actual P2G grid. CPU f64 is used only as a comparison oracle.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const fullLarge = args.at(-1) === '--full-large';
const withoutFull = fullLarge ? args.slice(0, -1) : args;
const useBins = withoutFull.at(-1) === '--binned';
const runArgs = useBins ? withoutFull.slice(0, -1) : withoutFull;
const [baseArg, output] = runArgs;
if (!baseArg || !output || ![2, 4, 6].includes(runArgs.length)
  || runArgs.length >= 4 && runArgs[2] !== '--steps'
  || runArgs.length === 6 && runArgs[4] !== '--mode') {
  throw Error('Usage: rf21-pressure-apply-gpu.mjs LOCAL_PORTLY_URL OUTPUT_JSON [--steps 1..5000 [--mode rest|kick]] [--binned [--full-large]]');
}
const targetSteps = runArgs.length >= 4 ? Number(runArgs[3]) : 0;
const multistepMode = runArgs.length === 6 ? runArgs[5] : 'rest';
if (!Number.isInteger(targetSteps) || targetSteps < 0 || targetSteps > 5000) {
  throw Error('Steps must be an integer in [1,5000]');
}
if (!['rest', 'kick'].includes(multistepMode)) throw Error('Mode must be rest or kick');
if (fullLarge && (!useBins || targetSteps > 0)) throw Error('Full-large requires --binned without --steps');
const base = new URL(baseArg);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw Error('An existing local Portly server is required');
}
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(hardware.devices))) throw Error('Apple Metal adapter not confirmed');
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf21-pressure-apply', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-21 pressure apply</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf21-pressure-apply', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async ({ targetSteps, multistepMode, useBins, fullLarge }) => {
    const { packMpmP2gFixture } = await import('/src/next/mpm/fixedPoint.ts');
    const { projectMpmNodalDensity2d } = await import('/tests/oracles/mpmNodalProjection.ts');
    const { createParticleSurfaceField2d } = await import('/src/next/dev/particleSurface2d.ts');
    const { sampleParticleSurface2d } = await import('/src/next/dev/particleSurface2d.ts');
    const { particleLagrangianArea2d } = await import('/tests/oracles/particleLagrangianArea2d.ts');
    const { GpuPassProfiler } = await import('/src/gpuProfiler.ts');
    const { default: transferShader } = await import('/src/next/mpm/p2g.wgsl?raw');
    const { default: pressureShader } = await import('/src/next/mpm/nodalPressureApply2d.wgsl?raw');
    const { default: prepareShader } = await import('/src/next/mpm/nodalPressurePrepare2d.wgsl?raw');
    const { default: binnedShader } = await import('/src/next/mpm/nodalPressureBinned2d.wgsl?raw');
    const { default: operatorShader } = await import('/src/next/mpm/nodalPressureOperator2d.wgsl?raw');
    const { default: cgShader } = await import('/src/next/mpm/nodalPressureCg2d.wgsl?raw');
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter, 'WebGPU adapter unavailable');
    const device = await adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query')
      ? ['timestamp-query'] : [] });
    const gpuErrors = [], buffers = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    const make = (size, usage) => {
      const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer;
    };
    try {
      const transferModule = device.createShaderModule({ code: transferShader });
      const pressureModule = device.createShaderModule({ code: pressureShader });
      const prepareModule = device.createShaderModule({ code: prepareShader });
      const binnedModule = useBins ? device.createShaderModule({ code: binnedShader }) : null;
      const operatorModule = device.createShaderModule({ code: operatorShader });
      const cgModule = device.createShaderModule({ code: cgShader });
      for (const module of [transferModule, pressureModule, prepareModule, operatorModule, cgModule, binnedModule].filter(Boolean)) {
        const errors = (await module.getCompilationInfo()).messages
          .filter(message => message.type !== 'info');
        check(errors.length === 0, `WGSL compilation: ${JSON.stringify(errors)}`);
      }
      const transferLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const pressureLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ] });
      const prepareEntries = [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ];
      const prepareLayout = device.createBindGroupLayout({ entries: prepareEntries });
      const binnedLayout = useBins ? device.createBindGroupLayout({ entries: [
        ...prepareEntries,
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] }) : null;
      const operatorLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const cgLayout = device.createBindGroupLayout({ entries: [
        ...[0, 1].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' } })),
        ...[2, 3, 4, 5, 6, 7].map(binding => ({ binding, visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'storage' } })),
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ] });
      const transferPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [transferLayout] });
      const pressurePipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [pressureLayout] });
      const preparePipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [prepareLayout] });
      const binnedPipelineLayout = binnedLayout
        ? device.createPipelineLayout({ bindGroupLayouts: [binnedLayout] }) : null;
      const operatorPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [operatorLayout] });
      const cgPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [cgLayout] });
      const transferPipelines = Object.fromEntries(await Promise.all(
        ['clear', 'countOccupancy', 'p2g', 'updateGrid', 'g2p'].map(async entry => [entry,
          await device.createComputePipelineAsync({ layout: transferPipelineLayout,
            compute: { module: transferModule, entryPoint: entry } })])));
      const applyPipeline = await device.createComputePipelineAsync({ layout: pressurePipelineLayout,
        compute: { module: pressureModule, entryPoint: 'applyPressure' } });
      const publishPipeline = await device.createComputePipelineAsync({ layout: pressurePipelineLayout,
        compute: { module: pressureModule, entryPoint: 'publishPressure' } });
      const preparePipeline = await device.createComputePipelineAsync({ layout: preparePipelineLayout,
        compute: { module: prepareModule, entryPoint: 'prepare' } });
      const binnedPipelines = binnedModule && binnedPipelineLayout
        ? Object.fromEntries(await Promise.all(['clearBins', 'scatterBins', 'prepareBinned']
          .map(async entry => [entry, await device.createComputePipelineAsync({
            layout: binnedPipelineLayout, compute: { module: binnedModule, entryPoint: entry },
          })]))) : null;
      const operatorPipeline = await device.createComputePipelineAsync({ layout: operatorPipelineLayout,
        compute: { module: operatorModule, entryPoint: 'applyOperator' } });
      const cgEntries = ['initialize', 'finishInitial', 'partialDq', 'finishDqBegin',
        'updatePrPartial', 'finishNewRr', 'updateDirection', 'partialActual', 'finishActual'];
      const cgPipelines = Object.fromEntries(await Promise.all(cgEntries.map(async entry => [entry,
        await device.createComputePipelineAsync({ layout: cgPipelineLayout,
          compute: { module: cgModule, entryPoint: entry } })])));
      const width = 37, height = 37, dx = 1 / 32, dt = 0.001;
      const initial = Array.from({ length: 512 }, (_, index) => ({
        position: [(index % 32 + 0.5) * dx, (Math.floor(index / 32) + 0.5) * dx],
        velocity: [0, 0], mass: 1000 * dx * dx, restVolume: dx * dx,
        J: 1, affine: [0, 0, 0, 0],
      }));
      const fixture = { width, height, origin: [-2 * dx, -2 * dx], gravity: [0, -9.81],
        walls: { min: [0, 0], max: [1, 1], openTop: true },
        limits: { particleCapacity: 512, nodeOccupancyMax: 32, massMax: 1,
          speedMax: 1, affineMax: 32, restVolumeMax: dx * dx,
          bulkModulus: 50_000, jBounds: [0.5, 1.5], dx, dt }, particles: initial };
      const packed = packMpmP2gFixture(fixture);
      const nodeCount = width * height, cellCount = (width - 1) * (height - 1);
      const partialCount = Math.ceil(cellCount / 256), maximumIterations = 256;
      check(cellCount <= 1_048_576 && partialCount <= 4096,
        'CG reduction exceeds admitted cell count');
      const particles = make(packed.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const params = make(packed.params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const gridBytes = nodeCount * 2 * 3 * 4;
      const grid = make(gridBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const gridRead = make(gridBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const velocityBytes = nodeCount * 2 * 8;
      const velocity = make(velocityBytes,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const candidateVelocity = make(velocityBytes,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const velocityRead = make(velocityBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const nextParticles = make(packed.particles.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const nextParticlesRead = make(packed.particles.byteLength,
        GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
      const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const occupancy = make(nodeCount * 2 * 4, GPUBufferUsage.STORAGE);
      const pressure = make(cellCount * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
      const pressureRead = make(cellCount * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const fluidMask = make(cellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const rhs = make(cellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const cellMasses = make(cellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const fieldValues = make(cellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const fluidMaskRead = make(cellCount * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const rhsRead = make(cellCount * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const cellMassesRead = make(cellCount * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const fieldValuesRead = make(cellCount * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const binData = useBins ? make(cellCount * 129 * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST) : null;
      const residual = make(cellCount * 4, GPUBufferUsage.STORAGE);
      const direction = make(cellCount * 4, GPUBufferUsage.STORAGE);
      const product = make(cellCount * 4, GPUBufferUsage.STORAGE);
      const partial = make(partialCount * 4, GPUBufferUsage.STORAGE);
      const scalars = make(10 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const scalarsRead = make(10 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const solveConfig = make(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const solveConfigBytes = new ArrayBuffer(32), configView = new DataView(solveConfigBytes);
      [cellCount, partialCount, maximumIterations, 0]
        .forEach((value, index) => configView.setUint32(index * 4, value, true));
      configView.setFloat32(16, 1e-5, true);
      configView.setFloat32(20, 5e-4, true);
      device.queue.writeBuffer(solveConfig, 0, solveConfigBytes);
      const reactions = make(nodeCount * 8, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const reactionsRead = make(nodeCount * 8, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const makeTransferGroup = (sourceBuffer, destinationBuffer, gridVelocityBuffer) => device.createBindGroup({
        layout: transferLayout, entries: [
        { binding: 0, resource: { buffer: sourceBuffer } }, { binding: 1, resource: { buffer: grid } },
        { binding: 2, resource: { buffer: params } },
        { binding: 3, resource: { buffer: gridVelocityBuffer } },
        { binding: 4, resource: { buffer: destinationBuffer } },
        { binding: 5, resource: { buffer: status } },
        { binding: 6, resource: { buffer: occupancy } },
      ] });
      const transferGroup = makeTransferGroup(particles, nextParticles, velocity);
      const candidateTransferGroup = makeTransferGroup(particles, nextParticles, candidateVelocity);
      const reverseTransferGroup = makeTransferGroup(nextParticles, particles, velocity);
      const reverseCandidateTransferGroup = makeTransferGroup(nextParticles, particles, candidateVelocity);
      const pressureGroup = device.createBindGroup({ layout: pressureLayout, entries: [
        { binding: 0, resource: { buffer: velocity } }, { binding: 1, resource: { buffer: grid } },
        { binding: 2, resource: { buffer: pressure } }, { binding: 3, resource: { buffer: params } },
        { binding: 4, resource: { buffer: reactions } }, { binding: 5, resource: { buffer: status } },
        { binding: 6, resource: { buffer: candidateVelocity } },
        { binding: 7, resource: { buffer: scalars } },
      ] });
      const prepareBindings = sourceBuffer => [
        { binding: 0, resource: { buffer: sourceBuffer } },
        { binding: 1, resource: { buffer: velocity } },
        { binding: 2, resource: { buffer: params } },
        { binding: 3, resource: { buffer: fluidMask } },
        { binding: 4, resource: { buffer: rhs } },
        { binding: 5, resource: { buffer: cellMasses } },
        { binding: 6, resource: { buffer: status } },
        { binding: 7, resource: { buffer: fieldValues } },
      ];
      const makePrepareGroup = sourceBuffer => device.createBindGroup({ layout: prepareLayout,
        entries: prepareBindings(sourceBuffer) });
      const prepareGroup = makePrepareGroup(particles);
      const reversePrepareGroup = makePrepareGroup(nextParticles);
      const makeBinnedGroup = sourceBuffer => binnedLayout && binData
        ? device.createBindGroup({ layout: binnedLayout, entries: [
          ...prepareBindings(sourceBuffer), { binding: 8, resource: { buffer: binData } },
        ] }) : null;
      const binnedGroup = makeBinnedGroup(particles);
      const reverseBinnedGroup = makeBinnedGroup(nextParticles);
      const operatorGroup = source => device.createBindGroup({ layout: operatorLayout, entries: [
        { binding: 0, resource: { buffer: grid } },
        { binding: 1, resource: { buffer: fluidMask } },
        { binding: 2, resource: { buffer: source } },
        { binding: 3, resource: { buffer: params } },
        { binding: 4, resource: { buffer: product } },
        { binding: 5, resource: { buffer: status } },
      ] });
      const directionOperatorGroup = operatorGroup(direction);
      const pressureOperatorGroup = operatorGroup(pressure);
      const cgGroup = device.createBindGroup({ layout: cgLayout, entries: [
        { binding: 0, resource: { buffer: fluidMask } },
        { binding: 1, resource: { buffer: rhs } },
        { binding: 2, resource: { buffer: pressure } },
        { binding: 3, resource: { buffer: residual } },
        { binding: 4, resource: { buffer: direction } },
        { binding: 5, resource: { buffer: product } },
        { binding: 6, resource: { buffer: partial } },
        { binding: 7, resource: { buffer: scalars } },
        { binding: 8, resource: { buffer: solveConfig } },
      ] });
      const dispatch = (encoder, pipeline, group, count) => {
        const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
      };
      const encodePreparation = (command, sourceGroup, sourceBinnedGroup, particleCount) => {
        if (binnedPipelines && sourceBinnedGroup) {
          dispatch(command, binnedPipelines.clearBins, sourceBinnedGroup, cellCount);
          dispatch(command, binnedPipelines.scatterBins, sourceBinnedGroup, particleCount);
          dispatch(command, binnedPipelines.prepareBinned, sourceBinnedGroup, cellCount);
        } else {
          dispatch(command, preparePipeline, sourceGroup, cellCount);
        }
      };
      const dispatchCg = (encoder, pipeline, groups) => {
        const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, cgGroup);
        pass.dispatchWorkgroups(groups); pass.end();
      };
      const encodeSolve = (command, limit = maximumIterations) => {
        dispatchCg(command, cgPipelines.initialize, partialCount);
        dispatchCg(command, cgPipelines.finishInitial, 1);
        for (let iteration = 0; iteration < limit; iteration++) {
          dispatch(command, operatorPipeline, directionOperatorGroup, cellCount);
          dispatchCg(command, cgPipelines.partialDq, partialCount);
          dispatchCg(command, cgPipelines.finishDqBegin, 1);
          dispatchCg(command, cgPipelines.updatePrPartial, partialCount);
          dispatchCg(command, cgPipelines.finishNewRr, 1);
          dispatchCg(command, cgPipelines.updateDirection, partialCount);
        }
        dispatch(command, operatorPipeline, pressureOperatorGroup, cellCount);
        dispatchCg(command, cgPipelines.partialActual, partialCount);
        dispatchCg(command, cgPipelines.finishActual, 1);
      };
      const read = async (buffer, TypedArray) => {
        await buffer.mapAsync(GPUMapMode.READ);
        const values = new TypedArray(buffer.getMappedRange().slice(0));
        buffer.unmap(); return values;
      };
      const cases = [];
      let publishedForRefusal;
      let nonconvergenceRefusal;
      let g2pRefusal;
      for (const { kick, warp, ripple, half } of [{ kick: 0, warp: 0, ripple: 0, half: false },
        { kick: 0.35, warp: 0, ripple: 0, half: false },
        { kick: 0.2, warp: 0.12, ripple: 0, half: false },
        { kick: 0.15, warp: 0, ripple: 1, half: false },
        { kick: 0.15, warp: 0, ripple: 0, half: true }]) {
        const source = { ...fixture, particles: initial
          .filter(particle => !half || particle.position[0] < 0.5).map(particle => ({
          ...particle,
          position: [particle.position[0] + warp * dx * Math.sin(9 * particle.position[1]),
            particle.position[1] + warp * dx * Math.sin(7 * particle.position[0])
              + ripple * dx * (particle.position[1] / 0.5)
                * Math.sin(2 * Math.PI * particle.position[0])],
          velocity: [kick, 0],
          })) };
        const admitted = packMpmP2gFixture(source);
        device.queue.writeBuffer(particles, 0, admitted.particles);
        device.queue.writeBuffer(params, 0, admitted.params);
        const encoder = device.createCommandEncoder();
        dispatch(encoder, transferPipelines.clear, transferGroup, nodeCount * 6);
        dispatch(encoder, transferPipelines.countOccupancy, transferGroup, 512);
        dispatch(encoder, transferPipelines.p2g, transferGroup, 512);
        dispatch(encoder, transferPipelines.updateGrid, transferGroup, nodeCount * 2);
        encoder.copyBufferToBuffer(grid, 0, gridRead, 0, gridBytes);
        encoder.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
        encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        const [gridValues, before, preStatus] = await Promise.all([
          read(gridRead, Int32Array), read(velocityRead, Float32Array), read(statusRead, Uint32Array),
        ]);
        check(preStatus[0] === 0, `P2G rejected: ${preStatus[0]}`);
        const nodeMass = new Float64Array(nodeCount), nodeVelocity = new Float64Array(nodeCount * 2);
        for (let node = 0; node < nodeCount; node++) {
          nodeMass[node] = gridValues[node * 6] / admitted.plan.massScale;
          nodeVelocity[2 * node] = before[node * 4];
          nodeVelocity[2 * node + 1] = before[node * 4 + 1];
        }
        const oracle = projectMpmNodalDensity2d({ nodeWidth: width, nodeHeight: height,
          origin: source.origin, dx, dt, particles: source.particles, nodeMass, nodeVelocity,
          relaxationFraction: 0, compressionThreshold: 0, fluidCellThreshold: 0.2,
          surfaceMask: 'particle-field', walls: source.walls });
        const copyPreparation = command => {
          command.copyBufferToBuffer(fluidMask, 0, fluidMaskRead, 0, cellCount * 4);
          command.copyBufferToBuffer(rhs, 0, rhsRead, 0, cellCount * 4);
          command.copyBufferToBuffer(cellMasses, 0, cellMassesRead, 0, cellCount * 4);
          command.copyBufferToBuffer(fieldValues, 0, fieldValuesRead, 0, cellCount * 4);
          command.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        };
        const readPreparation = async () => {
          const [mask, values, masses, field, statusValue] = await Promise.all([
            read(fluidMaskRead, Uint32Array), read(rhsRead, Float32Array),
            read(cellMassesRead, Float32Array), read(fieldValuesRead, Float32Array),
            read(statusRead, Uint32Array),
          ]);
          check(statusValue[0] === 0, `Pressure preparation rejected: ${statusValue[0]}`);
          return { mask, values, masses, field };
        };
        const prepareOnce = async () => {
          let reference = null;
          if (useBins) {
            const baseline = device.createCommandEncoder();
            dispatch(baseline, preparePipeline, prepareGroup, cellCount);
            copyPreparation(baseline);
            device.queue.submit([baseline.finish()]);
            await device.queue.onSubmittedWorkDone();
            reference = await readPreparation();
          }
          const command = device.createCommandEncoder();
          encodePreparation(command, prepareGroup, binnedGroup, source.particles.length);
          copyPreparation(command);
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const prepared = await readPreparation();
          if (reference) for (const key of ['mask', 'values', 'masses', 'field']) {
            check(prepared[key].every((value, index) => Object.is(value, reference[key][index])),
              `Binned pressure ${key} differs from the stable-index reference`);
          }
          return prepared;
        };
        const prepared = await prepareOnce(), preparedAgain = await prepareOnce();
        for (const key of ['mask', 'values', 'masses', 'field']) {
          check(prepared[key].every((value, index) => Object.is(value, preparedAgain[key][index])),
            `Pressure preparation ${key} is not bitwise repeatable`);
        }
        const gpuMask = prepared.mask, gpuRhs = prepared.values;
        const gpuCellMass = prepared.masses, gpuField = prepared.field;
        const surface = createParticleSurfaceField2d(source.particles, dx);
        let maskMismatches = 0, maximumRhsError = 0;
        let maximumCellMassError = 0, maximumFieldError = 0;
        for (let cell = 0; cell < cellCount; cell++) {
          const x = cell % (width - 1), y = Math.floor(cell / (width - 1));
          const cpuField = surface.sample(source.origin[0] + (x + 0.5) * dx,
            source.origin[1] + (y + 0.5) * dx).value;
          if (gpuMask[cell] !== oracle.fluidMask[cell]) maskMismatches++;
          maximumRhsError = Math.max(maximumRhsError, Math.abs(gpuRhs[cell] - oracle.rhs[cell]));
          maximumCellMassError = Math.max(maximumCellMassError,
            Math.abs(gpuCellMass[cell] - oracle.cellMasses[cell]));
          maximumFieldError = Math.max(maximumFieldError, Math.abs(gpuField[cell] - cpuField));
        }
        check(maskMismatches === 0, `GPU pressure mask disagrees on ${maskMismatches} cells`);
        check(maximumRhsError < 1e-4, `GPU pressure RHS differs from f64: ${maximumRhsError}`);
        check(maximumCellMassError < 1e-5,
          `GPU pressure cell mass differs from f64: ${maximumCellMassError}`);
        check(maximumFieldError < 1e-6,
          `GPU particle field differs from f64: ${maximumFieldError}`);
        const solveOnce = async (limit = maximumIterations, expectNonconvergence = false) => {
          const command = device.createCommandEncoder();
          encodeSolve(command, limit);
          command.copyBufferToBuffer(scalars, 0, scalarsRead, 0, 40);
          command.copyBufferToBuffer(pressure, 0, pressureRead, 0, cellCount * 4);
          command.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const [values, coefficients, solveStatus] = await Promise.all([
            read(scalarsRead, Float32Array), read(pressureRead, Float32Array),
            read(statusRead, Uint32Array),
          ]);
          check(solveStatus[0] === 0, `CG operator rejected: ${solveStatus[0]}`);
          if (expectNonconvergence) {
            check(values[6] === 0 && values[7] === 1024,
              `Limited CG did not refuse nonconvergence: ${JSON.stringify(Array.from(values))}`);
            return { values, coefficients };
          }
          check(values[6] === 1 && values[7] === 0,
            `CG failed to converge: ${JSON.stringify(Array.from(values))}`);
          return { values, coefficients };
        };
        if (half) {
          const limited = await solveOnce(1, true);
          const limitedEncoder = device.createCommandEncoder();
          dispatch(limitedEncoder, applyPipeline, pressureGroup, nodeCount);
          dispatch(limitedEncoder, publishPipeline, pressureGroup, nodeCount);
          limitedEncoder.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
          limitedEncoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          device.queue.submit([limitedEncoder.finish()]);
          await device.queue.onSubmittedWorkDone();
          const [publishedAfterLimited, limitedStatus] = await Promise.all([
            read(velocityRead, Float32Array), read(statusRead, Uint32Array),
          ]);
          check(limitedStatus[0] === 0 && publishedAfterLimited.every((value, index) =>
            Object.is(value, before[index])),
          'Nonconverged pressure changed the published grid velocity');
          nonconvergenceRefusal = { status: limited.values[7],
            iterations: limited.values[8], publishedUnchanged: true };
        }
        const solved = await solveOnce(), solvedAgain = await solveOnce();
        check(solved.values.every((value, index) => Object.is(value, solvedAgain.values[index]))
          && solved.coefficients.every((value, index) => Object.is(value, solvedAgain.coefficients[index])),
        'GPU pressure solve is not bitwise repeatable');
        const trueRelativeResidual = Math.sqrt(solved.values[9] / solved.values[0]);
        let maximumPressureError = 0;
        for (let cell = 0; cell < cellCount; cell++) {
          maximumPressureError = Math.max(maximumPressureError,
            Math.abs(solved.coefficients[cell] - oracle.pressure[cell]));
        }
        check(trueRelativeResidual <= 5e-4,
          `GPU pressure true residual is too large: ${trueRelativeResidual}`);
        check(maximumPressureError < 0.01,
          `GPU pressure differs from f64: ${maximumPressureError}`);
        const applyOnce = async () => {
          const command = device.createCommandEncoder();
          dispatch(command, applyPipeline, pressureGroup, nodeCount);
          command.copyBufferToBuffer(candidateVelocity, 0, velocityRead, 0, velocityBytes);
          command.copyBufferToBuffer(reactions, 0, reactionsRead, 0, nodeCount * 8);
          command.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const [corrected, reaction, postStatus] = await Promise.all([
            read(velocityRead, Float32Array), read(reactionsRead, Float32Array),
            read(statusRead, Uint32Array),
          ]);
          check(postStatus[0] === 0, `Pressure apply rejected: ${postStatus[0]}`);
          return { corrected, reaction };
        };
        const first = await applyOnce(), second = await applyOnce();
        check(first.corrected.every((value, index) => Object.is(value, second.corrected[index]))
          && first.reaction.every((value, index) => Object.is(value, second.reaction[index])),
        'Pressure apply is not bitwise repeatable');
        let maximumVelocityError = 0, momentumBeforeX = 0, momentumBeforeY = 0;
        let momentumAfterX = 0, momentumAfterY = 0, wallX = 0, wallY = 0;
        for (let node = 0; node < nodeCount; node++) {
          for (let axis = 0; axis < 2; axis++) {
            maximumVelocityError = Math.max(maximumVelocityError,
              Math.abs(first.corrected[node * 4 + axis] - oracle.velocity[node * 2 + axis]));
          }
          momentumBeforeX += nodeMass[node] * before[node * 4];
          momentumBeforeY += nodeMass[node] * before[node * 4 + 1];
          momentumAfterX += nodeMass[node] * first.corrected[node * 4];
          momentumAfterY += nodeMass[node] * first.corrected[node * 4 + 1];
          wallX += first.reaction[node * 2]; wallY += first.reaction[node * 2 + 1];
        }
        const momentumResidual = [momentumAfterX - momentumBeforeX - wallX,
          momentumAfterY - momentumBeforeY - wallY];
        check(maximumVelocityError < 0.0002,
          `GPU pressure velocity differs from f64: ${maximumVelocityError}`);
        check(Math.max(...momentumResidual.map(Math.abs)) < 0.001,
          `GPU pressure momentum does not close: ${JSON.stringify(momentumResidual)}`);
        const publishAccepted = device.createCommandEncoder();
        dispatch(publishAccepted, transferPipelines.g2p, candidateTransferGroup,
          source.particles.length);
        dispatch(publishAccepted, publishPipeline, pressureGroup, nodeCount);
        publishAccepted.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
        publishAccepted.copyBufferToBuffer(nextParticles, 0, nextParticlesRead, 0,
          admitted.particles.byteLength);
        publishAccepted.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        device.queue.submit([publishAccepted.finish()]);
        await device.queue.onSubmittedWorkDone();
        const [published, next, g2pStatus] = await Promise.all([
          read(velocityRead, Float32Array), read(nextParticlesRead, Float32Array),
          read(statusRead, Uint32Array),
        ]);
        const observed = { affine: 0, speed: 0, minimumJ: Infinity, maximumJ: -Infinity };
        for (let particle = 0; particle < source.particles.length; particle++) {
          const slot = particle * 12;
          observed.affine = Math.max(observed.affine, ...next.slice(slot + 8, slot + 12).map(Math.abs));
          observed.speed = Math.max(observed.speed,
            Math.hypot(next[slot + 2], next[slot + 3]));
          observed.minimumJ = Math.min(observed.minimumJ, next[slot + 6]);
          observed.maximumJ = Math.max(observed.maximumJ, next[slot + 6]);
        }
        check(published.every((value, index) => Object.is(value, first.corrected[index])),
          'Accepted GPU pressure was not published exactly');
        let maximumG2pPositionError = 0, maximumG2pVelocityError = 0;
        let maximumG2pJError = 0, maximumG2pAffineError = 0;
        const spline = (fraction, offset) => offset === 0
          ? 0.5 * (1.5 - fraction) ** 2
          : offset === 1 ? 0.75 - (fraction - 1) ** 2 : 0.5 * (fraction - 0.5) ** 2;
        source.particles.forEach((particle, index) => {
          const relative = particle.position.map((value, axis) => (value - source.origin[axis]) / dx);
          const base = relative.map(value => Math.floor(value - 0.5));
          const fraction = relative.map((value, axis) => value - base[axis]);
          const expectedVelocity = [0, 0], expectedAffine = [0, 0, 0, 0];
          for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
            const node = (base[1] + oy) * width + base[0] + ox;
            const weight = spline(fraction[0], ox) * spline(fraction[1], oy);
            const dpos = [(ox - fraction[0]) * dx, (oy - fraction[1]) * dx];
            for (let axis = 0; axis < 2; axis++) {
              const nodeValue = oracle.velocity[node * 2 + axis];
              expectedVelocity[axis] += weight * nodeValue;
              for (let column = 0; column < 2; column++) {
                expectedAffine[axis * 2 + column] += 4 * weight * nodeValue
                  * dpos[column] / (dx * dx);
              }
            }
          }
          const slot = index * 12;
          for (let axis = 0; axis < 2; axis++) {
            maximumG2pPositionError = Math.max(maximumG2pPositionError,
              Math.abs(next[slot + axis] - (particle.position[axis] + dt * expectedVelocity[axis])));
            maximumG2pVelocityError = Math.max(maximumG2pVelocityError,
              Math.abs(next[slot + axis + 2] - expectedVelocity[axis]));
          }
          maximumG2pJError = Math.max(maximumG2pJError,
            Math.abs(next[slot + 6] - particle.J * (1 + dt * (expectedAffine[0] + expectedAffine[3]))));
          for (let component = 0; component < 4; component++) {
            maximumG2pAffineError = Math.max(maximumG2pAffineError,
              Math.abs(next[slot + 8 + component] - expectedAffine[component]));
          }
        });
        check(g2pStatus[0] === 0,
          `G2P rejected pressure candidate: ${g2pStatus[0]}, ${JSON.stringify(observed)}`);
        check(maximumG2pPositionError < 1e-5 && maximumG2pVelocityError < 1e-4
          && maximumG2pJError < 1e-5 && maximumG2pAffineError < 1e-3,
        `G2P diverges from nodal oracle: ${JSON.stringify({ maximumG2pPositionError,
          maximumG2pVelocityError, maximumG2pJError, maximumG2pAffineError })}`);
        let singleSubmissionBitwise = false;
        if (half) {
          // One command buffer demonstrates the intended GPU-only data path.
          // The CPU observes only the completed candidate for validation.
          const command = device.createCommandEncoder();
          dispatch(command, transferPipelines.clear, transferGroup, nodeCount * 6);
          dispatch(command, transferPipelines.countOccupancy, transferGroup, source.particles.length);
          dispatch(command, transferPipelines.p2g, transferGroup, source.particles.length);
          dispatch(command, transferPipelines.updateGrid, transferGroup, nodeCount * 2);
          encodePreparation(command, prepareGroup, binnedGroup, source.particles.length);
          encodeSolve(command);
          dispatch(command, applyPipeline, pressureGroup, nodeCount);
          dispatch(command, transferPipelines.g2p, candidateTransferGroup, source.particles.length);
          dispatch(command, publishPipeline, pressureGroup, nodeCount);
          command.copyBufferToBuffer(nextParticles, 0, nextParticlesRead, 0,
            admitted.particles.byteLength);
          command.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
          command.copyBufferToBuffer(scalars, 0, scalarsRead, 0, 40);
          command.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const [chainedNext, chainedVelocity, chainedScalars, chainedStatus] = await Promise.all([
            read(nextParticlesRead, Float32Array), read(velocityRead, Float32Array),
            read(scalarsRead, Float32Array), read(statusRead, Uint32Array),
          ]);
          check(chainedStatus[0] === 0 && chainedScalars[6] === 1 && chainedScalars[7] === 0,
            `Single-submission GPU chain rejected: ${JSON.stringify({
              status: chainedStatus[0], scalars: Array.from(chainedScalars) })}`);
          check(chainedNext.subarray(0, admitted.particles.length)
            .every((value, index) => Object.is(value, next[index]))
            && chainedVelocity.every((value, index) => Object.is(value, published[index])),
          'Single-submission GPU chain differs from the inspected candidate');
          singleSubmissionBitwise = true;
          const tightParams = admitted.params.slice(0);
          new DataView(tightParams).setFloat32(68, 0, true);
          device.queue.writeBuffer(params, 0, tightParams);
          device.queue.writeBuffer(status, 0, new Uint32Array([0]));
          const rejectedStep = device.createCommandEncoder();
          dispatch(rejectedStep, transferPipelines.updateGrid, transferGroup, nodeCount * 2);
          dispatch(rejectedStep, transferPipelines.g2p, candidateTransferGroup,
            source.particles.length);
          dispatch(rejectedStep, publishPipeline, pressureGroup, nodeCount);
          rejectedStep.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
          rejectedStep.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          device.queue.submit([rejectedStep.finish()]);
          await device.queue.onSubmittedWorkDone();
          const [rejectedVelocity, rejectedStatus] = await Promise.all([
            read(velocityRead, Float32Array), read(statusRead, Uint32Array),
          ]);
          check((rejectedStatus[0] & 8) !== 0 && rejectedVelocity.every((value, index) =>
            Object.is(value, before[index])),
          'G2P rejection published an unaccepted grid');
          publishedForRefusal = Array.from(rejectedVelocity);
          g2pRefusal = { status: rejectedStatus[0], publishedUnchanged: true };
          device.queue.writeBuffer(params, 0, admitted.params);
        }
        if (!half) publishedForRefusal = Array.from(published);
        cases.push({ kick, warp, ripple, half,
          fluidCells: oracle.fluidCells,
          maskDisagreements: oracle.maskDisagreements, maskMismatches,
          maximumRhsError, maximumCellMassError, maximumFieldError,
          pressureMaximum: Math.max(...oracle.pressure.map(Math.abs)),
          maximumPressureError, gpuIterations: solved.values[8],
          gpuTrueRelativeResidual: trueRelativeResidual,
          iterations: oracle.iterations, relativeResidual: oracle.relativeResidual,
          maximumVelocityError, wallImpulseGpu: [wallX, wallY],
          wallImpulseCpu: oracle.wallImpulse, momentumResidual,
          maximumG2pPositionError, maximumG2pVelocityError, maximumG2pJError,
          maximumG2pAffineError, g2pObserved: observed,
          bitwiseRepeat: true, preparationBitwiseRepeat: true, solveBitwiseRepeat: true,
          acceptedPublishedExactly: true, singleSubmissionBitwise });
      }
      // An unsupported pressure impulse must refuse the candidate and leave the
      // published grid velocity byte-exact. No G2P pass consumes this candidate.
      const invalidPressure = new Float32Array(cellCount);
      invalidPressure[0] = 1;
      device.queue.writeBuffer(pressure, 0, invalidPressure);
      device.queue.writeBuffer(status, 0, new Uint32Array([0]));
      const refusalEncoder = device.createCommandEncoder();
      dispatch(refusalEncoder, applyPipeline, pressureGroup, nodeCount);
      dispatch(refusalEncoder, publishPipeline, pressureGroup, nodeCount);
      refusalEncoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
      refusalEncoder.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
      device.queue.submit([refusalEncoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      const [refusalStatus, publishedAfterRefusal] = await Promise.all([
        read(statusRead, Uint32Array), read(velocityRead, Float32Array),
      ]);
      check((refusalStatus[0] & 64) !== 0, `Unsupported pressure was accepted: ${refusalStatus[0]}`);
      check(publishedAfterRefusal.every((value, index) => Object.is(value, publishedForRefusal[index])),
        'Refused pressure changed the published grid velocity');
      const overLimit = packed.params.slice(0);
      new DataView(overLimit).setUint32(8, 4097, true);
      device.queue.writeBuffer(params, 0, overLimit);
      device.queue.writeBuffer(status, 0, new Uint32Array([0]));
      const capacityEncoder = device.createCommandEncoder();
      dispatch(capacityEncoder, preparePipeline, prepareGroup, cellCount);
      dispatch(capacityEncoder, publishPipeline, pressureGroup, nodeCount);
      capacityEncoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
      capacityEncoder.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
      device.queue.submit([capacityEncoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      const [capacityStatus, publishedAfterCapacity] = await Promise.all([
        read(statusRead, Uint32Array), read(velocityRead, Float32Array),
      ]);
      check((capacityStatus[0] & 256) !== 0,
        `Over-limit pressure field was accepted: ${capacityStatus[0]}`);
      check(publishedAfterCapacity.every((value, index) => Object.is(value, publishedForRefusal[index])),
        'Over-limit pressure preparation changed the published grid velocity');
      let binnedOverflowRefusal = null;
      if (binnedPipelines && binnedGroup && binData) {
        const crowded = packMpmP2gFixture({ ...fixture, particles: initial.map(particle => ({
          ...particle, position: [0.5, 0.25],
        })) });
        device.queue.writeBuffer(particles, 0, crowded.particles);
        device.queue.writeBuffer(params, 0, crowded.params);
        device.queue.writeBuffer(status, 0, new Uint32Array([0]));
        const overflow = device.createCommandEncoder();
        encodePreparation(overflow, prepareGroup, binnedGroup, initial.length);
        dispatch(overflow, publishPipeline, pressureGroup, nodeCount);
        overflow.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        overflow.copyBufferToBuffer(velocity, 0, velocityRead, 0, velocityBytes);
        device.queue.submit([overflow.finish()]);
        await device.queue.onSubmittedWorkDone();
        const [overflowStatus, publishedAfterOverflow] = await Promise.all([
          read(statusRead, Uint32Array), read(velocityRead, Float32Array),
        ]);
        check((overflowStatus[0] & 512) !== 0 && publishedAfterOverflow
          .every((value, index) => Object.is(value, publishedForRefusal[index])),
        'Overflowing cell list changed the published grid or escaped its status');
        binnedOverflowRefusal = { status: overflowStatus[0], publishedUnchanged: true };
      }
      let multistep = null;
      if (targetSteps > 0) {
        const starting = multistepMode === 'rest' ? packed : packMpmP2gFixture({
          ...fixture, particles: initial.map(particle => ({ ...particle, velocity: [0.35, 0] })),
        });
        device.queue.writeBuffer(particles, 0, starting.particles);
        device.queue.writeBuffer(params, 0, starting.params);
        const sample = (values, step) => {
          const items = initial.map((_, index) => {
            const slot = index * 12;
            return { position: [values[slot], values[slot + 1]],
              velocity: [values[slot + 2], values[slot + 3]],
              mass: values[slot + 4], restVolume: values[slot + 5], J: values[slot + 6] };
          });
          const mass = items.reduce((sum, item) => sum + item.mass, 0);
          const nominalVolume = items.reduce((sum, item) => sum + item.restVolume, 0);
          const materialVolume = items.reduce((sum, item) => sum + item.restVolume * item.J, 0);
          const centerY = items.reduce((sum, item) => sum + item.mass * item.position[1], 0) / mass;
          const maximumSpeed = Math.max(...items.map(item => Math.hypot(...item.velocity)));
          const topLeftY = items.slice(15 * 32, 15 * 32 + 8)
            .reduce((sum, item) => sum + item.position[1], 0) / 8;
          const topRightY = items.slice(15 * 32 + 24, 16 * 32)
            .reduce((sum, item) => sum + item.position[1], 0) / 8;
          const surface = sampleParticleSurface2d({ particles: items,
            particleSpacing: dx, sampleSpacing: dx / 4,
            tank: { min: [0, 0], max: [1, 1] } });
          const sheet = particleLagrangianArea2d(items, 32);
          return { step, timeSeconds: step * dt, mass, nominalVolume, materialVolume,
            reconstructedArea: surface.reconstructedArea, insideTankArea: surface.insideTankArea,
            outsideTankArea: surface.outsideTankArea, centerY, maximumSpeed,
            topLeftY, topRightY, topHeightDifference: topRightY - topLeftY,
            sheetSignedArea: sheet.signedArea, sheetInvertedQuads: sheet.invertedQuads };
        };
        const checkpoints = [sample(starting.particles, 0)];
        const sampleAt = new Set([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, targetSteps]);
        for (let step = 100; step <= targetSteps; step += 100) sampleAt.add(step);
        let acceptedSteps = 0, refusal = null, maximumIterationsUsed = 0;
        let completionWallMs = 0, maximumCompletionWallMs = 0;
        for (let step = 1; step <= targetSteps; step++) {
          const forward = step % 2 === 1;
          const transfer = forward ? transferGroup : reverseTransferGroup;
          const candidateTransfer = forward ? candidateTransferGroup : reverseCandidateTransferGroup;
          const preparation = forward ? prepareGroup : reversePrepareGroup;
          const binnedPreparation = forward ? binnedGroup : reverseBinnedGroup;
          const destination = forward ? nextParticles : particles;
          const command = device.createCommandEncoder();
          dispatch(command, transferPipelines.clear, transfer, nodeCount * 6);
          dispatch(command, transferPipelines.countOccupancy, transfer, initial.length);
          dispatch(command, transferPipelines.p2g, transfer, initial.length);
          dispatch(command, transferPipelines.updateGrid, transfer, nodeCount * 2);
          encodePreparation(command, preparation, binnedPreparation, initial.length);
          encodeSolve(command);
          dispatch(command, applyPipeline, pressureGroup, nodeCount);
          dispatch(command, transferPipelines.g2p, candidateTransfer, initial.length);
          dispatch(command, publishPipeline, pressureGroup, nodeCount);
          command.copyBufferToBuffer(status, 0, statusRead, 0, 4);
          command.copyBufferToBuffer(scalars, 0, scalarsRead, 0, 40);
          if (sampleAt.has(step)) {
            command.copyBufferToBuffer(destination, 0, nextParticlesRead, 0,
              starting.particles.byteLength);
          }
          const submittedAt = performance.now();
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const completionMs = performance.now() - submittedAt;
          completionWallMs += completionMs;
          maximumCompletionWallMs = Math.max(maximumCompletionWallMs, completionMs);
          const [stepStatus, stepScalars] = await Promise.all([
            read(statusRead, Uint32Array), read(scalarsRead, Float32Array),
          ]);
          if (stepStatus[0] !== 0 || stepScalars[6] !== 1 || stepScalars[7] !== 0) {
            refusal = { step, status: stepStatus[0], solverFailure: stepScalars[7],
              iterations: stepScalars[8] };
            break;
          }
          acceptedSteps = step;
          maximumIterationsUsed = Math.max(maximumIterationsUsed, stepScalars[8]);
          if (sampleAt.has(step)) checkpoints.push(sample(await read(nextParticlesRead, Float32Array), step));
        }
        multistep = { mode: multistepMode, requestedSteps: targetSteps, acceptedSteps, refusal, checkpoints,
          maximumIterationsUsed, completionWallMs,
          maximumCompletionWallMs, timingScope: 'submit-to-completion wall; not GPU-exclusive' };
      }
      const reductionProof = [];
      if (targetSteps === 0) {
        const dummy = Array.from({ length: 6 }, () => make(4, GPUBufferUsage.STORAGE));
        const proofPartial = make(4096 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const proofScalars = make(40, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
          | GPUBufferUsage.COPY_DST);
        const proofConfig = make(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const proofGroup = device.createBindGroup({ layout: cgLayout, entries: [
          ...dummy, proofPartial, proofScalars, proofConfig,
        ].map((buffer, binding) => ({ binding, resource: { buffer } })) });
        for (const count of [1, 255, 256, 257, 402, 4096]) {
          const values = Float32Array.from({ length: count }, (_, index) => (index * 17) % 11 + 1);
          const expected = values.reduce((sum, value) => sum + value, 0);
          const config = new ArrayBuffer(32);
          new DataView(config).setUint32(4, count, true);
          device.queue.writeBuffer(proofPartial, 0, values);
          device.queue.writeBuffer(proofScalars, 0, new Float32Array(10));
          device.queue.writeBuffer(proofConfig, 0, config);
          const command = device.createCommandEncoder();
          const pass = command.beginComputePass();
          pass.setPipeline(cgPipelines.finishInitial); pass.setBindGroup(0, proofGroup);
          pass.dispatchWorkgroups(1); pass.end();
          command.copyBufferToBuffer(proofScalars, 0, scalarsRead, 0, 40);
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const actual = await read(scalarsRead, Float32Array);
          check(Object.is(actual[0], expected) && Object.is(actual[1], expected),
            `CG partial reduction mismatch at ${count}: ${actual[0]} vs ${expected}`);
          reductionProof.push({ partialCount: count, expected, gpu: actual[0] });
        }
      }
      const operatorStructure = [];
      if (targetSteps === 0) {
        for (const side of [36, 128, 320]) {
          const bufferStart = buffers.length;
          const nodes = (side + 1) * (side + 1), cells = side * side;
          const syntheticGrid = make(nodes * 6 * 4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const syntheticMask = make(cells * 4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const syntheticPressure = make(cells * 4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const syntheticParams = make(96, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
          const syntheticProduct = make(cells * 4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const syntheticStatus = make(4,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
          const syntheticRead = make(cells * 4,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
          const syntheticStatusRead = make(4,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
          const masses = new Int32Array(nodes * 6);
          for (let node = 0; node < nodes; node++) masses[node * 6] = packed.plan.massScale;
          device.queue.writeBuffer(syntheticGrid, 0, masses);
          device.queue.writeBuffer(syntheticMask, 0, new Uint32Array(cells).fill(1));
          const syntheticUniform = packed.params.slice(0);
          const syntheticView = new DataView(syntheticUniform);
          syntheticView.setUint32(0, side + 1, true);
          syntheticView.setUint32(4, side + 1, true);
          syntheticView.setFloat32(72, 0, true);
          device.queue.writeBuffer(syntheticParams, 0, syntheticUniform);
          const syntheticGroup = device.createBindGroup({ layout: operatorLayout, entries: [
            syntheticGrid, syntheticMask, syntheticPressure, syntheticParams,
            syntheticProduct, syntheticStatus,
          ].map((buffer, binding) => ({ binding, resource: { buffer } })) });
          const evaluate = async values => {
            device.queue.writeBuffer(syntheticPressure, 0, values);
            device.queue.writeBuffer(syntheticStatus, 0, new Uint32Array([0]));
            const command = device.createCommandEncoder();
            dispatch(command, operatorPipeline, syntheticGroup, cells);
            command.copyBufferToBuffer(syntheticProduct, 0, syntheticRead, 0, cells * 4);
            command.copyBufferToBuffer(syntheticStatus, 0, syntheticStatusRead, 0, 4);
            device.queue.submit([command.finish()]);
            await device.queue.onSubmittedWorkDone();
            const [actual, statusValue] = await Promise.all([
              read(syntheticRead, Float32Array), read(syntheticStatusRead, Uint32Array),
            ]);
            check(statusValue[0] === 0, `Synthetic pressure operator rejected: ${statusValue[0]}`);
            return actual;
          };
          const center = Math.floor(side / 2), basis = new Float32Array(cells);
          basis[center * side + center] = 1;
          const stencil = await evaluate(basis);
          const scaleSquared = (0.5 / dx) ** 2;
          let maximumStencilError = 0;
          for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
            const ax = Math.abs(x - center), ay = Math.abs(y - center);
            const expected = ax === 0 && ay === 0 ? 8 * scaleSquared
              : ax === 1 && ay === 1 ? -2 * scaleSquared : 0;
            maximumStencilError = Math.max(maximumStencilError,
              Math.abs(stencil[y * side + x] - expected));
          }
          check(maximumStencilError < 1e-4,
            `Nodal pressure stencil differs from the analytical diagonal stencil: ${maximumStencilError}`);
          const checkerboard = Float32Array.from({ length: cells }, (_, index) =>
            (index % side + Math.floor(index / side)) % 2 ? -1 : 1);
          const checkerResponse = await evaluate(checkerboard);
          const constant = new Float32Array(cells).fill(1);
          const constantResponse = await evaluate(constant);
          const stripe = Float32Array.from({ length: cells }, (_, index) =>
            index % side % 2 ? -1 : 1);
          const stripeResponse = await evaluate(stripe);
          let interiorMaximum = 0, checkerEnergy = 0;
          let constantEnergy = 0, stripeEnergy = 0, stripeInteriorError = 0;
          for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
            const cell = y * side + x;
            checkerEnergy += checkerboard[cell] * checkerResponse[cell];
            constantEnergy += constantResponse[cell];
            stripeEnergy += stripe[cell] * stripeResponse[cell];
            if (x > 0 && x < side - 1 && y > 0 && y < side - 1) {
              interiorMaximum = Math.max(interiorMaximum, Math.abs(checkerResponse[cell]));
              stripeInteriorError = Math.max(stripeInteriorError,
                Math.abs(stripeResponse[cell] - 16 * scaleSquared * stripe[cell]));
            }
          }
          check(interiorMaximum < 1e-4 && checkerEnergy > 0,
            `Checkerboard pressure response differs from boundary-only mode: ${interiorMaximum}`);
          check(stripeInteriorError < 1e-4 && Math.abs(checkerEnergy - constantEnergy) < 1e-4,
            `Pressure parity modes differ: ${stripeInteriorError}, ${checkerEnergy - constantEnergy}`);
          operatorStructure.push({ side, maximumStencilError, interiorMaximum,
            stripeInteriorError, constantRayleigh: constantEnergy / cells,
            checkerRayleigh: checkerEnergy / cells, stripeRayleigh: stripeEnergy / cells });
          for (const buffer of buffers.splice(bufferStart)) buffer.destroy();
        }
      }
      const largePreparations = [];
      if (useBins && targetSteps === 0 && binnedLayout && binnedPipelines) {
        for (const [columns, rows, particleCount] of [[128, 64, 8192], [320, 313, 100000]]) {
          const largeDx = 1 / columns;
          const largeSource = {
            width: columns + 5, height: rows + 5,
            origin: [-2 * largeDx, -2 * largeDx], gravity: [0, -9.81],
            walls: { min: [0, 0], max: [1, rows * largeDx], openTop: true },
            limits: { particleCapacity: particleCount, nodeOccupancyMax: 32,
              massMax: 1000 * largeDx * largeDx * 2,
              speedMax: fullLarge ? 2 : 1, affineMax: fullLarge ? 512 : 32,
              restVolumeMax: largeDx * largeDx, bulkModulus: 50_000,
              jBounds: [0.5, 1.5], dx: largeDx, dt },
            particles: Array.from({ length: particleCount }, (_, index) => ({
              position: [(index % columns + 0.5) * largeDx,
                (Math.floor(index / columns) + 0.5) * largeDx],
              velocity: [fullLarge ? 0.35 : 0, 0], mass: 1000 * largeDx * largeDx,
              restVolume: largeDx * largeDx, J: 1, affine: [0, 0, 0, 0],
            })),
          };
          const largePacked = packMpmP2gFixture(largeSource);
          const largeNodeCount = largeSource.width * largeSource.height;
          const largeCellWidth = largeSource.width - 1;
          const largeCellCount = largeCellWidth * (largeSource.height - 1);
          const largeBinBytes = largeCellCount * 129 * 4;
          check(largeBinBytes <= device.limits.maxStorageBufferBindingSize,
            `Binned field exceeds adapter storage binding limit: ${largeBinBytes}`);
          const bufferStart = buffers.length;
          const largeParticles = make(largePacked.particles.byteLength,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const largeParams = make(largePacked.params.byteLength,
            GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
          const largeVelocity = make(largeNodeCount * 2 * 8,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeMask = make(largeCellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeRhs = make(largeCellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeMass = make(largeCellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeField = make(largeCellCount * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeStatus = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const largeBins = make(largeBinBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
          const staging = Array.from({ length: 5 }, () => make(largeCellCount * 4,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ));
          const largeStatusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
          device.queue.writeBuffer(largeParticles, 0, largePacked.particles);
          device.queue.writeBuffer(largeParams, 0, largePacked.params);
          const largeGroup = device.createBindGroup({ layout: binnedLayout, entries: [
            largeParticles, largeVelocity, largeParams, largeMask, largeRhs,
            largeMass, largeStatus, largeField, largeBins,
          ].map((buffer, binding) => ({ binding, resource: { buffer } })) });
          const profiler = new GpuPassProfiler(device, 3);
          await profiler.allocate();
          profiler.beginFrame();
          const dispatchMeasured = (command, pipeline, count, name) => {
            const pass = command.beginComputePass(profiler.computePassDescriptor(name));
            pass.setPipeline(pipeline); pass.setBindGroup(0, largeGroup);
            pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
          };
          const command = device.createCommandEncoder();
          dispatchMeasured(command, binnedPipelines.clearBins, largeCellCount, 'clear-bins');
          dispatchMeasured(command, binnedPipelines.scatterBins, particleCount, 'scatter-bins');
          dispatchMeasured(command, binnedPipelines.prepareBinned, largeCellCount, 'prepare-field');
          profiler.resolve(command);
          for (const [index, source] of [largeMask, largeRhs, largeMass, largeField, largeBins]
            .entries()) command.copyBufferToBuffer(source, 0, staging[index], 0, largeCellCount * 4);
          command.copyBufferToBuffer(largeStatus, 0, largeStatusRead, 0, 4);
          const startedAt = performance.now();
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const completionWallMs = performance.now() - startedAt;
          const gpuPassTimings = await profiler.read();
          profiler.destroy();
          const [mask, values, masses, field, counts, largeStatusValue] = await Promise.all([
            read(staging[0], Uint32Array), read(staging[1], Float32Array),
            read(staging[2], Float32Array), read(staging[3], Float32Array),
            read(staging[4], Uint32Array), read(largeStatusRead, Uint32Array),
          ]);
          check(largeStatusValue[0] === 0, `Large binned preparation rejected: ${largeStatusValue[0]}`);
          const totalEntries = counts.reduce((sum, count) => sum + count, 0);
          const maximumBinCount = counts.reduce((maximum, count) => Math.max(maximum, count), 0);
          check(totalEntries === particleCount * 16 && maximumBinCount <= 128
            && values.every(value => value === 0),
          `Large binned coverage/RHS differs: ${JSON.stringify({ totalEntries,
            maximumBinCount, particleCount })}`);
          const samples = [0, 2 * largeCellWidth + 2,
            Math.floor(rows / 2) * largeCellWidth + Math.floor(columns / 2),
            (rows + 2) * largeCellWidth + columns + 2];
          let sampledMaximumFieldError = 0, sampledMaximumMassError = 0;
          for (const cell of samples) {
            const cx = cell % largeCellWidth, cy = Math.floor(cell / largeCellWidth);
            const point = [largeSource.origin[0] + (cx + 0.5) * largeDx,
              largeSource.origin[1] + (cy + 0.5) * largeDx];
            let sum = 0, centeredX = 0, centeredY = 0, cellMass = 0;
            for (let particle = 0; particle < particleCount; particle++) {
              const slot = particle * 12, px = largePacked.particles[slot], py = largePacked.particles[slot + 1];
              const ox = point[0] - px, oy = point[1] - py;
              const distanceSquared = ox * ox + oy * oy;
              if (distanceSquared < 4 * largeDx * largeDx) {
                const weight = (1 - distanceSquared / (4 * largeDx * largeDx)) ** 3;
                sum += weight; centeredX += weight * ox; centeredY += weight * oy;
              }
              const gx = (px - largeSource.origin[0]) / largeDx - 0.5;
              const gy = (py - largeSource.origin[1]) / largeDx - 0.5;
              const bx = Math.floor(gx), by = Math.floor(gy);
              const ix = cx - bx, iy = cy - by;
              if (ix >= 0 && ix <= 1 && iy >= 0 && iy <= 1) {
                cellMass += largePacked.particles[slot + 4]
                  * (ix === 1 ? gx - bx : 1 - (gx - bx))
                  * (iy === 1 ? gy - by : 1 - (gy - by));
              }
            }
            const expectedField = sum > 0
              ? Math.hypot(centeredX / sum, centeredY / sum)
                - Math.sqrt(largeDx * largeDx / Math.PI) : 2 * largeDx;
            sampledMaximumFieldError = Math.max(sampledMaximumFieldError,
              Math.abs(field[cell] - expectedField));
            sampledMaximumMassError = Math.max(sampledMaximumMassError,
              Math.abs(masses[cell] - cellMass));
            check(mask[cell] === Number(expectedField < 0),
              `Large binned mask mismatch at ${cell}`);
          }
          check(sampledMaximumFieldError < 1e-5 && sampledMaximumMassError < 1e-4,
            `Large binned field/mass mismatch: ${JSON.stringify({ sampledMaximumFieldError,
              sampledMaximumMassError })}`);
          let fullStep = null;
          if (fullLarge) {
            const iterationLimit = 1024;
            const partials = Math.ceil(largeCellCount / 256);
            check(largeCellCount <= 1_048_576 && partials <= 4096,
              'Large CG reduction exceeds admitted cell count');
            const largeGrid = make(largeNodeCount * 2 * 3 * 4,
              GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
            const largeOccupancy = make(largeNodeCount * 2 * 4, GPUBufferUsage.STORAGE);
            const largeNext = make(largePacked.particles.byteLength,
              GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
            const largeCandidate = make(largeNodeCount * 2 * 8, GPUBufferUsage.STORAGE);
            const largePressure = make(largeCellCount * 4, GPUBufferUsage.STORAGE);
            const largeResidual = make(largeCellCount * 4, GPUBufferUsage.STORAGE);
            const largeDirection = make(largeCellCount * 4, GPUBufferUsage.STORAGE);
            const largeProduct = make(largeCellCount * 4, GPUBufferUsage.STORAGE);
            const largePartial = make(partials * 4, GPUBufferUsage.STORAGE);
            const largeScalars = make(40, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
            const largeSolveConfig = make(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
            const largeReactions = make(largeNodeCount * 8, GPUBufferUsage.STORAGE);
            const largeNextRead = make(largePacked.particles.byteLength,
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const largeScalarsRead = make(40, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const largeGridRead = make(largeNodeCount * 6 * 4,
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const beforeVelocityRead = make(largeNodeCount * 2 * 8,
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const afterVelocityRead = make(largeNodeCount * 2 * 8,
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
            const solveBytes = new ArrayBuffer(32), solveView = new DataView(solveBytes);
            [largeCellCount, partials, iterationLimit, 0].forEach((value, index) =>
              solveView.setUint32(index * 4, value, true));
            solveView.setFloat32(16, 1e-5, true);
            solveView.setFloat32(20, 5e-4, true);
            device.queue.writeBuffer(largeSolveConfig, 0, solveBytes);
            const group = (layout, resources) => device.createBindGroup({ layout,
              entries: resources.map((buffer, binding) => ({ binding, resource: { buffer } })) });
            const largeTransfer = group(transferLayout, [largeParticles, largeGrid,
              largeParams, largeVelocity, largeNext, largeStatus, largeOccupancy]);
            const largeCandidateTransfer = group(transferLayout, [largeParticles, largeGrid,
              largeParams, largeCandidate, largeNext, largeStatus, largeOccupancy]);
            const largePressureGroup = group(pressureLayout, [largeVelocity, largeGrid,
              largePressure, largeParams, largeReactions, largeStatus,
              largeCandidate, largeScalars]);
            const largeDirectionOperator = group(operatorLayout, [largeGrid, largeMask,
              largeDirection, largeParams, largeProduct, largeStatus]);
            const largePressureOperator = group(operatorLayout, [largeGrid, largeMask,
              largePressure, largeParams, largeProduct, largeStatus]);
            const largeCgGroup = group(cgLayout, [largeMask, largeRhs, largePressure,
              largeResidual, largeDirection, largeProduct, largePartial,
              largeScalars, largeSolveConfig]);
            const querySet = device.features.has('timestamp-query')
              ? device.createQuerySet({ type: 'timestamp', count: 10 }) : null;
            const queryResolve = querySet ? make(80, GPUBufferUsage.QUERY_RESOLVE
              | GPUBufferUsage.COPY_SRC) : null;
            const queryRead = querySet ? make(80, GPUBufferUsage.COPY_DST
              | GPUBufferUsage.MAP_READ) : null;
            const timestamp = (begin, end) => querySet ? { timestampWrites: {
              querySet, beginningOfPassWriteIndex: begin, endOfPassWriteIndex: end,
            } } : undefined;
            const dispatchTimed = (command, pipeline, bindGroup, count, pair) => {
              const pass = command.beginComputePass(pair ? timestamp(...pair) : undefined);
              pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup);
              pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
            };
            const dispatchLargeCg = (command, pipeline, groups, pair = null) => {
              const pass = command.beginComputePass(pair ? timestamp(...pair) : undefined);
              pass.setPipeline(pipeline); pass.setBindGroup(0, largeCgGroup);
              pass.dispatchWorkgroups(groups); pass.end();
            };
            const fullCommand = device.createCommandEncoder();
            dispatchTimed(fullCommand, transferPipelines.clear, largeTransfer,
              largeNodeCount * 6, [0, 1]);
            dispatch(fullCommand, transferPipelines.countOccupancy, largeTransfer, particleCount);
            dispatch(fullCommand, transferPipelines.p2g, largeTransfer, particleCount);
            dispatch(fullCommand, transferPipelines.updateGrid, largeTransfer, largeNodeCount * 2);
            fullCommand.copyBufferToBuffer(largeVelocity, 0, beforeVelocityRead, 0,
              largeNodeCount * 2 * 8);
            dispatch(fullCommand, binnedPipelines.clearBins, largeGroup, largeCellCount);
            dispatch(fullCommand, binnedPipelines.scatterBins, largeGroup, particleCount);
            dispatchTimed(fullCommand, binnedPipelines.prepareBinned, largeGroup,
              largeCellCount, [2, 3]);
            dispatchLargeCg(fullCommand, cgPipelines.initialize, partials, [4, 5]);
            dispatchLargeCg(fullCommand, cgPipelines.finishInitial, 1);
            for (let iteration = 0; iteration < iterationLimit; iteration++) {
              dispatch(fullCommand, operatorPipeline, largeDirectionOperator, largeCellCount);
              dispatchLargeCg(fullCommand, cgPipelines.partialDq, partials);
              dispatchLargeCg(fullCommand, cgPipelines.finishDqBegin, 1);
              dispatchLargeCg(fullCommand, cgPipelines.updatePrPartial, partials);
              dispatchLargeCg(fullCommand, cgPipelines.finishNewRr, 1);
              dispatchLargeCg(fullCommand, cgPipelines.updateDirection, partials);
            }
            dispatch(fullCommand, operatorPipeline, largePressureOperator, largeCellCount);
            dispatchLargeCg(fullCommand, cgPipelines.partialActual, partials);
            dispatchLargeCg(fullCommand, cgPipelines.finishActual, 1, [6, 7]);
            dispatch(fullCommand, applyPipeline, largePressureGroup, largeNodeCount);
            dispatch(fullCommand, transferPipelines.g2p, largeCandidateTransfer, particleCount);
            dispatchTimed(fullCommand, publishPipeline, largePressureGroup,
              largeNodeCount, [8, 9]);
            if (querySet && queryResolve && queryRead) {
              fullCommand.resolveQuerySet(querySet, 0, 10, queryResolve, 0);
              fullCommand.copyBufferToBuffer(queryResolve, 0, queryRead, 0, 80);
            }
            fullCommand.copyBufferToBuffer(largeNext, 0, largeNextRead, 0,
              largePacked.particles.byteLength);
            fullCommand.copyBufferToBuffer(largeVelocity, 0, afterVelocityRead, 0,
              largeNodeCount * 2 * 8);
            fullCommand.copyBufferToBuffer(largeScalars, 0, largeScalarsRead, 0, 40);
            fullCommand.copyBufferToBuffer(largeStatus, 0, largeStatusRead, 0, 4);
            fullCommand.copyBufferToBuffer(largeGrid, 0, largeGridRead, 0,
              largeNodeCount * 6 * 4);
            fullCommand.copyBufferToBuffer(largeMask, 0, staging[0], 0, largeCellCount * 4);
            fullCommand.copyBufferToBuffer(largeRhs, 0, staging[1], 0, largeCellCount * 4);
            const fullStartedAt = performance.now();
            device.queue.submit([fullCommand.finish()]);
            await device.queue.onSubmittedWorkDone();
            const completionWallMs = performance.now() - fullStartedAt;
            const [next, beforeVelocity, afterVelocity, solve, statusValue] = await Promise.all([
              read(largeNextRead, Float32Array), read(beforeVelocityRead, Float32Array),
              read(afterVelocityRead, Float32Array), read(largeScalarsRead, Float32Array),
              read(largeStatusRead, Uint32Array),
            ]);
            const [solvedMask, solvedRhs] = await Promise.all([
              read(staging[0], Uint32Array), read(staging[1], Float32Array),
            ]);
            const gridIntegers = await read(largeGridRead, Int32Array);
            const nodeMasses = Float32Array.from({ length: largeNodeCount }, (_, node) =>
              gridIntegers[node * 6] / largePacked.plan.massScale);
            const base64 = values => {
              const bytes = new Uint8Array(values.buffer);
              let encoded = '';
              for (let offset = 0; offset < bytes.length; offset += 16384) {
                encoded += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
              }
              return btoa(encoded);
            };
            const timestamps = queryRead ? await read(queryRead, BigUint64Array) : null;
            querySet?.destroy();
            const milliseconds = (start, end) => timestamps
              ? Number(timestamps[end] - timestamps[start]) / 1_000_000 : null;
            const gpuTiming = timestamps ? {
              completeMs: milliseconds(0, 9), transferAndFieldMs: milliseconds(0, 3),
              cgMs: milliseconds(4, 7), applyG2pPublishMs: milliseconds(7, 9),
            } : null;
            const accepted = statusValue[0] === 0 && solve[6] === 1 && solve[7] === 0;
            const publishedChanged = afterVelocity.some((value, index) =>
              !Object.is(value, beforeVelocity[index]));
            check(accepted || !publishedChanged,
              'Refused large pressure step changed the published grid');
            let mass = 0, materialVolume = 0, centerY = 0, maximumSpeed = 0,
              maximumAffine = 0, minJ = Infinity, maxJ = -Infinity;
            for (let particle = 0; particle < particleCount; particle++) {
              const slot = particle * 12, m = next[slot + 4], J = next[slot + 6];
              mass += m; materialVolume += next[slot + 5] * J;
              centerY += m * next[slot + 1];
              maximumSpeed = Math.max(maximumSpeed, Math.hypot(next[slot + 2], next[slot + 3]));
              maximumAffine = Math.max(maximumAffine, ...next.subarray(slot + 8, slot + 12)
                .map(Math.abs));
              minJ = Math.min(minJ, J); maxJ = Math.max(maxJ, J);
            }
            fullStep = { accepted, status: statusValue[0], solverFailure: solve[7],
              iterationLimit, speedAdmission: 2, affineAdmission: 512,
              iterations: solve[8], initialResidualSquared: solve[0],
              recurrenceResidualSquared: solve[1], trueResidualSquared: solve[9],
              trueRelativeResidual: solve[0] > 0 ? Math.sqrt(solve[9] / solve[0]) : 0,
              publishedChanged, candidate: { mass, materialVolume,
                centerY: centerY / mass, maximumSpeed, maximumAffine, minJ, maxJ },
              operatorInput: { cellWidth: largeCellWidth,
                dx: largeDx, nodeWidth: largeSource.width, nodeHeight: largeSource.height,
                origin: largeSource.origin, walls: largeSource.walls,
                cellHeight: largeSource.height - 1, maskU32Base64: base64(solvedMask),
                rhsF32Base64: base64(solvedRhs),
                nodeMassF32Base64: base64(nodeMasses) },
              completionWallMs, gpuTiming,
              timingScope: 'submit-to-completion wall; GPU timestamps exclude host/readback' };
          }
          largePreparations.push({ particleCount, dimensions: [largeSource.width, largeSource.height],
            cellCount: largeCellCount, binBytes: largeBinBytes, totalEntries,
            maximumBinCount, fluidCells: mask.reduce((sum, value) => sum + value, 0),
            sampledMaximumFieldError, sampledMaximumMassError, completionWallMs,
            gpuPassTimings, fullStep,
            timingScope: 'submit-to-completion wall; not GPU-exclusive' });
          for (const buffer of buffers.splice(bufferStart)) buffer.destroy();
        }
      }
      const scopeErrors = await Promise.all([device.popErrorScope(), device.popErrorScope(), device.popErrorScope()]);
      check(scopeErrors.every(error => error === null) && gpuErrors.length === 0,
        `GPU errors: ${JSON.stringify({ scopeErrors: scopeErrors.map(String), gpuErrors })}`);
      return { adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, adapter.info[key]])), cases,
        refusal: { status: refusalStatus[0], publishedUnchanged: true },
        nonconvergenceRefusal, g2pRefusal,
        capacityRefusal: { status: capacityStatus[0], publishedUnchanged: true },
        binnedOverflowRefusal,
        reductionProof, operatorStructure, largePreparations, multistep, gpuErrors };
    } finally {
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
    }
  }, { targetSteps, multistepMode, useBins, fullLarge });
  if (pageErrors.length) throw Error(`Page errors: ${JSON.stringify(pageErrors)}`);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
  if (result.multistep?.refusal) {
    throw Error(`Multistep pressure run refused at step ${result.multistep.refusal.step}; evidence saved to ${output}`);
  }
  console.log(JSON.stringify({ output, adapter: result.adapter, cases: result.cases,
    refusal: result.refusal, nonconvergenceRefusal: result.nonconvergenceRefusal,
    capacityRefusal: result.capacityRefusal, g2pRefusal: result.g2pRefusal,
    binnedOverflowRefusal: result.binnedOverflowRefusal, useBins, fullLarge,
    reductionProof: result.reductionProof,
    operatorStructure: result.operatorStructure,
    largePreparations: result.largePreparations.map(item => ({ ...item,
      fullStep: item.fullStep && { ...item.fullStep, operatorInput: {
        cellWidth: item.fullStep.operatorInput.cellWidth,
        cellHeight: item.fullStep.operatorInput.cellHeight,
        dx: item.fullStep.operatorInput.dx,
        bytes: item.fullStep.operatorInput.maskU32Base64.length * 3 / 4
          + item.fullStep.operatorInput.rhsF32Base64.length * 3 / 4
          + item.fullStep.operatorInput.nodeMassF32Base64.length * 3 / 4,
      } } })),
    multistep: result.multistep && { mode: result.multistep.mode,
      requestedSteps: result.multistep.requestedSteps,
      acceptedSteps: result.multistep.acceptedSteps,
      refusal: result.multistep.refusal,
      final: result.multistep.checkpoints.at(-1),
      maximumIterationsUsed: result.multistep.maximumIterationsUsed,
      completionWallMs: result.multistep.completionWallMs,
      maximumCompletionWallMs: result.multistep.maximumCompletionWallMs,
      timingScope: result.multistep.timingScope },
    pageErrors }));
} finally { await browser.close(); }
