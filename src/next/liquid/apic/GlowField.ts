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
}
/** Visual settings per trigger, not thresholds measured on plankton (see glowSource in 08-splashes.wgsl). */
export const GLOW_RANGES: Readonly<Record<GlowTrigger, readonly [number, number]>> = {
  speed: [0.06, 0.45],
  strain: [3, 14],
};
export const GLOW_DECAY_SECONDS = 0.8;
/** Time for the light to cover 63 % of the way to that of a steady motion: long enough to skip one-quantum kicks. */
const GLOW_RISE_SECONDS = 0.05;
export interface GlowView {
  /** Light of the water, 0 to 1, per solver cell (r; rgba16float for filtering). */
  readonly view: GPUTextureView;
  /** One WaterRenderer light entry (three vec4f, kind 3), written by the GPU. */
  readonly lamp: GPUBuffer;
}

const ENTRIES = {
  excite: [0, 1, 2, 3],
  splat: [0, 1, 2, 3, 4, 6],
  resolve: [0, 4, 5],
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
  private readonly lamp: GPUBuffer;
  private readonly texture: GPUTexture;
  private readonly output: GlowView;
  private readonly pipelines = new Map<Entry, GPUComputePipeline>();
  private readonly groups = new Map<Entry, GPUBindGroup>();

  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
    private readonly capacity: number,
    quantumSeconds: number,
    spec: GlowFieldSpec,
  ) {
    const cells = layout.dims.reduce((a, b) => a * b),
      storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (label: string, size: number) =>
      device.createBuffer({ label: `glow ${label}`, size, usage: storage });
    this.excitation = make('excitation per particle', capacity * 4);
    this.sums = make('light and weight per cell', cells * 8);
    this.total = make('light and its moment', 16);
    this.lamp = make('lamp', 48);
    this.params = device.createBuffer({
      label: 'glow params',
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(80);
    new Uint32Array(data).set([...layout.dims, capacity]);
    new Float32Array(data).set(
      [
        Math.exp(-quantumSeconds / spec.decaySeconds),
        ...spec.range,
        spec.trigger === 'strain' ? 1 : 0,
        ...layout.originMetres,
        layout.dxMetres,
        ...spec.colorLinear,
        spec.radiancePerMetre,
        1 - Math.exp(-quantumSeconds / GLOW_RISE_SECONDS),
      ],
      4,
    );
    device.queue.writeBuffer(this.params, 0, data);
    this.texture = device.createTexture({
      label: 'glow light volume',
      dimension: '3d',
      size: [...layout.dims],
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
    const pass = encoder.beginComputePass({
      label: 'glow publish',
      timestampWrites: this.timings?.('glow.publish'),
    });
    const [nx, ny, nz] = this.layout.dims;
    this.run(pass, 'splat', Math.ceil(this.capacity / 64));
    this.run(pass, 'resolve', Math.ceil(nx / 4), Math.ceil(ny / 4), Math.ceil(nz / 4));
    this.run(pass, 'gatherLamp', 1);
    pass.end();
  }
  view(): GlowView {
    return this.output;
  }
  dispose(): void {
    for (const buffer of [this.excitation, this.params, this.sums, this.total, this.lamp]) buffer.destroy();
    this.texture.destroy();
  }
}
