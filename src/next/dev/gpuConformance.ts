import affine from './conformance/affine.wgsl?raw';
import laplacian from './conformance/laplacian.wgsl?raw';
import histogram from './conformance/histogram.wgsl?raw';
import { gpuConformanceCases } from './gpuConformanceCases';

const sources = { affine, laplacian, histogram };
type CaseId = keyof typeof sources;
export interface GpuConformanceReport {
  readonly status: 'pass' | 'fail';
  readonly adapter: { readonly vendor: string; readonly architecture: string; readonly description: string };
  readonly cases: readonly { readonly id: CaseId; readonly inputCount: number; readonly outputCount: number;
    readonly expected: readonly number[]; readonly actual: readonly number[]; readonly pass: boolean }[];
  readonly errors: readonly string[];
  readonly limits: readonly string[];
}

/** RF-13 L1 correctness runner. Three deliberately small kernels exercise
 * storage reads, writes, a discrete stencil and cross-workgroup atomics. */
export async function runGpuConformance(): Promise<GpuConformanceReport> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  const errors: string[] = [], cases: GpuConformanceReport['cases'][number][] = [];
  device.addEventListener('uncapturederror', event => errors.push(event.error.message));
  try {
    for (const fixture of gpuConformanceCases()) {
      const owned: GPUBuffer[] = [];
      const make = (size: number, usage: GPUBufferUsageFlags) => {
        const buffer = device.createBuffer({ size, usage }); owned.push(buffer); return buffer;
      };
      device.pushErrorScope('validation');
      try {
        const module = device.createShaderModule({ code: sources[fixture.id], label: 'rf13.' + fixture.id });
        const messages = (await module.getCompilationInfo()).messages.filter(message => message.type !== 'info');
        if (messages.length) throw Error('WGSL ' + fixture.id + ': ' + messages.map(message => message.message).join('; '));
        const pipeline = await device.createComputePipelineAsync({ layout: 'auto',
          compute: { module, entryPoint: 'main' } });
        const input = make(fixture.input.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const output = make(fixture.expected.byteLength,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
        const readback = make(fixture.expected.byteLength, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        device.queue.writeBuffer(input, 0, fixture.input);
        device.queue.writeBuffer(output, 0, new Int32Array(fixture.expected.length));
        const bindings = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: { buffer: input } },
          { binding: 1, resource: { buffer: output } },
        ] });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline); pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(fixture.workgroups); pass.end();
        encoder.copyBufferToBuffer(output, 0, readback, 0, fixture.expected.byteLength);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        const actual = new Int32Array(readback.getMappedRange().slice(0));
        readback.unmap();
        const passCase = actual.length === fixture.expected.length
          && actual.every((value, index) => value === fixture.expected[index]);
        cases.push({ id: fixture.id, inputCount: fixture.input.length, outputCount: actual.length,
          expected: [...fixture.expected], actual: [...actual], pass: passCase });
        if (!passCase) errors.push('Oracle mismatch: ' + fixture.id);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      } finally {
        const scoped = await device.popErrorScope();
        if (scoped) errors.push(scoped.message);
        for (const buffer of owned) buffer.destroy();
      }
    }
    await device.queue.onSubmittedWorkDone();
    return { status: cases.length === 3 && cases.every(test => test.pass) && !errors.length ? 'pass' : 'fail',
      adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        description: adapter.info.description }, cases, errors,
      limits: ['Three small correctness cases only; no throughput, fluid solver or second-GPU qualification.'] };
  } finally {
    device.destroy();
  }
}
