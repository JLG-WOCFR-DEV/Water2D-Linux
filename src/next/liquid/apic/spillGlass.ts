import type { Vec3 } from '../../contracts/common';
import type { GlassWaterView } from '../../render/core/deskWater';
import {
  GLASS_LAW_FIELDS,
  glassGravityAccel,
  type GlassLaw,
  type GlassSurface,
} from '../spill/glass';
import unitsShader from '../spill/units.wgsl?raw';
import glassShader from './spillGlass.wgsl?raw';

const GLASS_DRYING_SECONDS = 16;
const DAMP_LEVELS = 32767;

const STEP_PASSES = [
  'measureGlass',
  'pushGlass',
  'askGlassFluxes',
  'roomGlassFluxes',
  'moveGlass',
  'keepGlass',
  'footToDesk',
] as const;

/** Bindings of each pass in spillGlass.wgsl, as automatic layout keeps them (all <= 7 storage buffers). */
const STEP_BINDINGS: Record<(typeof STEP_PASSES)[number], readonly number[]> = {
  measureGlass: [7, 8],
  pushGlass: [0, 1, 2, 6, 7],
  askGlassFluxes: [0, 1, 2, 3, 6, 7],
  roomGlassFluxes: [0, 1, 3, 7],
  moveGlass: [0, 1, 2, 3, 4, 5, 7],
  keepGlass: [0, 1, 2, 4, 5, 7],
  footToDesk: [0, 1, 3, 6, 7, 8, 9, 10],
};
const CAPTURE_BINDINGS = [0, 1, 2, 8, 12, 13, 14, 15] as const;
const MEMORY_BINDINGS = [0, 1, 2, 11] as const;

export interface GlassDeskBuffers {
  readonly volume: GPUBuffer;
  readonly momentum: GPUBuffer;
  readonly counters: GPUBuffer;
}

/** A5: GPU outer-glass film/drops simulation, capture, foot-to-desk transfer, and wet-glass trail memory. */
export class SpillGlass {
  readonly volumeBuf: GPUBuffer;
  readonly momBuf: GPUBuffer;
  readonly shownBuf: GPUBuffer;
  private readonly params: GPUBuffer;
  private readonly fluxesBuf: GPUBuffer;
  private readonly movedVolumeBuf: GPUBuffer;
  private readonly movedMomBuf: GPUBuffer;
  private readonly footBuf: GPUBuffer;
  private readonly wetBuf: GPUBuffer;
  private readonly groups2d: readonly [number, number];
  private readonly footGroups: number;
  private readonly cells: number;
  private readonly dtSubstep: number;
  private capturePass: { readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup } | null = null;
  private stepPasses: { readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup }[] = [];
  private memoryPass: { readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup } | null = null;

  constructor(
    private readonly device: GPUDevice,
    readonly surface: GlassSurface,
    law: GlassLaw,
    count: number,
    dtSubstep: number,
    quantumSeconds: number,
    grid: { readonly originMetres: Vec3; readonly dxMetres: number },
    private readonly desk: GlassDeskBuffers,
  ) {
    this.dtSubstep = dtSubstep;
    const { nuZ, nuX, nuTotal, nv, outerLo, outerHi, cellMetres, footCells } = surface;
    this.cells = nuTotal * nv;
    this.groups2d = [Math.ceil(nuTotal / 8), Math.ceil(nv / 8)];
    this.footGroups = Math.ceil(nuTotal / 64);

    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const scratch = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
    const make = (label: string, size: number, usage = storage) =>
      device.createBuffer({ label: `spill glass ${label}`, size, usage });

    this.params = make('params', 144, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.volumeBuf = make('volume', this.cells * 4);
    this.momBuf = make('momentum', this.cells * 8);
    this.shownBuf = make('shown', this.cells * 4);
    this.fluxesBuf = make('fluxes', this.cells * 16, scratch);
    this.movedVolumeBuf = make('moved volume', this.cells * 4, scratch);
    this.movedMomBuf = make('moved momentum', this.cells * 8, scratch);
    this.footBuf = make('foot cells', nuTotal * 4);
    this.wetBuf = make('wet glass', 4, scratch);

    device.queue.writeBuffer(this.footBuf, 0, footCells as Int32Array<ArrayBuffer>);

    const drying = Math.max(1, Math.round((DAMP_LEVELS * quantumSeconds) / GLASS_DRYING_SECONDS));
    const pBuf = new ArrayBuffer(144);
    new Uint32Array(pBuf, 0, 8).set([nuZ, nuX, nuTotal, nv, count, this.cells, drying, 0]);
    new Float32Array(pBuf, 32, 12).set([
      outerLo[0],
      outerLo[1],
      outerLo[2],
      cellMetres,
      outerHi[0],
      outerHi[1],
      outerHi[2],
      cellMetres * 1.5, // captureBand: grazing adhesion within 1.5 glass cells of the outer pane
      grid.originMetres[0],
      grid.originMetres[1],
      grid.originMetres[2],
      grid.dxMetres,
    ]);
    const lawView = new Uint32Array(pBuf, 80, 12);
    const lawSigned = new Int32Array(pBuf, 80, 12);
    GLASS_LAW_FIELDS.forEach((field, i) => {
      if (field === 'gAccel') lawSigned[i] = law[field];
      else lawView[i] = law[field];
    });
    device.queue.writeBuffer(this.params, 0, pBuf);
  }

  /** Updates the vertical gravity acceleration in the glass law (supports zero or inverted gravity). */
  setGravity(gravity: Vec3): void {
    const gAccel = glassGravityAccel(gravity[1], this.dtSubstep);
    this.device.queue.writeBuffer(this.params, 84, new Int32Array([gAccel]));
  }

  enableGlow(spec: {
    readonly keptPerQuantum: number;
    readonly risePerQuantum: number;
    readonly speeds: readonly [number, number];
  }): void {
    this.device.queue.writeBuffer(this.params, 28, new Uint32Array([1]));
    this.device.queue.writeBuffer(
      this.params,
      128,
      new Float32Array([spec.keptPerQuantum, ...spec.speeds, spec.risePerQuantum]),
    );
  }

  async compile(
    particles?: GPUBuffer,
    records?: GPUBuffer,
    codes?: GPUBuffer,
    overflow?: GPUBuffer,
  ): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'spill glass',
      code: `${unitsShader}\n${glassShader}`,
    });
    const table: Record<number, GPUBuffer | undefined> = {
      0: this.params,
      1: this.volumeBuf,
      2: this.momBuf,
      3: this.fluxesBuf,
      4: this.movedVolumeBuf,
      5: this.movedMomBuf,
      6: this.footBuf,
      7: this.wetBuf,
      8: this.desk.counters,
      9: this.desk.volume,
      10: this.desk.momentum,
      11: this.shownBuf,
      12: particles,
      13: records,
      14: codes,
      15: overflow,
    };
    const build = async (entryPoint: string, bindings: readonly number[]) => {
      const pipeline = await this.device.createComputePipelineAsync({
        label: `spill ${entryPoint}`,
        layout: 'auto',
        compute: { module, entryPoint },
      });
      const group = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: bindings.map((binding) => ({ binding, resource: { buffer: table[binding]! } })),
      });
      return { pipeline, group };
    };

    const jobs: Promise<{ readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup }>[] =
      STEP_PASSES.map((entryPoint) => build(entryPoint, STEP_BINDINGS[entryPoint]));
    jobs.push(build('rememberGlass', MEMORY_BINDINGS));
    const hasCapture = Boolean(particles && records && codes && overflow);
    if (hasCapture) jobs.push(build('glassCapture', CAPTURE_BINDINGS));

    const built = await Promise.all(jobs);
    this.stepPasses = built.slice(0, STEP_PASSES.length);
    this.memoryPass = built[STEP_PASSES.length];
    this.capturePass = hasCapture ? built[STEP_PASSES.length + 1] : null;
  }

  encodeCapture(pass: GPUComputePassEncoder, count: number): void {
    if (!this.capturePass) return;
    pass.setPipeline(this.capturePass.pipeline);
    pass.setBindGroup(0, this.capturePass.group);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
  }

  encodeStep(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({ label: 'spill glass' });
    this.stepPasses.forEach(({ pipeline, group }, i) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      if (i === 0) pass.dispatchWorkgroups(1);
      else if (i === STEP_PASSES.length - 1) pass.dispatchWorkgroups(this.footGroups);
      else pass.dispatchWorkgroups(...this.groups2d);
    });
    pass.end();
  }

  remember(encoder: GPUCommandEncoder): void {
    if (!this.memoryPass) return;
    const pass = encoder.beginComputePass({ label: 'spill glass memory' });
    pass.setPipeline(this.memoryPass.pipeline);
    pass.setBindGroup(0, this.memoryPass.group);
    pass.dispatchWorkgroups(Math.ceil(this.cells / 64));
    pass.end();
  }

  view(): GlassWaterView {
    const { outerLo, outerHi, cellMetres, nuZ, nuX, nv } = this.surface;
    return {
      volume: this.volumeBuf,
      shown: this.shownBuf,
      outerLo,
      outerHi,
      cellMetres,
      nuZ,
      nuX,
      nv,
    };
  }

  checkpointBuffers(): GPUBuffer[] {
    return [this.volumeBuf, this.momBuf, this.shownBuf];
  }

  dispose(): void {
    for (const buffer of [
      this.params,
      this.volumeBuf,
      this.momBuf,
      this.shownBuf,
      this.fluxesBuf,
      this.movedVolumeBuf,
      this.movedMomBuf,
      this.footBuf,
      this.wetBuf,
    ])
      buffer.destroy();
  }
}
