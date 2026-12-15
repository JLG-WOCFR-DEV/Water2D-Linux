import shader from './surfaceTension.wgsl?raw';
import type { ApicLayout } from './layout';

/** Dedicated pipelines: scenes without surfaceTension never compile or dispatch this force. */
export class SurfaceTension {
  private readonly params: GPUBuffer;
  private readonly normal: GPUBuffer;
  private readonly smoothedNormal: GPUBuffer | null;
  private readonly curvature: GPUBuffer;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
    sigma: number,
    rho: number,
    dt: number,
    private readonly normalSmoothing = false,
    private readonly balanced = false,
  ) {
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      cells = layout.dims.reduce((a, b) => a * b);
    this.params = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new ArrayBuffer(32);
    new Uint32Array(data).set([...layout.dims, 0]);
    new Float32Array(data).set([(dt * sigma) / (rho * layout.dxMetres ** 3), 0, 0, 0], 4);
    device.queue.writeBuffer(this.params, 0, data);
    this.normal = device.createBuffer({ size: cells * 16, usage: storage });
    this.smoothedNormal = normalSmoothing
      ? device.createBuffer({ size: cells * 16, usage: storage })
      : null;
    this.curvature = device.createBuffer({ size: cells * 4, usage: storage });
  }
  async compile(phi: GPUBuffer, velocity: GPUBuffer, weights: GPUBuffer) {
    const module = this.device.createShaderModule({ label: 'CSF surface tension', code: shader });
    const curveNormal = this.smoothedNormal ?? this.normal;
    const stages: Array<readonly [string, readonly (readonly [number, GPUBuffer])[]]> = [
      [
        'normal',
        [
          [0, this.params],
          [1, phi],
          [2, this.normal],
        ],
      ],
      ...(this.smoothedNormal
        ? [
            [
              'smoothNormal',
              [
                [0, this.params],
                [1, phi],
                [2, this.normal],
                [6, this.smoothedNormal],
              ],
            ] as const,
          ]
        : []),
      [
        'curve',
        [
          [0, this.params],
          [2, curveNormal],
          [3, this.curvature],
        ],
      ],
      [
        this.balanced ? 'forceBalanced' : 'force',
        [
          [0, this.params],
          [1, phi],
          [3, this.curvature],
          [4, velocity],
          [5, weights],
        ],
      ],
    ];
    for (const [entry, bindings] of stages) {
      const p = await this.device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: entry },
      });
      this.pipelines.set(entry, p);
      this.groups.set(
        entry,
        this.device.createBindGroup({
          layout: p.getBindGroupLayout(0),
          entries: bindings.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
        }),
      );
    }
  }
  encode(encoder: GPUCommandEncoder): void {
    const cells = this.layout.dims.reduce((a, b) => a * b),
      faces = this.layout.dims.reduce((a, b) => a * (b + 1), 1);
    const pass = encoder.beginComputePass({ label: 'CSF curvature and surface force' });
    const forceEntry = this.balanced ? 'forceBalanced' : 'force';
    const entries = this.normalSmoothing
      ? ['normal', 'smoothNormal', 'curve', forceEntry]
      : ['normal', 'curve', forceEntry];
    for (const entry of entries) {
      pass.setPipeline(this.pipelines.get(entry)!);
      pass.setBindGroup(0, this.groups.get(entry)!);
      pass.dispatchWorkgroups(Math.ceil((entry === forceEntry ? faces : cells) / 64));
    }
    pass.end();
  }
  /** N3.2 diagnostic readback of cell-centred curvature (cells^-1). */
  async readCurvature(): Promise<Float32Array> {
    const staging = this.device.createBuffer({
      size: this.curvature.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder({ label: 'read CSF curvature' });
    encoder.copyBufferToBuffer(this.curvature, 0, staging, 0, this.curvature.size);
    this.device.queue.submit([encoder.finish()]);
    try {
      await staging.mapAsync(GPUMapMode.READ);
      const copy = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      return copy;
    } finally {
      staging.destroy();
    }
  }
  dispose() {
    for (const b of [this.params, this.normal, this.curvature]) b.destroy();
    this.smoothedNormal?.destroy();
  }
}
