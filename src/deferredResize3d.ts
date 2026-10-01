/** Coalesce resizes while a frame, readback, or renderer switch owns the GPU. */
export class DeferredResize3D {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deferred = false;
  private disposed = false;

  constructor(private readonly input: {
    canRun: () => boolean;
    alive: () => boolean;
    run: () => void;
    delayMs?: number;
  }) {}

  get pending(): boolean { return this.timer !== null || this.deferred; }
  get scheduled(): boolean { return this.timer !== null; }
  get waitingForGpu(): boolean { return this.deferred; }

  schedule(): void {
    if (this.disposed || !this.input.alive()) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.disposed || !this.input.alive()) return;
      if (!this.input.canRun()) {
        this.deferred = true;
        return;
      }
      this.deferred = false;
      this.input.run();
    }, this.input.delayMs ?? 100);
  }

  flush(): void {
    if (this.disposed || !this.input.alive() || !this.deferred) return;
    this.deferred = false;
    this.schedule();
  }

  cancelScheduled(): boolean {
    if (this.timer === null) return false;
    clearTimeout(this.timer);
    this.timer = null;
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelScheduled();
    this.deferred = false;
  }
}
