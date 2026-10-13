import type { Sim3D } from '../../sim3d';
import type { GravityField } from '../scene-v2/types';
import shader from './radialGravity.wgsl?raw';
import { WATER_WORLD_RECIPE } from './interaction';

export const radialGravityWgsl = shader;

export const PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT = WATER_WORLD_RECIPE.legacyMetresPerWorldUnit;
export const PREVIEW_GRAVITY_LIMITS = Object.freeze({
  maxFields: 4, maxParticles: 12000, maxBodies: 8, maxAccelerationMPerSecond2: 20,
  maxRangeMetres: 1, minSofteningMetres: 0.005, ledgerSteps: 256,
  ledgerGroups: Math.ceil(12000 / 64),
  impulseFixedPoint: 1_000_000, workFixedPoint: 10_000,
});
const ledgerSlotBytes = PREVIEW_GRAVITY_LIMITS.ledgerGroups * 16;
const ledgerBytes = PREVIEW_GRAVITY_LIMITS.ledgerSteps * ledgerSlotBytes;
type Vec3 = readonly [number, number, number];
export interface GravityBounds { readonly min: Vec3; readonly max: Vec3 }
export interface PreviewGravityDomain { readonly world: GravityBounds; readonly tank: GravityBounds }

function validBounds(bounds: GravityBounds): boolean {
  return bounds.min.length === 3 && bounds.max.length === 3
    && [...bounds.min, ...bounds.max].every(Number.isFinite)
    && bounds.min.every((component, axis) => component < bounds.max[axis]);
}
function contained(inner: GravityBounds, outer: GravityBounds): boolean {
  return inner.min.every((component, axis) => component >= outer.min[axis] && inner.max[axis] <= outer.max[axis]);
}

/** Bounded adapter for validated SceneDoc4 field values in the legacy preview's
 * explicitly calibrated world units. This is not a SceneDoc4 backend loader. */
export function packPreviewGravityFields(fields: readonly GravityField[], domain: PreviewGravityDomain): Float32Array {
  if (!validBounds(domain.world) || !validBounds(domain.tank) || !contained(domain.tank, domain.world)
    || fields.length > PREVIEW_GRAVITY_LIMITS.maxFields) throw new RangeError('Unsupported preview gravity domain or field count');
  const packed = new Float32Array(PREVIEW_GRAVITY_LIMITS.maxFields * 12);
  const ids = new Set<string>(), scale = PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT;
  fields.forEach((field, index) => {
    if (!field || typeof field.id !== 'string' || !field.id || ids.has(field.id)
      || !['attractor', 'repulsor'].includes(field.kind)
      || field.profile !== 'softened-quadratic-v1' || field.contribution !== 'external'
      || !Array.isArray(field.centerMetres) || field.centerMetres.length !== 3
      || !field.centerMetres.every(Number.isFinite)
      || ![field.rangeMetres, field.softeningMetres, field.maxAccelerationMPerSecond2].every(Number.isFinite)
      || field.rangeMetres <= 0 || field.rangeMetres > PREVIEW_GRAVITY_LIMITS.maxRangeMetres
      || field.softeningMetres < PREVIEW_GRAVITY_LIMITS.minSofteningMetres
      || field.softeningMetres > field.rangeMetres || field.maxAccelerationMPerSecond2 < 0
      || field.maxAccelerationMPerSecond2 > PREVIEW_GRAVITY_LIMITS.maxAccelerationMPerSecond2
      || ![field.affectFluid, field.affectBodies, field.affectOutsideTank, field.enabled].every(value => typeof value === 'boolean')
      || !(field.affectFluid || field.affectBodies)
      || field.centerMetres.some((component, axis) => component / scale < domain.world.min[axis]
        || component / scale > domain.world.max[axis])) throw new RangeError('Unsupported preview gravity field');
    ids.add(field.id);
    const offset = index * 12;
    packed.set(field.centerMetres.map(value => value / scale), offset);
    packed[offset + 3] = field.rangeMetres / scale;
    packed[offset + 4] = field.softeningMetres / scale;
    packed[offset + 5] = field.maxAccelerationMPerSecond2 / scale;
    packed[offset + 6] = field.kind === 'attractor' ? -1 : 1;
    packed.set([Number(field.affectFluid), Number(field.affectBodies),
      Number(field.affectOutsideTank), Number(field.enabled)], offset + 8);
  });
  return packed;
}

/** Preview-only GPU force pass. Its fixed-point ledger records the prescribed
 * force as external impulse/work; it never claims reciprocal fluid/body force. */
export class RadialGravityPass {
  private params!: GPUBuffer;
  private fieldBuffer!: GPUBuffer;
  private ledger!: GPUBuffer;
  private pipeline!: GPUComputePipeline;
  private readonly uniform = new ArrayBuffer(96);
  private readonly zeroSlot = new Int32Array(PREVIEW_GRAVITY_LIMITS.ledgerGroups * 4);
  private bound?: { buffers: readonly GPUBuffer[]; group: GPUBindGroup };
  private fieldCount = 0;
  private startTick = 0;
  private lastAppliedTick = -1;
  private readonly world: GravityBounds;
  private constructor(private device: GPUDevice, world: GravityBounds) { this.world = world; }

  static async create(device: GPUDevice, world: GravityBounds, signal: AbortSignal): Promise<RadialGravityPass> {
    signal.throwIfAborted();
    if (!validBounds(world)) throw new RangeError('Invalid preview gravity world');
    const pass = new RadialGravityPass(device, world);
    try {
      pass.params = device.createBuffer({ label: 'next.gravity.params', size: 96,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      pass.fieldBuffer = device.createBuffer({ label: 'next.gravity.fields',
        size: PREVIEW_GRAVITY_LIMITS.maxFields * 48, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      pass.ledger = device.createBuffer({ label: 'next.gravity.external-ledger',
        size: ledgerBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(pass.ledger, 0, new Int32Array(ledgerBytes / 4));
      const module = device.createShaderModule({ label: 'next.radial-gravity', code: shader });
      const info = await module.getCompilationInfo(); signal.throwIfAborted();
      const errors = info.messages.filter(message => message.type === 'error');
      if (errors.length) throw Error(errors.map(error => `Gravity ${error.lineNum}:${error.linePos} ${error.message}`).join('\n'));
      pass.pipeline = await device.createComputePipelineAsync({ label: 'next.radial-gravity',
        layout: 'auto', compute: { module, entryPoint: 'apply' } });
      signal.throwIfAborted();
      return pass;
    } catch (error) { pass.destroy(); throw error; }
  }

  setFields(fields: readonly GravityField[], tank: GravityBounds, tick: number): void {
    if (!Number.isSafeInteger(tick) || tick < 0) throw new RangeError('Invalid gravity tick');
    const packed = packPreviewGravityFields(fields, { world: this.world, tank });
    this.device.queue.writeBuffer(this.fieldBuffer, 0, packed);
    this.device.queue.writeBuffer(this.ledger, 0, new Int32Array(ledgerBytes / 4));
    this.fieldCount = fields.length; this.startTick = tick; this.lastAppliedTick = tick - 1;
  }

  apply(sim: Sim3D, tick: number, dt: number): void {
    if (!this.fieldCount) return;
    if (!Number.isSafeInteger(tick) || tick < this.startTick || tick !== this.lastAppliedTick + 1 || !Number.isFinite(dt)
      || dt <= 0 || dt > 1 / 120 || sim.N < 0 || sim.N > PREVIEW_GRAVITY_LIMITS.maxParticles
      || sim.bodies.length > PREVIEW_GRAVITY_LIMITS.maxBodies
      || sim.bodies.some(body => !Number.isFinite(body.r) || body.r < 8 || body.r > 30
        || !Number.isFinite(body.ratio) || body.ratio < 0.08 || body.ratio > 2.8)) {
      throw new RangeError('Preview gravity step exceeds ledger bounds');
    }
    const f = new Float32Array(this.uniform), u = new Uint32Array(this.uniform);
    f.set(this.world.min, 0); f.set(this.world.max, 4);
    f.set(sim.boxMin, 8); f.set(sim.boxMax, 12);
    const scale = PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT;
    f.set([dt, scale, 1000 * (16 * scale) ** 3, 1000], 16);
    u.set([sim.N, sim.bodies.length, this.fieldCount, tick % PREVIEW_GRAVITY_LIMITS.ledgerSteps], 20);
    const slot = tick % PREVIEW_GRAVITY_LIMITS.ledgerSteps;
    this.device.queue.writeBuffer(this.params, 0, this.uniform);
    this.device.queue.writeBuffer(this.ledger, slot * ledgerSlotBytes, this.zeroSlot);
    const buffers = [this.params, sim.pvBuf, sim.velBuf, sim.aliveBuf, sim.bStateBuf, sim.bCtlBuf,
      this.fieldBuffer, this.ledger];
    if (!this.bound || buffers.some((buffer, index) => buffer !== this.bound!.buffers[index])) {
      this.bound = { buffers, group: this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0),
        entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) }) };
    }
    const encoder = this.device.createCommandEncoder({ label: 'next.radial-gravity' });
    const compute = encoder.beginComputePass();
    compute.setPipeline(this.pipeline); compute.setBindGroup(0, this.bound.group);
    compute.dispatchWorkgroups(Math.ceil(Math.max(sim.N, sim.bodies.length) / 64));
    compute.end(); this.device.queue.submit([encoder.finish()]);
    this.lastAppliedTick = tick;
  }

  async readExternalLedger(lastTick: number, count: number): Promise<{
    firstTick: number; lastTick: number; impulseKilogramMetresPerSecond: Vec3;
    workJoules: number; fixedPoint: true;
  }> {
    if (!Number.isSafeInteger(lastTick) || !Number.isSafeInteger(count) || count < 1
      || count > PREVIEW_GRAVITY_LIMITS.ledgerSteps || lastTick < this.startTick
      || lastTick > this.lastAppliedTick) throw new RangeError('Gravity ledger range unavailable');
    const firstTick = Math.max(this.startTick, lastTick - count + 1);
    const stage = this.device.createBuffer({ label: 'next.gravity.ledger-read', size: ledgerBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.ledger, 0, stage, 0, ledgerBytes);
      this.device.queue.submit([encoder.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const values = new Int32Array(stage.getMappedRange());
      const sum = [0, 0, 0, 0];
      for (let tick = firstTick; tick <= lastTick; tick++) {
        const slot = tick % PREVIEW_GRAVITY_LIMITS.ledgerSteps;
        for (let group = 0; group < PREVIEW_GRAVITY_LIMITS.ledgerGroups; group++) {
          const index = (slot * PREVIEW_GRAVITY_LIMITS.ledgerGroups + group) * 4;
          for (let component = 0; component < 4; component++) sum[component] += values[index + component];
        }
      }
      stage.unmap();
      return { firstTick, lastTick, impulseKilogramMetresPerSecond: sum.slice(0, 3)
        .map(value => value / PREVIEW_GRAVITY_LIMITS.impulseFixedPoint) as [number, number, number],
      workJoules: sum[3] / PREVIEW_GRAVITY_LIMITS.workFixedPoint, fixedPoint: true };
    } finally { stage.destroy(); }
  }

  destroy(): void {
    this.bound = undefined;
    this.params?.destroy(); this.fieldBuffer?.destroy(); this.ledger?.destroy();
  }
}
