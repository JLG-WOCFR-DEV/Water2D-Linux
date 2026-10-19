import shader from './matter.wgsl?raw';
import type { Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import type { DyeRequest } from '../api';
import { toCells, type ApicLayout } from './layout';
import { matterConfig, SALT_DIFFUSIVITY } from './matter';

/** Cell-centred CMY + salt fractions, dimensionless [0,1], zero in empty cells. Linear-filterable rgba16float. */
export interface DyeVolumeView {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly dims: readonly [number, number, number];
  readonly originMetres: Vec3;
  readonly dxMetres: number;
}

/** Separate module: scenes without matter dispatch none of these kernels. Particle stride stays 80 bytes. */
export class MatterTransport {
  readonly grid: GPUBuffer;
  readonly params: GPUBuffer;
  readonly salinity: boolean;
  active: boolean;
  private readonly sums: GPUBuffer;
  private readonly mass: GPUBuffer;
  private readonly paints: GPUBuffer;
  private readonly texture: GPUTexture;
  private readonly textureView: GPUTextureView;
  private readonly occupancy: GPUTexture;
  readonly occupancyView: GPUTextureView;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly pending: DyeRequest[] = [];

  constructor(private readonly device: GPUDevice, private readonly layout: ApicLayout, private readonly count: number, scene: SceneDoc4, active: boolean, hasSalt: boolean) {
    this.active = active;
    const config = matterConfig(scene); this.salinity = hasSalt;
    const cells = layout.dims.reduce((a, b) => a * b), storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    this.grid = device.createBuffer({ label: 'matter cell means CMYS', size: cells * 16, usage: storage });
    this.mass = device.createBuffer({ label: 'matter cell reference masses (particle units)', size: cells * 4, usage: storage });
    this.sums = device.createBuffer({ label: 'matter integer sums', size: cells * 36, usage: storage });
    this.params = device.createBuffer({ label: 'matter params', size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.paints = device.createBuffer({ label: 'matter paint commands', size: 16 + 16 * 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new ArrayBuffer(48); new Uint32Array(data).set([...layout.dims, count]);
    const alpha = (d: number) => d / 120 / layout.dxMetres ** 2;
    new Float32Array(data).set([alpha(config.dyeDiffusivity), alpha(config.dyeDiffusivity), alpha(config.dyeDiffusivity), alpha(SALT_DIFFUSIVITY),
      config.referenceDensity, config.saltDensity, 0, 0], 4);
    device.queue.writeBuffer(this.params, 0, data);
    this.texture = device.createTexture({ label: 'matter CMY + salt fractions', dimension: '3d', size: [...layout.dims], format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
    this.textureView = this.texture.createView();
    this.occupancy = device.createTexture({ label: 'matter cell occupancy / 4096', dimension: '3d', size: [...layout.dims], format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
    this.occupancyView = this.occupancy.createView();
  }

  async compile(particles: GPUBuffer): Promise<void> {
    const module = this.device.createShaderModule({ label: 'APIC matter transport', code: shader });
    const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
    if (errors.length) throw new Error(errors.map(m => `${m.lineNum}: ${m.message}`).join('\n'));
    const resources: Record<number, GPUBindingResource> = { 0: { buffer: this.params }, 1: { buffer: particles }, 2: { buffer: this.sums },
      3: { buffer: this.grid }, 4: { buffer: this.mass }, 5: this.textureView, 6: { buffer: this.paints }, 7: this.occupancyView };
    for (const [entry, bindings] of [['paint', [0, 1, 6]], ['scatter', [0, 1, 2]], ['resolve', [0, 2, 3, 4, 5, 7]], ['diffuse', [0, 1, 3, 4]]] as const) {
      const pipeline = await this.device.createComputePipelineAsync({ label: `matter ${entry}`, layout: 'auto', compute: { module, entryPoint: entry } });
      this.pipelines.set(entry, pipeline);
      this.groups.set(entry, this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: bindings.map(binding => ({ binding, resource: resources[binding] })) }));
    }
  }

  get pendingCount(): number { return this.pending.length; }
  queuePaint(request: DyeRequest): void { this.pending.push({ ...request, positionMetres: [...request.positionMetres] }); this.active = true; }
  /** Upload once per submitted batch; commands are encoded only in its first quantum. */
  uploadPaint(): boolean {
    if (!this.pending.length) return false;
    const data = new ArrayBuffer(16 + 16 * 32), f = new Float32Array(data);
    new Uint32Array(data)[0] = this.pending.length;
    this.pending.splice(0).forEach((p, i) => {
      f.set([...toCells(this.layout, p.positionMetres), p.radiusMetres / this.layout.dxMetres], 4 + i * 8);
      f[8 + i * 8 + ['cyan', 'magenta', 'yellow'].indexOf(p.pigment)] = p.amount;
    });
    this.device.queue.writeBuffer(this.paints, 0, data); return true;
  }
  private run(encoder: GPUCommandEncoder, entry: string): void {
    const pass = encoder.beginComputePass({ label: `matter ${entry}` });
    pass.setPipeline(this.pipelines.get(entry)!); pass.setBindGroup(0, this.groups.get(entry)!);
    pass.dispatchWorkgroups(Math.ceil((entry === 'resolve' ? this.grid.size / 16 : this.count) / 64)); pass.end();
  }
  paint(encoder: GPUCommandEncoder): void { this.run(encoder, 'paint'); }
  gather(encoder: GPUCommandEncoder): void {
    encoder.clearBuffer(this.sums); this.run(encoder, 'scatter'); this.run(encoder, 'resolve');
  }
  diffuse(encoder: GPUCommandEncoder): void { this.run(encoder, 'diffuse'); }
  view(): DyeVolumeView { return { texture: this.texture, view: this.textureView, dims: this.layout.dims, originMetres: this.layout.originMetres, dxMetres: this.layout.dxMetres }; }
  save() { return { active: this.active, pending: this.pending.map(p => ({ ...p, positionMetres: [...p.positionMetres] as Vec3 })) }; }
  restore(state?: ReturnType<MatterTransport['save']>): void {
    this.pending.length = 0;
    this.active = state?.active ?? this.salinity;
    for (const p of state?.pending ?? []) this.queuePaint(p);
  }
  async readCells(): Promise<{ concentrations: Float32Array; mass: Float32Array }> {
    const staging = this.device.createBuffer({ size: this.grid.size + this.mass.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.grid, 0, staging, 0, this.grid.size);
    encoder.copyBufferToBuffer(this.mass, 0, staging, this.grid.size, this.mass.size);
    this.device.queue.submit([encoder.finish()]); await staging.mapAsync(GPUMapMode.READ);
    const data = staging.getMappedRange().slice(0); staging.unmap(); staging.destroy();
    return { concentrations: new Float32Array(data.slice(0, this.grid.size)), mass: new Float32Array(data.slice(this.grid.size)) };
  }
  dispose(): void {
    for (const b of [this.grid, this.mass, this.sums, this.params, this.paints]) b.destroy(); this.texture.destroy(); this.occupancy.destroy();
  }
}
