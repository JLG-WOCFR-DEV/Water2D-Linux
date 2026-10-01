/** FIFO reservation for GPU work whose lifetime extends beyond queue completion. */
export type GpuLease3D = { readonly token: symbol; readonly kind: string };

type Waiter = {
  lease: GpuLease3D;
  resolve: (lease: GpuLease3D) => void;
  reject: (error: unknown) => void;
  signal?: AbortSignal;
  timer?: ReturnType<typeof setTimeout>;
  abort?: () => void;
};

function cancelled(): DOMException { return new DOMException('scène annulée', 'AbortError'); }

export class GpuExclusive3D {
  private owner: GpuLease3D | null = null;
  private waiters: Waiter[] = [];
  private closed = false;

  constructor(private readonly onIdle?: () => void) {}

  get idle(): boolean { return !this.closed && !this.owner && this.waiters.length === 0; }
  get busy(): boolean { return !!this.owner || this.waiters.length > 0; }

  tryAcquire(kind: string): GpuLease3D | null {
    if (!this.idle) return null;
    return this.owner = { token: Symbol(kind), kind };
  }

  acquire(kind: string, options: { signal?: AbortSignal; timeoutMs?: number; timeoutMessage?: string } = {}): Promise<GpuLease3D> {
    if (this.closed || options.signal?.aborted) return Promise.reject(cancelled());
    const immediate = this.tryAcquire(kind);
    if (immediate) return Promise.resolve(immediate);
    return new Promise<GpuLease3D>((resolve, reject) => {
      const waiter: Waiter = { lease: { token: Symbol(kind), kind }, resolve, reject, signal: options.signal };
      const remove = (error: unknown) => {
        const index = this.waiters.indexOf(waiter);
        if (index < 0) return;
        this.waiters.splice(index, 1);
        this.cleanup(waiter);
        reject(error);
      };
      if (options.signal) {
        waiter.abort = () => remove(cancelled());
        options.signal.addEventListener('abort', waiter.abort, { once: true });
      }
      if (options.timeoutMs !== undefined) {
        waiter.timer = setTimeout(() => remove(new Error(options.timeoutMessage ?? 'GPU occupé')), options.timeoutMs);
      }
      this.waiters.push(waiter);
      if (options.signal?.aborted) remove(cancelled());
    });
  }

  check(lease: GpuLease3D): void {
    if (this.closed || this.owner?.token !== lease.token) throw cancelled();
  }

  release(lease: GpuLease3D): void {
    if (this.closed || this.owner?.token !== lease.token) return;
    this.owner = null;
    while (this.waiters.length) {
      const next = this.waiters.shift()!;
      this.cleanup(next);
      if (next.signal?.aborted) { next.reject(cancelled()); continue; }
      this.owner = next.lease;
      next.resolve(next.lease);
      return;
    }
    this.onIdle?.();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.owner = null;
    for (const waiter of this.waiters.splice(0)) {
      this.cleanup(waiter);
      waiter.reject(cancelled());
    }
  }

  private cleanup(waiter: Waiter): void {
    if (waiter.timer !== undefined) clearTimeout(waiter.timer);
    if (waiter.abort) waiter.signal?.removeEventListener('abort', waiter.abort);
  }
}
