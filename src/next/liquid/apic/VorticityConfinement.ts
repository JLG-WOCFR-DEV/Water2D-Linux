import shader from './vorticity.wgsl?raw';
import type { ApicLayout } from './layout';
import type { BandDispatch } from './NarrowBand';

/**
 * Lot 1: vorticity confinement (Fedkiw, Stam & Jensen 2001). The trilinear APIC transfers damp eddies smaller than a few
 * cells; this force feeds back the spin they lose, around each vortex core, well inside the liquid only. Dedicated
 * pipelines, dispatched between `faces` and `cells`, like the capillary force: a tier with no confinement never compiles
 * or dispatches them.
 */
export const VORTICITY = {
  /** Vorticity under which no force is applied (1/s): the transfer noise of water at rest stays far below it. */
  minimumPerSecond: 0.25,
} as const;

export class VorticityConfinement {
  private readonly params: GPUBuffer;
  private readonly vorticity: GPUBuffer;
  private readonly confinement: GPUBuffer;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  constructor(
    private readonly device: GPUDevice,
    private readonly layout: ApicLayout,
    epsilon: number,
    dt: number,
  ) {
    const storage = GPUBufferUsage.STORAGE,
      cells = layout.dims.reduce((a, b) => a * b);
    this.params = device.createBuffer({
      label: 'vorticity params',
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(32);
    new Uint32Array(data).set([...layout.dims, 0]);
    new Float32Array(data).set([dt, epsilon, VORTICITY.minimumPerSecond, 0], 4);
    device.queue.writeBuffer(this.params, 0, data);
    this.vorticity = device.createBuffer({
      label: 'vorticity',
      size: cells * 16,
      usage: storage | GPUBufferUsage.COPY_SRC,
    });
    this.confinement = device.createBuffer({
      label: 'vorticity confinement',
      size: cells * 16,
      usage: storage,
    });
  }
  /** O3 expert mode: a new eps from the next quantum (offset 20: dt, eps, minimum at 16). */
  setEpsilon(epsilon: number): void {
    this.device.queue.writeBuffer(this.params, 20, new Float32Array([epsilon]));
  }
  async compile(phi: GPUBuffer, velocity: GPUBuffer, weights: GPUBuffer, velocityOld: GPUBuffer) {
    const module = this.device.createShaderModule({ label: 'vorticity confinement', code: shader });
    const resources = [this.params, phi, this.vorticity, this.confinement, velocity, weights, velocityOld];
    const entries = [
      ['curl', [0, 1, 2, 4, 5]],
      ['force', [0, 1, 2, 3, 5]],
      ['confine', [0, 3, 4, 5, 6]],
    ] as const;
    const pipelines = await Promise.all(
      entries.map(([entry]) =>
        this.device.createComputePipelineAsync({
          label: `vorticity ${entry}`,
          layout: 'auto',
          compute: { module, entryPoint: entry },
        }),
      ),
    );
    entries.forEach(([entry, bindings], i) => {
      const p = pipelines[i];
      this.pipelines.set(entry, p);
      this.groups.set(
        entry,
        this.device.createBindGroup({
          label: `vorticity ${entry}`,
          layout: p.getBindGroupLayout(0),
          entries: bindings.map((binding) => ({ binding, resource: { buffer: resources[binding] } })),
        }),
      );
    });
  }
  /** Records the three passes through the solver's dispatcher (shared compute pass, profiler labels). */
  encode(dispatch: BandDispatch): void {
    const cells = this.layout.dims.reduce((a, b) => a * b),
      faces = this.layout.dims.reduce((a, b) => a * (b + 1), 1);
    for (const entry of ['curl', 'force', 'confine'])
      dispatch(
        `vorticity ${entry}`,
        this.pipelines.get(entry)!,
        this.groups.get(entry)!,
        Math.ceil((entry === 'confine' ? faces : cells) / 64),
      );
  }
  /** Development read-back: per cell w (1/s) and |w|, zero outside the confined depth. */
  async read(): Promise<Float32Array> {
    const staging = this.device.createBuffer({
      size: this.vorticity.size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.vorticity, 0, staging, 0, this.vorticity.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(staging.getMappedRange().slice(0));
    staging.destroy();
    return values;
  }
  dispose() {
    for (const b of [this.params, this.vorticity, this.confinement]) b.destroy();
  }
}
