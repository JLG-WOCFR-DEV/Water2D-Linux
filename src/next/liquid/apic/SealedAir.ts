import shader from './sealedAir.wgsl?raw';
import type { ApicLayout } from './layout';
import type { BandDispatch } from './NarrowBand';

/** The axes swept in turn from the cells under the sky: in through an outlet, up a pipe, over its crest, down again. */
const SWEEPS = [0, 1, 2, 0, 1] as const;
/** Each entry point and the bindings it uses. */
const ENTRIES = {
  sky: [0, 1, 2, 3],
  spread: [0, 1, 2, 3],
  find: [0, 1, 2, 3, 4],
  shut: [0, 1, 4],
  carry: [0, 4, 5, 6],
  keep: [0, 4, 5, 6],
  release: [0, 1, 2, 4, 7],
} as const;
type Entry = keyof typeof ENTRIES;

export interface SealedAirBuffers {
  readonly phi: GPUBuffer;
  readonly cellType: GPUBuffer;
  readonly faceVel: GPUBuffer;
  readonly pressure: GPUBuffer;
}
/**
 * Le siphon: tells the air of the sky from the air shut in by water (sealedAir.wgsl). `close` runs between `faces` and
 * `cells`, `reopen` after `project`; between the two the pockets are a light fluid, whose densities (`matter`) weigh the
 * pressure as a mixture's do. A scene without `world.sealedAir` never makes it.
 */
export class SealedAir {
  private readonly params: GPUBuffer[];
  private readonly open: GPUBuffer;
  readonly matter: GPUBuffer;
  /** Kept from one substep to the next, and so part of what a rewind restores. */
  readonly velocity: GPUBuffer;
  private readonly pipelines = new Map<Entry, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
  ) {
    this.params = [0, 1, 2].map((axis) => {
      const buffer = device.createBuffer({
          label: `sealed air params ${axis}`,
          size: 48,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
        data = new ArrayBuffer(48);
      new Uint32Array(data).set([...layout.dims, axis]);
      new Float32Array(data).set([...layout.lo, 0, ...layout.hi, 0], 4);
      device.queue.writeBuffer(buffer, 0, data);
      return buffer;
    });
    const make = (label: string, size: number) =>
      device.createBuffer({
        label,
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
    this.open = make('open air', this.cells * 4);
    this.matter = make('sealed air density', this.cells * 16);
    this.velocity = make('sealed air velocity', this.faces * 16);
  }
  private get cells(): number {
    return this.layout.dims.reduce((a, b) => a * b);
  }
  private get faces(): number {
    return this.layout.dims.reduce((a, b) => a * (b + 1), 1);
  }
  async compile({ phi, cellType, faceVel, pressure }: SealedAirBuffers): Promise<void> {
    const { device, params, open, matter, velocity } = this,
      module = device.createShaderModule({ label: 'sealed air', code: shader });
    await Promise.all(
      (Object.keys(ENTRIES) as Entry[]).map(async (entryPoint) => {
        const pipeline = await device.createComputePipelineAsync({
          label: `sealed air ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        });
        this.pipelines.set(entryPoint, pipeline);
        for (const axis of entryPoint === 'spread' ? [0, 1, 2] : [0]) {
          const all = [params[axis], phi, cellType, open, matter, faceVel, velocity, pressure];
          this.groups.set(
            entryPoint + axis,
            device.createBindGroup({
              label: `sealed air ${entryPoint}`,
              layout: pipeline.getBindGroupLayout(0),
              entries: ENTRIES[entryPoint].map((binding) => ({
                binding,
                resource: { buffer: all[binding] },
              })),
            }),
          );
        }
      }),
    );
  }
  private run(dispatch: BandDispatch, entry: Entry, x: number, y = 1, axis = 0): void {
    dispatch(`sealed air ${entry}`, this.pipelines.get(entry)!, this.groups.get(entry + axis)!, x, y);
  }
  close(dispatch: BandDispatch): void {
    const { dims } = this.layout,
      cells = Math.ceil(this.cells / 64);
    this.run(dispatch, 'sky', cells);
    for (const axis of SWEEPS)
      this.run(
        dispatch,
        'spread',
        Math.ceil(dims[(axis + 1) % 3] / 8),
        Math.ceil(dims[(axis + 2) % 3] / 8),
        axis,
      );
    this.run(dispatch, 'find', cells);
    this.run(dispatch, 'shut', cells);
    this.run(dispatch, 'carry', Math.ceil(this.faces / 64));
  }
  reopen(dispatch: BandDispatch): void {
    this.run(dispatch, 'keep', Math.ceil(this.faces / 64));
    this.run(dispatch, 'release', Math.ceil(this.cells / 64));
  }
  dispose(): void {
    for (const buffer of [...this.params, this.open, this.matter, this.velocity]) buffer.destroy();
  }
}
