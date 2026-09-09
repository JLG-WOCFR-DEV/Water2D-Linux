export interface CompletedFrameSample {
  id: number;
  startedAt: number;
  completedAt: number;
  totalMs: number;
  physicsWallMs: number;
  cpuEncodeMs: number;
  telemetryWaitMs: number;
  ticks: number;
}

/** Bounded diagnostic history. Wall intervals include scheduling; GPU pass
 * timestamps are a separate opt-in instrument and must never be added here. */
export class FrameMetrics {
  private frames: CompletedFrameSample[] = [];
  private raf: Array<{ at: number; ms: number }> = [];
  private serial = 0;
  constructor(private readonly capacity = 4096) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error('invalid metrics capacity');
  }
  completed(sample: Omit<CompletedFrameSample, 'id' | 'totalMs'>): void {
    if (!Object.values(sample).every(Number.isFinite) || sample.completedAt < sample.startedAt) return;
    this.frames.push({ ...sample, id: ++this.serial, totalMs: sample.completedAt - sample.startedAt });
    if (this.frames.length > this.capacity) this.frames.shift();
  }
  animationFrame(at: number, ms: number): void {
    if (!Number.isFinite(at + ms) || ms < 0) return;
    this.raf.push({ at, ms });
    if (this.raf.length > this.capacity) this.raf.shift();
  }
  read(after = 0) {
    return {
      version: 1,
      lastId: this.serial,
      firstRetainedId: this.frames[0]?.id ?? 0,
      frames: this.frames.filter((f) => f.id > after).map((f) => ({ ...f })),
      raf: this.raf.map((f) => ({ ...f })),
    };
  }
}
