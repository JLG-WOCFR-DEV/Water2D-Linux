import type { Vec3 } from '../../contracts/common';
import {
  encodeSpillGeometry,
  RECORD_WORDS,
  SPILL_COUNTERS,
  type SpillCounts,
  type SpillGeometry,
} from '../spill/impacts';
import type { SpillSurface } from '../spill/types';
import unitsShader from '../spill/units.wgsl?raw';
import { PARTICLE_STRIDE_BYTES } from './particleLayout';
import observerShader from './spillObserver.wgsl?raw';
import transferShader from './spillTransfer.wgsl?raw';

/**
 * Lot 2: spillTrace, g2pParticle up to its marker, run again on a copy of the particles taken before g2p, on the same
 * grid. It leaves in the copy the path of the substep before any fixed solid stops it: end in `pos`, speed in `vel`, start
 * in the first three affine terms. Built from the solver's own text so that the two cannot drift apart; the solver's
 * kernels are untouched, which an extra write in g2p could not promise.
 */
export function spillTraceShader(solver: string): string {
  const from = solver.indexOf('fn g2pParticle(index: u32) {'),
    to = solver.indexOf('  // [spill trace]', from);
  if (from < 0 || to < 0) throw new Error('g2pParticle or its [spill trace] marker is missing');
  return `${solver}
${solver.slice(from, to).replace('fn g2pParticle(', 'fn spillTraceParticle(')}
  let begun = p.pos.xyz;
  p.pos = vec4f(x, p.pos.w); p.vel = vec4f(v, 0.0);
  p.c0 = vec4f(begun, 0.0); p.c1 = vec4f(0.0); p.c2 = vec4f(0.0);
  storeParticle(index, p);
}
@compute @workgroup_size(WG)
fn spillTrace(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.dims.w) { return; }
  if (inactive(id.x)) { particles[id.x].pos.w = -1.0; return; }
  spillTraceParticle(id.x);
}
`;
}

export interface SpillReading {
  readonly tick: number;
  readonly substeps: number;
  /** Tick from which the totals count: 0, or where the last rewind started its replay. */
  readonly sinceTick: number;
  readonly counts: SpillCounts;
  /** RECORD_WORDS per particle (impacts.ts). */
  readonly records: ArrayBuffer;
}

/** The buffers and passes of a scene in `observe`; nothing exists in any other scene. */
export class SpillObserver {
  readonly traced: GPUBuffer;
  readonly records: GPUBuffer;
  private readonly counters: GPUBuffer;
  private readonly geometryBuffer: GPUBuffer;
  private readonly stamp: GPUBuffer;
  private stamps: GPUBuffer | null = null;
  private pipeline: GPUComputePipeline | null = null;
  private group: GPUBindGroup | null = null;
  sinceTick = 0;

  constructor(
    private readonly device: GPUDevice,
    private readonly particles: GPUBuffer,
    capacity: number,
    readonly geometry: SpillGeometry,
    grid: { readonly originMetres: Vec3; readonly dxMetres: number },
  ) {
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const buffer = (label: string, size: number, usage = storage) =>
      device.createBuffer({ label: `spill ${label}`, size, usage });
    const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.traced = buffer('traced particles', capacity * PARTICLE_STRIDE_BYTES);
    this.records = buffer('records', capacity * RECORD_WORDS * 4);
    this.counters = buffer('counters', SPILL_COUNTERS.length * 4);
    const data = encodeSpillGeometry(geometry, grid);
    this.geometryBuffer = buffer('geometry', data.byteLength, uniform);
    device.queue.writeBuffer(this.geometryBuffer, 0, data as Float32Array<ArrayBuffer>);
    this.stamp = buffer('substep', 16, uniform);
  }

  async compile(): Promise<void> {
    const module = this.device.createShaderModule({ label: 'spill observer', code: observerShader });
    this.pipeline = await this.device.createComputePipelineAsync({
      label: 'spill observer',
      layout: 'auto',
      compute: { module, entryPoint: 'spillObserve' },
    });
    const buffers = [
      this.geometryBuffer,
      this.traced,
      this.particles,
      this.records,
      this.counters,
      this.stamp,
    ];
    this.group = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }

  /** The number of every substep of a batch, read in turn by its passes: uploads come before the batch is submitted. */
  prepare(tick: number, quanta: number, steps: number, count: number): void {
    const size = quanta * steps * 16;
    if (!this.stamps || this.stamps.size < size) {
      this.stamps?.destroy();
      this.stamps = this.device.createBuffer({
        label: 'spill substeps',
        size,
        usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
    }
    const data = new Uint32Array(quanta * steps * 4);
    for (let s = 0; s < quanta * steps; s++) data.set([tick * steps + s + 1, count], s * 4);
    this.device.queue.writeBuffer(this.stamps, 0, data);
  }

  copyBefore(encoder: GPUCommandEncoder, step: number, count: number): void {
    encoder.copyBufferToBuffer(this.particles, 0, this.traced, 0, count * PARTICLE_STRIDE_BYTES);
    encoder.copyBufferToBuffer(this.stamps!, step * 16, this.stamp, 0, 16);
  }

  observe(
    dispatch: (label: string, pipeline: GPUComputePipeline, group: GPUBindGroup, groups: number) => void,
    count: number,
  ): void {
    dispatch('spillObserve', this.pipeline!, this.group!, Math.ceil(count / 64));
  }

  /** After a rewind: the totals and the first landings start over where the replay starts. */
  restart(encoder: GPUCommandEncoder, tick: number): void {
    encoder.clearBuffer(this.records);
    encoder.clearBuffer(this.counters);
    this.sinceTick = tick;
  }

  async read(tick: number, steps: number): Promise<SpillReading> {
    const sinceTick = this.sinceTick;
    const sources = [this.counters, this.records],
      staging = sources.map((source) =>
        this.device.createBuffer({
          size: source.size,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        }),
      );
    try {
      const encoder = this.device.createCommandEncoder();
      sources.forEach((source, i) => encoder.copyBufferToBuffer(source, 0, staging[i], 0, source.size));
      this.device.queue.submit([encoder.finish()]);
      await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
      const [counters, records] = staging.map((buffer) => buffer.getMappedRange().slice(0));
      const values = new Uint32Array(counters);
      return {
        tick,
        substeps: steps,
        sinceTick,
        counts: Object.fromEntries(SPILL_COUNTERS.map((name, i) => [name, values[i]])) as SpillCounts,
        records,
      };
    } finally {
      for (const buffer of staging) buffer.destroy();
    }
  }

  dispose(): void {
    for (const buffer of [
      this.traced,
      this.records,
      this.counters,
      this.geometryBuffer,
      this.stamp,
      this.stamps,
    ])
      buffer?.destroy();
  }
}

export interface SpillTransferReading {
  readonly dims: readonly [number, number];
  readonly cellMetres: number;
  readonly originMetres: readonly [number, number];
  readonly transferredParticles: number;
  readonly tableUnits: number;
  readonly exitedParticles: number;
  readonly exitedUnits: number;
  readonly refusedCapacity: number;
  readonly refusedBlocked: number;
  readonly volume: Uint32Array;
  readonly momU: Int32Array;
  readonly momV: Int32Array;
  readonly blocked: Uint8Array;
}

/** A1 (Lot 3): conservative GPU transfer from APIC particles into integer table surface cells or permanent exit. */
export class SpillTransfer {
  private readonly params: GPUBuffer;
  private readonly blockedBuf: GPUBuffer;
  private readonly volumeBuf: GPUBuffer;
  private readonly momBuf: GPUBuffer;
  private readonly counters: GPUBuffer;
  private pipeline: GPUComputePipeline | null = null;
  private group: GPUBindGroup | null = null;

  constructor(
    private readonly device: GPUDevice,
    readonly surface: SpillSurface,
    count: number,
  ) {
    const cells = surface.dims[0] * surface.dims[1];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const make = (label: string, size: number, usage = storage) =>
      device.createBuffer({ label: `spill transfer ${label}`, size, usage });
    this.params = make('params', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const pData = new ArrayBuffer(32);
    new Float32Array(pData, 0, 4).set([surface.originMetres[0], surface.originMetres[2], surface.cellMetres, 0]);
    new Uint32Array(pData, 16, 4).set([surface.dims[0], surface.dims[1], count, 0]);
    device.queue.writeBuffer(this.params, 0, pData);

    this.blockedBuf = make('blocked', cells * 4);
    device.queue.writeBuffer(this.blockedBuf, 0, Uint32Array.from(surface.blocked));
    this.volumeBuf = make('volume', cells * 4);
    this.momBuf = make('momentum', cells * 8);
    this.counters = make('counters', 32);
  }

  async compile(
    particles: GPUBuffer,
    records: GPUBuffer,
    codes: GPUBuffer,
    overflow: GPUBuffer,
  ): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'spill transfer',
      code: `${unitsShader}\n${transferShader}`,
    });
    this.pipeline = await this.device.createComputePipelineAsync({
      label: 'spill transfer',
      layout: 'auto',
      compute: { module, entryPoint: 'spillTransfer' },
    });
    const buffers = [
      this.params,
      particles,
      records,
      codes,
      overflow,
      this.blockedBuf,
      this.volumeBuf,
      this.momBuf,
      this.counters,
    ];
    this.group = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }

  commit(encoder: GPUCommandEncoder, count: number): void {
    const pass = encoder.beginComputePass({ label: 'spillTransfer' });
    pass.setPipeline(this.pipeline!);
    pass.setBindGroup(0, this.group!);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
  }

  /** Buffers checkpointed in ApicSim3d.rewindSources() for lossless, zero-residual rewind. */
  checkpointBuffers(): GPUBuffer[] {
    return [this.volumeBuf, this.momBuf, this.counters];
  }

  restart(encoder: GPUCommandEncoder): void {
    encoder.clearBuffer(this.volumeBuf);
    encoder.clearBuffer(this.momBuf);
    encoder.clearBuffer(this.counters);
  }

  async read(): Promise<SpillTransferReading> {
    const sources = [this.counters, this.volumeBuf, this.momBuf];
    const staging = sources.map((source) =>
      this.device.createBuffer({
        size: source.size,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      }),
    );
    try {
      const encoder = this.device.createCommandEncoder();
      sources.forEach((source, i) => encoder.copyBufferToBuffer(source, 0, staging[i], 0, source.size));
      this.device.queue.submit([encoder.finish()]);
      await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
      const [cRaw, vRaw, mRaw] = staging.map((buffer) => buffer.getMappedRange().slice(0));
      const c = new Uint32Array(cRaw);
      const volume = new Uint32Array(vRaw);
      const momInterleaved = new Int32Array(mRaw);
      const cells = volume.length;
      const momU = new Int32Array(cells);
      const momV = new Int32Array(cells);
      for (let i = 0; i < cells; i++) {
        momU[i] = momInterleaved[i * 2];
        momV[i] = momInterleaved[i * 2 + 1];
      }
      return {
        dims: this.surface.dims,
        cellMetres: this.surface.cellMetres,
        originMetres: [this.surface.originMetres[0], this.surface.originMetres[2]],
        transferredParticles: c[0],
        tableUnits: c[1],
        exitedParticles: c[2],
        exitedUnits: c[3],
        refusedCapacity: c[4],
        refusedBlocked: c[5],
        volume,
        momU,
        momV,
        blocked: this.surface.blocked,
      };
    } finally {
      for (const buffer of staging) buffer.destroy();
    }
  }

  dispose(): void {
    for (const buffer of [this.params, this.blockedBuf, this.volumeBuf, this.momBuf, this.counters])
      buffer.destroy();
  }
}
