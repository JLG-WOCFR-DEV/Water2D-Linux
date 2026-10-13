#!/usr/bin/env node
// Metal check of local fixed-point volume deposition and explicit overflow.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output'
  || !args[3].startsWith('output/')) {
  throw Error('Usage: --base http://localhost:4186 --output output/path.json');
}
const requestedParticles = Number(process.env.RF31_SPLAT_PARTICLES ?? 64);
if (![64, 100_000].includes(requestedParticles)) throw Error('RF31_SPLAT_PARTICLES must be 64 or 100000');
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  assert.match(hardware.auxAttributes?.glRenderer ?? '', /Metal/i);
  assert.match(JSON.stringify(hardware.devices), /Apple/i);
  const page = await browser.newPage();
  await page.route('**/__rf31-splat', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-31 splat</title>' }));
  await page.goto(new URL('/__rf31-splat', args[1]).href, { waitUntil: 'load' });
  const result = await page.evaluate(async particleCount => {
    const { createExteriorVolumeField3d } = await import('/src/next/mpm/exteriorVolumeField3d.ts');
    const { depositMaterialVolumeGrid3d } = await import('/src/next/mpm/materialVolumeGrid3d.ts');
    const { default: shader } = await import('/src/next/mpm/exteriorVolumeField3d.wgsl?raw');
    const check = (value, message) => { if (!value) throw Error(message); };
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter && !adapter.info?.isFallbackAdapter, 'Hardware WebGPU unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [], scopeErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const type of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(type);
    const grid = { originMetres: [0.2, 0.1, 0.2], dimensions: [64, 64, 64],
      voxelSizeMetres: 0.035, supportRadiusMetres: 0.12 };
    const fieldResult = await createExteriorVolumeField3d(device, grid,
      particleCount, 4 * 1024 * 1024, shader);
    check(fieldResult.ok, fieldResult.detail ?? 'Volume field unavailable');
    const field = fieldResult.value;
    check(field.statusBuffer, 'Local deposition has no status buffer');
    const particles = [], packed = new Float32Array(particleCount * 36);
    if (particleCount === 64) {
      let index = 0;
      for (const x of [-0.09, -0.03, 0.03, 0.09])
        for (const y of [-0.09, -0.03, 0.03, 0.09])
          for (const z of [-0.09, -0.03, 0.03, 0.09]) {
            const positionMetres = [1.2 + x, 1.2 + y, 1.2 + z];
            const restVolumeCubicMetres = 0.000512 / particleCount;
            particles.push({ positionMetres, massKg: 0.512 / particleCount,
              restVolumeCubicMetres, deformationDeterminant: 1 });
            const start = index++ * 36;
            packed.set(positionMetres, start);
            packed.set([0.512 / particleCount, restVolumeCubicMetres, 1, 1], start + 8);
          }
    } else {
      for (let index = 0; index < particleCount; index++) {
        const x = index % 50, y = Math.floor(index / 50) % 50;
        const z = Math.floor(index / 2500);
        const start = index * 36;
        packed.set([0.5 + x * 0.028, 0.5 + y * 0.028, 0.5 + z * 0.028], start);
        packed.set([0.512 / particleCount, 0.000512 / particleCount, 1, 1], start + 8);
      }
    }
    const candidate = device.createBuffer({ size: packed.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const read = device.createBuffer({ size: 64 ** 3 * 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const statusRead = device.createBuffer({ size: 4,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const sample = async values => {
      device.queue.writeBuffer(candidate, 0, values);
      const encoder = device.createCommandEncoder();
      const encoded = field.encode(encoder, candidate);
      check(encoded.ok, encoded.detail ?? 'Volume field encode refused');
      encoder.copyTextureToBuffer({ texture: field.texture },
        { buffer: read, bytesPerRow: 256, rowsPerImage: 64 },
        { width: 64, height: 64, depthOrArrayLayers: 64 });
      encoder.copyBufferToBuffer(field.statusBuffer, 0, statusRead, 0, 4);
      device.queue.submit([encoder.finish()]);
      await Promise.all([read.mapAsync(GPUMapMode.READ), statusRead.mapAsync(GPUMapMode.READ)]);
      try { return { values: new Float32Array(read.getMappedRange().slice(0)),
        status: new Uint32Array(statusRead.getMappedRange())[0] }; }
      finally { read.unmap(); statusRead.unmap(); }
    };
    try {
      const normal = await sample(packed);
      check(normal.status === 0, `Normal cloud status ${normal.status}`);
      const repeated = await sample(packed);
      check(repeated.status === 0 && repeated.values.every((value, cell) =>
        Object.is(value, normal.values[cell])), 'Local deposition changed between identical submissions');
      let maxCellError = null;
      let integratedVolumeM3 = 0;
      const voxelVolume = grid.voxelSizeMetres ** 3;
      if (particleCount === 64) {
        const reference = depositMaterialVolumeGrid3d({ grid,
          tank: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] }, particles });
        maxCellError = 0;
        for (let cell = 0; cell < normal.values.length; cell++) {
          const value = normal.values[cell];
          check(Number.isFinite(value) && value >= 0, `Invalid density at voxel ${cell}`);
          maxCellError = Math.max(maxCellError, Math.abs(value - reference.fillRatio[cell]));
          integratedVolumeM3 += value * voxelVolume;
        }
        check(maxCellError < 5e-5, `Local deposition differs from CPU: ${maxCellError}`);
      } else {
        for (const value of normal.values) {
          check(Number.isFinite(value) && value >= 0, 'Large cloud has invalid density');
          integratedVolumeM3 += value * voxelVolume;
        }
      }
      const relativeVolumeError = Math.abs(integratedVolumeM3 / 0.000512 - 1);
      check(relativeVolumeError < (particleCount === 64 ? 0.001 : 0.01),
        `Local deposition lost material volume: ${relativeVolumeError}`);
      let invalidStatus = null, invalidPixels = 0;
      if (particleCount === 64) {
        const invalid = new Float32Array(packed);
        for (let particle = 0; particle < particleCount; particle++) {
          const start = particle * 36;
          invalid.set([1.2, 1.2, 1.2], start);
          invalid[start + 9] = 10;
        }
        const overflow = await sample(invalid);
        check(overflow.status !== 0 && overflow.values.every(value => value === -1),
          `Oversized material volume was not refused: ${overflow.status}`);
        invalidStatus = overflow.status;
        invalidPixels = overflow.values.length;
      }
      return { particleCount, voxelCount: normal.values.length, logicalBytes: field.logicalBytes,
        maxCellError, integratedVolumeM3, relativeVolumeError,
        invalidStatus, invalidPixels,
        gpuErrors, scopeErrors };
    } finally {
      field.dispose(); candidate.destroy(); read.destroy(); statusRead.destroy();
      for (let index = 0; index < 3; index++) {
        const issue = await device.popErrorScope();
        if (issue) scopeErrors.push(issue.message);
      }
      device.destroy();
    }
  }, requestedParticles);
  assert.deepEqual(result.gpuErrors, []);
  assert.deepEqual(result.scopeErrors, []);
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], JSON.stringify({ task: 'RF-31 local splat GPU', hardware, result }, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
