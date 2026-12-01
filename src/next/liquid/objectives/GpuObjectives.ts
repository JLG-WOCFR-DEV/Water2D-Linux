import shader from './objectives.wgsl?raw';
import type { Vec3 } from '../../contracts/common';
import type { ObjectiveReading, ObjectiveSpec } from './model';
import { OBJECTIVE_GROUP_SIZE, objectiveReading } from './reduction';
import { materialCode } from '../apic/materials';

/** Lazily constructed by the first read. Owns only derived buffers; never writes simulation state. */
export class GpuObjectives {
  private readonly params: GPUBuffer;
  private readonly partials: GPUBuffer;
  private readonly result: GPUBuffer;
  private readonly staging: GPUBuffer;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly ready: Promise<void>;
  private busy = false;
  private disposed = false;
  constructor(
    private readonly device: GPUDevice,
    private readonly inputs: {
      particles: GPUBuffer;
      codes: GPUBuffer;
      bodies: GPUBuffer;
      overflow: GPUBuffer;
      capacity: number;
      origin: Vec3;
      dx: number;
      open: boolean;
    },
  ) {
    this.params = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.partials = device.createBuffer({
      size: Math.ceil(inputs.capacity / OBJECTIVE_GROUP_SIZE) * 8,
      usage: GPUBufferUsage.STORAGE,
    });
    this.result = device.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.staging = device.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.ready = this.compile();
  }
  private async compile() {
    const module = this.device.createShaderModule({ label: 'read-only objective reductions', code: shader });
    const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (this.disposed) return;
    if (errors.length) throw new Error(errors.map((e) => e.message).join('\n'));
    const resources: Record<number, GPUBuffer> = {
      0: this.params,
      1: this.inputs.particles,
      2: this.inputs.codes,
      3: this.partials,
      4: this.result,
      5: this.inputs.overflow,
      6: this.inputs.bodies,
    };
    for (const kind of [0, 1, 2, 3])
      for (const entry of kind === 3 ? ['body'] : ['gather', 'finish']) {
        const key = `${kind}.${entry}`;
        const pipeline = await this.device.createComputePipelineAsync({
          layout: 'auto',
          compute: { module, entryPoint: entry, constants: entry === 'body' ? {} : { KIND: kind } },
        });
        if (this.disposed) return;
        const bindings = entry === 'body' ? [0, 4, 6] : entry === 'gather' ? [0, 1, 2, 3] : [0, 3, 4, 5];
        this.pipelines.set(key, pipeline);
        this.groups.set(
          key,
          this.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: bindings.map((binding) => ({ binding, resource: { buffer: resources[binding] } })),
          }),
        );
      }
  }
  /** One transfer at a time, 8 bytes. Clock/count captured after warm-up, immediately before submission. */
  async read(
    objective: ObjectiveSpec,
    state: () => { count: number; tick: number; simSeconds: number },
  ): Promise<ObjectiveReading> {
    if (this.busy) throw new Error('Objective transfer already in flight');
    this.busy = true;
    try {
      await this.ready;
      if (this.disposed) throw new Error('Objectives disposed');
      const { count, tick, simSeconds } = state(),
        clock = { tick, simSeconds },
        { origin, dx, open } = this.inputs;
      const p = objective.parameters,
        bounds = 'tankBoundsMetres' in p ? p.tankBoundsMetres : p.regionMetres;
      const kind = ['volume-in-region', 'max-height', 'max-spill', 'body-in-region'].indexOf(objective.kind);
      const bytes = new ArrayBuffer(64),
        f = new Float32Array(bytes),
        u = new Uint32Array(bytes);
      f.set(bounds.min, 0);
      f.set(bounds.max, 4);
      f.set([...origin, dx], 8);
      const slot = 'bodyId' in p && /^body-[0-7]$/.test(p.bodyId) ? Number(p.bodyId.slice(5)) : 8;
      const groups = Math.ceil(count / OBJECTIVE_GROUP_SIZE);
      u.set(
        [
          kind === 3 ? slot : count,
          'materialId' in p && p.materialId !== null ? materialCode(p.materialId) : 0,
          groups,
          Number(open),
        ],
        12,
      );
      this.device.queue.writeBuffer(this.params, 0, bytes);
      const encoder = this.device.createCommandEncoder({ label: 'requested objective only' });
      for (const entry of kind === 3 ? ['body'] : ['gather', 'finish']) {
        const key = `${kind}.${entry}`,
          pass = encoder.beginComputePass({ label: `objective.${entry}` });
        pass.setPipeline(this.pipelines.get(key)!);
        pass.setBindGroup(0, this.groups.get(key)!);
        pass.dispatchWorkgroups(entry === 'gather' ? Math.max(1, groups) : 1);
        pass.end();
      }
      encoder.copyBufferToBuffer(this.result, 0, this.staging, 0, 8);
      this.device.queue.submit([encoder.finish()]);
      await this.staging.mapAsync(GPUMapMode.READ);
      const bytesRead = this.staging.getMappedRange();
      return objectiveReading(
        objective,
        new Uint32Array(bytesRead)[0],
        new Float32Array(bytesRead)[1],
        dx,
        clock,
      );
    } finally {
      if (this.staging.mapState === 'mapped') this.staging.unmap();
      this.busy = false;
    }
  }
  dispose() {
    this.disposed = true;
    for (const b of [this.params, this.partials, this.result, this.staging]) b.destroy();
  }
}
