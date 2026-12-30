import type { Vec3 } from '../../contracts/common';
import {
  encodeSpillGeometry,
  RECORD_WORDS,
  SPILL_COUNTERS,
  type SpillCounts,
  type SpillGeometry,
} from '../spill/impacts';
import type { DeskWaterView } from '../../render/core/deskWater';
import { glassLaw, type GlassSurface } from '../spill/glass';
import { spreadLaw } from '../spill/spread';
import type { SpillSurface } from '../spill/types';
import { unitLitres } from '../spill/units';
import unitsShader from '../spill/units.wgsl?raw';
import { PARTICLE_STRIDE_BYTES } from './particleLayout';
import observerShader from './spillObserver.wgsl?raw';
import { SpillGlass } from './spillGlass';
import { SpillSpread } from './spillSpread';
import glowShader from './spillGlow.wgsl?raw';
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
  /** Units in the air, recounted from the pool itself. */
  readonly pooledFlightUnits: number;
  readonly activeFlightParticles: number;
  readonly activeFlightUnits: number;
  readonly deskLandedParticles: number;
  readonly deskLandedUnits: number;
  /** Units the puddle lost over the edge of the desk; `exitedUnits` counts them too. */
  readonly runOffUnits: number;
  /** A5: units currently on the outer glass faces, units transferred from glass foot to desk, and captured particles. */
  readonly glassUnits: number;
  readonly glassToTableUnits: number;
  readonly glassCapturedParticles: number;
  readonly glassVolume: Uint32Array | null;
  readonly glassMomU: Int32Array | null;
  readonly glassMomV: Int32Array | null;
  readonly glassDims: readonly [number, number] | null;
  readonly refusedCapacity: number;
  readonly refusedBlocked: number;
  readonly volume: Uint32Array;
  readonly momU: Int32Array;
  readonly momV: Int32Array;
  readonly blocked: Uint8Array;
}

/** K5: what sends the drops of a round vessel: past the outer face of its glass, they have gone over the rim. */
export interface VesselSpill {
  readonly centreMetres: readonly [number, number];
  readonly outerRadiusMetres: number;
  readonly rimMetres: number;
  readonly grid: { readonly originMetres: Vec3; readonly dxMetres: number };
}

/** Drops in the air at once, not in all: a landed drop gives its place back. */
const MAX_SPILL_FLIGHTS = 8192;
/** K5: a tilted vessel pours out in a sheet, as many drops as the quality makes of it; refused, they wait on the lip. */
const VESSEL_FLIGHT_SHARE = 1 / 4;
/** A3b: from wet to dry wood once the water has drawn back. By eye: long enough to be seen, a film of 0.1 mm takes minutes. */
const DRYING_SECONDS = 25;
const DAMP_LEVELS = 32767; // spillGlow.wgsl DAMP
/** Storage buffers bound by `spillTransfer`, over its two groups. */
export const SPILL_TRANSFER_BUFFERS = 9;

/** A1 + A2 + A3a: conservative GPU transfer into tray cells, ballistic flights onto the wooden desk, then its flow. */
export class SpillTransfer {
  private readonly params: GPUBuffer;
  private readonly blockedBuf: GPUBuffer;
  private readonly volumeBuf: GPUBuffer;
  private readonly momBuf: GPUBuffer;
  private readonly counters: GPUBuffer;
  private readonly flightsBuf: GPUBuffer;
  private readonly vesselBuf: GPUBuffer | null = null;
  private readonly spread: SpillSpread;
  readonly glass: SpillGlass | null = null;
  private readonly flightSlots: number;
  /** A3b, K5: what each cell remembers for the picture, the damp of its wood and the light of its water (spillGlow.wgsl). */
  private readonly shown: GPUBuffer;
  private readonly memoryParams: GPUBuffer;
  private memory: { readonly pipeline: GPUComputePipeline; readonly group: GPUBindGroup } | null = null;
  private transferPipe: GPUComputePipeline | null = null;
  private flightPipe: GPUComputePipeline | null = null;
  private transferGroup0: GPUBindGroup | null = null;
  private transferGroup1: GPUBindGroup | null = null;
  private flightGroup0: GPUBindGroup | null = null;
  private flightGroup1: GPUBindGroup | null = null;

  constructor(
    private readonly device: GPUDevice,
    readonly surface: SpillSurface,
    count: number,
    dtSubstep: number,
    quantumSeconds: number,
    gravity: Vec3,
    trayBounds: readonly [number, number, number, number],
    private readonly vessel?: VesselSpill,
    glassSpec?: {
      readonly surface: GlassSurface;
      readonly grid: { readonly originMetres: Vec3; readonly dxMetres: number };
    } | null,
  ) {
    this.flightSlots = vessel
      ? Math.max(MAX_SPILL_FLIGHTS, Math.ceil(count * VESSEL_FLIGHT_SHARE))
      : MAX_SPILL_FLIGHTS;
    const cells = surface.dims[0] * surface.dims[1];
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const make = (label: string, size: number, usage = storage) =>
      device.createBuffer({ label: `spill transfer ${label}`, size, usage });
    this.params = make('params', 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const pData = new ArrayBuffer(64);
    new Float32Array(pData, 0, 4).set([
      surface.originMetres[0],
      surface.originMetres[2],
      surface.cellMetres,
      dtSubstep,
    ]);
    new Uint32Array(pData, 16, 4).set([surface.dims[0], surface.dims[1], count, this.flightSlots]);
    new Float32Array(pData, 32, 4).set([gravity[0], gravity[1], gravity[2], 0]);
    new Float32Array(pData, 48, 4).set([...trayBounds]);
    device.queue.writeBuffer(this.params, 0, pData);

    this.blockedBuf = make('blocked', cells * 4);
    device.queue.writeBuffer(this.blockedBuf, 0, Uint32Array.from(surface.blocked));
    this.shown = make('covered cells, damp and light', cells * 4);
    device.queue.writeBuffer(this.shown, 0, Uint32Array.from(surface.blocked));
    this.memoryParams = make('memory params', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const drying = Math.round((DAMP_LEVELS * quantumSeconds) / DRYING_SECONDS);
    device.queue.writeBuffer(this.memoryParams, 0, new Uint32Array([cells, 0, drying]));
    this.volumeBuf = make('volume', cells * 4);
    this.momBuf = make('momentum', cells * 8);
    this.counters = make('counters', 64 + this.flightSlots * 4); // spillTransfer.wgsl: 16 counts, then the free places
    this.flightsBuf = make('flights', this.flightSlots * 32);
    if (vessel) {
      const { grid, centreMetres, outerRadiusMetres } = vessel;
      this.vesselBuf = make('vessel', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      device.queue.writeBuffer(
        this.vesselBuf,
        0,
        new Float32Array([...grid.originMetres, grid.dxMetres, ...centreMetres, outerRadiusMetres, 0]),
      );
    }
    this.spread = new SpillSpread(
      device,
      surface,
      spreadLaw({
        dxMetres: this.solverCellMetres,
        cellMetres: surface.cellMetres,
        stepSeconds: dtSubstep,
        gravity: -gravity[1],
      }),
      { blocked: this.blockedBuf, volume: this.volumeBuf, momentum: this.momBuf, counters: this.counters },
    );
    if (glassSpec) {
      this.glass = new SpillGlass(
        device,
        glassSpec.surface,
        glassLaw({
          dxMetres: this.solverCellMetres,
          cellMetres: glassSpec.surface.cellMetres,
          stepSeconds: dtSubstep,
          gravityY: gravity[1],
        }),
        count,
        dtSubstep,
        quantumSeconds,
        glassSpec.grid,
        { volume: this.volumeBuf, momentum: this.momBuf, counters: this.counters },
      );
    }
  }

  /** Of the drops in the air and the water on the glass; the water on the table stays level. */
  setGravity(gravity: Vec3): void {
    this.device.queue.writeBuffer(this.params, 32, new Float32Array(gravity));
    this.glass?.setGravity(gravity);
  }

  /** `records`: the observer's, or null for a round vessel, which needs none. */
  async compile(
    particles: GPUBuffer,
    records: GPUBuffer | null,
    codes: GPUBuffer,
    overflow: GPUBuffer,
  ): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'spill transfer and flight',
      code: `${unitsShader}\n${transferShader}`,
    });
    const { vessel } = this,
      constants: Record<string, number> = { DESK_Y: this.surface.originMetres[1] };
    if (vessel) {
      [constants.GLASS_X, constants.GLASS_Z] = vessel.centreMetres;
      constants.GLASS_R = vessel.outerRadiusMetres;
      constants.GLASS_RIM = vessel.rimMetres;
    }
    const [transferPipe, flightPipe, memoryPipe] = await Promise.all([
      this.device.createComputePipelineAsync({
        label: 'spill transfer',
        layout: 'auto',
        compute: { module, entryPoint: this.vesselBuf ? 'vesselTransfer' : 'spillTransfer' },
      }),
      this.device.createComputePipelineAsync({
        label: 'spill stepFlights',
        layout: 'auto',
        compute: { module, entryPoint: 'stepFlights', constants },
      }),
      this.device.createComputePipelineAsync({
        label: 'spill memory',
        layout: 'auto',
        compute: {
          module: this.device.createShaderModule({ label: 'spill memory', code: glowShader }),
          entryPoint: 'rememberTable',
        },
      }),
      this.spread.compile(),
      ...(this.glass && records ? [this.glass.compile(particles, records, codes, overflow)] : []),
    ]);
    this.transferPipe = transferPipe;
    this.flightPipe = flightPipe;
    this.memory = {
      pipeline: memoryPipe,
      group: this.device.createBindGroup({
        layout: memoryPipe.getBindGroupLayout(0),
        entries: [this.memoryParams, this.volumeBuf, this.momBuf, this.shown].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      }),
    };

    const g0Entries: [number, GPUBuffer][] = [
      [0, this.params],
      [1, particles],
      [3, codes],
      [4, overflow],
      [8, this.counters],
      ...((this.vesselBuf
        ? [[9, this.vesselBuf]]
        : [
            [2, records!],
            [5, this.blockedBuf],
            [6, this.volumeBuf],
            [7, this.momBuf],
          ]) as [number, GPUBuffer][]),
    ];
    this.transferGroup0 = this.device.createBindGroup({
      layout: transferPipe.getBindGroupLayout(0),
      entries: g0Entries.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
    });
    this.transferGroup1 = this.device.createBindGroup({
      layout: transferPipe.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.flightsBuf } }],
    });

    const f0Entries: [number, GPUBuffer][] = [
      [0, this.params],
      [5, this.blockedBuf],
      [6, this.volumeBuf],
      [7, this.momBuf],
      [8, this.counters],
    ];
    this.flightGroup0 = this.device.createBindGroup({
      layout: flightPipe.getBindGroupLayout(0),
      entries: f0Entries.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
    });
    this.flightGroup1 = this.device.createBindGroup({
      layout: flightPipe.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: { buffer: this.flightsBuf } }],
    });
  }

  commit(encoder: GPUCommandEncoder, count: number): void {
    const pass = encoder.beginComputePass({ label: 'spillTransfer and stepFlights' });
    this.glass?.encodeCapture(pass, count);
    pass.setPipeline(this.transferPipe!);
    pass.setBindGroup(0, this.transferGroup0!);
    pass.setBindGroup(1, this.transferGroup1!);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.setPipeline(this.flightPipe!);
    pass.setBindGroup(0, this.flightGroup0!);
    pass.setBindGroup(1, this.flightGroup1!);
    pass.dispatchWorkgroups(Math.ceil(this.flightSlots / 64));
    pass.end();
    this.glass?.encodeStep(encoder);
    this.spread.encode(encoder);
  }

  /** What a particle, hence a unit, holds of water: outside the vessel a table cell is half a cell (installSpillObserver). */
  private get solverCellMetres(): number {
    return this.vessel?.grid.dxMetres ?? this.surface.cellMetres * 2;
  }

  /** G1a + A5: what the renderer reads to draw the desk puddle, flights, and outer-glass water. */
  deskWater(): DeskWaterView {
    const { originMetres, cellMetres, dims } = this.surface;
    return {
      volume: this.volumeBuf,
      blocked: this.shown,
      flights: this.flightsBuf,
      flightSlots: this.flightSlots,
      originMetres: [originMetres[0], originMetres[2]],
      cellMetres,
      dims,
      unitMetres: unitLitres(this.solverCellMetres) / 1000 / cellMetres ** 2,
      glass: this.glass?.view() ?? null,
    };
  }

  /** Buffers checkpointed in ApicSim3d.rewindSources() for lossless, zero-residual rewind. */
  checkpointBuffers(): GPUBuffer[] {
    return [
      this.volumeBuf,
      this.momBuf,
      this.counters,
      this.flightsBuf,
      this.shown,
      ...(this.glass ? this.glass.checkpointBuffers() : []),
    ];
  }

  /** K5: as `GlowField`, for the water on the table and glass; asked for once, before the rewind starts. */
  enableGlow(spec: {
    readonly keptPerQuantum: number;
    readonly risePerQuantum: number;
    readonly speeds: readonly [number, number];
  }): void {
    this.device.queue.writeBuffer(this.memoryParams, 4, new Uint32Array([1]));
    this.device.queue.writeBuffer(
      this.memoryParams,
      16,
      new Float32Array([spec.keptPerQuantum, ...spec.speeds, spec.risePerQuantum]),
    );
    this.glass?.enableGlow(spec);
  }
  /** Once per quantum, after its substeps. */
  remember(encoder: GPUCommandEncoder): void {
    if (!this.memory) return;
    const pass = encoder.beginComputePass({ label: 'spill memory' });
    pass.setPipeline(this.memory.pipeline);
    pass.setBindGroup(0, this.memory.group);
    pass.dispatchWorkgroups(Math.ceil((this.surface.dims[0] * this.surface.dims[1]) / 64));
    pass.end();
    this.glass?.remember(encoder);
  }

  /**
   * Particles gone over the glass since the start, the only count read while playing: `landed` on the table or caught on
   * the glass; `left`, with the drops still flying and those gone past the desk.
   */
  async readTransferred(): Promise<{ readonly landed: number; readonly left: number }> {
    const staging = this.device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.counters, 0, staging, 0, 64);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const c = new Uint32Array(staging.getMappedRange());
      return { landed: c[0] + c[15], left: c[0] + c[15] + c[2] + c[6] };
    } finally {
      staging.destroy();
    }
  }
  async read(): Promise<SpillTransferReading> {
    const sources = [
      this.counters,
      this.volumeBuf,
      this.momBuf,
      this.flightsBuf,
      ...(this.glass ? [this.glass.volumeBuf, this.glass.momBuf] : []),
    ];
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
      const raw = staging.map((buffer) => buffer.getMappedRange().slice(0));
      const [cRaw, vRaw, mRaw, fRaw] = raw;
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
      let glassVolume: Uint32Array | null = null;
      let glassMomU: Int32Array | null = null;
      let glassMomV: Int32Array | null = null;
      let glassDims: readonly [number, number] | null = null;
      if (this.glass) {
        glassVolume = new Uint32Array(raw[4]);
        const gm = new Int32Array(raw[5]);
        const gCells = glassVolume.length;
        glassMomU = new Int32Array(gCells);
        glassMomV = new Int32Array(gCells);
        for (let i = 0; i < gCells; i++) {
          glassMomU[i] = gm[i * 2];
          glassMomV[i] = gm[i * 2 + 1];
        }
        glassDims = [this.glass.surface.nuTotal, this.glass.surface.nv];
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
        pooledFlightUnits: new Uint32Array(fRaw).reduce(
          (sum, word, i) => sum + (i % 8 === 3 ? word & 0xffff : 0),
          0,
        ),
        activeFlightParticles: c[6],
        activeFlightUnits: c[7],
        deskLandedParticles: c[9],
        deskLandedUnits: c[10],
        runOffUnits: c[12],
        glassUnits: c[13],
        glassToTableUnits: c[14],
        glassCapturedParticles: c[15],
        glassVolume,
        glassMomU,
        glassMomV,
        glassDims,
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
    this.spread.dispose();
    this.glass?.dispose();
    for (const buffer of [
      this.params,
      this.blockedBuf,
      this.volumeBuf,
      this.momBuf,
      this.counters,
      this.flightsBuf,
      this.vesselBuf,
      this.shown,
      this.memoryParams,
    ])
      buffer?.destroy();
  }
}
