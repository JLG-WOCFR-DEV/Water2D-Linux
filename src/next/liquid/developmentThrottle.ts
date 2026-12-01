/** Development only: a measured GPU wait after the completed image, with no simulation buffer access. */
const shader = /* wgsl */ `
@group(0) @binding(0) var<uniform> rounds: vec4u;
@group(0) @binding(1) var<storage, read_write> state: array<u32>;
@group(0) @binding(2) var image: texture_2d<f32>;
@compute @workgroup_size(64)
fn burn(@builtin(global_invocation_id) id: vec3u) {
  // Reading the rendered image orders this wait after both APIC and rendering. Integer work only.
  var x = state[id.x] ^ bitcast<u32>(textureLoad(image, vec2i(0), 0).x);
  for (var i = 0u; i < rounds.x; i++) {
    x = x * 1664525u + 1013904223u;
    x = (x ^ (x >> 16u)) * 2246822519u;
  }
  state[id.x] = x;
}`;

const GROUPS = 256;
export const DEVELOPMENT_THROTTLES = /* @__PURE__ */ new WeakMap<object, GpuFrameThrottle>();

export class GpuFrameThrottle {
  private readonly uniform: GPUBuffer;
  private readonly state: GPUBuffer;
  private constructor(
    private readonly device: GPUDevice,
    private readonly pipeline: GPUComputePipeline,
    readonly requestedMs: number,
    private iterations = 4096,
    private measuredMs = 0,
  ) {
    this.uniform = device.createBuffer({
      label: 'development GPU wait rounds',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.state = device.createBuffer({
      label: 'development GPU wait state',
      size: 64 * GROUPS * 4,
      usage: GPUBufferUsage.STORAGE,
    });
  }

  static async create(device: GPUDevice, requestedMs: number): Promise<GpuFrameThrottle> {
    const pipeline = await device.createComputePipelineAsync({
      label: 'development GPU wait',
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: shader }), entryPoint: 'burn' },
    });
    const throttle = new GpuFrameThrottle(device, pipeline, requestedMs);
    const texture = device.createTexture({
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    const queries = device.createQuerySet({ type: 'timestamp', count: 2 });
    const resolved = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const staging = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const view = texture.createView();
      for (let attempt = 0; attempt < 5; attempt++) {
        device.queue.writeBuffer(throttle.uniform, 0, new Uint32Array([throttle.iterations, 0, 0, 0]));
        const encoder = device.createCommandEncoder();
        // Keep the GPU busy before the timestamp: a cold, downclocked calibration understates the later workload.
        for (let warm = 0; warm < 8; warm++) throttle.encode(encoder, view);
        throttle.encode(encoder, view, {
          querySet: queries,
          beginningOfPassWriteIndex: 0,
          endOfPassWriteIndex: 1,
        });
        encoder.resolveQuerySet(queries, 0, 2, resolved, 0);
        encoder.copyBufferToBuffer(resolved, 0, staging, 0, 16);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const timestamps = new BigUint64Array(staging.getMappedRange());
        throttle.measuredMs = Number(timestamps[1] - timestamps[0]) / 1e6;
        staging.unmap();
        if (attempt > 0 && Math.abs(throttle.measuredMs / requestedMs - 1) <= 0.05) break;
        if (!(throttle.measuredMs > 0))
          throw new Error('Development GPU wait has no measurable timestamp interval');
        if (attempt < 4)
          throttle.iterations = Math.max(
            1,
            Math.min(100_000_000, Math.round((throttle.iterations * requestedMs) / throttle.measuredMs)),
          );
      }
      if (Math.abs(throttle.measuredMs / requestedMs - 1) > 0.1)
        throw new Error('Development GPU wait calibration exceeded 10% error');
      console.debug(
        'P15 GPU wait ' +
          JSON.stringify({ requestedMs, measuredMs: throttle.measuredMs, iterations: throttle.iterations }),
      );
      return throttle;
    } catch (error) {
      throttle.dispose();
      throw error;
    } finally {
      texture.destroy();
      queries.destroy();
      resolved.destroy();
      staging.destroy();
    }
  }

  encode(
    encoder: GPUCommandEncoder,
    image: GPUTextureView,
    timestampWrites?: GPUComputePassTimestampWrites,
  ): void {
    const bindings = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: { buffer: this.state } },
        { binding: 2, resource: image },
      ],
    });
    const pass = encoder.beginComputePass({
      label: 'development GPU wait',
      ...(timestampWrites ? { timestampWrites } : {}),
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindings);
    pass.dispatchWorkgroups(GROUPS);
    pass.end();
  }
  dispose(): void {
    this.uniform.destroy();
    this.state.destroy();
  }
}
