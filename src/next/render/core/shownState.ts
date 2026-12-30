import type { BodyBufferView } from '../../liquid/apic/ApicSim3d';
import { BindGroups } from './reuse';
import shader from './shownState.wgsl?raw';

/** The objects and the water's levels as the picture shows them between two states of the water (liquid/shownTime.ts). */
export class ShownState {
  private pipelines: { readonly objects: GPUComputePipeline; readonly levels: GPUComputePipeline } | null =
    null;
  private compiling = false;
  private readonly uniform: GPUBuffer;
  private copies: { readonly buffer: GPUBuffer; readonly poses: GPUBuffer } | null = null;
  /** The column heights of the last state and of the one before. */
  private states: { readonly buffers: readonly [GPUBuffer, GPUBuffer]; last: 0 | 1; tick: number } | null =
    null;
  private consecutive = false;

  private readonly bindGroups: BindGroups;
  constructor(private readonly device: GPUDevice) {
    this.bindGroups = new BindGroups(device);
    this.uniform = device.createBuffer({
      label: 'shown instant',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }
  /** Whether the instants between two states can be shown. */
  get ready(): boolean {
    return this.pipelines !== null;
  }
  /** On the first picture of slow motion; until it is ready everything is shown as the solver has it. */
  private async compile(): Promise<void> {
    this.compiling = true;
    const module = this.device.createShaderModule({ label: 'shown state', code: shader }),
      compile = (entryPoint: string) =>
        this.device.createComputePipelineAsync({
          label: `shown ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        });
    const [objects, levels] = await Promise.all([compile('objects'), compile('levels')]);
    this.pipelines = { objects, levels };
  }
  /** The instant of the next passes: seconds before the last state, and the share of a quantum that is. */
  instant(behindSeconds: number, share: number): void {
    if (!this.compiling) this.compile().catch(() => {});
    this.device.queue.writeBuffer(
      this.uniform,
      0,
      new Float32Array([behindSeconds, Math.min(1, share), 0, 0]),
    );
  }
  /** The solver's own objects, or their copies written by this encoder. */
  objects(encoder: GPUCommandEncoder, bodies: BodyBufferView | null): BodyBufferView | null {
    if (!bodies || !bodies.slots || !this.pipelines) return bodies;
    const copy = (label: string, { size }: GPUBuffer) =>
      this.device.createBuffer({
        label,
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, // WaterRenderer.keepForHeld
      });
    this.copies ??= {
      buffer: copy('shown objects', bodies.buffer),
      poses: copy('shown object poses', bodies.poses),
    };
    this.run(
      encoder,
      this.pipelines.objects,
      [
        [1, bodies.buffer],
        [2, bodies.poses],
        [3, this.copies.buffer],
        [4, this.copies.poses],
      ],
      1,
    );
    return { ...bodies, ...this.copies };
  }
  /** `levels` holds the heights of the solver's state `tick`: replaced by those of the instant shown. */
  levels(encoder: GPUCommandEncoder, levels: GPUBuffer, tick: number): void {
    const { size } = levels;
    if (this.states?.buffers[0].size !== size) {
      this.states?.buffers.forEach((buffer) => buffer.destroy());
      const state = () =>
        this.device.createBuffer({
          label: 'water levels of a state',
          size,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
      this.states = { buffers: [state(), state()], last: 0, tick: -1 };
      this.consecutive = false;
    }
    const { states } = this;
    if (tick !== states.tick) {
      this.consecutive = tick === states.tick + 1;
      states.last = states.last === 0 ? 1 : 0;
      states.tick = tick;
    }
    encoder.copyBufferToBuffer(levels, 0, states.buffers[states.last], 0, size);
    if (!this.consecutive || !this.pipelines) return;
    this.run(
      encoder,
      this.pipelines.levels,
      [
        [5, states.buffers[states.last]],
        [6, states.buffers[states.last === 0 ? 1 : 0]],
        [7, levels],
      ],
      Math.ceil(size / 256),
    );
  }
  private run(
    encoder: GPUCommandEncoder,
    pipeline: GPUComputePipeline,
    buffers: readonly (readonly [number, GPUBuffer])[],
    groups: number,
  ): void {
    const pass = encoder.beginComputePass({ label: pipeline.label });
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      this.bindGroups.get(
        pipeline,
        [[0, this.uniform] as const, ...buffers].map(([binding, buffer]) => [binding, { buffer }] as const),
      ),
    );
    pass.dispatchWorkgroups(groups);
    pass.end();
  }
  dispose(): void {
    for (const buffer of [
      this.uniform,
      this.copies?.buffer,
      this.copies?.poses,
      ...(this.states?.buffers ?? []),
    ])
      buffer?.destroy();
  }
}
