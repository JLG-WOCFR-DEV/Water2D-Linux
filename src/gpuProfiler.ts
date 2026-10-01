import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';

export interface GpuPassTiming {
  readonly name: string;
  readonly ms: number;
}

/** Convertit les paires begin/end WebGPU (nanosecondes) en durées. */
export function decodeGpuTimestamps(
  names: readonly string[],
  timestamps: BigUint64Array,
): GpuPassTiming[] {
  const count = Math.min(names.length, Math.floor(timestamps.length / 2));
  const timings: GpuPassTiming[] = [];
  for (let i = 0; i < count; i++){
    const begin = timestamps[i * 2], end = timestamps[i * 2 + 1];
    if (end < begin) continue;
    timings.push({ name: names[i], ms: Number(end - begin) / 1_000_000 });
  }
  return timings;
}

/**
 * Profiler optionnel. Le constructeur n'alloue rien : `allocate` crée le
 * query set et les deux buffers seulement si `timestamp-query` est actif, et
 * seulement après les scopes WebGPU. Ces buffers restent hors des plafonds
 * 384/768 Mio. Un readback en cours bloque l'instrumentation de la frame
 * suivante au lieu de copier vers un buffer encore mappé.
 */
export class GpuPassProfiler {
  readonly supported: boolean;
  private readonly device: GPUDevice;
  private readonly maxPasses: number;
  private querySet: GPUQuerySet | null = null;
  private resolveBuffer: GPUBuffer | null = null;
  private readBuffer: GPUBuffer | null = null;
  private active = false;
  private readBusy = false;
  private names: string[] = [];
  private pendingNames: string[] = [];
  private seen = new Map<string, number>();
  private allocatePromise?: Promise<void>;

  constructor(device: GPUDevice, maxPasses = 64) {
    this.device = device;
    this.maxPasses = Math.max(1, Math.min(Math.trunc(maxPasses), 128));
    this.supported = device.features.has('timestamp-query');
  }

  async allocate(signal?: AbortSignal): Promise<void> {
    if (!this.supported || this.resolveBuffer) return;
    if (this.allocatePromise) {
      await this.allocatePromise;
      signal?.throwIfAborted();
      return;
    }
    signal?.throwIfAborted();
    const pending = this.allocateOnce(signal);
    this.allocatePromise = pending;
    try { await pending; }
    finally { if (this.allocatePromise === pending) this.allocatePromise = undefined; }
  }

  private async allocateOnce(signal?: AbortSignal): Promise<void> {
    const bytes = this.maxPasses * 2 * 8;
    const created: { query?: GPUQuerySet; buffers: GPUBuffer[] } = { buffers: [] };
    const owned = await checkedRenderTargetAllocation3D(this.device, () => {
      const querySet = this.device.createQuerySet({ type: 'timestamp', count: this.maxPasses * 2 });
      created.query = querySet;
      const resolveBuffer = this.device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      created.buffers.push(resolveBuffer);
      const readBuffer = this.device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      created.buffers.push(readBuffer);
      return { querySet, resolveBuffer, readBuffer };
    }, () => {
      created.query?.destroy();
      for (const buffer of created.buffers) buffer.destroy();
    }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      owned.querySet.destroy();
      owned.resolveBuffer.destroy();
      owned.readBuffer.destroy();
      throw error;
    }
    this.querySet = owned.querySet;
    this.resolveBuffer = owned.resolveBuffer;
    this.readBuffer = owned.readBuffer;
  }

  beginFrame(): boolean {
    if (!this.supported || this.readBusy || this.readBuffer?.mapState !== 'unmapped'){
      this.active = false;
      return false;
    }
    this.names = [];
    this.seen.clear();
    this.active = true;
    return true;
  }

  computePassDescriptor(name: string): GPUComputePassDescriptor | undefined {
    const timestampWrites = this.nextTimestampWrites(name);
    return timestampWrites ? { timestampWrites } : undefined;
  }

  renderPassDescriptor(
    name: string,
    descriptor: GPURenderPassDescriptor,
  ): GPURenderPassDescriptor {
    const timestampWrites = this.nextTimestampWrites(name);
    return timestampWrites ? { ...descriptor, timestampWrites } : descriptor;
  }

  private nextTimestampWrites(name: string): GPURenderPassTimestampWrites | undefined {
    if (!this.active || !this.querySet || this.names.length >= this.maxPasses) return undefined;
    const occurrence = (this.seen.get(name) ?? 0) + 1;
    this.seen.set(name, occurrence);
    this.names.push(occurrence === 1 ? name : `${name}#${occurrence}`);
    const index = (this.names.length - 1) * 2;
    return {
      querySet: this.querySet,
      beginningOfPassWriteIndex: index,
      endOfPassWriteIndex: index + 1,
    };
  }

  resolve(encoder: GPUCommandEncoder): void {
    if (!this.active || !this.querySet || !this.resolveBuffer || !this.readBuffer || this.names.length === 0){
      this.active = false;
      return;
    }
    const queryCount = this.names.length * 2;
    const bytes = queryCount * 8;
    encoder.resolveQuerySet(this.querySet, 0, queryCount, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.readBuffer, 0, bytes);
    this.pendingNames = [...this.names];
    this.active = false;
  }

  async read(): Promise<GpuPassTiming[] | null> {
    if (!this.supported || !this.readBuffer || this.pendingNames.length === 0 || this.readBusy) return null;
    this.readBusy = true;
    const names = [...this.pendingNames];
    const bytes = names.length * 2 * 8;
    try {
      await this.device.queue.onSubmittedWorkDone();
      await this.readBuffer.mapAsync(GPUMapMode.READ, 0, bytes);
      const copy = this.readBuffer.getMappedRange(0, bytes).slice(0);
      this.readBuffer.unmap();
      return decodeGpuTimestamps(names, new BigUint64Array(copy));
    } catch {
      try { this.readBuffer.unmap(); } catch {}
      return null;
    } finally {
      this.readBusy = false;
    }
  }

  destroy(): void {
    this.querySet?.destroy();
    this.resolveBuffer?.destroy();
    this.readBuffer?.destroy();
    this.querySet = null;
    this.resolveBuffer = null;
    this.readBuffer = null;
  }
}
