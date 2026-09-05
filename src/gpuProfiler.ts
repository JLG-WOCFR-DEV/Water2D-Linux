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
 * Profiler optionnel : aucune ressource n'est créée si `timestamp-query` n'a
 * pas été activé lors de requestDevice. Un readback en cours bloque simplement
 * l'instrumentation de la frame suivante au lieu de rendre un buffer mappé
 * destination d'une copie GPU.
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

  constructor(device: GPUDevice, maxPasses = 64) {
    this.device = device;
    this.maxPasses = Math.max(1, Math.min(Math.trunc(maxPasses), 128));
    this.supported = device.features.has('timestamp-query');
    if (!this.supported) return;
    const bytes = this.maxPasses * 2 * 8;
    this.querySet = device.createQuerySet({ type: 'timestamp', count: this.maxPasses * 2 });
    this.resolveBuffer = device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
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
