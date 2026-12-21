import type { Vec3 } from '../../contracts/common';
import {
  encodeSpillGeometry,
  RECORD_WORDS,
  SPILL_COUNTERS,
  type SpillCounts,
  type SpillGeometry,
} from '../spill/impacts';
import { PARTICLE_STRIDE_BYTES } from './particleLayout';
import observerShader from './spillObserver.wgsl?raw';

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
  private readonly records: GPUBuffer;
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
