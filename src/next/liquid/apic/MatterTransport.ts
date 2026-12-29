import { compileTogether } from './compileTogether';
import shader from './matter.wgsl?raw';
import particleShader from './particleLayout.wgsl?raw';
import type { Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import type { DyeRequest } from '../api';
import { toCells, type ApicLayout } from './layout';
import { diffusionCoefficients, matterConfig } from './matter';

/** Cell-centred CMY + salt fractions, dimensionless [0,1], zero in empty cells. Linear-filterable rgba16float. */
export interface DyeVolumeView {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly dims: readonly [number, number, number];
  readonly originMetres: Vec3;
  readonly dxMetres: number;
}

/** Separate module: scenes without matter dispatch none of these kernels. Particle storage is 64 bytes; scalar storage stays f32. */
export class MatterTransport {
  timings: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;
  readonly grid: GPUBuffer;
  readonly params: GPUBuffer;
  salinity: boolean;
  population = false;
  private capacity = 0;
  /** Slots ever filled: the passes stop there, the reserve behind them is empty. */
  private used = 0;
  active: boolean;
  private readonly sums: GPUBuffer;
  private readonly mass: GPUBuffer;
  private readonly aqueousCount: GPUBuffer;
  private readonly aqueous: GPUBuffer;
  private readonly paints: GPUBuffer;
  private readonly texture: GPUTexture;
  private readonly textureView: GPUTextureView;
  private readonly occupancy: GPUTexture;
  readonly occupancyView: GPUTextureView;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly pending: DyeRequest[] = [];

  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
    private readonly count: number,
    scene: SceneDoc4,
    quantumSeconds: number,
    active: boolean,
    hasSalt: boolean,
  ) {
    this.active = active;
    const config = matterConfig(scene);
    this.salinity = hasSalt;
    const cells = layout.dims.reduce((a, b) => a * b),
      storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    this.grid = device.createBuffer({ label: 'matter cell means CMYS', size: cells * 16, usage: storage });
    this.mass = device.createBuffer({
      label: 'matter cell reference masses (particle units)',
      size: cells * 4,
      usage: storage,
    });
    this.aqueousCount = device.createBuffer({
      label: 'aqueous particle counts',
      size: cells * 4,
      usage: storage,
    });
    this.aqueous = device.createBuffer({ label: 'aqueous-only salt means', size: cells * 8, usage: storage });
    this.sums = device.createBuffer({ label: 'matter integer sums', size: cells * 36, usage: storage });
    this.params = device.createBuffer({
      label: 'matter params',
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.paints = device.createBuffer({
      label: 'matter paint commands',
      size: 16 + 16 * 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(48);
    new Uint32Array(data).set([...layout.dims, count]);
    new Float32Array(data).set(
      [
        ...diffusionCoefficients(scene, layout.dxMetres, quantumSeconds),
        config.referenceDensity,
        config.saltDensity,
        0,
        0,
      ],
      4,
    );
    device.queue.writeBuffer(this.params, 0, data);
    this.texture = device.createTexture({
      label: 'matter CMY + salt fractions',
      dimension: '3d',
      size: [...layout.dims],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.textureView = this.texture.createView();
    this.occupancy = device.createTexture({
      label: 'matter cell occupancy / 4096',
      dimension: '3d',
      size: [...layout.dims],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.occupancyView = this.occupancy.createView();
  }

  async compile(particles: GPUBuffer, codes: GPUBuffer, scalars: GPUBuffer): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'APIC matter transport',
      code: particleShader + '\n' + shader,
    });
    const resources: Record<number, GPUBindingResource> = {
      0: { buffer: this.params },
      1: { buffer: particles },
      2: { buffer: this.sums },
      3: { buffer: this.grid },
      4: { buffer: this.mass },
      5: this.textureView,
      6: { buffer: this.paints },
      7: this.occupancyView,
      8: { buffer: codes },
      9: { buffer: this.aqueousCount },
      10: { buffer: this.aqueous },
      11: { buffer: scalars },
    };
    const entries = [
      ['paint', [0, 1, 6]],
      ['scatter', [0, 1, 2]],
      ['resolve', [0, 2, 3, 4, 5, 7]],
      ['diffuse', [0, 1, 3, 4]],
    ] as const;
    // All requested before any is awaited, the source checked first (compileTogether).
    const ready = await compileTogether(
      this.device,
      module,
      entries.flatMap(([entry]) =>
        [false, true].map((population) => ({
          label: `matter ${entry}${population ? '.population' : ''}`,
          layout: 'auto' as const,
          compute: { module, entryPoint: entry, constants: { USE_POPULATION: Number(population) } },
        })),
      ),
    );
    let at = 0;
    for (const [entry, bindings] of entries) {
      for (const population of [false, true]) {
        const key = entry + (population ? '.population' : '');
        const pipeline = ready[at++];
        this.pipelines.set(key, pipeline);
        const additional =
          entry === 'resolve' ? [9, 10] : entry === 'scatter' ? [8, 9] : entry === 'diffuse' ? [8, 10] : [8];
        this.groups.set(
          key,
          this.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [...bindings, ...additional, ...(entry === 'resolve' ? [] : [11])].map((binding) => ({
              binding,
              resource: resources[binding],
            })),
          }),
        );
      }
    }
  }

  get pendingCount(): number {
    return this.pending.length;
  }
  enablePopulation(capacity: number, used: number): void {
    this.capacity = capacity;
    this.used = used;
    if (!this.population) {
      this.device.queue.writeBuffer(this.params, 12, new Uint32Array([capacity]));
      this.population = true;
    }
  }
  queuePaint(request: DyeRequest): void {
    this.pending.push({ ...request, positionMetres: [...request.positionMetres] });
    this.active = true;
  }
  /** Upload once per submitted batch; commands are encoded only in its first quantum. */
  uploadPaint(): boolean {
    if (!this.pending.length) return false;
    const data = new ArrayBuffer(16 + 16 * 32),
      f = new Float32Array(data);
    new Uint32Array(data)[0] = this.pending.length;
    this.pending.splice(0).forEach((p, i) => {
      f.set([...toCells(this.layout, p.positionMetres), p.radiusMetres / this.layout.dxMetres], 4 + i * 8);
      f[8 + i * 8 + ['cyan', 'magenta', 'yellow'].indexOf(p.pigment)] = p.amount;
    });
    this.device.queue.writeBuffer(this.paints, 0, data);
    return true;
  }
  private run(encoder: GPUCommandEncoder, entry: string): void {
    const key = entry + (this.population ? '.population' : '');
    const pass = encoder.beginComputePass({
      label: `matter ${entry}`,
      timestampWrites: this.timings?.(`matter.${entry}`),
    });
    pass.setPipeline(this.pipelines.get(key)!);
    pass.setBindGroup(0, this.groups.get(key)!);
    pass.dispatchWorkgroups(
      Math.ceil((entry === 'resolve' ? this.grid.size / 16 : this.population ? this.used : this.count) / 64),
    );
    pass.end();
  }
  paint(encoder: GPUCommandEncoder): void {
    this.run(encoder, 'paint');
  }
  gather(encoder: GPUCommandEncoder): void {
    if (this.population) encoder.clearBuffer(this.aqueousCount);
    encoder.clearBuffer(this.sums);
    this.run(encoder, 'scatter');
    this.run(encoder, 'resolve');
  }
  diffuse(encoder: GPUCommandEncoder): void {
    this.run(encoder, 'diffuse');
  }
  view(): DyeVolumeView {
    return {
      texture: this.texture,
      view: this.textureView,
      dims: this.layout.dims,
      originMetres: this.layout.originMetres,
      dxMetres: this.layout.dxMetres,
    };
  }
  save(): { active: boolean; pending: DyeRequest[]; salinity?: boolean; population?: boolean } {
    return {
      active: this.active,
      salinity: this.salinity,
      population: this.population,
      pending: this.pending.map((p) => ({ ...p, positionMetres: [...p.positionMetres] as Vec3 })),
    };
  }
  restore(state?: ReturnType<MatterTransport['save']>): void {
    this.pending.length = 0;
    this.active = state?.active ?? this.salinity;
    this.salinity = state?.salinity ?? this.salinity;
    this.population = state?.population ?? false;
    this.device.queue.writeBuffer(
      this.params,
      12,
      new Uint32Array([this.population ? this.capacity : this.count]),
    );
    for (const p of state?.pending ?? []) this.queuePaint(p);
  }
  /** Only the carry test needs the fixed-point sums, before the final float division. */
  async readCells(withSums = false) {
    const sumsOffset = this.grid.size + this.mass.size;
    const staging = this.device.createBuffer({
      size: sumsOffset + (withSums ? this.sums.size : 0),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.grid, 0, staging, 0, this.grid.size);
    encoder.copyBufferToBuffer(this.mass, 0, staging, this.grid.size, this.mass.size);
    if (withSums) encoder.copyBufferToBuffer(this.sums, 0, staging, sumsOffset, this.sums.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const data = staging.getMappedRange().slice(0);
    staging.unmap();
    staging.destroy();
    return {
      concentrations: new Float32Array(data.slice(0, this.grid.size)),
      mass: new Float32Array(data, this.grid.size, this.mass.size / 4),
      sums: withSums ? new Uint32Array(data, sumsOffset) : undefined,
    };
  }
  dispose(): void {
    for (const b of [
      this.grid,
      this.mass,
      this.sums,
      this.params,
      this.paints,
      this.aqueousCount,
      this.aqueous,
    ])
      b.destroy();
    this.texture.destroy();
    this.occupancy.destroy();
  }
}
