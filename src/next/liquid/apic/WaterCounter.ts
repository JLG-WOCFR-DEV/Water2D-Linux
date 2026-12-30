import particle from './particleLayout.wgsl?raw';
import shader from './waterCount.wgsl?raw';

/**
 * Expert mode, « Compte de l'eau »: counts the particles still in the tank, apart from the counters the solver keeps when
 * it makes or takes one away; the two agree only if no water is lost. Created on first use, run only while looked at.
 */
export class WaterCounter {
  private readonly pipeline: GPUComputePipeline;
  private readonly params: GPUBuffer;
  private readonly found: GPUBuffer;
  private readonly group: GPUBindGroup;

  constructor(
    private readonly device: GPUDevice,
    private readonly dims: readonly [number, number, number],
    particles: GPUBuffer,
  ) {
    const code = particle + '\n' + shader;
    this.pipeline = device.createComputePipeline({
      label: 'water count',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'water count', code }),
        entryPoint: 'countWater',
      },
    });
    this.params = device.createBuffer({
      label: 'water count params',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.found = device.createBuffer({
      label: 'water count',
      size: 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: particles } },
        { binding: 2, resource: { buffer: this.found } },
      ],
    });
  }

  /** Particles in the tank, among the first `made`. */
  async read(made: number): Promise<number> {
    const { device } = this,
      staging = device.createBuffer({
        label: 'water count readback',
        size: 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      }),
      encoder = device.createCommandEncoder({ label: 'water count' });
    device.queue.writeBuffer(this.params, 0, new Uint32Array([...this.dims, made]));
    encoder.clearBuffer(this.found);
    const pass = encoder.beginComputePass({ label: 'water count' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.dispatchWorkgroups(Math.ceil(made / 64));
    pass.end();
    encoder.copyBufferToBuffer(this.found, 0, staging, 0, 4);
    device.queue.submit([encoder.finish()]);
    try {
      await staging.mapAsync(GPUMapMode.READ);
      return new Uint32Array(staging.getMappedRange())[0];
    } finally {
      staging.destroy();
    }
  }

  destroy(): void {
    this.params.destroy();
    this.found.destroy();
  }
}
