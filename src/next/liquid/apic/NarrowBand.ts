import shader from './narrowBand.wgsl?raw';
import particleShader from './particleLayout.wgsl?raw';

export const NARROW_BAND_FLAG = 256;
export type BandDispatch = (
  label: string,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  x: number,
  y?: number,
) => void;
export interface BandBuffers {
  params: readonly GPUBuffer[];
  particles: GPUBuffer;
  velocity: GPUBuffer;
  oldVelocity: GPUBuffer;
  phi: GPUBuffer;
  rhs: GPUBuffer;
  cells: GPUBuffer;
  counts: GPUBuffer;
  bodies: GPUBuffer;
  motion: GPUBuffer;
  impulses: GPUBuffer;
}
/** Experimental pure-water NB-APIC. The marker pool and all scans are fixed-capacity and deterministic. */
export class NarrowBand {
  active = false;
  disabled = false;
  readonly display: GPUBuffer;
  readonly control: GPUBuffer;
  private readonly displayControl: GPUBuffer;
  private readonly mode: GPUBuffer;
  private readonly owned: GPUBuffer[] = [];
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly sizes = new Map<string, number>();
  private readonly freeFlags: GPUBuffer;
  private readonly freePrefix: GPUBuffer;
  private readonly freeSums: GPUBuffer;
  private readonly freeBlocks: GPUBuffer;
  private readonly indices: GPUBuffer;
  private readonly needs: GPUBuffer;
  private readonly needPrefix: GPUBuffer;
  private readonly needSums: GPUBuffer;
  private readonly needBlocks: GPUBuffer;
  private readonly volumePartials: GPUBuffer;
  constructor(
    private readonly device: GPUDevice,
    readonly count: number,
    readonly cellCount: number,
    readonly faceCount: number,
    private readonly b: BandBuffers,
    baseFlags: number,
  ) {
    if (Math.max(Math.ceil(count / 256), Math.ceil(cellCount / 256)) > 2048)
      throw new Error('NB scan capacity exceeded');
    const make = (
      label: string,
      bytes: number,
      usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    ) => {
      const buffer = device.createBuffer({ label: `NB ${label}`, size: Math.max(16, bytes), usage });
      this.owned.push(buffer);
      return buffer;
    };
    this.display = make('derived display quadrature', b.particles.size);
    this.control = make('physical volume and population', 48);
    this.displayControl = make('derived display control', 48);
    this.freeFlags = make('free flags', count * 4);
    this.freePrefix = make('free prefix', count * 4);
    this.freeSums = make('free sums', Math.ceil(count / 256) * 4);
    this.freeBlocks = make('free blocks', this.freeSums.size);
    this.indices = make('free stable indices', count * 4);
    this.needs = make('cell needs and display weights', cellCount * 4);
    this.needPrefix = make('cell prefix', cellCount * 4);
    this.needSums = make('cell sums', Math.ceil(cellCount / 256) * 4);
    this.needBlocks = make('cell blocks', this.needSums.size);
    this.volumePartials = make('volume partials', Math.ceil(cellCount / 256) * 8);
    this.mode = make('mode words', 16, GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(this.mode, 0, new Uint32Array([baseFlags | NARROW_BAND_FLAG, baseFlags, 0, 0]));
  }
  async compile(): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'NB-APIC experiment',
      code: particleShader + '\n' + shader,
    });
    const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}: ${m.message}`).join('\n'));
    const entries = [
      'advect',
      'advectKick',
      'advectFrame',
      'advectBoth',
      'initialize',
      'retireAndCount',
      'countNeeds',
      'scanBlocks',
      'freeTotals',
      'needTotals',
      'coreTotals',
      'scatterFree',
      'seedBand',
      'resetCounts',
      'markCore',
      'partialVolume',
      'correctVolume',
      'applyVolume',
      'copyDisplayControl',
      'displayFlags',
      'displayPopulation',
      'coreWeights',
      'displayCore',
      'displayBand',
      'seedCore',
    ];
    for (const entryPoint of entries)
      this.pipelines.set(
        entryPoint,
        await this.device.createComputePipelineAsync({
          label: `NB ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        }),
      );
    const b = this.b,
      P = b.params[0],
      C = this.control,
      D = this.displayControl;
    const bind = (entry: string, key: string, slots: Record<number, GPUBuffer>, size: number) => {
      this.groups.set(
        key,
        this.device.createBindGroup({
          layout: this.pipelines.get(entry)!.getBindGroupLayout(0),
          entries: Object.entries(slots).map(([binding, buffer]) => ({
            binding: Number(binding),
            resource: { buffer },
          })),
        }),
      );
      this.sizes.set(key, size);
    };
    for (const entry of ['advect', 'advectKick', 'advectFrame', 'advectBoth'])
      bind(
        entry,
        entry,
        { 0: P, 2: b.velocity, 3: b.phi, 4: b.oldVelocity, 5: b.rhs, 13: C, 15: b.motion, 16: b.impulses },
        Math.ceil(this.faceCount / 64),
      );
    bind('initialize', 'initialize', { 0: P, 13: C }, 1);
    bind(
      'retireAndCount',
      'retire',
      { 0: P, 1: b.particles, 5: b.rhs, 6: b.counts, 7: this.freeFlags, 14: b.bodies },
      Math.ceil(this.count / 64),
    );
    bind(
      'countNeeds',
      'needs',
      { 0: P, 5: b.rhs, 6: b.counts, 8: this.needs, 14: b.bodies, 19: b.cells },
      Math.ceil(this.cellCount / 64),
    );
    bind(
      'scanBlocks',
      'free.scan',
      { 8: this.freeFlags, 9: this.freePrefix, 10: this.freeSums },
      Math.ceil(this.count / 256),
    );
    bind('freeTotals', 'free.total', { 10: this.freeSums, 11: this.freeBlocks, 13: C }, 1);
    bind(
      'scanBlocks',
      'need.scan',
      { 8: this.needs, 9: this.needPrefix, 10: this.needSums },
      Math.ceil(this.cellCount / 256),
    );
    bind('needTotals', 'need.total', { 0: P, 10: this.needSums, 11: this.needBlocks, 13: C }, 1);
    bind(
      'scatterFree',
      'free.scatter',
      { 7: this.freeFlags, 9: this.freePrefix, 11: this.freeBlocks, 12: this.indices },
      Math.ceil(this.count / 64),
    );
    bind(
      'seedBand',
      'seed',
      {
        0: P,
        1: b.particles,
        2: b.oldVelocity,
        8: this.needs,
        9: this.needPrefix,
        11: this.needBlocks,
        12: this.indices,
        13: C,
      },
      Math.ceil(this.cellCount / 64),
    );
    bind('resetCounts', 'reset', { 6: b.counts }, Math.ceil(this.cellCount / 64));
    bind(
      'markCore',
      'mark',
      { 0: P, 3: b.phi, 4: b.oldVelocity, 14: b.bodies },
      Math.ceil(this.faceCount / 64),
    );
    bind(
      'partialVolume',
      'volume.partial',
      { 0: P, 3: b.phi, 13: C, 19: b.cells, 20: this.volumePartials },
      Math.ceil(this.cellCount / 256),
    );
    bind('correctVolume', 'volume.correct', { 13: C, 20: this.volumePartials }, 1);
    bind('applyVolume', 'volume.apply', { 0: P, 3: b.phi, 13: C }, Math.ceil(this.cellCount / 64));
    bind('copyDisplayControl', 'display.copy', { 13: C, 22: D }, 1);
    bind(
      'displayFlags',
      'display.flags',
      { 0: P, 1: b.particles, 7: this.freeFlags },
      Math.ceil(this.count / 64),
    );
    bind('freeTotals', 'display.total', { 10: this.freeSums, 11: this.freeBlocks, 13: D }, 1);
    bind('displayPopulation', 'display.population', { 0: P, 13: D }, 1);
    bind(
      'coreWeights',
      'display.weights',
      { 0: P, 3: b.phi, 8: this.needs, 14: b.bodies, 19: b.cells },
      Math.ceil(this.cellCount / 64),
    );
    bind(
      'coreWeights',
      'fallback.weights',
      { 0: P, 3: b.rhs, 8: this.needs, 14: b.bodies, 19: b.cells },
      Math.ceil(this.cellCount / 64),
    );
    bind('coreTotals', 'display.coreTotal', { 10: this.needSums, 11: this.needBlocks, 13: D }, 1);
    bind(
      'displayCore',
      'display.core',
      {
        0: P,
        2: b.velocity,
        8: this.needs,
        9: this.needPrefix,
        11: this.needBlocks,
        13: D,
        18: this.display,
      },
      Math.ceil(this.cellCount / 64),
    );
    bind(
      'displayBand',
      'display.band',
      {
        0: P,
        1: b.particles,
        7: this.freeFlags,
        9: this.freePrefix,
        11: this.freeBlocks,
        13: D,
        18: this.display,
      },
      Math.ceil(this.count / 64),
    );
    bind(
      'seedCore',
      'fallback.seed',
      {
        0: P,
        1: b.particles,
        2: b.oldVelocity,
        8: this.needs,
        9: this.needPrefix,
        11: this.needBlocks,
        12: this.indices,
        13: D,
      },
      Math.ceil(this.cellCount / 64),
    );
  }
  private run(dispatch: BandDispatch, entry: string, key = entry): void {
    dispatch(`nb.${key}`, this.pipelines.get(entry)!, this.groups.get(key)!, this.sizes.get(key)!);
  }
  setMode(encoder: GPUCommandEncoder, active: boolean): void {
    this.active = active;
    for (const param of this.b.params) encoder.copyBufferToBuffer(this.mode, active ? 0 : 4, param, 108, 4);
  }
  initialize(dispatch: BandDispatch): void {
    this.run(dispatch, 'initialize');
  }
  prepare(dispatch: BandDispatch, kick: boolean, frame: boolean): void {
    this.run(dispatch, frame ? (kick ? 'advectBoth' : 'advectFrame') : kick ? 'advectKick' : 'advect');
    this.run(dispatch, 'retireAndCount', 'retire');
    this.run(dispatch, 'countNeeds', 'needs');
    this.run(dispatch, 'scanBlocks', 'free.scan');
    this.run(dispatch, 'freeTotals', 'free.total');
    this.run(dispatch, 'scatterFree', 'free.scatter');
    this.run(dispatch, 'scanBlocks', 'need.scan');
    this.run(dispatch, 'needTotals', 'need.total');
    this.run(dispatch, 'seedBand', 'seed');
    this.run(dispatch, 'resetCounts', 'reset');
  }
  couple(dispatch: BandDispatch, correctVolume: boolean): void {
    if (correctVolume) {
      for (let i = 0; i < 3; i++) {
        this.run(dispatch, 'partialVolume', 'volume.partial');
        this.run(dispatch, 'correctVolume', 'volume.correct');
      }
      this.run(dispatch, 'applyVolume', 'volume.apply');
    }
    this.run(dispatch, 'markCore', 'mark');
  }
  render(dispatch: BandDispatch): void {
    this.run(dispatch, 'copyDisplayControl', 'display.copy');
    this.run(dispatch, 'displayFlags', 'display.flags');
    this.run(dispatch, 'scanBlocks', 'free.scan');
    this.run(dispatch, 'freeTotals', 'display.total');
    this.run(dispatch, 'displayPopulation', 'display.population');
    this.run(dispatch, 'coreWeights', 'display.weights');
    this.run(dispatch, 'scanBlocks', 'need.scan');
    this.run(dispatch, 'coreTotals', 'display.coreTotal');
    this.run(dispatch, 'displayCore', 'display.core');
    this.run(dispatch, 'displayBand', 'display.band');
  }
  fallback(dispatch: BandDispatch): void {
    this.run(dispatch, 'advect');
    this.run(dispatch, 'copyDisplayControl', 'display.copy');
    this.run(dispatch, 'displayFlags', 'display.flags');
    this.run(dispatch, 'scanBlocks', 'free.scan');
    this.run(dispatch, 'freeTotals', 'display.total');
    this.run(dispatch, 'displayPopulation', 'display.population');
    this.run(dispatch, 'scatterFree', 'free.scatter');
    this.run(dispatch, 'coreWeights', 'fallback.weights');
    this.run(dispatch, 'scanBlocks', 'need.scan');
    this.run(dispatch, 'coreTotals', 'display.coreTotal');
    this.run(dispatch, 'seedCore', 'fallback.seed');
  }
  physicalBuffers(): GPUBuffer[] {
    return [this.control, this.b.phi, this.b.velocity, this.b.cells];
  }
  state(): { active: boolean; disabled: boolean } {
    return { active: this.active, disabled: this.disabled };
  }
  restore(state?: { active: boolean; disabled: boolean }): void {
    this.active = state?.active ?? false;
    this.disabled = state?.disabled ?? false;
  }
  async status(): Promise<{
    markers: number;
    total: number;
    volumeCells: number;
    targetCells: number;
    offsetCells: number;
    interfaceArea: number;
    budgetViolations: number;
  }> {
    const staging = this.device.createBuffer({
      size: this.control.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.control, 0, staging, 0, this.control.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const bytes = staging.getMappedRange().slice(0);
    staging.unmap();
    staging.destroy();
    const f = new Float32Array(bytes),
      u = new Uint32Array(bytes);
    return {
      markers: u[6],
      total: this.count,
      volumeCells: f[2],
      targetCells: f[0],
      offsetCells: f[1],
      interfaceArea: f[3],
      budgetViolations: u[7],
    };
  }
  copyDisplay(encoder: GPUCommandEncoder): void {
    encoder.copyBufferToBuffer(this.b.particles, 0, this.display, 0, this.b.particles.size);
  }
  dispose(): void {
    for (const b of this.owned) b.destroy();
  }
}
