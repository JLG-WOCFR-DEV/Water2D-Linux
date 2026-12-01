import shader from './surfaceTension.wgsl?raw';
import type { ApicLayout } from './layout';

/** Dedicated pipelines: scenes without surfaceTension never compile or dispatch this force. */
export class SurfaceTension {
  private readonly params: GPUBuffer;
  private readonly normal: GPUBuffer;
  private readonly curvature: GPUBuffer;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
    sigma: number,
    rho: number,
    dt: number,
  ) {
    const storage = GPUBufferUsage.STORAGE,
      cells = layout.dims.reduce((a, b) => a * b);
    this.params = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new ArrayBuffer(32);
    new Uint32Array(data).set([...layout.dims, 0]);
    new Float32Array(data).set([(dt * sigma) / (rho * layout.dxMetres ** 3), 0, 0, 0], 4);
    device.queue.writeBuffer(this.params, 0, data);
    this.normal = device.createBuffer({ size: cells * 16, usage: storage });
    this.curvature = device.createBuffer({ size: cells * 4, usage: storage });
  }
  async compile(phi: GPUBuffer, velocity: GPUBuffer, weights: GPUBuffer) {
    const module = this.device.createShaderModule({ label: 'CSF surface tension', code: shader });
    const resources = [this.params, phi, this.normal, this.curvature, velocity, weights];
    for (const [entry, bindings] of [
      ['normal', [0, 1, 2]],
      ['curve', [0, 2, 3]],
      ['force', [0, 1, 3, 4, 5]],
    ] as const) {
      const p = await this.device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: entry },
      });
      this.pipelines.set(entry, p);
      this.groups.set(
        entry,
        this.device.createBindGroup({
          layout: p.getBindGroupLayout(0),
          entries: bindings.map((binding) => ({ binding, resource: { buffer: resources[binding] } })),
        }),
      );
    }
  }
  encode(encoder: GPUCommandEncoder): void {
    const cells = this.layout.dims.reduce((a, b) => a * b),
      faces = this.layout.dims.reduce((a, b) => a * (b + 1), 1);
    const pass = encoder.beginComputePass({ label: 'CSF curvature and surface force' });
    for (const entry of ['normal', 'curve', 'force']) {
      pass.setPipeline(this.pipelines.get(entry)!);
      pass.setBindGroup(0, this.groups.get(entry)!);
      pass.dispatchWorkgroups(Math.ceil((entry === 'force' ? faces : cells) / 64));
    }
    pass.end();
  }
  dispose() {
    for (const b of [this.params, this.normal, this.curvature]) b.destroy();
  }
}
