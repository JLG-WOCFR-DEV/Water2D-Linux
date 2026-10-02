/** GPU red discriminants owned only by the M2 harness.
 * This module never changes product files or enables a broken product mode.
 * runFaults borrows the caller's GPUDevice and destroys every resource it creates.
 * Results are observations only after execution; importing the module proves nothing.
 */
import { InkField2D, INK_RECONSTRUCTION_WGSL } from '/src/inkField2d.ts';
import { inkShadeProgram2D } from '/src/inkShade2d.ts';
import { reconstructField, composeLinear, compareVectors } from './oracle.mjs';
import { SIGMA } from './oracle-cases.mjs';

const FIELD_TOLERANCE = 3e-4;
const COMPOSITION_TOLERANCE = 1e-4;
const check = (value, message) => { if (!value) throw new Error(message); };
const progress = (helpers, data) => { if (helpers.onProgress) helpers.onProgress(data); };

function storage(device, bytes, owned) {
  const result = device.createBuffer({ size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  owned.push(result); return result;
}
async function read(device, source, bytes) {
  const stage = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  let mapped = false;
  try {
    const enc = device.createCommandEncoder(); enc.copyBufferToBuffer(source, 0, stage, 0, bytes);
    device.queue.submit([enc.finish()]); await stage.mapAsync(GPUMapMode.READ); mapped = true;
    return new Float32Array(stage.getMappedRange().slice(0));
  } finally { if (mapped) stage.unmap(); stage.destroy(); }
}
async function pipeline(device, code, entryPoint, label) {
  const module = device.createShaderModule({ code, label });
  const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
  check(errors.length === 0, label + ': ' + errors.map(m => m.message).join('\n'));
  return await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint }, label });
}
function fieldComparison(values, reference) {
  let failedNodes = 0, maximumAbsoluteError = 0, maximumRelativeError = 0, peak = 0;
  let observedA = 0, observedB = 0, referenceA = 0, referenceB = 0;
  for (let i = 0; i < reference.b.length; i++) {
    const error = Math.max(Math.abs(values[i * 2] - reference.a[i]), Math.abs(values[i * 2 + 1] - reference.b[i]));
    const relative = error / Math.max(1, reference.b[i]);
    maximumAbsoluteError = Math.max(maximumAbsoluteError, error);
    maximumRelativeError = Math.max(maximumRelativeError, relative);
    if (error > FIELD_TOLERANCE * Math.max(1, reference.b[i])) failedNodes++;
    if (reference.b[i] > reference.b[peak]) peak = i;
    observedA += values[i * 2]; observedB += values[i * 2 + 1];
    referenceA += reference.a[i]; referenceB += reference.b[i];
  }
  const expectedC = reference.a[peak] / reference.b[peak];
  const actualC = values[peak * 2] / values[peak * 2 + 1];
  return { pass: failedNodes === 0, tolerance: FIELD_TOLERANCE, failedNodes,
    maximumAbsoluteError, maximumRelativeError, nodeCount: reference.b.length,
    observed: { summedA: observedA, summedB: observedB, peakIndex: peak,
      peakA: values[peak * 2], peakB: values[peak * 2 + 1], peakC: actualC },
    expected: { summedA: referenceA, summedB: referenceB,
      peakA: reference.a[peak], peakB: reference.b[peak], peakC: expectedC },
    observedRatios: { summedA: observedA / referenceA, summedB: observedB / referenceB,
      peakB: values[peak * 2 + 1] / reference.b[peak], peakC: actualC / expectedC } };
}
async function truncationFaults(device, helpers) {
  const capacity = 128, owned = [];
  const pv = new Float32Array(capacity * 4), alive = new Uint32Array(capacity);
  const material = new Uint32Array(capacity * 4), concentrations = new Float32Array(material.buffer);
  const raw = { x: [], y: [], c: [], alive: [] };
  for (let i = 0; i < capacity; i++) {
    pv[i * 4] = 33 + (i % 11 - 5) * 0.035;
    pv[i * 4 + 1] = 33 + (Math.floor(i / 11) % 11 - 5) * 0.035;
    alive[i] = 1; material[i * 4] = i + 1; concentrations[i * 4 + 2] = i < 64 ? 0.05 : 0.85;
    raw.x.push(pv[i * 4]); raw.y.push(pv[i * 4 + 1]);
    raw.c.push(concentrations[i * 4 + 2]); raw.alive.push(1);
  }
  const profile = { schema: 1, speciesId: 1, reference: 'artistic-dilute',
    absorptionPerUnitAtReference: SIGMA, diffusionPerSecond: 0 };
  let owner;
  try {
    const physical = storage(device, pv.byteLength, owned), living = storage(device, alive.byteLength, owned),
      attributes = storage(device, material.byteLength, owned);
    device.queue.writeBuffer(physical, 0, pv); device.queue.writeBuffer(living, 0, alive);
    device.queue.writeBuffer(attributes, 0, material);
    const source = { kind: 'gpu', width: 66, height: 66, capacity, profile, epoch: 109, revision: 1,
      residentBytes: 0, pv: physical, alive: living, material: attributes };
    owner = await InkField2D.create(device, { width: 66, height: 66, renderWidth: 32, capacity,
      profile, cpu: false, materialResidentBytes: 0 });
    const grid = { originX: -26, originY: -26, spacing: 5.5, nx: owner.layout.nx, ny: owner.layout.ny,
      supportRadius: 26, supportThreshold: 1e-4, liquidThreshold: 0.05, solidEpsilon: 1e-4 };
    const reference = reconstructField(raw, grid, []);
    const enc = device.createCommandEncoder();
    owner.encode(enc, source, { solids: [], viewCx: 0, viewZoom: 1, viewPanX: 0, cssWidth: 66 });
    device.queue.submit([enc.finish()]);
    const full = fieldComparison(await read(device, owner.fieldBuffer, owner.layout.sizes.field), reference);
    const initialDiagnostics = Array.from(await owner.readDiagnostics());
    check(full.pass && initialDiagnostics[0] === capacity && initialDiagnostics[1] === 0 && initialDiagnostics[2] === 0,
      'Full CAP128 product reconstruction failed before red faults');
    const anchor = '  visits++;atomicAdd(&diagnostics[3],1u);';
    check(INK_RECONSTRUCTION_WGSL.split(anchor).length === 2, 'Truncation fault anchor is not unique');
    const faults = [];
    for (const limit of [40, 64]) {
      const altered = INK_RECONSTRUCTION_WGSL.replace(anchor, `  if(visits>=${limit}u){break;}\n${anchor}`);
      const fault = await pipeline(device, altered, 'field', 'm2.harness-only.truncate-' + limit);
      const inputs = device.createBindGroup({ layout: fault.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: physical } }, { binding: 2, resource: { buffer: attributes } },
        { binding: 3, resource: { buffer: owner.headsBuffer } }, { binding: 4, resource: { buffer: owner.diagnosticsBuffer } },
      ] });
      const optics = device.createBindGroup({ layout: fault.getBindGroupLayout(1), entries: owner.opticsEntries().slice(0, 3) });
      const redEncoder = device.createCommandEncoder(), pass = redEncoder.beginComputePass();
      pass.setPipeline(fault); pass.setBindGroup(0, inputs); pass.setBindGroup(1, optics);
      pass.dispatchWorkgroups(Math.ceil(grid.nx * grid.ny / 64)); pass.end();
      device.queue.submit([redEncoder.finish()]);
      const comparison = fieldComparison(await read(device, owner.fieldBuffer, owner.layout.sizes.field), reference);
      const diagnostic = Array.from(await owner.readDiagnostics());
      check(diagnostic[1] === 0 && diagnostic[2] === 0, 'Red was not a silent numerical truncation');
      check(!comparison.pass && comparison.failedNodes > 0, 'Truncate-' + limit + ' did not discriminate');
      faults.push({ name: 'silent-private-list-truncation-' + limit, limit, comparison, diagnostic,
        discriminates: !comparison.pass, proofKind: 'actual product field WGSL modified only by harness break' });
      progress(helpers, { phase: 'truncation-fault', limit, discriminates: !comparison.pass });
    }
    return { pass: full.pass && faults.every(f => f.discriminates), scope: 'Private field GPU kernels on 128 dense raw carriers; no physical solver or product runtime fault mode',
      capacity, aliveCount: capacity, grid, baseline: full, baselineDiagnostics: initialDiagnostics, faults,
      allocations: { ownerBytes: owner.residentBytes, rawFixtureBytes: pv.byteLength + alive.byteLength + material.byteLength,
        peakExtraReadbackBytes: owner.layout.sizes.field, hostSourceBytes: pv.byteLength + alive.byteLength + material.byteLength } };
  } finally { owner?.destroy(); for (const b of owned) b.destroy(); }
}

function snippetCode(line, variant) {
  const absorption = variant === 'absorb-reflection' ? `col+=reflection;\n${line}`
    : variant === 'absorption-after-gamma' ? `col=pow(max(col+reflection,vec3f(0.0)),vec3f(1.0/2.2));\n${line}`
      : `${line}\ncol+=reflection;`;
  const display = variant === 'absorption-after-gamma' ? 'col' : 'pow(max(col,vec3f(0.0)),vec3f(1.0/2.2))';
  return /* wgsl */ `
@group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> outputs:array<vec4f>;
@compute @workgroup_size(64) fn arithmetic(@builtin(global_invocation_id) id:vec3u){
 let base=id.x*4u;if(base>=arrayLength(&inputs)){return;}
 let radiance=inputs[base];let sigmaCam=inputs[base+1u];let reflectionSource=inputs[base+2u];
 let visibility=inputs[base+3u].x;
 var col=radiance.xyz;let reflection=reflectionSource.xyz;
 let inkTcam=exp(-sigmaCam.xyz*sigmaCam.w);let inkTsource=exp(-sigmaCam.xyz*reflectionSource.w);
 let inkG=max(radiance.w,0.0);let inkAlpha=inkG/(1.0+inkG)*visibility;
 ${absorption}
 outputs[base]=vec4f(col,0.0);outputs[base+1u]=vec4f(${display},inkAlpha);
 outputs[base+2u]=vec4f(inkTcam,sigmaCam.w);outputs[base+3u]=vec4f(inkTsource,reflectionSource.w);
}`;
}
async function compositionFaults(device, helpers) {
  const product = inkShadeProgram2D();
  const wanted = 'col=col*inkTcam*(vec3f(1.0-inkAlpha)+inkAlpha*inkTsource);';
  const matching = product.split('\n').filter(line => line.trim() === wanted);
  check(matching.length === 1 && product.split(wanted).length === 2, 'Exact product composition anchor changed or duplicated');
  const productLine = matching[0];
  const fixtures = [
    { name: 'nonneutral-visible', L0: [0.8, 0.65, 0.5], g: 1.25, cameraIntegral: 8.8, sourceIntegral: 23.5, visibility: 1, reflection: [0.25, 0.18, 0.1] },
    { name: 'opaque-direct-zero-historical-residue', L0: [0.9, 0.6, 0.4], g: 2, cameraIntegral: 11, sourceIntegral: 17, visibility: 0, reflection: [0.3, 0.15, 0.08] },
    { name: 'source-only', L0: [0.75, 0.55, 0.35], g: 1.5, cameraIntegral: 0, sourceIntegral: 20, visibility: 1, reflection: [0.2, 0.15, 0.1] },
    { name: 'zero-neutral-arithmetic', L0: [0.6, 0.5, 0.4], g: 1.25, cameraIntegral: 0, sourceIntegral: 0, visibility: 1, reflection: [0.25, 0.18, 0.1] },
  ];
  const data = new Float32Array(fixtures.length * 16), owned = [];
  fixtures.forEach((f, i) => data.set([...f.L0, f.g, ...SIGMA, f.cameraIntegral,
    ...f.reflection, f.sourceIntegral, f.visibility, 0, 0, 0], i * 16));
  // Reference starts from the actual f32 values uploaded, computes alpha, Beer,
  // La/Ld partition and composeLinear independently in binary64, then gamma.
  const reference = fixtures.map((f, i) => {
    const at = i * 16, L0 = Array.from(data.slice(at, at + 3)), g = data[at + 3], sigma = Array.from(data.slice(at + 4, at + 7)),
      cameraIntegral = data[at + 7], reflection = Array.from(data.slice(at + 8, at + 11)), sourceIntegral = data[at + 11], visibility = data[at + 12];
    const alpha = g / (1 + g) * visibility;
    const camera = { transmission: sigma.map(s => Math.exp(-s * cameraIntegral)) };
    const source = { transmission: sigma.map(s => Math.exp(-s * sourceIntegral)) };
    const linear = composeLinear({ ambient: L0.map(v => v * (1 - alpha)), direct: L0.map(v => v * alpha), reflection }, camera, source);
    return { name: f.name, uploaded: { L0, g, sigma, cameraIntegral, sourceIntegral, visibility, reflection },
      alpha, cameraTransmission: camera.transmission, sourceTransmission: source.transmission, linear,
      displayGamma: linear.map(v => Math.max(v, 0) ** (1 / 2.2)) };
  });
  try {
    const input = storage(device, data.byteLength, owned), output = storage(device, data.byteLength, owned);
    device.queue.writeBuffer(input, 0, data);
    const variants = [];
    for (const name of ['product-snippet', 'absorb-reflection', 'absorption-after-gamma']) {
      const p = await pipeline(device, snippetCode(productLine, name), 'arithmetic', 'm2.harness-only.' + name);
      const bg = device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [input, output].map((b, binding) => ({ binding, resource: { buffer: b } })) });
      const enc = device.createCommandEncoder(), pass = enc.beginComputePass();pass.setPipeline(p);pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(fixtures.length / 64));pass.end();device.queue.submit([enc.finish()]);
      const result = await read(device, output, data.byteLength);
      const cases = reference.map((expected, i) => {
        const at = i * 16, linear = Array.from(result.slice(at, at + 3)), displayGamma = Array.from(result.slice(at + 4, at + 7));
        const linearComparison = compareVectors(linear, expected.linear, COMPOSITION_TOLERANCE);
        const displayComparison = compareVectors(displayGamma, expected.displayGamma, COMPOSITION_TOLERANCE);
        return { name: expected.name, linear, displayGamma, linearComparison, displayComparison,
          observedDisplayRatios: displayGamma.map((v, k) => v / expected.displayGamma[k]),
          pass: linearComparison.pass && displayComparison.pass };
      });
      const nonneutral = cases.filter(c => c.name !== 'zero-neutral-arithmetic');
      variants.push({ name, cases, allMatchReference: cases.every(c => c.pass),
        discriminates: name !== 'product-snippet' && nonneutral.some(c => !c.displayComparison.pass) });
      progress(helpers, { phase: 'composition-fault', name, matchesReference: cases.every(c => c.pass) });
    }
    const green = variants.find(v => v.name === 'product-snippet'), red = variants.filter(v => v.name !== 'product-snippet');
    check(green.allMatchReference, 'Exact product arithmetic snippet failed f64 reference');
    check(red.every(v => v.discriminates), 'An arithmetic red fault did not discriminate');
    return { pass: green.allMatchReference && red.every(v => v.discriminates),
      proofKind: 'arithmetic-snippet diagnostic; exact product composition line in isolated compute pipeline',
      exclusions: 'Does not qualify native fragment, sceneBG partition, screen coverage, surface reflection appearance, or real app; those require separate product captures.',
      productCompositionLine: productLine, tolerance: COMPOSITION_TOLERANCE,
      gamma: { exponent: '1/2.2', scope: 'controlled positive-radiance arithmetic, no ACES curve in this isolated diagnostic' },
      reference, variants, allocations: { ownedBufferBytes: data.byteLength * 2,
        peakReadbackBytes: data.byteLength, hostUploadBytes: data.byteLength } };
  } finally { for (const b of owned) b.destroy(); }
}

/** Integration: import { runFaults } from './browser-faults.mjs';
 * await runFaults(device, { onProgress: item => console.log(JSON.stringify(item)) });
 * The device remains owned by the caller. No server, solver, or browser is launched.
 */
export async function runFaults(device, helpers = {}) {
  const gpuErrors = [];
  const listener = event => gpuErrors.push(event.error?.message ?? String(event.error));
  device.addEventListener('uncapturederror', listener);
  const report = { ok: false, proofKind: 'Executed GPU harness red/green; not an application or native-fragment qualification',
    sourceScope: 'Product imports read-only; every fault and arithmetic pipeline belongs to this harness', gpuErrors };
  try {
    report.truncation = await truncationFaults(device, helpers);
    report.composition = await compositionFaults(device, helpers);
    await device.queue.onSubmittedWorkDone();
    report.ok = report.truncation.pass && report.composition.pass && gpuErrors.length === 0;
  } catch (error) { report.failure = error.stack ?? String(error); }
  finally { await device.queue.onSubmittedWorkDone().catch(() => {}); device.removeEventListener('uncapturederror', listener); }
  return report;
}
