import { compileTogether } from './compileTogether';
import shader from './materials.wgsl?raw';
import particleShader from './particleLayout.wgsl?raw';
import pumpShader from './pump.wgsl?raw';
import type { Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import { LIQUID_LIMITS, type LiquidEvent, type PourRequest } from '../api';
import { toCells, VESSEL_HEADROOM_METRES, type ApicLayout } from './layout';
import {
  MATERIALS,
  MATERIAL_IDS,
  materialCode,
  particleCapacity,
  particleLitres,
  PourClock,
  seedMaterialCodes,
  viscosityRelaxation,
} from './materials';
import type { DyeVolumeView } from './MatterTransport';

const EMISSION_BYTES = 48;
const MAX_BATCH = 8192;
/** Fontaine: one pump command per tick, a 16-byte header and four 48-byte items (`pump.wgsl`). */
const PUMP_BYTES = 16 + LIQUID_LIMITS.pour.maxEmitters * EMISSION_BYTES;
/** Drain boxes a scene may have (`pump.wgsl`). */
export const MAX_DRAINS = 4;
export class MaterialSystem {
  timings: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;
  readonly capacity: number;
  readonly codes: GPUBuffer;
  readonly grid: GPUBuffer;
  readonly clock: PourClock;
  population = false;
  physics = false;
  /** Oil, honey or salt water seeded or poured: the renderer then reads the material volume (P7). */
  get present(): boolean {
    return this.physics;
  }
  private honey = false;
  private readonly honeyRelaxation: number;
  private readonly params: GPUBuffer;
  private readonly sums: GPUBuffer;
  readonly overflow: GPUBuffer;
  private readonly emission: GPUBuffer;
  private readonly uploads: GPUBuffer;
  private readonly texture: GPUTexture;
  private readonly textureView: GPUTextureView;
  private readonly visc: [GPUBuffer, GPUBuffer, GPUBuffer];
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private overflowCounts = new Uint32Array(4);
  private activePopulation: number;
  private readonly events: LiquidEvent[] = [];
  /** cells/s²: a stream looked at from near falls while it leaves the tap too, or each step's water draws away from the
   * next and the stream comes out in beads. Zero elsewhere: the other scenes keep their state to the bit. */
  streamFall: Vec3 = [0, 0, 0];
  private preparedEmissions: { offset: number; count: number; directed: boolean }[][] = [];
  /** Fontaine: the scene's enabled drains feed its emitters (`pump.wgsl`); null without a drain. */
  private readonly pump: {
    uniform: GPUBuffer;
    uploads: GPUBuffer;
    drains: GPUBuffer;
    chunks: GPUBuffer;
    stats: GPUBuffer;
    chunkCapacity: number;
  } | null = null;
  get recirculating(): boolean {
    return this.pump !== null;
  }
  lastJet: { id: string; request: PourRequest } | null = null;
  /** Water over the rim leaves the tank (counted, then parked). Scenes start with it as authored; `setOpenTop` changes it. */
  openTop: boolean;
  /** Where a tap may let water out. */
  private readonly outlets: ApicLayout['tank'];
  /** The tank has an open top, so its rim can be opened; and how the scene had it. */
  readonly canOpenTop: boolean;
  private readonly authoredOpenTop: boolean;
  constructor(
    private readonly device: GPUDevice,
    readonly layout: ApicLayout,
    scene: SceneDoc4,
    seed: Float32Array,
    tierCount: number,
    dt: number,
    faceBytes: number,
    private readonly quantumSeconds = 1 / 120,
  ) {
    const { pouredLitres } = scene.world;
    this.capacity = particleCapacity(
      seed.length / 3,
      tierCount,
      pouredLitres ? { litres: pouredLitres, dx: layout.dxMetres } : undefined,
    );
    this.outlets =
      scene.world.tankShape === 'cylinder'
        ? {
            min: layout.tank.min,
            max: [layout.tank.max[0], layout.tank.max[1] + VESSEL_HEADROOM_METRES, layout.tank.max[2]],
          }
        : layout.tank;
    const drains = scene.drains.filter((drain) => drain.enabled).slice(0, MAX_DRAINS);
    this.clock = new PourClock(
      this.capacity,
      layout.dxMetres,
      seed.length / 3,
      drains.length > 0,
      quantumSeconds,
    );
    this.activePopulation = seed.length / 3;
    this.canOpenTop = scene.world.tankTopBoundary === 'open';
    this.openTop = this.authoredOpenTop = this.canOpenTop && scene.world.overflow === true;
    const codes = seedMaterialCodes(scene, layout, seed, this.capacity);
    this.physics = codes.some((c) => c >= 3);
    this.population = this.physics || this.openTop;
    this.honey = codes.some((c) => c === 3);
    this.honeyRelaxation = viscosityRelaxation(
      ((MATERIALS[2].viscosity / MATERIALS[2].density) * dt) / layout.dxMetres ** 2,
    );
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (label: string, size: number, usage = storage) =>
      device.createBuffer({ label, size, usage });
    const cells = layout.dims.reduce((a, b) => a * b);
    this.codes = make('particle material / activity', codes.byteLength);
    device.queue.writeBuffer(this.codes, 0, codes);
    this.grid = make('material density, nu, mass', cells * 16);
    this.sums = make('integer material populations and salt', cells * 24);
    this.overflow = make('overflow and active population counts', 32);
    device.queue.writeBuffer(this.overflow, 0, new Uint32Array([0, 0, 0, 0, this.activePopulation, 0, 0, 0]));
    this.emission = make(
      'emission command',
      EMISSION_BYTES,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    this.uploads = make(
      'emission commands by tick',
      MAX_BATCH * LIQUID_LIMITS.pour.maxEmitters * EMISSION_BYTES,
      GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    );
    this.params = make('material params', 112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const data = new ArrayBuffer(112);
    new Uint32Array(data).set([...layout.dims, this.capacity]);
    new Float32Array(data).set(
      [
        ...layout.hi,
        0.001,
        dt / layout.dxMetres ** 2,
        this.honey ? this.honeyRelaxation : 1,
        0,
        0,
        ...MATERIALS.flatMap((m) => [m.density, m.viscosity, 0, 0]),
      ],
      4,
    );
    device.queue.writeBuffer(this.params, 0, data);
    this.texture = device.createTexture({
      label: 'material mass fractions oil honey salt',
      dimension: '3d',
      size: [...layout.dims],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.textureView = this.texture.createView();
    this.visc = [0, 1, 2].map((i) => make(`viscous velocity ${i}`, faceBytes)) as [
      GPUBuffer,
      GPUBuffer,
      GPUBuffer,
    ];
    if (drains.length) {
      const chunkCapacity = Math.ceil(this.capacity / 64),
        boxes = new ArrayBuffer(16 + MAX_DRAINS * 32);
      new Uint32Array(boxes).set([drains.length]);
      drains.forEach((drain, i) =>
        new Float32Array(boxes).set(
          [...toCells(layout, drain.bounds.min), 0, ...toCells(layout, drain.bounds.max), 0],
          4 + i * 8,
        ),
      );
      this.pump = {
        chunkCapacity,
        uniform: make('pump command', PUMP_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
        uploads: make(
          'pump commands by tick',
          MAX_BATCH * PUMP_BYTES,
          GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        ),
        drains: make('drain boxes', boxes.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
        chunks: make('drained particles per chunk and before it', chunkCapacity * 8),
        stats: make('pump counts', 16),
      };
      device.queue.writeBuffer(this.pump.drains, 0, boxes);
    }
  }
  async compile(
    particles: GPUBuffer,
    faceVelocity: GPUBuffer,
    faceWeight: GPUBuffer,
    cellType: GPUBuffer,
    scalars: GPUBuffer,
  ): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'APIC materials',
      code: particleShader + '\n' + shader,
    });
    const plain = (label: string, entryPoint: string, constants?: Record<string, number>) => ({
      label,
      layout: 'auto' as const,
      compute: { module, entryPoint, ...(constants ? { constants } : {}) },
    });
    const own = compileTogether(this.device, module, [
      ...['emit', 'removeOverflow', 'scatterMaterials', 'resolveMaterials'].map((entry) => plain(entry, entry)),
      plain('directed jet', 'emit', { DIRECTED_JET: 1 }),
      plain('implicit viscosity', 'viscosity'),
    ]);
    const pumpModule =
      this.pump &&
      this.device.createShaderModule({
        label: 'APIC recirculation pump',
        code: particleShader + '\n' + pumpShader,
      });
    const [[emit, removeOverflow, scatterMaterials, resolveMaterials, directed, pipeline], pumps] =
      await Promise.all([
        own,
        pumpModule
          ? compileTogether(
              this.device,
              pumpModule,
              ['drainCount', 'drainScan', 'pump'].map((entryPoint) => ({
                label: `pump ${entryPoint}`,
                layout: 'auto' as const,
                compute: { module: pumpModule, entryPoint },
              })),
            )
          : [],
      ]);
    const byEntry = { emit, removeOverflow, scatterMaterials, resolveMaterials };
    const resources: Record<number, GPUBindingResource> = {
      0: { buffer: this.params },
      1: { buffer: particles },
      2: { buffer: this.codes },
      3: { buffer: this.sums },
      4: { buffer: this.grid },
      5: this.textureView,
      6: { buffer: this.overflow },
      7: { buffer: this.emission },
      13: { buffer: scalars },
    };
    for (const [entry, bindings] of [
      ['emit', [1, 2, 6, 7]],
      ['removeOverflow', [0, 1, 2, 6]],
      ['scatterMaterials', [0, 1, 2, 3]],
      ['resolveMaterials', [0, 3, 4, 5]],
    ] as const) {
      const pipeline = byEntry[entry];
      this.pipelines.set(entry, pipeline);
      this.groups.set(
        entry,
        this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [...bindings, ...(['emit', 'scatterMaterials'].includes(entry) ? [13] : [])].map(
            (binding) => ({ binding, resource: resources[binding] }),
          ),
        }),
      );
      if (entry === 'emit') {
        this.pipelines.set('emit.jet', directed);
        this.groups.set(
          'emit.jet',
          this.device.createBindGroup({
            layout: directed.getBindGroupLayout(0),
            entries: [...bindings, ...(['emit', 'scatterMaterials'].includes(entry) ? [13] : [])].map(
              (binding) => ({ binding, resource: resources[binding] }),
            ),
          }),
        );
      }
    }
    if (this.pump) {
      let at = 0;
      const bound: Record<number, GPUBindingResource> = {
        0: { buffer: this.pump.uniform },
        1: { buffer: particles },
        2: { buffer: this.codes },
        3: { buffer: this.pump.chunks },
        4: { buffer: this.pump.drains },
        5: { buffer: this.pump.stats },
      };
      for (const [entry, bindings] of [
        ['drainCount', [0, 1, 2, 3, 4]],
        ['drainScan', [0, 3, 5]],
        ['pump', [0, 1, 2, 3, 4]],
      ] as const) {
        const pumpPipeline = pumps[at++];
        this.pipelines.set(entry, pumpPipeline);
        this.groups.set(
          entry,
          this.device.createBindGroup({
            layout: pumpPipeline.getBindGroupLayout(0),
            entries: bindings.map((binding) => ({ binding, resource: bound[binding] })),
          }),
        );
      }
    }
    this.pipelines.set('viscosity', pipeline);
    for (const [key, input, output] of [
      ['visc0', this.visc[0], this.visc[1]],
      ['visc1', this.visc[1], this.visc[0]],
      ['viscInit', faceVelocity, this.visc[0]],
    ] as const) {
      this.groups.set(
        key,
        this.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: Object.entries({
            0: { buffer: this.params },
            4: { buffer: this.grid },
            8: { buffer: input },
            9: { buffer: this.visc[2] },
            10: { buffer: output },
            11: { buffer: faceWeight },
            12: { buffer: cellType },
          }).map(([binding, resource]) => ({ binding: Number(binding), resource })),
        }),
      );
    }
  }
  private run(encoder: GPUCommandEncoder, entry: string, count: number, group = entry): void {
    const pass = encoder.beginComputePass({
      label: entry,
      timestampWrites: this.timings?.(`material.${entry}`),
    });
    pass.setPipeline(this.pipelines.get(entry)!);
    pass.setBindGroup(0, this.groups.get(group)!);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
  }
  start(request: PourRequest, tick: number) {
    const result = this.clock.start(request, tick, this.outlets);
    if (result.ok) {
      if (request.velocityMPerSecond) this.lastJet = { id: result.value, request: structuredClone(request) };
      this.population ||= !this.pump;
      this.physics ||= materialCode(request.materialId) >= 3 || request.materialId === 'eau-salee';
      this.honey ||= request.materialId === 'miel';
      this.device.queue.writeBuffer(
        this.params,
        36,
        new Float32Array([this.honey ? this.honeyRelaxation : 1]),
      );
    }
    return result;
  }
  /** `stepBox` moves the resizable box's walls by one quantum, given what it pours, and says where they are. */
  prepare(
    tick: number,
    quanta: number,
    stepBox?: (poured: number) => { readonly active: boolean; readonly lo: Vec3; readonly hi: Vec3 },
  ) {
    this.preparedEmissions = [];
    if (!this.clock.emitter) return Array<number>(quanta).fill(0);
    if (quanta > MAX_BATCH) throw new Error('Emission batch exceeds 8192 ticks');
    const slots = this.clock.emitters.length;
    if (this.pump) return this.preparePump(tick, quanta);
    const data = new ArrayBuffer(quanta * slots * EMISSION_BYTES),
      u = new Uint32Array(data),
      f = new Float32Array(data);
    const counts: number[] = [];
    for (let q = 0; q < quanta; q++) {
      const emissions = this.clock.nextAll(tick + q);
      const poured = emissions.reduce((sum, e) => sum + e.count, 0),
        box = stepBox?.(poured);
      counts.push(poured);
      this.preparedEmissions[q] = [];
      for (let j = 0; j < emissions.length; j++) {
        const { first, count, emitter } = emissions[j];
        if (!count) continue;
        const p = toCells(this.layout, emitter.positionMetres) as [number, number, number],
          offset = (q * slots + j) * 12;
        // A wall that came in past the tap: the stream falls just inside it, not behind the glass.
        if (box?.active) for (const a of [0, 2]) p[a] = Math.min(box.hi[a] - 1, Math.max(box.lo[a] + 1, p[a]));
        // Default P7 tap: 1 cm of fall gives v = sqrt(2 g h). Directed nozzles supply their physical velocity.
        const velocity = emitter.velocityMPerSecond ?? [0, -Math.sqrt(2 * 9.81 * 0.01), 0],
          speed = Math.hypot(...velocity),
          radius = Math.sqrt(emitter.rateLitresPerSecond / 1000 / (Math.PI * speed));
        let spreadSeconds = this.quantumSeconds;
        for (let a = 0; a < 3; a++) {
          if (velocity[a] > 1e-6)
            spreadSeconds = Math.min(
              spreadSeconds,
              Math.max(0, (this.layout.tank.max[a] - 0.005 - emitter.positionMetres[a]) / velocity[a]),
            );
          else if (velocity[a] < -1e-6)
            spreadSeconds = Math.min(
              spreadSeconds,
              Math.max(0, (emitter.positionMetres[a] - (this.layout.tank.min[a] + 0.005)) / -velocity[a]),
            );
        }
        u.set([first, count, materialCode(emitter.materialId)], offset);
        f[offset + 3] = this.streamFall[1];
        f.set(
          [...p, radius / this.layout.dxMetres, ...velocity.map((v) => v / this.layout.dxMetres), spreadSeconds],
          offset + 4,
        );
        this.preparedEmissions[q].push({ offset: offset * 4, count, directed: !!emitter.velocityMPerSecond });
        this.events.push({
          kind: 'pour',
          tick: tick + q + 1,
          positionMetres: [...emitter.positionMetres],
          rateLitresPerSecond: (count * particleLitres(this.layout.dxMetres)) / this.quantumSeconds,
        });
      }
    }
    this.device.queue.writeBuffer(this.uploads, 0, data);
    return counts;
  }
  /** Fontaine: per tick, which ranks of drained particles go to which nozzle; the choice itself is made on the GPU. */
  private preparePump(tick: number, quanta: number): number[] {
    const pump = this.pump!,
      data = new ArrayBuffer(quanta * PUMP_BYTES),
      u = new Uint32Array(data),
      f = new Float32Array(data),
      counts: number[] = [];
    const particles = this.clock.highWater,
      chunks = Math.ceil(particles / 64);
    for (let q = 0; q < quanta; q++) {
      const emissions = this.clock.nextAll(tick + q),
        base = (q * PUMP_BYTES) / 4,
        total = emissions.reduce((sum, e) => sum + e.count, 0);
      counts.push(total);
      u.set([particles, emissions.length, tick + q, chunks], base);
      emissions.forEach(({ first, count, emitter }, j) => {
        const offset = base + 4 + j * 12,
          p = toCells(this.layout, emitter.positionMetres);
        const velocity = emitter.velocityMPerSecond ?? [0, -Math.sqrt(2 * 9.81 * 0.01), 0],
          speed = Math.hypot(...velocity),
          radius = Math.sqrt(emitter.rateLitresPerSecond / 1000 / (Math.PI * speed));
        let spreadSeconds = this.quantumSeconds;
        for (let a = 0; a < 3; a++) {
          if (velocity[a] > 1e-6)
            spreadSeconds = Math.min(
              spreadSeconds,
              Math.max(0, (this.layout.tank.max[a] - 0.005 - emitter.positionMetres[a]) / velocity[a]),
            );
          else if (velocity[a] < -1e-6)
            spreadSeconds = Math.min(
              spreadSeconds,
              Math.max(0, (emitter.positionMetres[a] - (this.layout.tank.min[a] + 0.005)) / -velocity[a]),
            );
        }
        u.set([first, count, emitter.velocityMPerSecond ? 1 : 0, 0], offset);
        f.set(
          [...p, radius / this.layout.dxMetres, ...velocity.map((v) => v / this.layout.dxMetres), spreadSeconds],
          offset + 4,
        );
        if (count)
          this.events.push({
            kind: 'pour',
            tick: tick + q + 1,
            positionMetres: [...emitter.positionMetres],
            rateLitresPerSecond: (count * particleLitres(this.layout.dxMetres)) / this.quantumSeconds,
          });
      });
    }
    this.device.queue.writeBuffer(pump.uploads, 0, data);
    return counts;
  }
  emit(encoder: GPUCommandEncoder, q: number, count: number) {
    if (!count) return;
    if (this.pump) {
      const chunks = Math.ceil(this.clock.highWater / 64);
      encoder.copyBufferToBuffer(this.pump.uploads, q * PUMP_BYTES, this.pump.uniform, 0, PUMP_BYTES);
      this.run(encoder, 'drainCount', chunks);
      this.run(encoder, 'drainScan', 1);
      this.run(encoder, 'pump', chunks); // one invocation per chunk of 64 particles
      return;
    }
    for (const e of this.preparedEmissions[q]) {
      encoder.copyBufferToBuffer(this.uploads, e.offset, this.emission, 0, EMISSION_BYTES);
      this.run(encoder, e.directed ? 'emit.jet' : 'emit', e.count);
    }
  }
  gather(encoder: GPUCommandEncoder) {
    encoder.clearBuffer(this.sums);
    this.run(encoder, 'scatterMaterials', this.clock.highWater);
    this.run(encoder, 'resolveMaterials', this.grid.size / 16);
  }
  removeOverflow(encoder: GPUCommandEncoder) {
    if (this.openTop) this.run(encoder, 'removeOverflow', this.clock.highWater);
  }
  /** Opens or closes the rim during the simulation. Leaving water is then counted per particle, as for a pour. */
  setOpenTop(open: boolean) {
    this.openTop = open && this.canOpenTop;
    this.population ||= this.openTop;
  }
  viscosity(encoder: GPUCommandEncoder, velocity: GPUBuffer) {
    encoder.copyBufferToBuffer(velocity, 0, this.visc[2], 0, velocity.size);
    this.run(encoder, 'viscosity', velocity.size / 16, 'viscInit');
    // alpha <= 0.2 at 262k in the authored tanks; 24 Jacobi iterations converge well below f32 transfer error.
    for (let i = 0; i < (this.honey ? 24 : 2); i++)
      this.run(encoder, 'viscosity', velocity.size / 16, `visc${i % 2}`);
    encoder.copyBufferToBuffer(this.visc[0], 0, velocity, 0, velocity.size);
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
  overflowedLitres(): Readonly<Record<string, number>> {
    return Object.fromEntries(
      MATERIAL_IDS.map((id, i) => [id, this.overflowCounts[i] * particleLitres(this.layout.dxMetres)]),
    );
  }
  get activeCount() {
    return this.activePopulation;
  }
  /** Fontaine, diagnostics: particles the pump moved and was asked for since the start, and found in the drains at the last tick. */
  async readPump(): Promise<{ pumped: number; available: number; asked: number } | null> {
    if (!this.pump) return null;
    const data = new Uint32Array(await this.read(this.pump.stats));
    return { pumped: data[0], available: data[1], asked: data[2] };
  }
  drainEvents() {
    return this.events.splice(0);
  }
  async readOverflow() {
    const data = new Uint32Array(await this.read(this.overflow));
    this.overflowCounts = data.slice(0, 4);
    this.activePopulation = data[4];
    return this.overflowedLitres();
  }
  async readCells() {
    const [nx, ny, nz] = this.layout.dims,
      bytesPerRow = Math.ceil((nx * 8) / 256) * 256;
    const staging = this.device.createBuffer({
      size: bytesPerRow * ny * nz,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture: this.texture },
      { buffer: staging, bytesPerRow, rowsPerImage: ny },
      [nx, ny, nz],
    );
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const source = new Uint16Array(staging.getMappedRange()),
      fractions = new Float32Array(nx * ny * nz * 4);
    const half = (h: number) => {
      const exponent = (h >> 10) & 31,
        mantissa = h & 1023,
        sign = h & 32768 ? -1 : 1;
      return (
        sign *
        (exponent === 0
          ? mantissa * 2 ** -24
          : exponent === 31
            ? mantissa
              ? NaN
              : Infinity
            : (1 + mantissa / 1024) * 2 ** (exponent - 15))
      );
    };
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++)
          for (let a = 0; a < 4; a++) {
            fractions[((z * ny + y) * nx + x) * 4 + a] = half(
              source[((z * ny + y) * bytesPerRow) / 2 + x * 4 + a],
            );
          }
    staging.unmap();
    staging.destroy();
    return { fractions, densityViscosityMass: new Float32Array(await this.read(this.grid)) };
  }
  private async read(buffer: GPUBuffer): Promise<ArrayBuffer> {
    const staging = this.device.createBuffer({
      size: buffer.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const result = staging.getMappedRange().slice(0);
    staging.unmap();
    staging.destroy();
    return result;
  }
  // The rim is saved only once changed from the scene's, so that the controls of a run that never opens it keep their shape.
  saveControls() {
    return {
      clock: this.clock.save(),
      population: this.population,
      physics: this.physics,
      honey: this.honey,
      lastJet: structuredClone(this.lastJet),
      ...(this.openTop !== this.authoredOpenTop ? { openTop: this.openTop } : {}),
    };
  }
  async snapshot() {
    return {
      ...this.saveControls(),
      codes: await this.read(this.codes),
      overflow: await this.read(this.overflow),
    };
  }
  restoreControls(state: ReturnType<MaterialSystem['saveControls']>) {
    this.clock.restore(state.clock);
    this.population = state.population;
    this.physics = state.physics;
    this.honey = state.honey;
    this.events.length = 0;
    this.openTop = state.openTop ?? this.authoredOpenTop;
    this.lastJet = structuredClone(state.lastJet ?? null);
    this.device.queue.writeBuffer(this.params, 36, new Float32Array([this.honey ? this.honeyRelaxation : 1]));
  }
  restore(state: Awaited<ReturnType<MaterialSystem['snapshot']>>) {
    this.restoreControls(state);
    const counters = new Uint32Array(state.overflow);
    this.overflowCounts = counters.slice(0, 4);
    this.activePopulation = counters[4];
    this.device.queue.writeBuffer(this.codes, 0, state.codes);
    this.device.queue.writeBuffer(this.overflow, 0, state.overflow);
  }
  dispose() {
    for (const buffer of [
      this.codes,
      this.grid,
      this.params,
      this.sums,
      this.overflow,
      this.emission,
      this.uploads,
      ...this.visc,
      ...(this.pump
        ? [this.pump.uniform, this.pump.uploads, this.pump.drains, this.pump.chunks, this.pump.stats]
        : []),
    ])
      buffer.destroy();
    this.texture.destroy();
  }
}
