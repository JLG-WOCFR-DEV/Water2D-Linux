import shader from './glow.wgsl?raw';
import particleShader from './particleLayout.wgsl?raw';
import type { Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** What lights the water: its speed (m/s) or its rate of strain (1/s, nothing in water moving or turning as a block). */
export type GlowTrigger = 'speed' | 'strain';
export interface GlowFieldSpec {
  readonly trigger: GlowTrigger;
  /** Where the light starts and where it is full, in the trigger's unit. */
  readonly range: readonly [number, number];
  /** Time for the light to fall to 1/e once the water is still. */
  readonly decaySeconds: number;
  readonly colorLinear: Vec3;
  readonly radiancePerMetre: number;
  /** K7: time for the light to rise (GLOW_RISE_SECONDS), and whether a few particles sparkle (they do). */
  readonly riseSeconds?: number;
  readonly sparks?: boolean;
}
/** Visual settings per trigger, not thresholds measured on plankton (see glowSource in 08-splashes.wgsl). */
export const GLOW_RANGES: Readonly<Record<GlowTrigger, readonly [number, number]>> = {
  speed: [0.06, 0.45],
  strain: [3, 14],
};
/** Cells of the light to a solver cell: about one particle each, so that a wake is drawn as fine as it is carried. */
export const GLOW_DETAIL = 2;
/** Particles that sparkle, per litre of glowing water: as many whatever the quality. A visual choice. */
const SPARKS_PER_LITRE = 500;
/** Light cells a side to the box that holds one spark, about 6 mm; the renderer finds the same (08-splashes.wgsl sparkCells). */
export const sparkCells = (dxMetres: number): number =>
  Math.min(4, Math.max(1, Math.round((0.0063 * GLOW_DETAIL) / dxMetres)));
export const GLOW_DECAY_SECONDS = 0.8;
/** Time for the light to cover 63 % of the way to that of a steady motion: long enough to skip one-quantum kicks. */
export const GLOW_RISE_SECONDS = 0.05;
/** K7, a system that asks for less motion: the light comes and goes slowly, dimmer, and nothing twinkles. Visual choices. */
export const SOFT_GLOW = { riseSeconds: 0.4, decaySeconds: 2.5, sparks: false, radianceShare: 0.15 } as const;
export interface GlowView {
  /**
   * Light of the water, 0 to 1, `GLOW_DETAIL` cells to a solver cell (r; rgba16float for filtering); in as many slices
   * behind, the spark of each box of `sparkCells`: its place in it (rgb, 0 to 1) and its brightness (a).
   */
  readonly view: GPUTextureView;
  /** One WaterRenderer light entry (three vec4f, kind 3), written by the GPU. */
  readonly lamp: GPUBuffer;
}

const ENTRIES = {
  excite: [0, 1, 2, 3],
  splat: [0, 1, 2, 3, 4, 6, 8],
  resolve: [0, 4, 5, 8],
  gatherLamp: [0, 6, 7],
} as const;
type Entry = keyof typeof ENTRIES;

/**
 * K2: the light of the glowing water, one excitation per particle beside the solver's records. No solver kernel reads it,
 * so the water is the same with or without it. `advance` runs once per quantum; `publish` once per batch, for the image.
 */
export class GlowField {
  timings: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;
  /** Per particle slot, f32: checkpointed by the rewind and saved in snapshots. */
  readonly excitation: GPUBuffer;
  private readonly params: GPUBuffer;
  private readonly sums: GPUBuffer;
  private readonly total: GPUBuffer;
  private readonly sparks: GPUBuffer;
  /** Cells of the light per axis. */
  private readonly dims: Vec3;
  private readonly lamp: GPUBuffer;
  private readonly texture: GPUTexture;
  private readonly output: GlowView;
  private readonly pipelines = new Map<Entry, GPUComputePipeline>();
  private readonly groups = new Map<Entry, GPUBindGroup>();

  constructor(
    private readonly device: GPUDevice,
    layout: ApicLayout,
    private readonly capacity: number,
    quantumSeconds: number,
    spec: GlowFieldSpec,
  ) {
    this.dims = layout.dims.map((cells) => cells * GLOW_DETAIL) as unknown as Vec3;
    const cells = this.dims.reduce((a, b) => a * b),
      storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (label: string, size: number) =>
      device.createBuffer({ label: `glow ${label}`, size, usage: storage });
    this.excitation = make('excitation per particle', capacity * 4);
    this.sums = make('light and weight per cell', cells * 8);
    this.total = make('light and its moment', 16);
    this.lamp = make('lamp', 48);
    this.sparks = make('brightest spark per cell', cells * 4);
    this.params = device.createBuffer({
      label: 'glow params',
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(80);
    new Uint32Array(data).set([...this.dims, capacity]);
    new Float32Array(data).set(
      [
        Math.exp(-quantumSeconds / spec.decaySeconds),
        ...spec.range,
        spec.trigger === 'strain' ? 1 : 0,
        ...layout.originMetres,
        layout.dxMetres,
        ...spec.colorLinear,
        spec.radiancePerMetre,
        1 - Math.exp(-quantumSeconds / (spec.riseSeconds ?? GLOW_RISE_SECONDS)),
        GLOW_DETAIL,
        spec.sparks === false ? 0 : Math.min(1, SPARKS_PER_LITRE * 1000 * (layout.dxMetres ** 3 / 8)), // eight particles to a solver cell
        sparkCells(layout.dxMetres),
      ],
      4,
    );
    device.queue.writeBuffer(this.params, 0, data);
    this.texture = device.createTexture({
      label: 'glow light volume',
      dimension: '3d',
      size: [this.dims[0], this.dims[1], this.dims[2] * 2],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.output = { view: this.texture.createView(), lamp: this.lamp };
  }

  async compile(particles: GPUBuffer, codes: GPUBuffer): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'APIC glow',
      code: particleShader + '\n' + shader,
    });
    const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}: ${m.message}`).join('\n'));
    const resources: Record<number, GPUBindingResource> = {
      0: { buffer: this.params },
      1: { buffer: particles },
      2: { buffer: codes },
      3: { buffer: this.excitation },
      4: { buffer: this.sums },
      5: this.output.view,
      6: { buffer: this.total },
      7: { buffer: this.lamp },
      8: { buffer: this.sparks },
    };
    for (const [entry, bindings] of Object.entries(ENTRIES) as [Entry, readonly number[]][]) {
      const pipeline = await this.device.createComputePipelineAsync({
        label: `glow ${entry}`,
        layout: 'auto',
        compute: { module, entryPoint: entry },
      });
      this.pipelines.set(entry, pipeline);
      this.groups.set(
        entry,
        this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: bindings.map((binding) => ({ binding, resource: resources[binding] })),
        }),
      );
    }
  }

  private run(pass: GPUComputePassEncoder, entry: Entry, ...groups: [number, number?, number?]): void {
    pass.setPipeline(this.pipelines.get(entry)!);
    pass.setBindGroup(0, this.groups.get(entry)!);
    pass.dispatchWorkgroups(...groups);
  }
  advance(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({
      label: 'glow excite',
      timestampWrites: this.timings?.('glow.excite'),
    });
    this.run(pass, 'excite', Math.ceil(this.capacity / 64));
    pass.end();
  }
  publish(encoder: GPUCommandEncoder): void {
    encoder.clearBuffer(this.sums);
    encoder.clearBuffer(this.total);
    encoder.clearBuffer(this.sparks);
    const pass = encoder.beginComputePass({
      label: 'glow publish',
      timestampWrites: this.timings?.('glow.publish'),
    });
    const [nx, ny, nz] = this.dims;
    this.run(pass, 'splat', Math.ceil(this.capacity / 64));
    this.run(pass, 'resolve', Math.ceil(nx / 4), Math.ceil(ny / 4), Math.ceil(nz / 4));
    this.run(pass, 'gatherLamp', 1);
    pass.end();
  }
  view(): GlowView {
    return this.output;
  }
  dispose(): void {
    for (const buffer of [this.excitation, this.params, this.sums, this.total, this.lamp, this.sparks]) buffer.destroy();
    this.texture.destroy();
  }
}
