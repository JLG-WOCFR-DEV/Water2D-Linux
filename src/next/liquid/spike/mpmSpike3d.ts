import shader from './mpmSpike3d.wgsl?raw';
import { GRAVITY, PARTICLES_PER_CELL, cellSizeFor, gridLayout, seedParticles, type GridLayout, type SpikeScene } from './scenes';

/** V2-04 spike host. Not product code: no SimBackendV2, no leases, no budget transactions. */
export type SpikeVariant =
  | { readonly kind: 'mls'; readonly soundSpeedMPerSecond: number; readonly cfl: number; /** allowed negative pressure as a fraction of B */ readonly tension: number }
  | { readonly kind: 'pb'; readonly substepsPerQuantum: number; readonly iterations: number; readonly relaxation: number; readonly viscosity: number; /** EA grid-volume mix, 0 = off */ readonly gridVolumeMix: number }
  | { readonly kind: 'ap'; readonly substepsPerQuantum: number; /** red-black SOR sweeps */ readonly iterations: number; readonly omega: number; /** volume correction strength */ readonly kappa: number; /** FLIP share of the velocity update, 0 = pure APIC */ readonly flip: number };

export const QUANTUM = 1 / 120;
const PARTICLE_FLOATS = 20;
const PARAM_BYTES = 6 * 16;

export interface SpikeReadback {
  readonly positionsM: Float32Array; // xyz per particle, tank-relative metres
  readonly speedsMPerSecond: Float32Array;
  readonly meanJ: number;
  readonly nonFinite: number;
}

export function substepsFor(variant: SpikeVariant, dx: number): number {
  if (variant.kind !== 'mls') return variant.substepsPerQuantum;
  // explicit stability: sound and gravity CFL in cells
  const soundCells = variant.soundSpeedMPerSecond / dx;
  return Math.max(1, Math.ceil(QUANTUM / (variant.cfl / soundCells)));
}

export class MpmSpike3d {
  readonly layout: GridLayout;
  readonly count: number;
  readonly substeps: number;
  readonly dtSub: number;
  private readonly particles: GPUBuffer;
  private readonly grids: GPUBuffer[];
  private readonly gridVel: GPUBuffer;
  private readonly params: GPUBuffer[];
  private readonly staging: GPUBuffer;
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly nodes: number;
  private readonly faceNodes: number;
  private readonly mac: GPUBuffer[] = [];
  private disposed = false;

  constructor(private readonly device: GPUDevice, readonly variant: SpikeVariant, readonly scene: SpikeScene, requestedParticles: number) {
    this.layout = gridLayout(scene, cellSizeFor(scene, requestedParticles));
    const seeded = seedParticles(scene, this.layout);
    this.count = seeded.length / 3;
    this.substeps = substepsFor(variant, this.layout.dx);
    this.dtSub = QUANTUM / this.substeps;
    this.nodes = this.layout.dims[0] * this.layout.dims[1] * this.layout.dims[2];
    this.faceNodes = (this.layout.dims[0] + 1) * (this.layout.dims[1] + 1) * (this.layout.dims[2] + 1);
    const data = new Float32Array(this.count * PARTICLE_FLOATS);
    for (let i = 0; i < this.count; i++) {
      data.set([seeded[i * 3], seeded[i * 3 + 1], seeded[i * 3 + 2], 1], i * PARTICLE_FLOATS);
    }
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.particles = device.createBuffer({ label: 'spike particles', size: data.byteLength, usage: storage });
    device.queue.writeBuffer(this.particles, 0, data);
    this.grids = [0, 1].map(i => device.createBuffer({ label: `spike grid ${i}`, size: this.nodes * 16, usage: storage }));
    this.gridVel = device.createBuffer({ label: 'spike grid velocity', size: this.nodes * 16, usage: GPUBufferUsage.STORAGE });
    if (variant.kind === 'ap') {
      // faceAcc, cellCount, faceVel, pressure, rhs, cellType
      for (const [label, bytes] of [['faceAcc', this.faceNodes * 24], ['cellCount', this.nodes * 4], ['faceVel', this.faceNodes * 16],
        ['pressure', this.nodes * 4], ['rhs', this.nodes * 4], ['cellType', this.nodes * 4], ['phiAcc', this.nodes * 4], ['faceVelOld', this.faceNodes * 16]] as const) {
        this.mac.push(device.createBuffer({ label: `spike ${label}`, size: bytes, usage: storage }));
      }
    }
    // one uniform per PB iteration (flags differ); AP: one per red/black colour; MLS uses the first
    const paramCount = variant.kind === 'pb' ? variant.iterations : variant.kind === 'ap' ? 2 : 1;
    this.params = Array.from({ length: paramCount }, (_, iteration) => {
      const buffer = device.createBuffer({ label: `spike params ${iteration}`, size: PARAM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(buffer, 0, this.paramData(iteration));
      return buffer;
    });
    this.staging = device.createBuffer({ label: 'spike staging', size: data.byteLength, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }

  private paramData(iteration: number): ArrayBuffer {
    const buffer = new ArrayBuffer(PARAM_BYTES);
    const u = new Uint32Array(buffer), f = new Float32Array(buffer);
    const { dims, lo, hi, dx } = this.layout;
    u.set([dims[0], dims[1], dims[2], this.count], 0);
    f.set([lo[0], lo[1], lo[2], 0], 4);
    f.set([hi[0], hi[1], hi[2], 0], 8);
    const fixedScale = this.variant.kind === 'mls' ? 2 ** 14 : this.variant.kind === 'ap' ? 2 ** 16 : 2 ** 22;
    f.set([this.dtSub, GRAVITY / dx, fixedScale, PARTICLES_PER_CELL], 12);
    if (this.variant.kind === 'mls') {
      const rho0 = PARTICLES_PER_CELL;
      const soundCells = this.variant.soundSpeedMPerSecond / dx;
      f.set([rho0 * soundCells * soundCells / 7, rho0, -this.variant.tension, 0], 16);
      u.set([0, 0, 0, 0], 20);
    } else if (this.variant.kind === 'ap') {
      f.set([this.variant.kappa, this.variant.omega, 0.55, this.variant.flip], 16);
      u.set([iteration, 0, 0, 0], 20);
    } else {
      const n = this.variant.iterations;
      f.set([this.variant.relaxation, this.variant.viscosity, this.variant.gridVolumeMix, 0], 16);
      u.set([iteration, n, iteration > 0 ? 1 : 0, iteration < n - 1 ? 1 : 0], 20);
    }
    return buffer;
  }

  async compile(): Promise<void> {
    const module = this.device.createShaderModule({ label: 'mpm spike 3d', code: shader });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error');
    if (errors.length) throw new Error(errors.map(message => `${message.lineNum}:${message.linePos} ${message.message}`).join('\n'));
    const entries = this.variant.kind === 'mls' ? ['mlsP2gMass', 'mlsP2gStress', 'mlsGrid', 'mlsG2p']
      : this.variant.kind === 'ap' ? ['apP2g', 'apFaces', 'apCells', 'apPressure', 'apProject', 'apG2p'] : ['pbG2p2g'];
    for (const entryPoint of entries) {
      this.pipelines.set(entryPoint, await this.device.createComputePipelineAsync({ label: entryPoint, layout: 'auto', compute: { module, entryPoint } }));
    }
  }

  private bind(entry: string, buffers: readonly (GPUBuffer | null)[]): GPUBindGroup {
    const pipeline = this.pipelines.get(entry)!;
    const entries: GPUBindGroupEntry[] = [];
    buffers.forEach((buffer, binding) => { if (buffer) entries.push({ binding, resource: { buffer } }); });
    return this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
  }

  private groups?: { kind: 'mls'; mass: GPUBindGroup; stress: GPUBindGroup; grid: GPUBindGroup; g2p: GPUBindGroup }
    | { kind: 'pb'; iterations: GPUBindGroup[] }
    | { kind: 'ap'; p2g: GPUBindGroup; faces: GPUBindGroup; cells: GPUBindGroup; pressure: GPUBindGroup[]; project: GPUBindGroup; g2p: GPUBindGroup };

  private bindGroups() {
    if (this.groups) return this.groups;
    if (this.variant.kind === 'mls') {
      const [params] = this.params, grid = this.grids[0];
      this.groups = {
        kind: 'mls',
        mass: this.bind('mlsP2gMass', [params, this.particles, grid]),
        stress: this.bind('mlsP2gStress', [params, this.particles, grid]),
        grid: this.bind('mlsGrid', [params, null, grid, this.gridVel]),
        g2p: this.bind('mlsG2p', [params, this.particles, null, this.gridVel]),
      };
    } else if (this.variant.kind === 'ap') {
      const [params] = this.params, [faceAcc, cellCount, faceVel, pressure, rhs, cellType, phiAcc, faceVelOld] = this.mac;
      const slots = (...pairs: [number, GPUBuffer][]) => { const list: (GPUBuffer | null)[] = Array(13).fill(null); for (const [i, b] of pairs) list[i] = b; return list; };
      this.groups = {
        kind: 'ap',
        p2g: this.bind('apP2g', slots([0, params], [1, this.particles], [5, faceAcc], [6, cellCount], [11, phiAcc])),
        faces: this.bind('apFaces', slots([0, params], [5, faceAcc], [7, faceVel], [12, faceVelOld])),
        cells: this.bind('apCells', slots([0, params], [5, faceAcc], [6, cellCount], [7, faceVel], [8, pressure], [9, rhs], [10, cellType], [11, phiAcc])),
        pressure: this.params.map(colour => this.bind('apPressure', slots([0, colour], [8, pressure], [9, rhs], [10, cellType], [11, phiAcc]))),
        project: this.bind('apProject', slots([0, params], [7, faceVel], [8, pressure], [10, cellType], [11, phiAcc])),
        g2p: this.bind('apG2p', slots([0, params], [1, this.particles], [6, cellCount], [7, faceVel], [12, faceVelOld])),
      };
    } else {
      // iteration i reads grids[(i+1)%2] (written by i-1) and writes grids[i%2]
      this.groups = { kind: 'pb', iterations: this.params.map((params, i) =>
        this.bind('pbG2p2g', [params, this.particles, this.grids[i % 2], null, this.grids[(i + 1) % 2]])) };
    }
    return this.groups;
  }

  /** Encodes `quanta` fixed quanta. Physics never depends on display rate. */
  encode(encoder: GPUCommandEncoder, quanta: number): void {
    const groups = this.bindGroups();
    const particleGroups = Math.ceil(this.count / 64), nodeGroups = Math.ceil(this.nodes / 64);
    for (let q = 0; q < quanta; q++) for (let s = 0; s < this.substeps; s++) {
      if (groups.kind === 'mls') {
        encoder.clearBuffer(this.grids[0]);
        const pass = encoder.beginComputePass();
        for (const [entry, group, size] of [['mlsP2gMass', groups.mass, particleGroups], ['mlsP2gStress', groups.stress, particleGroups],
          ['mlsGrid', groups.grid, nodeGroups], ['mlsG2p', groups.g2p, particleGroups]] as const) {
          pass.setPipeline(this.pipelines.get(entry)!); pass.setBindGroup(0, group); pass.dispatchWorkgroups(size);
        }
        pass.end();
      } else if (groups.kind === 'ap' && this.variant.kind === 'ap') {
        encoder.clearBuffer(this.mac[0]); encoder.clearBuffer(this.mac[1]); encoder.clearBuffer(this.mac[6]);
        const pass = encoder.beginComputePass();
        const faceGroups = Math.ceil(this.faceNodes / 64);
        const run = (entry: string, group: GPUBindGroup, size: number) => { pass.setPipeline(this.pipelines.get(entry)!); pass.setBindGroup(0, group); pass.dispatchWorkgroups(size); };
        run('apP2g', groups.p2g, particleGroups);
        run('apFaces', groups.faces, faceGroups);
        run('apCells', groups.cells, nodeGroups);
        for (let i = 0; i < this.variant.iterations; i++) { run('apPressure', groups.pressure[0], nodeGroups); run('apPressure', groups.pressure[1], nodeGroups); }
        run('apProject', groups.project, faceGroups);
        run('apG2p', groups.g2p, particleGroups);
        pass.end();
      } else if (groups.kind === 'pb') {
        groups.iterations.forEach((group, i) => {
          if (i < groups.iterations.length - 1) encoder.clearBuffer(this.grids[i % 2]);
          const pass = encoder.beginComputePass();
          pass.setPipeline(this.pipelines.get('pbG2p2g')!); pass.setBindGroup(0, group); pass.dispatchWorkgroups(particleGroups);
          pass.end();
        });
      }
    }
  }

  async readback(): Promise<SpikeReadback> {
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.particles, 0, this.staging, 0, this.staging.size);
    this.device.queue.submit([encoder.finish()]);
    await this.staging.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(this.staging.getMappedRange().slice(0));
    this.staging.unmap();
    const { dx, lo } = this.layout;
    const positions = new Float32Array(this.count * 3), speeds = new Float32Array(this.count);
    const velocityScale = this.variant.kind === 'pb' ? dx / this.dtSub : dx;
    let jSum = 0, nonFinite = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * PARTICLE_FLOATS;
      for (let a = 0; a < 3; a++) positions[i * 3 + a] = (data[o + a] - lo[a]) * dx;
      const v = Math.hypot(data[o + 4], data[o + 5], data[o + 6]) * velocityScale;
      speeds[i] = v;
      jSum += data[o + 3];
      if (!Number.isFinite(v) || !Number.isFinite(data[o]) || !Number.isFinite(data[o + 1]) || !Number.isFinite(data[o + 2])) nonFinite++;
    }
    return { positionsM: positions, speedsMPerSecond: speeds, meanJ: jSum / this.count, nonFinite };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const buffer of [this.particles, ...this.grids, this.gridVel, ...this.mac, ...this.params, this.staging]) buffer.destroy();
  }
}
