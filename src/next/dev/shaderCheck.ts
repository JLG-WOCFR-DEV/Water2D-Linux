import { kGridScan, kGridScanAdd } from '../../wgsl3d';
import { uniformLayout, type UniformValue } from '../params/uniformLayout';
import { uniformParams } from '../params';
import { loadShader, shaderEntries, shaderEntryPoints, shaderSources, shaderVariants } from '../shaders/catalog';
import { compilationIssues } from '../shaders/diagnostics';
import { shaderLocation } from '../shaders/preprocess';

const SENTINEL = 0xa5a5a5a5;
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }

/** A single correctness fixture, never an FPS benchmark or product solver. */
export async function runShaderCheck() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  const errors: string[] = [], buffers = new Set<GPUBuffer>();
  let resident = 0, peak = 0, scopes = 3;
  device.addEventListener('uncapturederror', event => errors.push(event.error.message));
  device.lost.then(info => { if (info.reason !== 'destroyed') errors.push(`device lost: ${info.message}`); });
  const allocate = (size: number, usage: GPUBufferUsageFlags, data?: Uint8Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => {
    const buffer = device.createBuffer({ size, usage }); buffers.add(buffer); resident += size; peak = Math.max(peak, resident);
    if (data) device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  };
  const destroy = (buffer: GPUBuffer) => { if (buffers.delete(buffer)) { resident -= buffer.size; buffer.destroy(); } };
  const read = async (source: GPUBuffer) => {
    const staging = allocate(source.size, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    try {
      const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(source, 0, staging, 0, source.size);
      device.queue.submit([encoder.finish()]); await staging.mapAsync(GPUMapMode.READ);
      const copy = new Uint32Array(staging.getMappedRange().slice(0)); staging.unmap(); return copy;
    } finally { destroy(staging); }
  };
  const scanLayout = uniformLayout('GridScanParams', uniformParams);
  const pipelines = new Map<string, GPUComputePipeline>();
  const compiled: { entry: string; variant: string; messages: number }[] = [], covered = new Set<string>();
  for (const scope of ['internal', 'out-of-memory', 'validation'] as const) device.pushErrorScope(scope);
  try {
    for (const [index, variant] of shaderVariants.entries()) for (const entry of shaderEntries) {
      const prepared = loadShader(entry, variant);
      prepared.dependencies.forEach(file => covered.add(file));
      const module = device.createShaderModule({ code: prepared.code, label: `${entry}:${index}` });
      const info = await module.getCompilationInfo();
      const issues = compilationIssues(info.messages);
      assert(!issues.length, JSON.stringify(issues.map(issue => ({ type: issue.type, message: issue.message,
        lineNum: issue.lineNum, linePos: issue.linePos, source: shaderLocation(prepared, issue.lineNum) }))));
      pipelines.set(`${entry}:${index}`, await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: shaderEntryPoints[entry] } }));
      compiled.push({ entry, variant: JSON.stringify(variant), messages: info.messages.length });
    }
    assert(Object.keys(shaderSources).every(file => covered.has(file)), 'Uncompiled shader source in catalog');
    for (const [name, code] of [['legacyBlock', kGridScan], ['legacyAdd', kGridScanAdd]]) {
      const module = device.createShaderModule({ code, label: name });
      assert(!compilationIssues((await module.getCompilationInfo()).messages).length, `${name} compilation failed`);
      pipelines.set(name, await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } }));
    }
    const scan = async (data: Uint32Array<ArrayBuffer>, variant: number | 'legacy') => {
      const owned: GPUBuffer[] = [];
      const make = (size: number, usage: GPUBufferUsageFlags, init?: Uint8Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => {
        const buffer = allocate(size, usage, init); owned.push(buffer); return buffer;
      };
      try {
        const workgroup = variant === 'legacy' ? 256 : shaderVariants[variant].WORKGROUP;
        const blockPipeline = pipelines.get(variant === 'legacy' ? 'legacyBlock' : `scan/block.wgsl:${variant}`)!;
        const addPipeline = pipelines.get(variant === 'legacy' ? 'legacyAdd' : `scan/add.wgsl:${variant}`)!;
        const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
        let input = make(Math.max(4, data.byteLength), storage, data.length ? data : undefined), count = data.length;
        const levels: { count: number; groups: number; input: GPUBuffer; prefix: GPUBuffer; sums: GPUBuffer; params: GPUBuffer }[] = [];
        do {
          const groups = Math.max(1, Math.ceil(count / (workgroup * 2)));
          const initial = new Uint32Array(count + 1); initial[count] = SENTINEL;
          const prefix = make(initial.byteLength, storage, initial), sums = make(groups * 4, storage);
          const paramsData = variant === 'legacy' ? new Uint8Array(new Uint32Array([count, 0, 0, 0]).buffer) : scanLayout.encode({ 'scan.count': count });
          const params = make(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, paramsData);
          levels.push({ count, groups, input, prefix, sums, params }); input = sums; count = groups;
        } while (count > 1);
        const encoder = device.createCommandEncoder();
        for (const level of levels) {
          const pass = encoder.beginComputePass(); pass.setPipeline(blockPipeline);
          pass.setBindGroup(0, device.createBindGroup({ layout: blockPipeline.getBindGroupLayout(0), entries: [level.params, level.input, level.prefix, level.sums].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
          pass.dispatchWorkgroups(level.groups); pass.end();
        }
        for (let i = levels.length - 2; i >= 0; i--) {
          const level = levels[i], pass = encoder.beginComputePass(); pass.setPipeline(addPipeline);
          pass.setBindGroup(0, device.createBindGroup({ layout: addPipeline.getBindGroupLayout(0), entries: [level.params, level.prefix, levels[i + 1].prefix].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
          pass.dispatchWorkgroups(Math.max(1, Math.ceil(level.count / workgroup))); pass.end();
        }
        device.queue.submit([encoder.finish()]);
        const prefix = await read(levels[0].prefix), totals = await read(levels.at(-1)!.sums);
        assert(prefix[data.length] === SENTINEL, `Scan overwrote tail at ${data.length}`);
        return { prefix: prefix.slice(0, data.length), total: totals[0] };
      } finally { owned.forEach(destroy); }
    };
    const cases: { count: number; total: number; variants: number }[] = [];
    let chart: Uint32Array<ArrayBuffer> = new Uint32Array();
    for (const count of [0, 1, 511, 512, 513, 2049]) {
      const data = Uint32Array.from({ length: count }, (_, i) => (i * 17 + 3) % 23);
      let total = 0;
      const expected = Uint32Array.from(data, value => { const prefix = total; total += value; return prefix; });
      const legacy = await scan(data, 'legacy');
      assert(legacy.total === total && legacy.prefix.every((value, i) => value === expected[i]), `Legacy/oracle mismatch at ${count}`);
      for (let variant = 0; variant < shaderVariants.length; variant++) {
        const next = await scan(data, variant);
        assert(next.total === total && next.prefix.every((value, i) => value === expected[i] && value === legacy.prefix[i]), `Next/legacy/oracle mismatch at ${count}/${variant}`);
        chart = next.prefix;
      }
      cases.push({ count, total, variants: shaderVariants.length });
    }
    const layout = uniformLayout('LayoutProbe', uniformParams);
    const values: Record<string, UniformValue> = { 'probe.scalar': 0.5, 'probe.pair': [1.5, 2.5], 'probe.triple': [3.5, 4.5, 5.5],
      'probe.integer': -123456, 'probe.color': [6.5, 7.5, 8.5, 9.5], 'probe.matrix': Array.from({ length: 16 }, (_, i) => 10.5 + i), 'probe.count': 4294967295 };
    const data = layout.encode(values), uniform = allocate(data.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, data);
    const output = allocate(28 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const pipeline = pipelines.get('probe/layout.wgsl:0')!, encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [uniform, output].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    pass.dispatchWorkgroups(1); pass.end(); device.queue.submit([encoder.finish()]);
    const actual = await read(output), expected = new Uint32Array(28), view = new DataView(expected.buffer);
    const ordered = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, -123456, 6.5, 7.5, 8.5, 9.5, ...Array.from({ length: 16 }, (_, i) => 10.5 + i), 4294967295];
    ordered.forEach((value, i) => { if (i === 6) view.setInt32(i * 4, value, true); else if (i === 27) view.setUint32(i * 4, value, true); else view.setFloat32(i * 4, value, true); });
    assert(actual.every((value, i) => value === expected[i]), 'Uniform packing mismatch');
    destroy(uniform); destroy(output);
    await device.queue.onSubmittedWorkDone();
    while (scopes > 0) { scopes--; const error = await device.popErrorScope(); if (error) errors.push(error.message); }
    assert(!errors.length, errors.join('\n')); assert(buffers.size === 0 && resident === 0, 'Private buffers retained');
    const canvas = document.querySelector<HTMLCanvasElement>('#result'), ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.fillStyle = '#eff6ff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#2563eb';
      for (let x = 0; x < canvas.width; x++) { const height = chart[Math.floor(x * chart.length / canvas.width)] / chart[chart.length - 1] * (canvas.height - 12); ctx.fillRect(x, canvas.height - height, 1, height); }
    }
    return { status: 'pass', adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description },
      compiled, cases, comparedPrefixes: cases.reduce((sum, test) => sum + test.count * test.variants, 0), uniformWords: actual.length, uniformBytes: layout.size,
      residentBytes: resident, peakBufferBytes: peak, errors, limits: ['Correctness only; no performance qualification; other GPUs unqualified.'] };
  } finally {
    buffers.forEach(buffer => buffer.destroy());
    while (scopes > 0) { scopes--; try { await device.popErrorScope(); } catch {} }
    device.destroy();
  }
}
