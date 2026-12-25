import { SPREAD_LAW_FIELDS, type SpreadLaw } from '../spill/spread';
import type { SpillSurface } from '../spill/types';
import unitsShader from '../spill/units.wgsl?raw';
import spreadShader from './spillSpread.wgsl?raw';

const PASSES = [
  'measureDesk',
  'openEdges',
  'pushWater',
  'askFluxes',
  'roomFluxes',
  'moveWater',
  'keepWater',
] as const;
/** Bindings of each pass (spillSpread.wgsl), as its automatic layout keeps them. */
const BINDINGS: Record<(typeof PASSES)[number], readonly number[]> = {
  measureDesk: [7, 9],
  openEdges: [0, 1, 2, 3, 8, 9],
  pushWater: [0, 1, 2, 3, 8, 9],
  askFluxes: [0, 1, 2, 3, 4, 8, 9],
  roomFluxes: [0, 1, 2, 4, 9],
  moveWater: [0, 1, 2, 3, 4, 5, 6, 7, 9],
  keepWater: [0, 2, 3, 5, 6, 9],
};

/** The desk's buffers, owned by SpillTransfer: units, [u, v] momentum and the counts of spillTransfer.wgsl. */
export interface SpreadBuffers {
  readonly blocked: GPUBuffer;
  readonly volume: GPUBuffer;
  readonly momentum: GPUBuffer;
  readonly counters: GPUBuffer;
}

/** A3a: one step of the water on the desk. Its own buffers hold nothing between two steps: no state to rewind. */
export class SpillSpread {
  private readonly own: Record<
    'params' | 'fluxes' | 'movedVolume' | 'movedMomentum' | 'edges' | 'wetDesk',
    GPUBuffer
  >;
  private readonly groups: readonly [number, number];
  private passes: { readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup }[] = [];

  constructor(
    private readonly device: GPUDevice,
    surface: SpillSurface,
    law: SpreadLaw,
    private readonly desk: SpreadBuffers,
  ) {
    const [nu, nv] = surface.dims,
      cells = nu * nv;
    const make = (label: string, size: number, usage: number) =>
      device.createBuffer({ label: `spill spread ${label}`, size, usage });
    this.groups = [Math.ceil(nu / 8), Math.ceil(nv / 8)];
    const scratch = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
    this.own = {
      params: make('params', 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
      fluxes: make('fluxes', cells * 16, scratch),
      movedVolume: make('moved volume', cells * 4, scratch),
      movedMomentum: make('moved momentum', cells * 8, scratch),
      edges: make('edges', cells * 4, scratch),
      wetDesk: make('wet desk', 4, scratch),
    };
    device.queue.writeBuffer(
      this.own.params,
      0,
      Uint32Array.from([
        nu,
        nv,
        surface.edge === 'open' ? 1 : 0,
        ...SPREAD_LAW_FIELDS.map((field) => law[field]),
      ]),
    );
  }

  async compile(): Promise<void> {
    const { own, desk } = this;
    const buffers = [
      own.params,
      desk.blocked,
      desk.volume,
      desk.momentum,
      own.fluxes,
      own.movedVolume,
      own.movedMomentum,
      desk.counters,
      own.edges,
      own.wetDesk,
    ];
    const module = this.device.createShaderModule({
      label: 'spill spread',
      code: `${unitsShader}\n${spreadShader}`,
    });
    this.passes = await Promise.all(
      PASSES.map(async (entryPoint) => {
        const pipeline = await this.device.createComputePipelineAsync({
          label: `spill ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        });
        const group = this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: BINDINGS[entryPoint].map((binding) => ({
            binding,
            resource: { buffer: buffers[binding] },
          })),
        });
        return { pipeline, group };
      }),
    );
  }

  encode(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({ label: 'spill spread' });
    this.passes.forEach(({ pipeline, group }, i) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      if (i === 0) pass.dispatchWorkgroups(1);
      else pass.dispatchWorkgroups(...this.groups);
    });
    pass.end();
  }

  dispose(): void {
    for (const buffer of Object.values(this.own)) buffer.destroy();
  }
}
