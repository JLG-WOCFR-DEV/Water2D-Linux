#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output') {
  throw Error('Usage: rf23-initial-water-gpu.mjs --base http://localhost:4186 --output output/path.json');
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
  const page = await browser.newPage({ viewport: { width: 880, height: 620 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf23-initial-water', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-23 initial water</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf23-initial-water', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const started = performance.now();
    const { params } = await import('/src/next/params/index.ts');
    const { freshPreviewGravityScene } = await import('/src/next/water/previewGravityScene.ts');
    const { startExteriorMpmSession3d } = await import('/src/next/mpm/exteriorSession3d.ts');
    const { ExteriorMpmSessionOwner3d } = await import('/src/next/mpm/exteriorSessionOwner3d.ts');
    const { ExteriorMpmBackendV2 } = await import('/src/next/mpm/exteriorBackendV2.ts');
    const { GpuContext } = await import('/src/next/runtime/GpuContext.ts');
    const { GpuSubmissionOwner } = await import('/src/next/runtime/GpuSubmissionOwner.ts');
    const { DetachedGpuPublication } = await import('/src/next/scene-v2/detachedGpuPublication.ts');
    const { FrameGraph } = await import('/src/next/runtime/FrameGraph.ts');
    const { FrameGraphExecutor } = await import('/src/next/runtime/FrameGraphExecutor.ts');
    const { ResourcePool } = await import('/src/next/runtime/ResourcePool.ts');
    const { createExteriorVolumeField3d } = await import('/src/next/mpm/exteriorVolumeField3d.ts');
    const { extractDensityIsosurface3d } = await import('/src/next/mpm/densityIsosurface3d.ts');
    const { restoreExteriorMpm3d } = await import('/src/next/mpm/exteriorSnapshot3d.ts');
    const { admitExteriorBatchCandidates3d } = await import('/src/next/mpm/exteriorBatchAdmission3d.ts');
    const { packExteriorMpm3d } = await import('/src/next/mpm/exteriorBox3d.ts');
    const { createExteriorGpuPilot3d } = await import('/src/next/mpm/exteriorGpuPilot3d.ts');
    const { mpm3dFixedSlotBatchBound, mpm3dStabilityBound } = await import('/src/next/mpm/stability3d.ts');
    const { default: transfer } = await import('/src/next/mpm/p2g3d.wgsl?raw');
    const { default: radial } = await import('/src/next/mpm/radialGridForce3d.wgsl?raw');
    const { default: exterior } = await import('/src/next/mpm/exteriorBox3d.wgsl?raw');
    const { default: volumeProjection } = await import('/src/next/mpm/apicVolumeProjection3d.wgsl?raw');
    const { default: volumeFieldShader } = await import('/src/next/mpm/exteriorVolumeField3d.wgsl?raw');
    const requireOk = (result, label) => { if (!result?.ok) throw Error(`${label}: ${result?.detail}`); return result.value; };
    const source = freshPreviewGravityScene();
    const scene = { ...source, gravityMPerSecond2: [0, -9.81, 0],
      tank: { ...source.tank, bounds: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
      world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] }, boundary: 'closed',
        tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
      colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
        transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] }, friction: 0 }],
      initialFluidRegions: [{ id: 'initial-water', bounds: { min: [1.1, 1.1, 1.1], max: [1.2, 1.2, 1.2] },
        fluidMaterialId: 'water', velocityMPerSecond: [0.2, -0.1, 0],
        dyeConcentration: 0.25, colorLinear: [0.2, 0.4, 0.8, 1] }] };
    const grid = { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 };
    const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2], nodeOccupancyMax: 8,
      massMaxKg: 0.3, restVolumeMaxM3: 0.0003, speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const gpuContext = requireOk(await GpuContext.create(navigator.gpu,
      { deviceGeneration: 1, adapterOptions: { powerPreference: 'high-performance' } }), 'GPU context');
    const device = requireOk(gpuContext.readDevice(), 'GPU device');
    const gpuErrors = [], scopeErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    let session = null, summary, failure = null;
    try {
      const shaders = { transfer, radial, exterior, volumeProjection };
      session = requireOk(await startExteriorMpmSession3d(gpuContext,
        { kind: 'scene', scene, targetSpacingMetres: 0.05, grid, limits,
          revision: { ownerId: 'rf23-initial-water-metal', deviceGeneration: 1,
            epoch: 0, revision: 0, allocationGeneration: 0 } },
        params, shaders, 16 * 1024 * 1024), 'Session from scene');
      const initial = session.initialSnapshot;
      const initialMassKg = Array.from(new Float32Array(initial.channels.mass.bytes))
        .reduce((sum, value) => sum + value, 0);
      const initialVolumeM3 = Array.from(new Float32Array(initial.channels.restVolume.bytes))
        .reduce((sum, value) => sum + value, 0);
      if (initial.liveCount !== 8 || Math.abs(initialMassKg - 1) > 1e-6
        || Math.abs(initialVolumeM3 - 0.001) > 1e-9) throw Error('Initial scene volume or mass mismatch');
      const advance = async owner => {
        const encoder = device.createCommandEncoder();
        const step = requireOk(owner.encodeOneStep(encoder, 0.003), 'Encode one step');
        const ticket = requireOk(step.issueTicket(), 'Submitted ticket');
        const report = requireOk(await step.submit(ticket), 'Published step');
        const snapshot = requireOk(await owner.snapshot(), 'Published snapshot');
        return { step, report, snapshot };
      };
      const first = await advance(session.publication);
      const next = first.snapshot, report = first.report;
      const masses = new Float32Array(next.channels.mass.bytes);
      const volumes = new Float32Array(next.channels.restVolume.bytes);
      const deformation = new Float32Array(next.channels.j.bytes);
      const positions = new Float32Array(next.channels.position.bytes);
      const ids = new Uint32Array(next.channels.id.bytes);
      const materials = new Uint32Array(next.channels.material.bytes);
      const dyes = new Float32Array(next.channels.dye.bytes);
      const colors = new Float32Array(next.channels.color.bytes);
      const massKg = Array.from(masses).reduce((sum, value) => sum + value, 0);
      const volumeM3 = Array.from(volumes).reduce((sum, value, index) => sum + value * deformation[index], 0);
      if (report.revision.revision !== 1 || next.liveCount !== 8 || next.tick !== 1
        || ids.some((value, index) => value !== index + 1)
        || materials.some(value => value !== 0) || dyes.some(value => value !== 0.25)
        || colors.some((value, index) => Math.abs(value - [0.2, 0.4, 0.8, 1][index % 4]) > 1e-7)
        || Math.abs(massKg - initialMassKg) > 1e-6
        || Math.abs(volumeM3 - initialVolumeM3) > 1e-4 * initialVolumeM3) {
        throw Error(`Physical publication mismatch: ${JSON.stringify({ report, massKg, volumeM3 })}`);
      }
      const continued = await advance(session.publication);
      session.dispose(); session = null;
      session = requireOk(await startExteriorMpmSession3d(gpuContext,
        { kind: 'checkpoint', snapshot: next }, params, shaders, 16 * 1024 * 1024), 'Session from checkpoint');
      const replayed = await advance(session.publication);
      for (const channel of Object.keys(continued.snapshot.channels)) {
        const expected = new Uint8Array(continued.snapshot.channels[channel].bytes);
        const actual = new Uint8Array(replayed.snapshot.channels[channel].bytes);
        if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
          throw Error(`Checkpoint continuation diverged in ${channel}`);
        }
      }
      if (replayed.snapshot.tick !== continued.snapshot.tick
        || replayed.snapshot.completedSeconds !== continued.snapshot.completedSeconds
        || replayed.report.revision.revision !== continued.report.revision.revision) {
        throw Error('Checkpoint continuation time or revision diverged');
      }
      session.dispose(); session = null;
      session = requireOk(await startExteriorMpmSession3d(gpuContext,
        { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024), 'Small-time session');
      const tiny = requireOk(await session.advanceFrame(0.000001, 16), 'Sub-quantum frame');
      const tinySnapshot = requireOk(await session.publication.snapshot(), 'Sub-quantum snapshot');
      if (tiny.steps.length !== 0 || tiny.encodedSeconds !== 0
        || Math.abs(tiny.returnedSeconds - 0.000001) > 1e-15
        || tinySnapshot.backendState.values.debtSeconds !== tiny.returnedSeconds
        || tinySnapshot.tick !== 0) throw Error('Sub-quantum time was not retained');
      session.dispose(); session = null;
      const runCadence = async (fps, frames) => {
        session = requireOk(await startExteriorMpmSession3d(gpuContext,
          { kind: 'checkpoint', snapshot: next }, params, shaders, 16 * 1024 * 1024), 'Cadence session');
        let last = null, steps = 0;
        for (let frame = 0; frame < frames; frame++) {
          last = requireOk(await session.advanceFrame(1 / fps, 16), 'Cadence frame');
          if (last.stop) throw Error(`Cadence stopped: ${last.stop.detail}`);
          steps += last.steps.length;
        }
        const snapshot = requireOk(await session.publication.snapshot(), 'Cadence snapshot');
        session.dispose(); session = null;
        return { snapshot, frames, steps, last };
      };
      const at60 = await runCadence(60, 6), at120 = await runCadence(120, 12);
      let cadenceChannels = 0;
      for (const channel of Object.keys(at60.snapshot.channels)) {
        const expected = new Uint8Array(at60.snapshot.channels[channel].bytes);
        const actual = new Uint8Array(at120.snapshot.channels[channel].bytes);
        if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
          throw Error(`60/120 Hz physical channels diverged in ${channel}`);
        }
        cadenceChannels++;
      }
      if (at60.snapshot.tick !== at120.snapshot.tick
        || Math.abs(at60.snapshot.completedSeconds - at120.snapshot.completedSeconds) > 1e-12
        || Math.abs(at60.last.returnedSeconds - at120.last.returnedSeconds) > 1e-12) {
        throw Error('60/120 Hz simulated time diverged');
      }
      const runImpulseCase = async (commands, seconds = 0.003, maxSubsteps = 1) => {
        session = requireOk(await startExteriorMpmSession3d(gpuContext,
          { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024), 'Impulse session');
        const frame = requireOk(await session.advanceFrame(seconds, maxSubsteps,
          { sourceEpoch: initial.revision, commands }), 'Impulse frame');
        const snapshot = requireOk(await session.publication.snapshot(), 'Impulse snapshot');
        session.dispose(); session = null;
        const particleMasses = new Float32Array(snapshot.channels.mass.bytes);
        const particleVelocities = new Float32Array(snapshot.channels.velocity.bytes);
        const massKg = Array.from(particleMasses).reduce((sum, value) => sum + value, 0);
        const momentumY = Array.from(particleMasses)
          .reduce((sum, value, index) => sum + value * particleVelocities[index * 4 + 1], 0);
        return { frame, snapshot, massKg, momentumY };
      };
      const command = { kind: 'impulse', centerMetres: [1.15, 1.15, 1.15],
        radiusMetres: 0.3, deltaVelocityMPerSecond: [0, 2, 0] };
      session = requireOk(await startExteriorMpmSession3d(gpuContext,
        { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024), 'Rejected impulse session');
      const invalid = await session.advanceFrame(0.003, 1,
        { sourceEpoch: initial.revision, commands: [{ ...command, radiusMetres: 0 }] });
      const afterInvalid = requireOk(await session.publication.snapshot(), 'Rejected impulse snapshot');
      if (invalid.ok || invalid.code !== 'invalid-input'
        || afterInvalid.tick !== initial.tick
        || afterInvalid.revision.revision !== initial.revision.revision
        || afterInvalid.backendState.values.debtSeconds !== initial.backendState.values.debtSeconds) {
        throw Error('Rejected impulse changed published time or state');
      }
      session.dispose(); session = null;
      session = requireOk(await startExteriorMpmSession3d(gpuContext,
        { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024), 'Deferred impulse session');
      const deferred = requireOk(await session.advanceFrame(0.000001, 16,
        { sourceEpoch: initial.revision, commands: [command] }), 'Sub-quantum impulse frame');
      const resubmitted = requireOk(await session.advanceFrame(0.003, 1,
        { sourceEpoch: initial.revision, commands: [command] }), 'Resubmitted impulse frame');
      if (deferred.steps.length !== 0 || deferred.consumedCommands !== 0
        || resubmitted.steps.length !== 1 || resubmitted.consumedCommands !== 1) {
        throw Error('Sub-quantum command consumption disagrees with published steps');
      }
      session.dispose(); session = null;
      const control = await runImpulseCase([]);
      const pushed = await runImpulseCase([command]);
      const multiStep = await runImpulseCase([command], 0.006, 4);
      const momentumGainY = pushed.momentumY - control.momentumY;
      const commandedImpulseY = pushed.frame.externalImpulseKgMPerSecond[1];
      const impulseClosureErrorY = momentumGainY - commandedImpulseY;
      if (control.frame.consumedCommands !== 0 || pushed.frame.consumedCommands !== 1
        || control.frame.steps.length !== 1 || pushed.frame.steps.length !== 1
        || !(commandedImpulseY > 0) || !(momentumGainY > 0)
        || Math.abs(impulseClosureErrorY) > 1e-5 * commandedImpulseY
        || multiStep.frame.steps.length < 2 || multiStep.frame.consumedCommands !== 1
        || Math.abs(pushed.massKg - control.massKg) > 1e-7
        || pushed.snapshot.liveCount !== control.snapshot.liveCount
        || pushed.snapshot.tick !== control.snapshot.tick
        || Math.abs(pushed.frame.encodedSeconds - control.frame.encodedSeconds) > 1e-12) {
        throw Error(`Impulse did not produce a published water response: ${JSON.stringify({
          commandedImpulseY, momentumGainY, control: control.frame, pushed: pushed.frame })}`);
      }
      const shared = requireOk(GpuSubmissionOwner.create(device, gpuContext.deviceGeneration), 'Shared submission owner');
      let externalMatchingChannels = 0, graphMatchingChannels = 0;
      let graphFieldMatchingVoxels = 0, graphFieldRelativeVolumeError = null;
      let graphSurfaceTriangleCount = 0, graphSurfaceEdgeCount = 0;
      let graphSurfaceRelativeVolumeError = null, graphSurfaceIsoDensity = null;
      let graphSurfaceCpuMs = null;
      let graphFieldLogicalBytes = null, referenceFieldLogicalBytes = null;
      let twoStepBatch = null, physicalRecovery = null, resourceRetention = null, gpuLeaseRetention = null, timeOnlyFrame = null, stagedLifecycle = null, backendContract = null;
      try {
        session = requireOk(await startExteriorMpmSession3d(gpuContext,
          { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024,
          undefined, shared), 'Shared-owner impulse session');
        const sharedEncoder = device.createCommandEncoder();
        const externalTx = requireOk(session.publication.encodeOneStep(sharedEncoder, 0.003, {}, [command]),
          'External impulse encoding');
        const candidate = requireOk(externalTx.acquireEncodedParticles(), 'External candidate lease');
        requireOk(candidate.read(), 'External candidate GPU channels');
        candidate.release();
        requireOk(externalTx.prepareExternalSubmission(), 'External submission preparation');
        const sharedTicket = requireOk(shared.submit(sharedEncoder), 'Shared runtime ticket');
        const externalReport = requireOk(await externalTx.submit(sharedTicket), 'External impulse publication');
        const externalSnapshot = requireOk(await session.publication.snapshot(), 'External impulse snapshot');
        if (externalReport.consumedCommands !== 1 || externalSnapshot.tick !== pushed.snapshot.tick
          || Math.abs(externalSnapshot.completedSeconds - pushed.snapshot.completedSeconds) > 1e-12) {
          throw Error('Shared-runtime ticket changed command or simulated time');
        }
        for (const channel of Object.keys(pushed.snapshot.channels)) {
          const expected = new Uint8Array(pushed.snapshot.channels[channel].bytes);
          const actual = new Uint8Array(externalSnapshot.channels[channel].bytes);
          if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
            throw Error(`Shared-runtime ticket changed particle channel ${channel}`);
          }
          externalMatchingChannels++;
        }
        session.dispose(); session = null;
        const pool = new ResourcePool(device, { residentBytes: 1024 * 1024, peakBytes: 1024 * 1024 });
        let graphField = null, referenceField = null;
        let graphReadback = null, referenceReadback = null, fieldLease = null;
        try {
          session = requireOk(await startExteriorMpmSession3d(gpuContext,
            { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024,
            undefined, shared), 'Frame-graph impulse session');
          const fieldGrid = { originMetres: [0.8, 0.8, 0.8], dimensions: [32, 32, 32],
            voxelSizeMetres: 0.025, supportRadiusMetres: 0.12 };
          graphField = requireOk(await createExteriorVolumeField3d(device, fieldGrid, 8,
            1024 * 1024, volumeFieldShader, { externalTargetOnly: true }),
          'Frame-graph volume encoder');
          referenceField = requireOk(await createExteriorVolumeField3d(device, fieldGrid, 8,
            1024 * 1024, volumeFieldShader), 'Reference volume field');
          graphFieldLogicalBytes = graphField.logicalBytes;
          referenceFieldLogicalBytes = referenceField.logicalBytes;
          const readbackBytes = 256 * 32 * 32;
          graphReadback = device.createBuffer({ size: readbackBytes,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          referenceReadback = device.createBuffer({ size: readbackBytes,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          let graphTx = null, graphEncoder = null;
          const graph = requireOk(new FrameGraph({
            resources: [{ id: 'water', kind: 'buffer' },
              { id: 'volume', kind: 'transient-texture', descriptor: {
                size: [32, 32, 32], dimension: '3d', format: 'r32float',
                usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING
                  | GPUTextureUsage.COPY_SRC } }],
            passes: [{ id: 'water-step', profileLabel: 'water-step', reads: [], writes: ['water'],
              encode: ({ encoder }) => {
                graphEncoder = encoder;
                graphTx = requireOk(session.publication.encodeOneStep(encoder, 0.003, {}, [command]),
                  'Frame-graph impulse encoding');
              } },
            { id: 'volume-from-water', profileLabel: 'volume-from-water',
              reads: ['water'], writes: ['volume'], encode: ({ encoder, textures }) => {
                const candidate = requireOk(graphTx.acquireEncodedPacked(), 'Frame-graph candidate');
                try { requireOk(graphField.encode(encoder,
                  requireOk(candidate.read(), 'Frame-graph candidate buffer').buffer,
                  textures.get('volume')), 'Frame-graph volume encoding'); }
                finally { candidate.release(); }
              } }],
          }).compile(['volume']), 'Frame-graph plan');
          const executor = new FrameGraphExecutor(gpuContext, pool, shared);
          const graphSubmission = requireOk(await executor.submit(graph, {
            makeContext: (_device, encoder, textures) => ({ encoder, textures }),
            encodeTail: (_device, encoder, textures) => {
              const candidate = requireOk(graphTx.acquireEncodedPacked(), 'Reference candidate');
              try { requireOk(referenceField.encode(encoder,
                requireOk(candidate.read(), 'Reference candidate buffer').buffer),
              'Reference volume encoding'); }
              finally { candidate.release(); }
              const copy = { width: 32, height: 32, depthOrArrayLayers: 32 };
              const layout = { bytesPerRow: 256, rowsPerImage: 32 };
              encoder.copyTextureToBuffer({ texture: textures.get('volume') },
                { buffer: graphReadback, ...layout }, copy);
              encoder.copyTextureToBuffer({ texture: referenceField.texture },
                { buffer: referenceReadback, ...layout }, copy);
            },
            publication: {
              prepare: encoder => graphTx && graphEncoder === encoder
                ? graphTx.prepareExternalSubmission()
                : { ok: false, code: 'faulted', detail: 'Frame-graph transaction is missing' },
              abort: reason => {
                if (!graphTx) return;
                const failed = graphTx.failExternalSubmission(reason);
                if (!failed.ok && failed.code === 'stale') graphTx.cancel();
              },
            },
          }), 'Frame-graph submission');
          const graphReport = requireOk(await graphTx.submit(graphSubmission.ticket),
            'Frame-graph impulse publication');
          fieldLease = requireOk(await graphSubmission.completed, 'Frame-graph fence').get('volume');
          if (!fieldLease || requireOk(fieldLease.read(), 'Frame-graph output texture') === referenceField.texture) {
            throw Error('Frame-graph volume output was not retained');
          }
          const graphSnapshot = requireOk(await session.publication.snapshot(), 'Frame-graph impulse snapshot');
          if (graphReport.consumedCommands !== 1 || graphSnapshot.tick !== pushed.snapshot.tick
            || Math.abs(graphSnapshot.completedSeconds - pushed.snapshot.completedSeconds) > 1e-12) {
            throw Error('Frame graph changed command or simulated time');
          }
          for (const channel of Object.keys(pushed.snapshot.channels)) {
            const expected = new Uint8Array(pushed.snapshot.channels[channel].bytes);
            const actual = new Uint8Array(graphSnapshot.channels[channel].bytes);
            if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
              throw Error(`Frame graph changed particle channel ${channel}`);
            }
            graphMatchingChannels++;
          }
          await Promise.all([graphReadback.mapAsync(GPUMapMode.READ),
            referenceReadback.mapAsync(GPUMapMode.READ)]);
          try {
            const actual = new DataView(graphReadback.getMappedRange());
            const expected = new DataView(referenceReadback.getMappedRange());
            const fieldValues = new Float32Array(32 ** 3);
            let fieldIntegral = 0;
            for (let z = 0; z < 32; z++) for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
              const offset = (z * 32 + y) * 256 + x * 4;
              if (actual.getUint32(offset, true) !== expected.getUint32(offset, true)) {
                throw Error(`Frame-graph volume diverged at ${x},${y},${z}`);
              }
              const density = actual.getFloat32(offset, true);
              if (!Number.isFinite(density) || density < 0) throw Error('Invalid physical volume density');
              fieldValues[(z * 32 + y) * 32 + x] = density;
              fieldIntegral += density * fieldGrid.voxelSizeMetres ** 3;
              graphFieldMatchingVoxels++;
            }
            const restVolumes = new Float32Array(graphSnapshot.channels.restVolume.bytes);
            const j = new Float32Array(graphSnapshot.channels.j.bytes);
            const physicalVolume = Array.from(restVolumes).reduce((sum, value, index) => sum + value * j[index], 0);
            graphFieldRelativeVolumeError = Math.abs(fieldIntegral - physicalVolume) / physicalVolume;
            if (graphFieldRelativeVolumeError > 1e-3) {
              throw Error(`Frame-graph field integral differs from simulated volume: ${graphFieldRelativeVolumeError}`);
            }
            const extractionStarted = performance.now();
            const surface = requireOk(extractDensityIsosurface3d(fieldGrid, fieldValues, physicalVolume),
              'Physical density isosurface');
            graphSurfaceCpuMs = performance.now() - extractionStarted;
            graphSurfaceIsoDensity = surface.isoDensity;
            graphSurfaceTriangleCount = surface.triangleCount;
            graphSurfaceEdgeCount = surface.edgeCount;
            graphSurfaceRelativeVolumeError = Math.abs(surface.meshVolumeCubicMetres - physicalVolume)
              / physicalVolume;
          } finally { graphReadback.unmap(); referenceReadback.unmap(); }
          fieldLease.release(); fieldLease = null;
          if (pool.stats().activeLeases !== 0) throw Error('Frame-graph volume lease was not released');
          session.dispose(); session = null;
        } finally {
          fieldLease?.release();
          graphReadback?.destroy(); referenceReadback?.destroy();
          graphField?.dispose(); referenceField?.dispose(); pool.dispose();
        }
        let retainedSession = null, retainedSubmissions = null;
        try {
          retainedSubmissions = requireOk(GpuSubmissionOwner.create(device, gpuContext.deviceGeneration),
            'Resource-retention shared tickets');
          retainedSession = requireOk(await startExteriorMpmSession3d(gpuContext,
            { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024,
            undefined, retainedSubmissions), 'Resource-retention session');
          const retainedOwner = retainedSession.publication;
          const retainedEncoder = device.createCommandEncoder();
          const retainedTx = requireOk(retainedOwner.encodeOneStep(retainedEncoder, 0.003),
            'Resource-retention encoded step');
          requireOk(retainedTx.prepareExternalSubmission(), 'Resource-retention preparation');
          const retainedTicket = requireOk(retainedSubmissions.submit(retainedEncoder),
            'Resource-retention ticket');
          retainedSession.dispose(); retainedSession = null;
          const disposedAfterFence = await retainedTx.submit(retainedTicket);
          if (disposedAfterFence.ok || disposedAfterFence.code !== 'disposed'
            || retainedOwner.revision.revision !== initial.revision.revision) {
            throw Error(`Disposal in the ticket window changed publication: ${JSON.stringify(disposedAfterFence)}`);
          }
          resourceRetention = { resultCode: disposedAfterFence.code,
            publishedRevision: retainedOwner.revision.revision,
            disposalBeforeSettlement: true };
        } finally { retainedSession?.dispose(); retainedSubmissions?.dispose(); }
        let leaseSession = null, leaseSubmissions = null, sourceLease = null, sourceReadback = null;
        try {
          leaseSubmissions = requireOk(GpuSubmissionOwner.create(device, gpuContext.deviceGeneration),
            'Published-lease shared tickets');
          leaseSession = requireOk(await startExteriorMpmSession3d(gpuContext,
            { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024,
            undefined, leaseSubmissions), 'Published-lease session');
          sourceLease = requireOk(leaseSession.publication.acquirePublishedPacked(),
            'Published GPU source lease');
          const sourceView = requireOk(sourceLease.read(), 'Published GPU source view');
          sourceReadback = device.createBuffer({ size: sourceView.byteLength,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          const leaseEncoder = device.createCommandEncoder();
          leaseEncoder.copyBufferToBuffer(sourceView.buffer, 0, sourceReadback, 0, sourceView.byteLength);
          const leaseTicket = requireOk(leaseSubmissions.submit(leaseEncoder), 'Published-lease ticket');
          leaseSession.dispose(); leaseSession = null;
          if (sourceLease.read().code !== 'disposed') throw Error('Disposed GPU source lease stayed readable');
          requireOk(await leaseTicket.completed, 'Published-lease GPU fence');
          await sourceReadback.mapAsync(GPUMapMode.READ);
          const actual = new Uint8Array(sourceReadback.getMappedRange());
          const expectedPacked = requireOk(restoreExteriorMpm3d(initial, params),
            'Published-lease reference').packed;
          const expected = new Uint8Array(expectedPacked.buffer,
            expectedPacked.byteOffset, expectedPacked.byteLength);
          if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
            throw Error('Published GPU source was destroyed or changed before the consumer fence');
          }
          gpuLeaseRetention = { copiedBytes: actual.length, matchingSourceBytes: true,
            disposalBeforeConsumerFence: true };
          sourceReadback.unmap();
          sourceLease.release(); sourceLease = null;
        } finally {
          sourceLease?.release(); leaseSession?.dispose(); leaseSubmissions?.dispose();
          sourceReadback?.destroy();
        }
        let timeSession = null, timeSubmissions = null, timeReadback = null;
        try {
          timeSubmissions = requireOk(GpuSubmissionOwner.create(device, gpuContext.deviceGeneration),
            'Zero-substep shared tickets');
          timeSession = requireOk(await startExteriorMpmSession3d(gpuContext,
            { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024,
            undefined, timeSubmissions), 'Zero-substep session');
          const owner = timeSession.publication;
          const timeEncoder = device.createCommandEncoder();
          const timeTx = requireOk(timeSession.encodeFrame(timeEncoder,
            { kind: 'advance', seconds: 0.0001 },
            { sourceEpoch: owner.revision, commands: [] }), 'Zero-substep frame encoding');
          const encodedLease = requireOk(timeTx.acquireEncodedPacked(),
            'Zero-substep encoded source');
          const encodedView = requireOk(encodedLease.read(), 'Zero-substep source view');
          timeReadback = device.createBuffer({ size: encodedView.byteLength,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          timeEncoder.copyBufferToBuffer(encodedView.buffer, 0, timeReadback, 0,
            encodedView.byteLength);
          encodedLease.release();
          requireOk(timeTx.prepareExternalSubmission(), 'Zero-substep external preparation');
          const timeTicket = requireOk(timeSubmissions.submit(timeEncoder),
            'Zero-substep external ticket');
          if (owner.revision.revision !== initial.revision.revision) {
            throw Error('Zero-substep frame published before its GPU fence');
          }
          const report = requireOk(await timeTx.submit(timeTicket), 'Zero-substep publication');
          await timeReadback.mapAsync(GPUMapMode.READ);
          const actual = new Uint8Array(timeReadback.getMappedRange());
          const expectedPacked = requireOk(restoreExteriorMpm3d(initial, params),
            'Zero-substep reference').packed;
          const expected = new Uint8Array(expectedPacked.buffer,
            expectedPacked.byteOffset, expectedPacked.byteLength);
          if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
            throw Error('Zero-substep frame changed its physical source buffer');
          }
          const copiedBytes = actual.length;
          timeReadback.unmap();
          const checkpoint = requireOk(await owner.snapshot(), 'Zero-substep checkpoint');
          if (report.substeps !== 0 || report.encodedSeconds !== 0 || report.tick !== initial.tick
            || report.revision.revision !== initial.revision.revision + 1
            || checkpoint.backendState.values.debtSeconds !== 0.0001
            || checkpoint.completedSeconds !== initial.completedSeconds) {
            throw Error('Zero-substep frame did not preserve its time debt and physical state');
          }
          const nextEncoder = device.createCommandEncoder();
          const nextTx = requireOk(timeSession.encodeFrame(nextEncoder,
            { kind: 'advance', seconds: 0.003 },
            { sourceEpoch: owner.revision, commands: [] }),
          'Physical frame after zero-substep frame');
          const nextTicket = requireOk(nextTx.issueTicket(), 'Physical-step ticket after time debt');
          const nextReport = requireOk(await nextTx.submit(nextTicket),
            'Physical publication after time debt');
          if (nextReport.tick !== initial.tick + 1
            || Math.abs(nextReport.requestedSeconds - 0.0031) > 1e-12) {
            throw Error('Next physical step did not consume accumulated time');
          }
          const staleEpoch = { ...owner.revision, epoch: owner.revision.epoch + 1 };
          const stale = timeSession.encodeFrame(device.createCommandEncoder(),
            { kind: 'single-step' }, { sourceEpoch: staleEpoch, commands: [] });
          if (stale.ok || stale.code !== 'stale') throw Error('Frame accepted stale-epoch commands');
          const singleEncoder = device.createCommandEncoder();
          const singleTx = requireOk(timeSession.encodeFrame(singleEncoder,
            { kind: 'single-step' }, { sourceEpoch: owner.revision, commands: [] }),
          'Single-step frame encoding');
          if (singleTx.plan.substeps !== 1) throw Error('Single-step request encoded no physical step');
          const singleTicket = requireOk(singleTx.issueTicket(), 'Single-step frame ticket');
          const singleReport = requireOk(await singleTx.submit(singleTicket),
            'Single-step frame publication');
          if (singleReport.tick !== initial.tick + 2 || singleReport.substeps !== 1) {
            throw Error('Single-step frame did not publish exactly one physical tick');
          }
          timeOnlyFrame = { copiedBytes, matchingSourceBytes: true,
            debtSeconds: checkpoint.backendState.values.debtSeconds,
            zeroStepRevision: report.revision.revision, nextPhysicalTick: nextReport.tick,
            nextRequestedSeconds: nextReport.requestedSeconds,
            singleStepTick: singleReport.tick, staleEpochRejected: true };
        } finally {
          timeSession?.dispose(); timeSubmissions?.dispose(); timeReadback?.destroy();
        }
        let lifecycleOwner = null;
        try {
          lifecycleOwner = requireOk(await ExteriorMpmSessionOwner3d.start(gpuContext,
            { kind: 'scene', scene, targetSpacingMetres: 0.05, grid, limits,
              revision: { ownerId: 'rf23-staged-lifecycle-metal', deviceGeneration: 1,
                epoch: 0, revision: 0, allocationGeneration: 0 } },
            params, shaders, 16 * 1024 * 1024, 32 * 1024 * 1024),
          'Staged lifecycle owner');
          const baselineRevision = lifecycleOwner.revision;
          const sourceLease = requireOk(lifecycleOwner.acquireParticles(),
            'Staged lifecycle source lease');
          const busyReset = await lifecycleOwner.reset(scene);
          if (busyReset.ok || busyReset.code !== 'busy') {
            throw Error('Reset replaced a borrowed GPU source');
          }
          sourceLease.release();
          const lifecycleEncoder = device.createCommandEncoder();
          const lifecycleTx = requireOk(lifecycleOwner.encodeFrame(lifecycleEncoder,
            { kind: 'advance', seconds: 0.003 },
            { sourceEpoch: lifecycleOwner.revision, commands: [] }),
          'Lifecycle frame encoding');
          const lifecycleTicket = requireOk(lifecycleTx.issueTicket(), 'Lifecycle frame ticket');
          const pendingFrame = lifecycleTx.submit(lifecycleTicket);
          const pendingReset = await lifecycleOwner.reset(scene);
          if (pendingReset.ok || pendingReset.code !== 'busy') {
            throw Error('Reset replaced an in-flight GPU candidate');
          }
          requireOk(await pendingFrame, 'Lifecycle frame publication');
          const beforeReset = requireOk(await lifecycleOwner.snapshot(), 'Snapshot before reset');
          const staleReset = await lifecycleOwner.reset(scene, { expected: baselineRevision });
          if (staleReset.ok || staleReset.code !== 'stale') {
            throw Error('Reset ignored the expected revision');
          }
          const invalidReset = await lifecycleOwner.reset({ ...scene, initialFluidRegions: [] });
          if (invalidReset.ok || lifecycleOwner.revision.revision !== beforeReset.revision.revision) {
            throw Error('Rejected reset changed the accepted source');
          }
          const resetRevision = requireOk(await lifecycleOwner.reset(scene,
            { expected: beforeReset.revision }), 'Staged reset');
          const resetSnapshot = requireOk(await lifecycleOwner.snapshot(), 'Snapshot after reset');
          if (resetRevision.epoch !== 1 || resetRevision.revision !== 2
            || resetRevision.allocationGeneration !== 1 || resetSnapshot.tick !== 0
            || resetSnapshot.liveCount !== beforeReset.liveCount) {
            throw Error('Reset did not publish a clean new epoch');
          }
          const restoredRevision = requireOk(await lifecycleOwner.restore(beforeReset,
            { expected: resetRevision }), 'Staged restore');
          const restoredSnapshot = requireOk(await lifecycleOwner.snapshot(), 'Snapshot after restore');
          if (restoredRevision.epoch !== 2 || restoredRevision.revision !== 3
            || restoredRevision.allocationGeneration !== 2
            || restoredSnapshot.tick !== beforeReset.tick
            || restoredSnapshot.completedSeconds !== beforeReset.completedSeconds) {
            throw Error('Restore did not publish its own epoch and saved clock');
          }
          let matchingChannels = 0;
          for (const channel of Object.keys(beforeReset.channels)) {
            const expected = new Uint8Array(beforeReset.channels[channel].bytes);
            const actual = new Uint8Array(restoredSnapshot.channels[channel].bytes);
            if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
              throw Error(`Staged restore changed physical channel ${channel}`);
            }
            matchingChannels++;
          }
          stagedLifecycle = { borrowedResetCode: busyReset.code,
            pendingResetCode: pendingReset.code, staleResetCode: staleReset.code,
            resetEpoch: resetRevision.epoch, restoredEpoch: restoredRevision.epoch,
            restoredTick: restoredSnapshot.tick, matchingChannels,
            transitionBudgetBytes: 32 * 1024 * 1024 };
        } finally { lifecycleOwner?.dispose(); }
        let tightOwner = null;
        try {
          tightOwner = requireOk(await ExteriorMpmSessionOwner3d.start(gpuContext,
            { kind: 'scene', scene, targetSpacingMetres: 0.05, grid, limits,
              revision: { ownerId: 'rf23-tight-transition-metal', deviceGeneration: 1,
                epoch: 0, revision: 0, allocationGeneration: 0 } },
            params, shaders, 16 * 1024 * 1024, 16 * 1024 * 1024),
          'Tight transition owner');
          const before = tightOwner.revision;
          const refused = await tightOwner.reset(scene);
          if (refused.ok || refused.code !== 'budget'
            || tightOwner.revision.revision !== before.revision) {
            throw Error('Transition budget did not protect the source before allocation');
          }
          stagedLifecycle.transitionBudgetRefusal = refused.code;
        } finally { tightOwner?.dispose(); }
        let backendTickets = null, backend = null;
        try {
          backendTickets = requireOk(GpuSubmissionOwner.create(device, gpuContext.deviceGeneration),
            'Backend-v2 shared tickets');
          backend = new ExteriorMpmBackendV2(params,
            { ownerId: 'rf23-backend-v2-metal', targetSpacingMetres: 0.05,
              grid, limits, shaders }, backendTickets);
          const contractContext = { device, deviceGeneration: gpuContext.deviceGeneration,
            features: device.features, limits: device.limits, qualification: 'unqualified' };
          const tier = { capacity: 8, maxSubstepsPerFrame: 1,
            residentBudgetBytes: 16 * 1024 * 1024,
            transitionBudgetBytes: 32 * 1024 * 1024 };
          const initialized = requireOk(await backend.init(contractContext, scene, tier),
            'Backend-v2 initialization');
          if (backend.stats().status !== 'current' || backend.stats().tick !== 0) {
            throw Error('Backend-v2 startup stats are not current');
          }
          const gridLease = requireOk(backend.acquireGrid(), 'Backend-v2 grid lease');
          if (requireOk(gridLease.read(), 'Backend-v2 null grid') !== null) {
            throw Error('Fixed pilot advertised an unpublished MPM grid');
          }
          const held = backend.encodeFrame(device.createCommandEncoder(),
            { kind: 'advance', seconds: 0.003 },
            { sourceEpoch: initialized, commands: [] });
          if (held.ok || held.code !== 'busy') throw Error('Grid lease did not guard published source');
          gridLease.release();
          const growth = await backend.setCapacity(9);
          if (growth.ok || growth.code !== 'unsupported') {
            throw Error('Fixed-slot backend claimed hot capacity growth');
          }
          const unchanged = requireOk(await backend.setCapacity(8), 'Unchanged backend capacity');
          if (unchanged.effective !== 8 || unchanged.revision.revision !== 0) {
            throw Error('No-op capacity report changed the source');
          }
          const timeEncoder = device.createCommandEncoder();
          const timeTx = requireOk(backend.encodeFrame(timeEncoder,
            { kind: 'advance', seconds: 0.0001 },
            { sourceEpoch: backend.stats().revision, commands: [] }),
          'Backend-v2 time-only frame');
          requireOk(timeTx.prepareExternalSubmission(), 'Backend-v2 external preparation');
          const timeTicket = requireOk(backendTickets.submit(timeEncoder),
            'Backend-v2 external GPU ticket');
          if (backend.stats().status !== 'pending') {
            throw Error('Backend-v2 promoted an in-flight frame to current');
          }
          const timeReport = requireOk(await timeTx.submit(timeTicket),
            'Backend-v2 time-only publication');
          if (timeReport.tick !== 0 || timeReport.revision.revision !== 1
            || timeReport.returnedSeconds !== 0.0001) {
            throw Error('Backend-v2 time-only report is inconsistent');
          }
          const stepEncoder = device.createCommandEncoder();
          const stepTx = requireOk(backend.encodeFrame(stepEncoder,
            { kind: 'single-step' },
            { sourceEpoch: backend.stats().revision, commands: [] }),
          'Backend-v2 physical frame');
          const stepCandidate = requireOk(stepTx.acquireEncodedParticles(),
            'Backend-v2 physical candidate');
          if (requireOk(stepCandidate.read(), 'Backend-v2 candidate view').publication !== 'encoded') {
            throw Error('Backend-v2 frame did not expose its encoded particles');
          }
          stepCandidate.release();
          const stepTicket = requireOk(stepTx.issueTicket(), 'Backend-v2 physical ticket');
          const stepReport = requireOk(await stepTx.submit(stepTicket),
            'Backend-v2 physical publication');
          const beforeReset = requireOk(await backend.snapshot(), 'Backend-v2 checkpoint');
          if (stepReport.tick !== 1 || beforeReset.tick !== 1) {
            throw Error('Backend-v2 physical step did not advance once');
          }
          const reset = requireOk(await backend.reset(scene, { expected: beforeReset.revision }),
            'Backend-v2 reset');
          const restored = requireOk(await backend.restore(beforeReset, { expected: reset }),
            'Backend-v2 restore');
          const afterRestore = requireOk(await backend.snapshot(), 'Backend-v2 restored checkpoint');
          let matchingChannels = 0;
          for (const channel of Object.keys(beforeReset.channels)) {
            const expected = new Uint8Array(beforeReset.channels[channel].bytes);
            const actual = new Uint8Array(afterRestore.channels[channel].bytes);
            if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
              throw Error(`Backend-v2 restore changed channel ${channel}`);
            }
            matchingChannels++;
          }
          if (restored.epoch !== 2 || afterRestore.tick !== 1) {
            throw Error('Backend-v2 restore did not preserve saved clock in a new epoch');
          }
          backendContract = { contractVersion: backend.contractVersion,
            initialCapacity: unchanged.effective, growthRefusal: growth.code,
            timeOnlyRevision: timeReport.revision.revision,
            physicalTick: stepReport.tick, restoredEpoch: restored.epoch,
            matchingChannels, sharedTicket: true };
        } finally { backend?.dispose(); backendTickets?.dispose(); }
        let recoverySession = null, poison = null;
        try {
          recoverySession = requireOk(await startExteriorMpmSession3d(gpuContext,
            { kind: 'checkpoint', snapshot: initial }, params, shaders, 16 * 1024 * 1024),
          'Physical-rejection recovery session');
          const owner = recoverySession.publication;
          requireOk(owner.accrueTime(0.003), 'Retained time debt before physical rejection');
          const beforeReject = requireOk(await owner.snapshot(), 'Physical-rejection source snapshot');
          const corruptEncoder = device.createCommandEncoder();
          const corruptTx = requireOk(owner.encodeOneStep(corruptEncoder, 0), 'Physical-rejection step');
          const candidateLease = requireOk(corruptTx.acquireEncodedPacked(), 'Physical-rejection candidate');
          const candidateBuffer = requireOk(candidateLease.read(), 'Physical-rejection candidate view').buffer;
          candidateLease.release();
          poison = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_SRC,
            mappedAtCreation: true });
          new Uint32Array(poison.getMappedRange())[0] = 0x7fc00000;
          poison.unmap();
          corruptEncoder.copyBufferToBuffer(poison, 0, candidateBuffer, 0, 4);
          const corruptTicket = requireOk(corruptTx.issueTicket(), 'Physical-rejection ticket');
          const rejectedCandidate = await corruptTx.submit(corruptTicket);
          if (rejectedCandidate.ok || rejectedCandidate.code !== 'invalid-input') {
            throw Error(`Physical rejection did not refuse the poisoned candidate: ${JSON.stringify(rejectedCandidate)}`);
          }
          const afterReject = requireOk(await owner.snapshot(), 'Retained snapshot after physical rejection');
          let unchangedChannels = 0;
          for (const channel of Object.keys(beforeReject.channels)) {
            const expected = new Uint8Array(beforeReject.channels[channel].bytes);
            const actual = new Uint8Array(afterReject.channels[channel].bytes);
            if (actual.length !== expected.length || actual.some((value, index) => value !== expected[index])) {
              throw Error(`Physical rejection changed source channel ${channel}`);
            }
            unchangedChannels++;
          }
          if (afterReject.revision.revision !== beforeReject.revision.revision
            || afterReject.tick !== beforeReject.tick
            || afterReject.backendState.values.debtSeconds !== beforeReject.backendState.values.debtSeconds) {
            throw Error('Physical rejection changed source revision, tick or debt');
          }
          const retryEncoder = device.createCommandEncoder();
          const retryTx = requireOk(owner.encodeOneStep(retryEncoder, 0), 'Physical-rejection retry');
          const retryTicket = requireOk(retryTx.issueTicket(), 'Physical-rejection retry ticket');
          const retryReport = requireOk(await retryTx.submit(retryTicket), 'Physical-rejection retry report');
          if (retryReport.revision.revision !== beforeReject.revision.revision + 1
            || retryReport.tick !== beforeReject.tick + 1) {
            throw Error('Physical-rejection retry did not publish one physical step');
          }
          physicalRecovery = { rejectedCode: rejectedCandidate.code, unchangedChannels,
            retainedDebtSeconds: afterReject.backendState.values.debtSeconds,
            retryRevision: retryReport.revision.revision, retryTick: retryReport.tick };
        } finally { recoverySession?.dispose(); poison?.destroy(); }
        const restored = requireOk(restoreExteriorMpm3d(initial, params), 'Two-step seed');
        const uniformBound = requireOk(mpm3dFixedSlotBatchBound(scene, grid,
          restored.particles, limits), 'Fixed-slot two-step stability bound');
        const batchDt = Math.fround(0.001);
        const bound = requireOk(mpm3dStabilityBound(scene, grid, restored.particles, limits),
          'Two-step stability bound');
        if (!(batchDt > 0) || batchDt > bound.stabilityDtSeconds) {
          throw Error('Two-step probe exceeds initial stability bound');
        }
        const packet = requireOk(packExteriorMpm3d(scene, params, grid, batchDt,
          restored.particles, limits), 'Two-step packet');
        let reference = null, firstPilot = null, secondPilot = null, batchOwner = null, recoveryOwner = null;
        try {
          reference = requireOk(await createExteriorGpuPilot3d(device, packet, shaders,
            16 * 1024 * 1024, gpuContext.deviceGeneration), 'Sequential reference pilot');
          requireOk(reference.seed(packet, 0), 'Sequential seed');
          const expectedFirst = requireOk(await reference.step(packet, 0), 'Sequential first step');
          const expectedSecond = requireOk(await reference.step(packet, 1), 'Sequential second step');
          if (expectedFirst.status !== 0 || expectedSecond.status !== 0) {
            throw Error(`Sequential two-step status ${expectedFirst.status}/${expectedSecond.status}`);
          }
          reference.dispose(); reference = null;
          firstPilot = requireOk(await createExteriorGpuPilot3d(device, packet, shaders,
            16 * 1024 * 1024, gpuContext.deviceGeneration), 'Batched first pilot');
          secondPilot = requireOk(await createExteriorGpuPilot3d(device, packet, shaders,
            16 * 1024 * 1024, gpuContext.deviceGeneration), 'Batched second pilot');
          requireOk(firstPilot.seed(packet, 0), 'Batched seed');
          batchOwner = new DetachedGpuPublication(initial.revision,
            { buffer: requireOk(firstPilot.sourceBuffer(0), 'Batched publication source'),
              value: { tick: initial.tick, debtSeconds: 2 * batchDt } }, shared);
          const encoder = device.createCommandEncoder();
          const firstTx = requireOk(firstPilot.encodeStep(packet, 0, encoder), 'Batched first encoding');
          requireOk(firstTx.sealReadback(), 'Batched first readback tail');
          encoder.copyBufferToBuffer(firstTx.candidateBuffer, 0,
            requireOk(secondPilot.sourceBuffer(0), 'Batched second source'), 0, firstTx.candidateBytes);
          const secondTx = requireOk(secondPilot.encodeStep(packet, 0, encoder), 'Batched second encoding');
          requireOk(secondTx.sealReadback(), 'Batched final readback tail');
          const batchTx = requireOk(batchOwner.begin(encoder, secondTx.candidateBuffer),
            'Detached batch publication');
          requireOk(batchTx.prepareExternalSubmission(), 'Prepare shared two-step ticket');
          requireOk(firstTx.reserveSubmission(), 'Retain first batch pilot');
          requireOk(secondTx.reserveSubmission(), 'Retain final batch pilot');
          const externalTicket = shared.submit(encoder);
          if (!externalTicket.ok) {
            firstTx.abandonSubmission(); secondTx.abandonSubmission();
            batchTx.failExternalSubmission(externalTicket.detail);
            throw Error(`One external ticket for both steps: ${externalTicket.detail}`);
          }
          const ticket = externalTicket.value;
          const [actualFirst, actualSecond] = await Promise.all([
            firstTx.submit(ticket), secondTx.submit(ticket)]);
          const firstResult = requireOk(actualFirst, 'Batched first result');
          const secondResult = requireOk(actualSecond, 'Batched second result');
          const bytesEqual = (left, right) => {
            const a = new Uint8Array(left.buffer), b = new Uint8Array(right.buffer);
            return a.length === b.length && a.every((value, index) => value === b[index]);
          };
          const matchingFirst = bytesEqual(firstResult.candidate, expectedFirst.candidate);
          const matchingSecond = bytesEqual(secondResult.candidate, expectedSecond.candidate);
          if (firstResult.status !== 0 || secondResult.status !== 0
            || !matchingFirst || !matchingSecond) {
            throw Error(`Two-step GPU batch diverged: ${JSON.stringify({
              firstStatus: firstResult.status, secondStatus: secondResult.status,
              matchingFirst, matchingSecond })}`);
          }
          const batchAdmission = requireOk(admitExteriorBatchCandidates3d(initial, params, batchDt,
            [firstResult.candidate, secondResult.candidate]), 'Post-fence batch admission');
          const publishedBatch = requireOk(await batchTx.settle(ticket, () => ({ ok: true,
            value: { tick: initial.tick + 2, debtSeconds: 0 } })), 'Detached batch publication');
          const batchLease = requireOk(batchOwner.acquire(), 'Published batch lease');
          const batchView = requireOk(batchLease.read(), 'Published batch view');
          batchLease.release();
          if (publishedBatch.revision !== initial.revision.revision + 1
            || batchView.buffer !== secondTx.candidateBuffer
            || batchView.value.tick !== initial.tick + 2 || batchView.value.debtSeconds !== 0) {
            throw Error('Detached batch published the wrong buffer, time or revision');
          }
          const retained = requireOk(firstPilot.sourceBuffer(0), 'Recovery source');
          const detached = requireOk(firstPilot.sourceBuffer(1), 'Recovery candidate');
          recoveryOwner = new DetachedGpuPublication(initial.revision,
            { buffer: retained, value: { tick: initial.tick, debtSeconds: 2 * batchDt } }, shared);
          const runRecoveryCopy = async outcome => {
            const copyEncoder = device.createCommandEncoder();
            copyEncoder.copyBufferToBuffer(retained, 0, detached, 0, firstTx.candidateBytes);
            const copyTx = requireOk(recoveryOwner.begin(copyEncoder, detached), 'Recovery encoding');
            const copyTicket = requireOk(copyTx.issueTicket(), 'Recovery ticket');
            return copyTx.settle(copyTicket, () => outcome);
          };
          const rejected = await runRecoveryCopy({ ok: false, code: 'budget',
            detail: 'Synthetic tightened-bound rejection after the real GPU fence' });
          if (rejected.ok || rejected.code !== 'budget'
            || recoveryOwner.revision.revision !== initial.revision.revision) {
            throw Error('Fenced rejection changed the source revision');
          }
          const retainedLease = requireOk(recoveryOwner.acquire(), 'Recovery retained source');
          const retainedView = requireOk(retainedLease.read(), 'Recovery retained view');
          retainedLease.release();
          if (retainedView.buffer !== retained || retainedView.value.debtSeconds !== 2 * batchDt) {
            throw Error('Rejected GPU work changed the retained source or time debt');
          }
          const sourceAfterReject = requireOk(await firstPilot.readSource(0), 'Recovery source bytes');
          const originalBytes = new Uint8Array(packet.transfer.particles.buffer);
          if (sourceAfterReject.length !== originalBytes.length
            || sourceAfterReject.some((value, index) => value !== originalBytes[index])) {
            throw Error('Rejected GPU work changed source bytes');
          }
          const recovered = requireOk(await runRecoveryCopy({ ok: true,
            value: { tick: initial.tick + 2, debtSeconds: 0 } }), 'Recovery retry');
          if (recovered.revision !== initial.revision.revision + 1) {
            throw Error('Recovery retry did not publish exactly one revision');
          }
          const intermediateBound = batchAdmission.preStepStabilityDtSeconds[1];
          const finalBound = batchAdmission.finalStabilityDtSeconds;
          twoStepBatch = { dtSeconds: batchDt, initialStabilityDtSeconds: bound.stabilityDtSeconds,
            fixedSlotStabilityDtSeconds: uniformBound.stabilityDtSeconds,
            intermediateStabilityDtSeconds: intermediateBound, finalStabilityDtSeconds: finalBound,
            checkpointAdmissionAfterFence: true,
            matchingFirst, matchingSecond, firstStatus: firstResult.status,
            secondStatus: secondResult.status, candidateBytes: firstTx.candidateBytes,
            residentBytes: firstPilot.residentBytes + secondPilot.residentBytes,
            submissions: 1, intermediateCpuReadbacks: 0,
            publishedRevision: publishedBatch.revision, publishedTick: batchView.value.tick,
            recovery: { rejectedCode: rejected.code, retainedSourceBytes: sourceAfterReject.length,
              retainedDebtSeconds: retainedView.value.debtSeconds,
              retryRevision: recovered.revision, copySubmissions: 2 } };
        } finally {
          recoveryOwner?.dispose(); batchOwner?.dispose(); reference?.dispose();
          firstPilot?.dispose(); secondPilot?.dispose();
        }
      } finally { shared.dispose(); }
      const canvas = document.createElement('canvas'); canvas.width = 880; canvas.height = 620;
      document.body.append(canvas);
      const draw = canvas.getContext('2d');
      draw.fillStyle = '#101b27'; draw.fillRect(0, 0, 880, 620);
      draw.strokeStyle = '#8ea8b7'; draw.lineWidth = 2;
      draw.strokeRect(130, 80, 620, 430);
      draw.fillStyle = '#56c9ea';
      for (let index = 0; index < next.liveCount; index++) {
        const offset = index * 4;
        const x = 130 + positions[offset] / 2.4 * 620;
        const y = 510 - positions[offset + 1] / 2.4 * 430;
        draw.beginPath(); draw.arc(x, y, 7, 0, Math.PI * 2); draw.fill();
      }
      draw.fillStyle = '#e4f3fa'; draw.font = '20px system-ui';
      draw.fillText(`SceneDoc4 → MPM GPU : ${next.liveCount} particules`, 130, 555);
      draw.font = '16px system-ui';
      draw.fillText(`Masse ${massKg.toFixed(6)} kg · volume ${volumeM3.toFixed(9)} m³`, 130, 584);
      summary = { device: gpuContext.capabilities.info, initial: { count: initial.liveCount,
        massKg: initialMassKg, volumeM3: initialVolumeM3 },
        published: { revision: report.revision, count: next.liveCount, tick: next.tick,
          completedSeconds: next.completedSeconds, massKg, volumeM3,
          ids: [...ids], materials: [...materials], dyes: [...dyes], colorLinear: [...colors.slice(0, 4)] },
        plan: first.step.plan, replay: { matchingChannels: Object.keys(continued.snapshot.channels).length,
          tick: replayed.snapshot.tick, completedSeconds: replayed.snapshot.completedSeconds },
        frameClock: { subQuantumDebtSeconds: tiny.returnedSeconds,
          at60Hz: { frames: at60.frames, steps: at60.steps, tick: at60.snapshot.tick,
            completedSeconds: at60.snapshot.completedSeconds, debtSeconds: at60.last.returnedSeconds },
          at120Hz: { frames: at120.frames, steps: at120.steps, tick: at120.snapshot.tick,
            completedSeconds: at120.snapshot.completedSeconds, debtSeconds: at120.last.returnedSeconds },
          matchingChannels: cadenceChannels },
        impulse: { commandedImpulseY, momentumGainY, impulseClosureErrorY,
          invalidCommandPreservedTime: true,
          controlMomentumY: control.momentumY, pushedMomentumY: pushed.momentumY,
          consumedCommands: pushed.frame.consumedCommands,
          externalWorkJ: pushed.frame.externalWorkJ,
          deferred: { beforeSteps: deferred.steps.length,
            beforeConsumedCommands: deferred.consumedCommands,
            afterSteps: resubmitted.steps.length,
            afterConsumedCommands: resubmitted.consumedCommands },
          multiStep: { steps: multiStep.frame.steps.length,
            consumedCommands: multiStep.frame.consumedCommands },
          externalSubmission: { matchingChannels: externalMatchingChannels,
            frameGraphMatchingChannels: graphMatchingChannels,
            frameGraphFieldMatchingVoxels: graphFieldMatchingVoxels,
            frameGraphFieldRelativeVolumeError: graphFieldRelativeVolumeError,
            frameGraphFieldLogicalBytes: graphFieldLogicalBytes,
            referenceFieldLogicalBytes,
            frameGraphSurfaceTriangles: graphSurfaceTriangleCount,
            frameGraphSurfaceEdges: graphSurfaceEdgeCount,
            frameGraphSurfaceIsoDensity: graphSurfaceIsoDensity,
            frameGraphSurfaceCpuMs: graphSurfaceCpuMs,
            frameGraphSurfaceRelativeVolumeError: graphSurfaceRelativeVolumeError } },
        twoStepBatch, physicalRecovery, resourceRetention, gpuLeaseRetention, timeOnlyFrame, stagedLifecycle, backendContract,
        durationMs: performance.now() - started };
    } catch (error) { failure = error; }
    finally {
      session?.dispose();
      for (let index = 0; index < 3; index++) {
        const error = await device.popErrorScope(); if (error) scopeErrors.push(error.message);
      }
      gpuContext.dispose();
    }
    if (failure) throw Error(`${String(failure)} GPU=${gpuErrors.join(';')} scopes=${scopeErrors.join(';')}`);
    return { ...summary, gpuErrors, scopeErrors };
  });
  assert.equal(result.gpuErrors.length, 0);
  assert.equal(result.scopeErrors.length, 0);
  assert.equal(pageErrors.length, 0);
  assert.ok(result.durationMs <= 60_000, `L1 duration exceeded: ${result.durationMs}`);
  const image = output.replace(/\.json$/, '.png');
  await mkdir(dirname(output), { recursive: true });
  await page.screenshot({ path: image });
  await writeFile(output, JSON.stringify({ ...result, hardware, chromium: browser.version(),
    pageErrors, screenshot: image }, null, 2) + '\n');
  console.log(JSON.stringify({ output, screenshot: image, count: result.published.count,
    massKg: result.published.massKg, volumeM3: result.published.volumeM3,
    durationMs: result.durationMs, gpuErrors: result.gpuErrors.length,
    scopeErrors: result.scopeErrors.length, pageErrors: pageErrors.length }));
} finally {
  await browser.close();
}
