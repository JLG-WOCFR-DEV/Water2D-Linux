#!/usr/bin/env node
// Bounded L1 probe: discrete candidate-volume normalization on Apple Metal.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf31-discrete-volume-gpu.mjs --base http://localhost:4186 --output output/path.json');
const base = new URL(args[1]), output = args[3];
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
  || !output.startsWith('output/'))
  throw Error('Existing local Portly server and ignored output path required');

const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  assert.match(hardware.auxAttributes?.glRenderer ?? '', /Metal/i);
  assert.match(JSON.stringify(hardware.devices), /Apple/i);
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf31-discrete-volume', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-31 discrete volume</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf31-discrete-volume', base).href, { waitUntil: 'load' });
  const report = await page.evaluate(async () => {
    const { createExteriorVolumeField3d } = await import('/src/next/mpm/exteriorVolumeField3d.ts');
    const { depositMaterialVolumeGrid3d } = await import('/src/next/mpm/materialVolumeGrid3d.ts');
    const { default: shader } = await import('/src/next/mpm/exteriorVolumeField3d.wgsl?raw');
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || adapter.info?.isFallbackAdapter) throw Error('Hardware GPU unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const type of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(type);
    const baseGrid = { originMetres: [0, 0, 0], dimensions: [20, 20, 20],
      voxelSizeMetres: 0.1, supportRadiusMetres: 0.1 };
    const baseTank = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] };
    const cases = [
      { name: 'voxel-centre', position: [1.05, 1.05, 1.05] },
      { name: 'voxel-corner', position: [1, 1, 1] },
      { name: 'world-edge', position: [2, 1, 1] },
      { name: 'shifted-origin-corner', position: [1001, 1001, 1001],
        origin: [1000, 1000, 1000] },
      { name: 'large-voxel-corner', position: [1e12, 1e12, 1e12],
        scale: 1e11 },
    ];
    const results = [];
    try {
      for (const testCase of cases) {
        const grid = { ...baseGrid, originMetres: testCase.origin ?? baseGrid.originMetres,
          voxelSizeMetres: testCase.scale ?? baseGrid.voxelSizeMetres,
          supportRadiusMetres: testCase.scale ?? baseGrid.supportRadiusMetres };
        const tank = testCase.scale ? { min: [5e11, 5e11, 5e11],
          max: [1.5e12, 1.5e12, 1.5e12] } : testCase.origin
          ? { min: [1000.5, 1000.5, 1000.5], max: [1001.5, 1001.5, 1001.5] }
          : baseTank;
        const particle = { positionMetres: testCase.position, massKg: 8,
          restVolumeCubicMetres: 0.008, deformationDeterminant: 1 };
        const reference = depositMaterialVolumeGrid3d({ grid, tank, particles: [particle] });
        const packed = new Float32Array(36);
        packed.set([...testCase.position, 0], 0);
        packed.set([particle.massKg, particle.restVolumeCubicMetres, 1, 1], 8);
        const candidate = device.createBuffer({ size: packed.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(candidate, 0, packed);
        const created = await createExteriorVolumeField3d(device, grid, 1, 100_000, shader);
        if (!created.ok) throw Error(`Field ${testCase.name}: ${created.detail}`);
        const field = created.value;
        const bytesPerRow = 256, rowsPerImage = grid.dimensions[1];
        const readback = device.createBuffer({ size: bytesPerRow * rowsPerImage * grid.dimensions[2],
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        try {
          const encoder = device.createCommandEncoder();
          const encoded = field.encode(encoder, candidate);
          if (!encoded.ok) throw Error(`Encode ${testCase.name}: ${encoded.detail}`);
          encoder.copyTextureToBuffer({ texture: field.texture },
            { buffer: readback, bytesPerRow, rowsPerImage },
            { width: grid.dimensions[0], height: grid.dimensions[1], depthOrArrayLayers: grid.dimensions[2] });
          device.queue.submit([encoder.finish()]);
          await readback.mapAsync(GPUMapMode.READ);
          const values = new Float32Array(readback.getMappedRange());
          let sum = 0, maxVoxelError = 0;
          for (let z = 0; z < grid.dimensions[2]; z++)
            for (let y = 0; y < grid.dimensions[1]; y++)
              for (let x = 0; x < grid.dimensions[0]; x++) {
                const gpu = values[(z * rowsPerImage + y) * (bytesPerRow / 4) + x];
                const expected = reference.fillRatio[(z * grid.dimensions[1] + y) * grid.dimensions[0] + x];
                if (!Number.isFinite(gpu) || gpu < 0) throw Error(`Nonfinite field ${testCase.name}`);
                sum += gpu;
                maxVoxelError = Math.max(maxVoxelError, Math.abs(gpu - expected));
              }
          readback.unmap();
          const measuredVolume = sum * grid.voxelSizeMetres ** 3;
          const relativeError = Math.abs(measuredVolume / reference.worldMaterialVolumeCubicMetres - 1);
          if (relativeError > 1e-4 || maxVoxelError > 1e-4)
            throw Error(`Discrete field mismatch ${testCase.name}: ${relativeError}, ${maxVoxelError}`);
          results.push({ name: testCase.name, expectedVolume: reference.worldMaterialVolumeCubicMetres,
            measuredVolume, relativeError, maxVoxelError,
            rawFormulaVolume: reference.continuousKernelSampledWorldVolumeCubicMetres });
        } finally { field.dispose(); candidate.destroy(); readback.destroy(); }
      }
      const positions = [];
      for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        positions.push([0.9 + x * 0.1, 0.9 + y * 0.1, 0.9 + z * 0.1]);
      }
      const particles = positions.map(position => ({ positionMetres: position, massKg: 1,
        restVolumeCubicMetres: 0.001, deformationDeterminant: 1 }));
      const reference = depositMaterialVolumeGrid3d({ grid: baseGrid, tank: baseTank, particles });
      const packed = new Float32Array(positions.length * 36);
      positions.forEach((position, index) => {
        packed.set([...position, 0], index * 36);
        packed.set([1, 0.001, 1, 1], index * 36 + 8);
      });
      const candidate = device.createBuffer({ size: packed.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(candidate, 0, packed);
      let owned = null, external = null, target = null, ownedRead = null, externalRead = null;
      let ownedStatusRead = null, externalStatusRead = null;
      try {
        const first = await createExteriorVolumeField3d(device, baseGrid, positions.length, 100_000, shader);
        if (!first.ok) throw Error(`Splat reference: ${first.detail}`);
        owned = first.value;
        const second = await createExteriorVolumeField3d(device, baseGrid, positions.length,
          100_000, shader, { externalTargetOnly: true });
        if (!second.ok) throw Error(`Splat external: ${second.detail}`);
        external = second.value;
        target = device.createTexture({ size: [...baseGrid.dimensions], dimension: '3d',
          format: 'r32float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
        const bytesPerRow = 256, rowsPerImage = baseGrid.dimensions[1];
        const readBytes = bytesPerRow * rowsPerImage * baseGrid.dimensions[2];
        ownedRead = device.createBuffer({ size: readBytes,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        externalRead = device.createBuffer({ size: readBytes,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        if (!owned.statusBuffer || !external.statusBuffer) throw Error('Dense field status is missing');
        ownedStatusRead = device.createBuffer({ size: 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        externalStatusRead = device.createBuffer({ size: 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const encoder = device.createCommandEncoder();
        const encodedOwned = owned.encode(encoder, candidate);
        if (!encodedOwned.ok) throw Error(`Splat reference encode: ${encodedOwned.detail}`);
        const encodedExternal = external.encode(encoder, candidate, target);
        if (!encodedExternal.ok) throw Error(`Splat external encode: ${encodedExternal.detail}`);
        const extent = { width: 20, height: 20, depthOrArrayLayers: 20 };
        const layout = { bytesPerRow, rowsPerImage };
        encoder.copyTextureToBuffer({ texture: owned.texture }, { buffer: ownedRead, ...layout }, extent);
        encoder.copyTextureToBuffer({ texture: target }, { buffer: externalRead, ...layout }, extent);
        encoder.copyBufferToBuffer(owned.statusBuffer, 0, ownedStatusRead, 0, 4);
        encoder.copyBufferToBuffer(external.statusBuffer, 0, externalStatusRead, 0, 4);
        device.queue.submit([encoder.finish()]);
        await Promise.all([ownedRead.mapAsync(GPUMapMode.READ), externalRead.mapAsync(GPUMapMode.READ),
          ownedStatusRead.mapAsync(GPUMapMode.READ), externalStatusRead.mapAsync(GPUMapMode.READ)]);
        try {
          const direct = new DataView(ownedRead.getMappedRange());
          const shared = new DataView(externalRead.getMappedRange());
          const ownedStatus = new DataView(ownedStatusRead.getMappedRange()).getUint32(0, true);
          const externalStatus = new DataView(externalStatusRead.getMappedRange()).getUint32(0, true);
          if (ownedStatus !== 0 || externalStatus !== 0) {
            throw Error(`Dense field status ${ownedStatus}/${externalStatus}`);
          }
          let sum = 0, maxVoxelError = 0, matchingVoxels = 0;
          for (let z = 0; z < 20; z++) for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
            const byteOffset = (z * 20 + y) * bytesPerRow + x * 4;
            if (direct.getUint32(byteOffset, true) !== shared.getUint32(byteOffset, true)) {
              throw Error(`Splat external target differs at ${x},${y},${z}`);
            }
            const value = shared.getFloat32(byteOffset, true);
            if (!Number.isFinite(value) || value < 0) throw Error('Splat external density invalid');
            sum += value; matchingVoxels++;
            maxVoxelError = Math.max(maxVoxelError, Math.abs(value
              - reference.fillRatio[(z * 20 + y) * 20 + x]));
          }
          const measuredVolume = sum * baseGrid.voxelSizeMetres ** 3;
          const relativeError = Math.abs(measuredVolume / reference.worldMaterialVolumeCubicMetres - 1);
          if (relativeError > 1e-4 || maxVoxelError > 1e-4) {
            throw Error(`Splat external CPU reference mismatch: ${relativeError}, ${maxVoxelError}`);
          }
          results.push({ name: 'splat-27-external', matchingVoxels, measuredVolume,
            expectedVolume: reference.worldMaterialVolumeCubicMetres,
            relativeError, maxVoxelError, ownedStatus, externalStatus,
            encoderLogicalBytes: external.logicalBytes, directLogicalBytes: owned.logicalBytes });
        } finally { ownedRead.unmap(); externalRead.unmap();
          ownedStatusRead.unmap(); externalStatusRead.unmap(); }
      } finally { externalRead?.destroy(); ownedRead?.destroy();
        externalStatusRead?.destroy(); ownedStatusRead?.destroy(); target?.destroy();
        external?.dispose(); owned?.dispose(); candidate.destroy(); }
    } finally {
      for (const type of ['internal', 'validation', 'out-of-memory']) {
        const error = await device.popErrorScope();
        if (error) gpuErrors.push(`${type}: ${error.message}`);
      }
      device.destroy();
    }
    return { adapter: adapter.info, cases: results, gpuErrors };
  });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(report.gpuErrors, []);
  assert.equal(report.cases.length, 6);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
