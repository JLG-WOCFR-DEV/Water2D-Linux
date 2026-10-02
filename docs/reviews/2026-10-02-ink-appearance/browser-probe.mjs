import { InkField2D, INK_RECONSTRUCTION_WGSL } from '/src/inkField2d.ts';
import { INK_QUERY_WGSL } from '/src/inkOptics2d.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
import { analyticCases, carrierCases, rebaseFixture, fixtureReference, permuteSource, SIGMA } from './oracle-cases.mjs';
import { reconstructField, sampleField, integrateSource, cameraTransmission, compareVectors } from './oracle.mjs';
import { runFaults } from './browser-faults.mjs';

const profile = { schema: 1, speciesId: 1, reference: 'artistic-dilute',
  absorptionPerUnitAtReference: SIGMA, diffusionPerSecond: 0 };
const check = (value, message) => { if (!value) throw Error(message); };
const gridOf = owner => ({ originX: -26, originY: -26, spacing: 5.5,
  nx: owner.layout.nx, ny: owner.layout.ny, supportRadius: 26,
  supportThreshold: 1e-4, liquidThreshold: 0.05, solidEpsilon: 1e-4 });
const settings = solids => ({ solids, viewCx: 0, viewZoom: 1, viewPanX: 0, cssWidth: 66 });

function buffer(device, bytes, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC) {
  return device.createBuffer({ size: Math.max(4, bytes), usage });
}
async function readBuffer(device, source, bytes) {
  const stage = buffer(device, bytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(source, 0, stage, 0, bytes);
    device.queue.submit([encoder.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    return stage.getMappedRange().slice(0);
  } finally { try { stage.unmap(); } catch {} stage.destroy(); }
}
function rawGpuSource(device, source, capacity = Math.max(128, source.x.length)) {
  const pv = new Float32Array(capacity * 4), words = new Uint32Array(capacity * 4),
    floats = new Float32Array(words.buffer), alive = new Uint32Array(capacity);
  const rounded = { x: [], y: [], c: [], alive: [] };
  for (let i = 0; i < source.x.length; i++) {
    pv[i * 4] = source.x[i]; pv[i * 4 + 1] = source.y[i];
    words[i * 4] = source.alive[i] ? i + 1 : 0;
    floats[i * 4 + 2] = source.c[i]; alive[i] = source.alive[i];
    rounded.x.push(pv[i * 4]); rounded.y.push(pv[i * 4 + 1]);
    rounded.c.push(floats[i * 4 + 2]); rounded.alive.push(alive[i]);
  }
  const buffers = [buffer(device, pv.byteLength), buffer(device, alive.byteLength), buffer(device, words.byteLength)];
  device.queue.writeBuffer(buffers[0], 0, pv); device.queue.writeBuffer(buffers[1], 0, alive); device.queue.writeBuffer(buffers[2], 0, words);
  return { rounded, buffers, bytes: pv.byteLength + alive.byteLength + words.byteLength,
    source: { kind: 'gpu', width: 66, height: 66, capacity, profile, epoch: 77, revision: 1,
      residentBytes: 0, pv: buffers[0], alive: buffers[1], material: buffers[2] },
    destroy() { for (const b of buffers) b.destroy(); } };
}
function decodeQueries(data, count) {
  const f = new Float32Array(data);
  return Array.from({ length: count }, (_, i) => {
    const o = i * 16;
    return { a: f[o], b: f[o + 1], cOptical: f[o + 2], cameraIntegral: f[o + 3],
      sourceIntegral: f[o + 4], sourceVisibility: f[o + 5], status: f[o + 6],
      budgetIntegralDifference: f[o + 7], cameraTransmission: Array.from(f.slice(o + 8, o + 11)),
      nominalIntegral: f[o + 11], sourceTransmissionRaw: Array.from(f.slice(o + 12, o + 15)),
      inDomain: f[o + 15], sourceTransmission: Array.from(f.slice(o + 12, o + 15), x => x * f[o + 5]) };
  });
}
async function queries(device, owner, points, pipeline) {
  const input = buffer(device, points.length * 8), out = buffer(device, points.length * 64);
  try {
    device.queue.writeBuffer(input, 0, Float32Array.from(points.flat()));
    const enc = device.createCommandEncoder();
    if (pipeline) {
      const bg = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [input, out].map((b, binding) => ({ binding, resource: { buffer: b } })) });
      const count = pipeline.getBindGroupLayout(1);
      const optics = device.createBindGroup({ layout: count, entries: owner.opticsEntries().slice(0, pipeline.cached ? 4 : 3) });
      const pass = enc.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, bg); pass.setBindGroup(1, optics);
      pass.dispatchWorkgroups(Math.ceil(points.length / 64)); pass.end();
    } else owner.encodeDiagnosticQueries(enc, input, out, points.length);
    device.queue.submit([enc.finish()]);
    return decodeQueries(await readBuffer(device, out, points.length * 64), points.length);
  } finally { input.destroy(); out.destroy(); }
}
async function queryPipeline(device, code, cached = false) {
  const module = device.createShaderModule({ code, label: 'm2.probe-query-variant' });
  const messages = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
  check(messages.length === 0, messages.map(m => m.message).join('\n'));
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'query' } });
  pipeline.cached = cached;
  return pipeline;
}
async function sourcePipeline(device) {
  const module = device.createShaderModule({ code: INK_RECONSTRUCTION_WGSL, label: 'm2.analytic-cache-recompute' });
  return await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'source' } });
}
function encodeSourceCache(device, owner, pipeline) {
  const inputs = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 4, resource: { buffer: owner.diagnosticsBuffer } }] });
  const optics = device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: owner.opticsEntries() });
  const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
  pass.setPipeline(pipeline); pass.setBindGroup(0, inputs); pass.setBindGroup(1, optics);
  pass.dispatchWorkgroups(Math.ceil(owner.layout.renderWidth / 64)); pass.end();
  device.queue.submit([enc.finish()]);
}
function compareOptics(actual, reference, tolerance) {
  const camera = compareVectors(actual.cameraTransmission, reference.camera.transmission ?? [1, 1, 1], tolerance);
  const source = compareVectors(actual.sourceTransmission, reference.source.transmission, tolerance);
  const integralError = Math.abs(actual.sourceIntegral - reference.source.integral);
  return { camera, source, integralError, sourceVisibilityMatches: actual.sourceVisibility === Number(!reference.source.blocked),
    pass: camera.pass && source.pass && integralError <= 0.002 && actual.status === 0 && actual.inDomain === 1
      && actual.sourceVisibility === Number(!reference.source.blocked) };
}
function pixelColumnView(point, width, column, zoom) {
  const cx = 17.5, pixelX = (column + 0.5) / width * 66;
  return { viewCx: cx, viewZoom: zoom, viewPanX: pixelX - (point.x - cx) * zoom - cx, cssWidth: 66 };
}
async function analyticCampaign(device, cachePipe, cachedQueries, redPipes) {
  const results = [];
  for (const fixture of analyticCases()) {
    const budgets = [];
    for (const doubled of [false, true]) {
      const raw = rawGpuSource(device, { x: [33], y: [33], c: [0.4], alive: [1] });
      const owner = await InkField2D.create(device, { width: 66, height: 66, renderWidth: doubled ? 64 : 32,
        capacity: raw.source.capacity, cpu: false, profile, materialResidentBytes: 0,
        slabDepthUnits: fixture.slabDepth ?? 22, sourceCellBudget: doubled ? 2048 : 1024, sourceCutBudget: doubled ? 1024 : 512 });
      try {
        const mapped = rebaseFixture(fixture, gridOf(owner));
        mapped.query.x = Math.fround(mapped.query.x); mapped.query.y = Math.fround(mapped.query.y);
        // Only f32 nodal A/B is uploaded. The reference integrates these values independently.
        mapped.field.a = Float64Array.from(mapped.field.a, Math.fround);
        mapped.field.b = Float64Array.from(mapped.field.b, Math.fround);
        const reference = fixtureReference(mapped);
        const column = 13, view = pixelColumnView(mapped.query, owner.layout.renderWidth, column, doubled ? 1.7 : 0.75);
        const enc = device.createCommandEncoder(); owner.encode(enc, raw.source, { ...settings(mapped.field.solids), ...view });
        device.queue.submit([enc.finish()]); await device.queue.onSubmittedWorkDone();
        const nodes = new Float32Array(owner.layout.nx * owner.layout.ny * 2);
        for (let i = 0; i < nodes.length / 2; i++) nodes.set([mapped.field.a[i], mapped.field.b[i]], i * 2);
        device.queue.writeBuffer(owner.fieldBuffer, 0, nodes);
        encodeSourceCache(device, owner, cachePipe);
        await owner.prepareDiagnosticQueries();
        const point = [[mapped.query.x, mapped.query.y]], actual = (await queries(device, owner, point))[0];
        const comparison = compareOptics(actual, reference, fixture.tolerance);
        const cached = (await queries(device, owner, point, cachedQueries))[0];
        const cacheComparison = compareOptics(cached, reference, fixture.tolerance);
        const red = [];
        const key = ({ 'affine-concentration': 'hit', 'ratio-through-void': 'ratio' })[fixture.name];
        if (key && !doubled) {
          const wrong = (await queries(device, owner, point, redPipes[key]))[0];
          const bad = compareOptics(wrong, reference, fixture.tolerance);
          check(!bad.pass, fixture.name + ' GPU red does not discriminate');
          red.push({ fault: key, actual: wrong, comparison: bad, discriminates: true });
        }
        if (fixture.name === 'opaque-between-pockets' && !doubled) {
          device.queue.writeBuffer(owner.uniformBuffer, 36, new Uint32Array([0]));
          const wrong = (await queries(device, owner, point))[0], bad = compareOptics(wrong, reference, fixture.tolerance);
          check(!bad.pass, 'GPU opaque-omitted red does not discriminate');
          red.push({ fault: 'opaque-omitted', actual: wrong, comparison: bad, discriminates: true });
        }
        budgets.push({ doubled, nodeSpacing: 5.5, sourceCellBudget: owner.options.sourceCellBudget,
          sourceCutBudget: owner.options.sourceCutBudget, view, column, slabDepth: owner.options.slabDepthUnits,
          sourceBytes: raw.bytes, ownerBytes: owner.residentBytes, readbackPeakBytes: Math.max(64, nodes.byteLength),
          actual, comparison, cached, cacheComparison, red,
          pass: comparison.pass && cacheComparison.pass });
      } finally { owner.destroy(); raw.destroy(); }
    }
    const pass = budgets.every(b => b.pass);
    results.push({ name: fixture.name, description: fixture.description, budgets, pass });
    console.log(JSON.stringify({ phase: 'analytic', name: fixture.name, pass }));
  }
  return results;
}
async function carrierCampaign(device) {
  const results = [];
  for (const fixture of carrierCases()) {
    const variants = [];
    for (const permutation of [false, true]) {
      const raw = rawGpuSource(device, permutation ? permuteSource(fixture.source) : fixture.source);
      const owner = await InkField2D.create(device, { width: 66, height: 66, renderWidth: 32,
        capacity: raw.source.capacity, cpu: false, profile, materialResidentBytes: 0 });
      try {
        const enc = device.createCommandEncoder(); owner.encode(enc, raw.source, settings(fixture.solids));
        device.queue.submit([enc.finish()]);
        const values = new Float32Array(await readBuffer(device, owner.fieldBuffer, owner.layout.sizes.field));
        const diagnostic = Array.from(await owner.readDiagnostics());
        const reference = reconstructField(raw.rounded, gridOf(owner), fixture.solids);
        let maximumRelativeError = 0, maximumAbsoluteError = 0, failedNodes = 0;
        for (let i = 0; i < reference.a.length; i++) {
          const error = Math.max(Math.abs(values[i * 2] - reference.a[i]), Math.abs(values[i * 2 + 1] - reference.b[i]));
          maximumAbsoluteError = Math.max(maximumAbsoluteError, error);
          maximumRelativeError = Math.max(maximumRelativeError, error / Math.max(1, reference.b[i]));
          if (error > 3e-4 * Math.max(1, reference.b[i])) failedNodes++;
        }
        await owner.prepareDiagnosticQueries();
        const actual = await queries(device, owner, fixture.points);
        const optics = fixture.points.map(([x, y], i) => {
          const ref = { camera: cameraTransmission(reference, x, y, { sigma: SIGMA, slabDepth: 22 }),
            source: integrateSource(reference, x, y, { sigma: SIGMA }) };
          return { point: [x, y], sample: sampleField(reference, x, y), actual: actual[i],
            comparison: compareOptics(actual[i], ref, 1e-3) };
        });
        const pass = failedNodes === 0 && diagnostic[0] === reference.aliveCount && diagnostic[1] === 0 && diagnostic[2] === 0
          && optics.every(o => o.comparison.pass);
        variants.push({ permutation, aliveCount: reference.aliveCount, slotCapacity: raw.source.capacity,
          nodes: reference.a.length, maximumAbsoluteError, maximumRelativeError, failedNodes,
          diagnostic, ownerBytes: owner.residentBytes, borrowedFixtureBytes: raw.bytes,
          stageBytes: values.byteLength, optics, pass });
      } finally { owner.destroy(); raw.destroy(); }
    }
    const pass = variants.every(v => v.pass);
    results.push({ name: fixture.name, description: fixture.description, variants, pass });
    console.log(JSON.stringify({ phase: 'carriers', name: fixture.name, pass }));
  }
  return results;
}
export async function runProbe() {
  check(navigator.gpu, 'No actual WebGPU');
  const adapter = await navigator.gpu.requestAdapter(); check(adapter, 'No actual adapter');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  device.addEventListener('uncapturederror', e => window.recordM2GpuError(e.error.message));
  const report = { ok: false, device: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
    device: adapter.info.device, description: adapter.info.description, limits: { maxStorageBuffersPerShaderStage: device.limits.maxStorageBuffersPerShaderStage } },
    profile: { h: 26, delta: 5.5, slab: 22, Bsupport: 1e-4, Bliquid: 0.05, solidEpsilon: 1e-4 },
    scope: 'Actual private M2 kernels and exact-pixel cache; analytic fields plus exhaustive raw carriers. Product app proof is a separate campaign.', cases: [] };
  try {
    const cachePipe = await sourcePipeline(device);
    const cachedCode = INK_QUERY_WGSL.replace('let source=inkIntegral(p,IC.options.w);', 'let source=inkCached(p,13u);');
    check(cachedCode !== INK_QUERY_WGSL, 'Cached query anchor changed');
    const cachedQueries = await queryPipeline(device, cachedCode, true);
    const hitCode = INK_QUERY_WGSL.replace('let source=inkIntegral(p,IC.options.w);',
      'let source=vec4f(c*(p.y-IC.domain.y),c*(p.y-IC.domain.y),1.0,0.0);');
    const ratioCode = INK_QUERY_WGSL.replace('corners[j*2u+i]=inkNodes[at.y*IC.dims.x+at.x];',
      'let node=inkNodes[at.y*IC.dims.x+at.x];corners[j*2u+i]=vec2f(select(0.0,node.x/max(node.y,IC.thresholds.x),node.y>=IC.thresholds.x),1.0);');
    check(hitCode !== INK_QUERY_WGSL && ratioCode !== INK_QUERY_WGSL, 'Red query anchor changed');
    const redPipes = { hit: await queryPipeline(device, hitCode), ratio: await queryPipeline(device, ratioCode) };
    report.analytic = await analyticCampaign(device, cachePipe, cachedQueries, redPipes);
    report.carriers = await carrierCampaign(device);
    report.faults = await runFaults(device, { onProgress: item => console.log(JSON.stringify(item)) });
    report.cases = [...report.analytic, ...report.carriers];
    report.ok = report.cases.every(c => c.pass) && report.faults.ok;
  } catch (error) { report.failure = error.stack || String(error); }
  finally { await device.queue.onSubmittedWorkDone().catch(() => {}); device.destroy(); }
  return report;
}
