import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';
import { GpuExclusive3D } from './gpuExclusive3d';
import { opticalWorldGeometryWgsl } from './opticalWorldGeometryWgsl';

export type WorldVec3 = readonly [number, number, number];
export type WorldMedium = 'air' | 'water' | 'solid' | 'boundary';
export type WorldTraceStatus = 'complete' | 'unresolved' | 'overflow' | 'invalidInput';
export interface WorldBox {
  min: WorldVec3;
  max: WorldVec3;
}
export interface WorldGrid extends WorldBox {
  nodes: 33 | 65;
  solid?: WorldBox;
}
export interface WorldRay {
  origin: WorldVec3;
  direction: WorldVec3;
  tMax: number;
}
export interface WorldBoundary {
  t: number;
  point: WorldVec3;
  outwardNormal: WorldVec3 | null;
  kind: 'airWater' | 'solid' | 'tangent';
  mediumBefore: WorldMedium;
  mediumAfter: WorldMedium;
}
export interface WorldTrace {
  status: WorldTraceStatus;
  originMedium: WorldMedium;
  firstBoundary: WorldBoundary | null;
  boundaries: WorldBoundary[];
  waterIntervals: [number, number][];
  waterLength: number | null;
  diagnostics: { cells: number; residual: number; roots: number; end: number };
}
export const WORLD_MAX_PARTICLES = 512;
export const WORLD_MAX_RAYS = 256;
export const WORLD_CANDIDATE_BYTES = 16 * 1024 * 1024;
export const WORLD_TRANSITION_BYTES = 32 * 1024 * 1024;
export const WORLD_RESULT_BYTES = 544;
export const WORLD_SUPPORT = 28;
export const WORLD_SPACING = 16;
export const WORLD_THRESHOLD = 0.5;
const mediumNames: WorldMedium[] = ['air', 'water', 'solid', 'boundary'];
const statusNames: WorldTraceStatus[] = ['complete', 'unresolved', 'overflow', 'invalidInput'];

/** Independent of solver density constants; infinite regular lattice at zero. */
export function worldKernelNormalization(spacing = WORLD_SPACING, support = WORLD_SUPPORT): number {
  let sum = 0;
  const n = Math.ceil(support / spacing);
  for (let z = -n; z <= n; z++)
    for (let y = -n; y <= n; y++)
      for (let x = -n; x <= n; x++) {
        const q = Math.max(1 - (spacing * spacing * (x * x + y * y + z * z)) / (support * support), 0);
        sum += q * q * q;
      }
  return sum;
}
export function worldResourcePlan(nodes: 33 | 65): { name: string; bytes: number; storage: boolean }[] {
  return [
    { name: 'params', bytes: 96, storage: false },
    { name: 'particles', bytes: WORLD_MAX_PARTICLES * 16, storage: true },
    { name: 'alive', bytes: WORLD_MAX_PARTICLES * 4, storage: true },
    { name: 'field', bytes: nodes ** 3 * 4, storage: true },
    { name: 'rays', bytes: WORLD_MAX_RAYS * 32, storage: true },
    { name: 'results', bytes: WORLD_MAX_RAYS * WORLD_RESULT_BYTES, storage: true },
    { name: 'fieldReadback', bytes: nodes ** 3 * 4, storage: false },
    { name: 'resultReadback', bytes: WORLD_MAX_RAYS * WORLD_RESULT_BYTES, storage: false },
  ];
}
export function validateWorldGrid(grid: WorldGrid): void {
  if (![33, 65].includes(grid.nodes)) throw new Error('R31 node count must be 33 or 65');
  for (const box of [grid, ...(grid.solid ? [grid.solid] : [])]) {
    if (
      box.min.length !== 3 ||
      box.max.length !== 3 ||
      !box.min.every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v))) ||
      !box.max.every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v))) ||
      box.min.some((v, i) => Math.fround(v) >= Math.fround(box.max[i]))
    )
      throw new Error('Invalid world box');
  }
}
export function worldInside(p: WorldVec3, box: WorldBox): boolean {
  return p.every((v, i) => v > box.min[i] && v < box.max[i]);
}
export function worldSample(
  field: Float32Array,
  grid: WorldGrid,
  p: WorldVec3,
): { value: number; gradient: WorldVec3; medium: WorldMedium } {
  if (p.some((v, i) => v < grid.min[i] || v > grid.max[i]))
    return {
      value: -0.5,
      gradient: [0, 0, 0],
      medium: grid.solid && worldInside(p, grid.solid) ? 'solid' : 'air',
    };
  const n = grid.nodes,
    step = grid.min.map((v, i) => (grid.max[i] - v) / (n - 1));
  const coord = p.map((v, i) => (v - grid.min[i]) / step[i]);
  const c = coord.map((v) => Math.min(n - 2, Math.max(0, Math.floor(v))));
  const u = coord.map((v, i) => v - c[i]);
  let value = 0;
  const g = [0, 0, 0];
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const bits = [x, y, z],
          w = bits.map((b, i) => (b ? u[i] : 1 - u[i]));
        const f = field[c[0] + x + n * (c[1] + y + n * (c[2] + z))];
        value += f * w[0] * w[1] * w[2];
        for (let axis = 0; axis < 3; axis++)
          g[axis] += (f * (bits[axis] ? 1 : -1) * w[(axis + 1) % 3] * w[(axis + 2) % 3]) / step[axis];
      }
  return {
    value,
    gradient: g as unknown as WorldVec3,
    medium:
      grid.solid && worldInside(p, grid.solid)
        ? 'solid'
        : value === 0
          ? 'boundary'
          : value > 0
            ? 'water'
            : 'air',
  };
}
export function worldHasAirBorder(field: Float32Array, nodes: number): boolean {
  for (let z = 0; z < nodes; z++)
    for (let y = 0; y < nodes; y++)
      for (let x = 0; x < nodes; x++)
        if (x === 0 || y === 0 || z === 0 || x === nodes - 1 || y === nodes - 1 || z === nodes - 1)
          if (!(field[x + nodes * (y + nodes * z)] < 0)) return false;
  return true;
}
function invalidTrace(status: WorldTraceStatus = 'invalidInput'): WorldTrace {
  return {
    status,
    originMedium: 'air',
    firstBoundary: null,
    boundaries: [],
    waterIntervals: [],
    waterLength: null,
    diagnostics: { cells: 0, residual: 0, roots: 0, end: 0 },
  };
}

/** Experimental resource owner. Never imported by the product renderers. */
export class OpticalWorldGeometry {
  private readonly exclusive = new GpuExclusive3D();
  private terminal = false;
  private fieldCpu: Float32Array | null = null;
  private airBorder = false;
  private readonly params = new Float32Array(24);
  readonly resourceBytes: number;
  readonly toleranceT: number;
  private constructor(
    private readonly device: GPUDevice,
    readonly grid: WorldGrid,
    private readonly buffers: Record<string, GPUBuffer>,
    private readonly buildPipeline: GPUComputePipeline,
    private readonly tracePipeline: GPUComputePipeline,
    private readonly binding: GPUBindGroup,
  ) {
    this.resourceBytes = worldResourcePlan(grid.nodes).reduce((sum, r) => sum + r.bytes, 0);
    this.params.set(grid.min, 0);
    this.params.set(
      grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1)),
      4,
    );
    new Uint32Array(this.params.buffer)[8] = grid.nodes;
    this.toleranceT = Math.max(...this.params.slice(4, 7)) * 1e-5;
    this.params.set([WORLD_SUPPORT, worldKernelNormalization(), WORLD_THRESHOLD, this.toleranceT], 12);
    if (grid.solid) {
      this.params.set([...grid.solid.min, 1], 16);
      this.params.set(grid.solid.max, 20);
    }
    device.lost.then(() => this.destroy());
  }
  static async create(
    device: GPUDevice,
    grid: WorldGrid,
    options: { signal?: AbortSignal; previousBytes?: number } = {},
  ): Promise<OpticalWorldGeometry> {
    validateWorldGrid(grid);
    if (
      options.previousBytes !== undefined &&
      (!Number.isSafeInteger(options.previousBytes) || options.previousBytes < 0)
    )
      throw new Error('R31 invalid previous resource footprint');
    grid = Object.freeze({
      ...grid,
      min: Object.freeze([...grid.min]) as unknown as WorldVec3,
      max: Object.freeze([...grid.max]) as unknown as WorldVec3,
      solid: grid.solid
        ? Object.freeze({
            min: Object.freeze([...grid.solid.min]) as unknown as WorldVec3,
            max: Object.freeze([...grid.solid.max]) as unknown as WorldVec3,
          })
        : undefined,
    });
    const plan = worldResourcePlan(grid.nodes);
    const bytes = plan.reduce((s, r) => s + r.bytes, 0);
    if (bytes > WORLD_CANDIDATE_BYTES || bytes + (options.previousBytes ?? 0) > WORLD_TRANSITION_BYTES)
      throw new Error('R31 resource budget exceeded');
    if (
      device.limits.maxStorageBuffersPerShaderStage < 5 ||
      device.limits.maxComputeWorkgroupSizeX < 64 ||
      device.limits.maxComputeInvocationsPerWorkgroup < 64 ||
      Math.ceil(grid.nodes ** 3 / 64) > device.limits.maxComputeWorkgroupsPerDimension
    )
      throw new Error('R31 adapter dispatch/binding limits');
    for (const r of plan)
      if (
        r.bytes > device.limits.maxBufferSize ||
        (r.storage && r.bytes > device.limits.maxStorageBufferBindingSize)
      )
        throw new Error(`R31 adapter buffer limit: ${r.name}`);
    const owned: GPUBuffer[] = [];
    const candidate = await checkedRenderTargetAllocation3D(
      device,
      () => {
        const buffers: Record<string, GPUBuffer> = {};
        for (const r of plan) {
          const usage = r.name.endsWith('Readback')
            ? GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
            : r.name === 'params'
              ? GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
              : GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
          buffers[r.name] = device.createBuffer({ label: `R31/${r.name}`, size: r.bytes, usage });
          owned.push(buffers[r.name]);
        }
        const module = device.createShaderModule({
          label: 'R31 world geometry',
          code: opticalWorldGeometryWgsl,
        });
        const layout = device.createBindGroupLayout({
          entries: [0, 1, 2, 3, 4, 5].map((binding) => ({
            binding,
            visibility: GPUShaderStage.COMPUTE,
            buffer: {
              type:
                binding === 0 ? 'uniform' : binding === 3 || binding === 5 ? 'storage' : 'read-only-storage',
            },
          })),
        });
        const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
        const build = device.createComputePipeline({
          layout: pipelineLayout,
          compute: { module, entryPoint: 'build' },
        });
        const trace = device.createComputePipeline({
          layout: pipelineLayout,
          compute: { module, entryPoint: 'trace' },
        });
        const binding = device.createBindGroup({
          layout,
          entries: ['params', 'particles', 'alive', 'field', 'rays', 'results'].map((name, binding) => ({
            binding,
            resource: { buffer: buffers[name] },
          })),
        });
        return { buffers, build, trace, binding };
      },
      () => owned.forEach((b) => b.destroy()),
      options.signal,
    );
    return new OpticalWorldGeometry(
      device,
      grid,
      candidate.buffers,
      candidate.build,
      candidate.trace,
      candidate.binding,
    );
  }
  private check(): void {
    if (this.terminal) throw new DOMException('R31 closed', 'AbortError');
  }
  private writeParams(): void {
    this.device.queue.writeBuffer(this.buffers.params, 0, this.params);
  }
  async reconstruct(
    positions: Float32Array,
    alive: Uint32Array,
    signal?: AbortSignal,
  ): Promise<Float32Array> {
    if (
      positions.length % 4 ||
      positions.length / 4 > WORLD_MAX_PARTICLES ||
      alive.length !== positions.length / 4 ||
      !positions.every(Number.isFinite)
    )
      throw new Error('R31 invalid snapshot');
    positions = positions.slice();
    alive = alive.slice();
    const lease = await this.exclusive.acquire('reconstruct', { signal });
    try {
      this.check();
      this.fieldCpu = null;
      this.airBorder = false;
      new Uint32Array(this.params.buffer)[9] = alive.length;
      this.writeParams();
      this.device.queue.writeBuffer(this.buffers.particles, 0, positions);
      this.device.queue.writeBuffer(this.buffers.alive, 0, alive);
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.buildPipeline);
      pass.setBindGroup(0, this.binding);
      pass.dispatchWorkgroups(Math.ceil(this.grid.nodes ** 3 / 64));
      pass.end();
      encoder.copyBufferToBuffer(
        this.buffers.field,
        0,
        this.buffers.fieldReadback,
        0,
        this.grid.nodes ** 3 * 4,
      );
      this.device.queue.submit([encoder.finish()]);
      await this.buffers.fieldReadback.mapAsync(GPUMapMode.READ);
      try {
        this.check();
        signal?.throwIfAborted();
        this.fieldCpu = new Float32Array(this.buffers.fieldReadback.getMappedRange().slice(0));
      } finally {
        this.buffers.fieldReadback.unmap();
      }
      this.airBorder = worldHasAirBorder(this.fieldCpu, this.grid.nodes);
      return this.fieldCpu.slice();
    } finally {
      this.exclusive.release(lease);
    }
  }
  async injectField(field: Float32Array, signal?: AbortSignal): Promise<void> {
    if (field.length !== this.grid.nodes ** 3 || !field.every(Number.isFinite))
      throw new Error('R31 invalid field');
    field = field.slice();
    const lease = await this.exclusive.acquire('inject', { signal });
    try {
      this.check();
      this.device.queue.writeBuffer(this.buffers.field, 0, field);
      this.fieldCpu = field.slice();
      this.airBorder = worldHasAirBorder(field, this.grid.nodes);
    } finally {
      this.exclusive.release(lease);
    }
  }
  point(p: WorldVec3): ReturnType<typeof worldSample> {
    this.check();
    if (p.length !== 3 || !p.every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v))))
      throw new Error('R31 invalid point');
    if (!this.fieldCpu) throw new Error('R31 no field');
    return worldSample(this.fieldCpu, this.grid, p);
  }
  /** Diagnostic injected fields can opt out of air border if rays stay inside. */
  async trace(
    rays: readonly WorldRay[],
    options: { signal?: AbortSignal; injectedInterior?: boolean } = {},
  ): Promise<WorldTrace[]> {
    if (rays.length > WORLD_MAX_RAYS) throw new Error('R31 ray batch capacity exceeded');
    if (!rays.length) return [];
    rays = rays.map((r) => ({
      origin: [...r.origin] as unknown as WorldVec3,
      direction: [...r.direction] as unknown as WorldVec3,
      tMax: r.tMax,
    }));
    const interiorValid = rays.map(
      (r) =>
        !options.injectedInterior ||
        (r.origin.every((v, i) => v >= this.grid.min[i] && v <= this.grid.max[i]) &&
          r.origin.every((v, i) => {
            const end = v + r.direction[i] * r.tMax;
            return end >= this.grid.min[i] && end <= this.grid.max[i];
          })),
    );
    const valid = rays.map(
      (r) =>
        r.origin.length === 3 &&
        r.direction.length === 3 &&
        r.origin.every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v))) &&
        r.direction.every(Number.isFinite) &&
        Number.isFinite(r.tMax) &&
        Number.isFinite(Math.fround(r.tMax)) &&
        r.tMax >= 0 &&
        Math.abs(Math.hypot(...r.direction) - 1) < 1e-4,
    );
    const lease = await this.exclusive.acquire('trace', { signal: options.signal });
    try {
      this.check();
      if (!this.fieldCpu) throw new Error('R31 no field');
      if (!this.airBorder && !options.injectedInterior) return rays.map(() => invalidTrace('unresolved'));
      const packed = new Float32Array(rays.length * 8);
      rays.forEach((r, i) => {
        if (valid[i]) {
          packed.set([...r.origin, r.tMax, ...r.direction, 0], i * 8);
        }
      });
      new Uint32Array(this.params.buffer)[10] = rays.length;
      this.writeParams();
      this.device.queue.writeBuffer(this.buffers.rays, 0, packed);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(this.tracePipeline);
      pass.setBindGroup(0, this.binding);
      pass.dispatchWorkgroups(Math.ceil(rays.length / 64));
      pass.end();
      const bytes = rays.length * WORLD_RESULT_BYTES;
      enc.copyBufferToBuffer(this.buffers.results, 0, this.buffers.resultReadback, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await this.buffers.resultReadback.mapAsync(GPUMapMode.READ);
      let data: Float32Array;
      try {
        this.check();
        options.signal?.throwIfAborted();
        data = new Float32Array(this.buffers.resultReadback.getMappedRange(0, bytes).slice(0));
      } finally {
        this.buffers.resultReadback.unmap();
      }
      return rays.map((ray, i) => {
        if (!valid[i]) return invalidTrace();
        if (!interiorValid[i]) return invalidTrace('unresolved');
        const d = data.subarray(i * 136, (i + 1) * 136);
        const boundaries: WorldBoundary[] = [];
        for (let j = 0; j < d[3]; j++) {
          const a = 8 + j * 4,
            b = 72 + j * 4,
            t = d[a];
          boundaries.push({
            t,
            point: ray.origin.map((v, k) => v + ray.direction[k] * t) as unknown as WorldVec3,
            outwardNormal: d[b + 3] < 1e-8 ? null : [d[b], d[b + 1], d[b + 2]],
            kind: ['airWater', 'solid', 'tangent'][d[a + 3]] as WorldBoundary['kind'],
            mediumBefore: mediumNames[d[a + 1]],
            mediumAfter: mediumNames[d[a + 2]],
          });
        }
        const intervals: [number, number][] = [];
        let start = 0;
        let wet =
          d[1] === 1 || (d[1] === 3 && boundaries[0]?.t === 0 && boundaries[0].mediumAfter === 'water');
        for (const hit of boundaries) {
          if (wet && hit.mediumAfter !== 'water') {
            if (hit.t > start) intervals.push([start, hit.t]);
            wet = false;
          }
          if (!wet && hit.mediumAfter === 'water') {
            start = hit.t;
            wet = true;
          }
        }
        if (wet && d[7] > start) intervals.push([start, d[7]]);
        return {
          status: statusNames[d[0]],
          originMedium: mediumNames[d[1]],
          firstBoundary: d[0] === 0 ? (boundaries[0] ?? null) : null,
          boundaries: d[0] === 0 ? boundaries : [],
          waterIntervals: d[0] === 0 ? intervals : [],
          waterLength: d[0] === 0 ? d[2] : null,
          diagnostics: { cells: d[4], residual: d[5], roots: d[6], end: d[7] },
        };
      });
    } finally {
      this.exclusive.release(lease);
    }
  }
  destroy(): void {
    if (this.terminal) return;
    this.terminal = true;
    this.exclusive.close();
    for (const b of Object.values(this.buffers)) {
      try {
        b.unmap();
      } catch {}
      b.destroy();
    }
    this.fieldCpu = null;
  }
}

/** Straight-segment transmission; only use with a complete world trace. */
export function worldBeerTransmission(sigmaA: WorldVec3, waterLength: number): WorldVec3 {
  if (!Number.isFinite(waterLength) || waterLength < 0 || sigmaA.some((v) => !Number.isFinite(v) || v < 0))
    throw new Error('R31 invalid extinction segment');
  return sigmaA.map((v) => Math.exp(-v * waterLength)) as unknown as WorldVec3;
}
