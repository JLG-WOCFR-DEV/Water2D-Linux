#!/usr/bin/env node
// Bounded RF-23 3D SI nodal force comparison on local Chrome/Apple Metal.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output') {
  throw Error('Usage: rf23-radial-grid-gpu.mjs --base http://localhost:4186 --output output/path.json');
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
  const page = await browser.newPage({ viewport: { width: 840, height: 680 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf23-radial-grid', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-23 3D grid force</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf23-radial-grid', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { MpmReference } = await import('/tests/oracles/mpmReference.ts');
    const { params } = await import('/src/next/params/index.ts');
    const { validateSceneDoc4 } = await import('/src/next/scene-v2/codec.ts');
    const { freshPreviewGravityScene } = await import('/src/next/water/previewGravityScene.ts');
    const { packRadialGridForce3d } = await import('/src/next/mpm/radialGridForce3d.ts');
    const { default: shader } = await import('/src/next/mpm/radialGridForce3d.wgsl?raw');
    const require = (condition, message) => { if (!condition) throw Error(message); };
    require(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    require(adapter && !adapter.info?.isFallbackAdapter, 'Hardware GPU unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [], buffers = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const type of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(type);
    const make = (size, usage) => { const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer; };
    try {
      const module = device.createShaderModule({ code: shader, label: 'next.mpm.radial-grid-3d' });
      const messages = (await module.getCompilationInfo()).messages;
      require(!messages.some(message => message.type !== 'info'), JSON.stringify(messages));
      const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'apply' } });
      const grid = { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 };
      const tank = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] };
      const source = freshPreviewGravityScene();
      const initial = [];
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        initial.push({ position: [1.31 + 0.06 * dx, 1.35 + 0.06 * dy, 1 + 0.06 * dz],
          velocity: [1.2, 1.2, 0], mass: 0.216, restVolume: 0.000216 });
      }
      initial.push({ position: [1.55, 1, 1], velocity: [0, 0, 0], mass: 0.216, restVolume: 0.000216 });
      const reports = [];
      let heat = null;
      for (const affectOutsideTank of [true, false]) {
        const field = { id: 'outward', kind: 'repulsor', centerMetres: [1.25, 1, 1], rangeMetres: 0.8,
          softeningMetres: 0.1, maxAccelerationMPerSecond2: 4, profile: 'softened-quadratic-v1',
          contribution: 'external', affectOutsideTank, affectFluid: true, affectBodies: false, enabled: true };
        const scenePacket = { ...source, gravityMPerSecond2: [0, 0, 0],
          tank: { ...source.tank, bounds: tank },
          world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] },
            boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] }, gravityFields: [field] };
        const checked = validateSceneDoc4(scenePacket, params);
        require(checked.ok, checked.detail ?? 'Scene invalid');
        const scene = checked.value, dt = 0.005;
        const oracle = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
          gravity: [0, 0, 0], bulkModulus: 1000, jBounds: [0.5, 1.5], openRimNode: true,
          walls: { min: tank.min, max: tank.max, openTop: true }, radialScene: scene }, initial);
        const nodes = oracle.nodeKinematicSnapshot();
        const cpu = oracle.step(dt);
        const packed = packRadialGridForce3d(scene, params, grid, dt);
        require(packed.ok, packed.detail ?? 'Grid packet invalid');
        const slots = packed.value.slots;
        const massData = new Float32Array(nodes.mass);
        const velocityData = new Float32Array(slots * 4);
        for (let slot = 0; slot < slots; slot++) {
          velocityData[slot * 4] = nodes.velocity[slot * 3];
          velocityData[slot * 4 + 1] = nodes.velocity[slot * 3 + 1];
          velocityData[slot * 4 + 2] = nodes.velocity[slot * 3 + 2];
        }
        const uniform = make(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const masses = make(massData.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const velocities = make(velocityData.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const fields = make(packed.value.fields.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const ledger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const wallLedger = make(slots * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const status = make(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
        const ledgerRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const wallRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const velocityRead = make(slots * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const statusRead = make(4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        device.queue.writeBuffer(uniform, 0, packed.value.uniform);
        device.queue.writeBuffer(masses, 0, massData);
        device.queue.writeBuffer(velocities, 0, velocityData);
        device.queue.writeBuffer(fields, 0, packed.value.fields);
        device.queue.writeBuffer(status, 0, new Uint32Array([0]));
        const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries:
          [uniform, masses, velocities, fields, ledger, status, wallLedger]
            .map((buffer, binding) => ({ binding, resource: { buffer } })) });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline); pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(slots / 64)); pass.end();
        encoder.copyBufferToBuffer(ledger, 0, ledgerRead, 0, slots * 16);
        encoder.copyBufferToBuffer(wallLedger, 0, wallRead, 0, slots * 16);
        encoder.copyBufferToBuffer(velocities, 0, velocityRead, 0, slots * 16);
        encoder.copyBufferToBuffer(status, 0, statusRead, 0, 4);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await Promise.all([ledgerRead.mapAsync(GPUMapMode.READ), wallRead.mapAsync(GPUMapMode.READ),
          velocityRead.mapAsync(GPUMapMode.READ),
          statusRead.mapAsync(GPUMapMode.READ)]);
        const values = new Float32Array(ledgerRead.getMappedRange());
        const walls = new Float32Array(wallRead.getMappedRange());
        const velocityAfter = new Float32Array(velocityRead.getMappedRange());
        const failure = new Uint32Array(statusRead.getMappedRange())[0];
        const impulse = [0, 0, 0], wallImpulse = [0, 0, 0];
        const impulseFromVelocity = [0, 0, 0], samples = [];
        let work = 0, occupied = 0, exteriorVelocityDeltaMax = 0;
        for (let slot = 0; slot < slots; slot++) {
          const index = slot * 4;
          for (let axis = 0; axis < 3; axis++) {
            impulse[axis] += values[index + axis];
            wallImpulse[axis] += walls[index + axis];
            const delta = velocityAfter[index + axis] - velocityData[index + axis];
            impulseFromVelocity[axis] += massData[slot] * delta;
            if (slot % 2 === 1) exteriorVelocityDeltaMax = Math.max(exteriorVelocityDeltaMax, Math.abs(delta));
          }
          work += values[index + 3];
          if (massData[slot] > 0) occupied++;
          if (slot % 2 === 0 && Math.floor(slot / 2 / 25) % 25 === 13) {
            samples.push({ node: Math.floor(slot / 2), xImpulse: values[index] });
          }
        }
        heat = heat ?? samples;
        ledgerRead.unmap(); wallRead.unmap(); velocityRead.unmap(); statusRead.unmap();
        require(failure === 0, `GPU status ${failure}`);
        const error = impulse.map((value, axis) => value - cpu.radialFieldImpulse[axis]);
        const workError = work - cpu.radialFieldWorkJoules;
        require(Math.max(...error.map(Math.abs)) < 2e-5 && Math.abs(workError) < 2e-5,
          `GPU/CPU radial ledger mismatch: ${JSON.stringify({ error, workError })}`);
        const wallError = wallImpulse.map((value, axis) => value - cpu.wallImpulse[axis]);
        require(Math.max(...wallError.map(Math.abs)) < 2e-5,
          `GPU/CPU wall ledger mismatch: ${JSON.stringify(wallError)}`);
        require(Math.max(...impulseFromVelocity.map((value, axis) =>
          Math.abs(value - impulse[axis] - wallImpulse[axis]))) < 2e-5,
        'Velocity update and force/wall impulse ledgers disagree');
        if (!affectOutsideTank) require(exteriorVelocityDeltaMax === 0, 'Tank-only field moved exterior nodes');
        reports.push({ affectOutsideTank, slots, occupied, gpuImpulse: impulse, wallImpulse,
          cpuWallImpulse: cpu.wallImpulse, wallError, impulseFromVelocity,
          exteriorVelocityDeltaMax, cpuImpulse: cpu.radialFieldImpulse,
          impulseError: error, gpuWorkJoules: work, cpuWorkJoules: cpu.radialFieldWorkJoules, workError,
          exteriorGridMassKg: cpu.gridMassByChannel[1], gpuStatus: failure });
      }
      require(!gpuErrors.length, `GPU errors: ${gpuErrors.join('; ')}`);
      const canvas = document.createElement('canvas'); canvas.width = 500; canvas.height = 500;
      document.body.style.cssText = 'margin:22px;background:#f3f7fa;color:#17323a;font:16px system-ui';
      document.body.append('RF-23 · Champ radial sur grille MPM 3D'); document.body.append(document.createElement('br'));
      const info = document.createElement('p'); info.textContent = reports.map(item =>
        `extérieur ${item.affectOutsideTank ? 'oui' : 'non'} · erreur impulsion ${Math.max(...item.impulseError.map(Math.abs)).toExponential(2)} kg·m/s`).join(' | ');
      document.body.append(info, canvas);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#17323a'; ctx.fillRect(0, 0, 500, 500);
      for (const sample of heat) {
        const x = sample.node % 25, z = Math.floor(sample.node / (25 * 25));
        const brightness = Math.min(255, Math.round(Math.abs(sample.xImpulse) * 3000000));
        ctx.fillStyle = `rgb(${brightness}, ${Math.round(brightness * 0.75)}, 100)`;
        ctx.fillRect(x * 20, z * 20, 19, 19);
      }
      return { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        device: adapter.info.device, fallback: !!adapter.info.isFallbackAdapter },
        shaderWarnings: messages.filter(message => message.type === 'warning'), reports, gpuErrors };
    } finally {
      const scopeErrors = [];
      for (let i = 0; i < 3; i++) { const error = await device.popErrorScope(); if (error) scopeErrors.push(error.message); }
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
      if (scopeErrors.length) throw Error(`GPU scopes: ${scopeErrors.join('; ')}`);
    }
  });
  assert.deepEqual(pageErrors, []);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(result, null, 2) + '\n');
  await page.screenshot({ path: output.replace(/\.json$/, '.png') });
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
