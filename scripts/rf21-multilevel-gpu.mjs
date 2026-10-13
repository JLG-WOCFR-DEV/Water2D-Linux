#!/usr/bin/env node
// RF-21 bounded Metal probe: one Galerkin V-cycle on captured matrices.
// Hierarchy is built on CPU beforehand; this does not time a full MPM step.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const [baseArg, inputPath, outputPath] = process.argv.slice(2);
if (!baseArg || !inputPath || !outputPath || process.argv.length !== 5) {
  throw Error('Usage: rf21-multilevel-gpu.mjs PORTLY_URL HIERARCHY_JSON OUTPUT_JSON');
}
const base = new URL(baseArg);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw Error('An existing local Portly server is required');
}
const hierarchy = JSON.parse(await readFile(inputPath, 'utf8'));
if (!Array.isArray(hierarchy.cases) || hierarchy.cases.length !== 2) {
  throw Error('Expected two captured hierarchy fixtures');
}
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN
    || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(hardware.devices))) {
    throw Error('Apple Metal adapter not confirmed');
  }
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  await page.route('**/__rf21-multilevel-gpu', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-21 multilevel</title><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/__rf21-multilevel-gpu', base).href, { waitUntil: 'load' });
  const results = await page.evaluate(async fixtures => {
    const { default: spmvCode } = await import('/src/next/mpm/multilevelSpmvProbe.wgsl?raw');
    const { default: smoothCode } = await import('/src/next/mpm/multilevelSmoothProbe.wgsl?raw');
    const { default: restrictCode } = await import('/src/next/mpm/multilevelRestrictProbe.wgsl?raw');
    const { default: prolongCode } = await import('/src/next/mpm/multilevelProlongProbe.wgsl?raw');
    const { default: coarseCode } = await import('/src/next/mpm/multilevelCoarseProbe.wgsl?raw');
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    check(adapter, 'WebGPU adapter unavailable');
    const device = await adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query')
      ? ['timestamp-query'] : [] });
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    const specs = [
      ['spmv', spmvCode, 'multiply'], ['smooth', smoothCode, 'relax'],
      ['restrict', restrictCode, 'restrictResidual'], ['prolong', prolongCode, 'prolong'],
      ['coarse', coarseCode, 'coarseSolve'],
    ];
    const pipelines = {};
    for (const [name, code, entryPoint] of specs) {
      const module = device.createShaderModule({ code });
      const diagnostics = (await module.getCompilationInfo()).messages
        .filter(message => message.type !== 'info');
      check(!diagnostics.length, name + ' WGSL: ' + JSON.stringify(diagnostics));
      pipelines[name] = await device.createComputePipelineAsync({
        layout: 'auto', compute: { module, entryPoint },
      });
    }
    const decode = (base64, Type) => {
      const binary = atob(base64), bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      check(bytes.byteLength % Type.BYTES_PER_ELEMENT === 0, 'Invalid captured byte length');
      return new Type(bytes.buffer);
    };
    const reports = [];
    try {
      for (const fixture of fixtures.cases) {
        const runs = [];
        for (let repetition = 0; repetition < 4; repetition++) {
          const setupAt = performance.now();
          const owned = [];
          const make = (size, usage, initial = null) => {
            const buffer = device.createBuffer({ size: Math.max(4, size), usage });
            owned.push(buffer);
            if (initial) device.queue.writeBuffer(buffer, 0, initial);
            return buffer;
          };
          const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
          const upload = (base64, Type) => {
            const values = decode(base64, Type);
            return { values, buffer: make(values.byteLength, storage, values) };
          };
          const levels = fixture.levels.map((source, index) => {
            const offsets = upload(source.offsetsU32Base64, Uint32Array);
            const columns = upload(source.columnsU32Base64, Uint32Array);
            const values = upload(source.valuesF32Base64, Float32Array);
            const diagonal = upload(source.diagonalF32Base64, Float32Array);
            check(offsets.values.length === source.size + 1
              && diagonal.values.length === source.size
              && columns.values.length === values.values.length,
            'Invalid hierarchy level dimensions');
            const rhs = index === 0
              ? upload(fixture.rhsF32Base64, Float32Array)
              : { buffer: make(source.size * 4, storage) };
            const x = make(source.size * 4, storage
              | (index === 0 ? GPUBufferUsage.COPY_SRC : 0));
            const ax = make(source.size * 4, storage);
            const params = make(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
              new Uint32Array([source.size, fixture.levels[index + 1]?.size ?? 0, 0, 0]));
            return { source, offsets, columns, values, diagonal, rhs, x, ax, params };
          });
          const dummy = make(4, storage, new Uint32Array([0]));
          const groups = levels.map((level, index) => {
            const next = levels[index + 1], source = level.source;
            const mapping = next ? upload(source.mappingU32Base64, Uint32Array) : null;
            const restrictOffsets = next
              ? upload(source.restrictOffsetsU32Base64, Uint32Array) : null;
            const fineRows = next
              ? upload(source.restrictFineRowsU32Base64, Uint32Array) : null;
            const inverse = next ? null : upload(source.inverseF32Base64, Float32Array);
            const group = (pipeline, buffers) => device.createBindGroup({
              layout: pipelines[pipeline].getBindGroupLayout(0),
              entries: buffers.map((buffer, binding) => ({
                binding, resource: { buffer: buffer ?? dummy },
              })),
            });
            return {
              spmv: group('spmv', [level.offsets.buffer, level.columns.buffer,
                level.values.buffer, level.x, level.ax, level.params]),
              smooth: group('smooth', [level.rhs.buffer, level.x, level.ax,
                level.diagonal.buffer, level.params]),
              restrict: group('restrict', [level.rhs.buffer, level.ax,
                restrictOffsets?.buffer, fineRows?.buffer, next?.rhs.buffer, level.params]),
              prolong: group('prolong', [level.x, mapping?.buffer, next?.x, level.params]),
              coarse: group('coarse', [level.rhs.buffer, inverse?.buffer, level.x,
                level.params]),
            };
          });
          const querySet = device.features.has('timestamp-query')
            ? device.createQuerySet({ type: 'timestamp', count: 4 }) : null;
          const queryResolve = querySet ? make(32, GPUBufferUsage.QUERY_RESOLVE
            | GPUBufferUsage.COPY_SRC) : null;
          const queryRead = querySet ? make(32, GPUBufferUsage.COPY_DST
            | GPUBufferUsage.MAP_READ) : null;
          const outputRead = make(levels[0].source.size * 4,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
          const setupWallMs = performance.now() - setupAt;
          const command = device.createCommandEncoder();
          let passes = 0;
          const dispatch = (name, level, size, timestamp = null) => {
            const descriptor = timestamp && querySet ? { timestampWrites: {
              querySet, beginningOfPassWriteIndex: timestamp[0],
              endOfPassWriteIndex: timestamp[1],
            } } : undefined;
            const pass = command.beginComputePass(descriptor);
            pass.setPipeline(pipelines[name]); pass.setBindGroup(0, groups[level][name]);
            pass.dispatchWorkgroups(Math.ceil(size / 64)); pass.end();
            passes++;
          };
          const cycle = index => {
            const level = levels[index], next = levels[index + 1];
            if (!next) {
              dispatch('coarse', index, level.source.size);
              return;
            }
            dispatch('spmv', index, level.source.size, index === 0 ? [0, 1] : null);
            dispatch('smooth', index, level.source.size);
            dispatch('spmv', index, level.source.size);
            dispatch('restrict', index, next.source.size);
            cycle(index + 1);
            dispatch('prolong', index, level.source.size);
            dispatch('spmv', index, level.source.size);
            dispatch('smooth', index, level.source.size,
              index === 0 ? [2, 3] : null);
          };
          const uploadedAt = performance.now();
          cycle(0);
          command.copyBufferToBuffer(levels[0].x, 0, outputRead, 0,
            levels[0].source.size * 4);
          if (querySet) {
            command.resolveQuerySet(querySet, 0, 4, queryResolve, 0);
            command.copyBufferToBuffer(queryResolve, 0, queryRead, 0, 32);
          }
          const submitAt = performance.now();
          device.queue.submit([command.finish()]);
          await device.queue.onSubmittedWorkDone();
          const completionWallMs = performance.now() - submitAt;
          await outputRead.mapAsync(GPUMapMode.READ);
          const actual = new Float32Array(outputRead.getMappedRange().slice(0));
          outputRead.unmap();
          let gpuMs = null;
          if (queryRead) {
            await queryRead.mapAsync(GPUMapMode.READ);
            const times = new BigUint64Array(queryRead.getMappedRange().slice(0));
            queryRead.unmap();
            gpuMs = Number(times[3] - times[0]) / 1_000_000;
          }
          const expected = decode(fixture.expectedF32Base64, Float32Array);
          check(expected.length === actual.length, 'CPU/GPU output length mismatch');
          let errorSquared = 0, referenceSquared = 0, maximumError = 0;
          const rhs = decode(fixture.rhsF32Base64, Float32Array);
          let rhsSquared = 0, residualSquared = 0;
          const fine = levels[0];
          for (let row = 0; row < actual.length; row++) {
            const difference = actual[row] - expected[row];
            errorSquared += difference * difference;
            referenceSquared += expected[row] * expected[row];
            maximumError = Math.max(maximumError, Math.abs(difference));
            let ax = 0;
            for (let slot = fine.offsets.values[row];
              slot < fine.offsets.values[row + 1]; slot++) {
              ax += fine.values.values[slot] * actual[fine.columns.values[slot]];
            }
            residualSquared += (rhs[row] - ax) ** 2;
            rhsSquared += rhs[row] ** 2;
          }
          const checksum = actual.reduce((sum, value) => sum + value, 0);
          runs.push({ passes, setupWallMs, completionWallMs, gpuMs,
            encodeWallMs: submitAt - uploadedAt,
            relativeOutputError: Math.sqrt(errorSquared / referenceSquared),
            maximumOutputError: maximumError,
            residualReduction: Math.sqrt(residualSquared / rhsSquared),
            checksum, outputBits: Array.from(new Uint32Array(actual.buffer)) });
          querySet?.destroy();
          for (const buffer of owned) buffer.destroy();
        }
        const bitwiseRepeat = runs.slice(1).every(run => runs[0].outputBits.every(
          (value, index) => value === run.outputBits[index]));
        reports.push({ particles: fixture.particles, levels: fixture.levels.length,
          bitwiseRepeat, runs: runs.map(({ outputBits, ...rest }) => rest) });
      }
      const scopeErrors = await Promise.all([
        device.popErrorScope(), device.popErrorScope(), device.popErrorScope(),
      ]);
      check(scopeErrors.every(error => error === null) && errors.length === 0,
        'GPU errors: ' + JSON.stringify({ scopeErrors: scopeErrors.map(String), errors }));
      return { adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, adapter.info[key]])), reports, gpuErrors: errors };
    } finally {
      device.destroy();
    }
  }, hierarchy);
  if (pageErrors.length) throw Error('Page errors: ' + JSON.stringify(pageErrors));
  const report = { scope: 'one uploaded Galerkin V-cycle per captured state; hierarchy built on CPU',
    ...results, pageErrors };
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ output: outputPath, ...results }));
} finally {
  await browser.close();
}
