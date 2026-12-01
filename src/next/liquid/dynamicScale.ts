/**
 * F1b: render scale driven by the display interval. The water is traced between FLOOR and the ceiling (1 / DPR, one
 * trace per CSS pixel) and the TAA pass rebuilds the display either way; only the presentation changes, never the
 * quanta. Frames are judged in windows of WINDOW_FRAMES against 60 i/s, so a 120 Hz display at 60 i/s is healthy.
 * A slow window lowers the scale by STEP; a run of healthy windows raises it again, and a raise that brings the
 * slowness back holds the next raise twice as long. When the floor brings no gain the frame is not paid in pixels
 * (simulation, CPU, another process on the GPU): the scale returns to the ceiling and holds there.
 */
export const DYNAMIC_SCALE_FLOOR = 0.4;
export const DYNAMIC_SCALE_STEP = 0.05;
export const WINDOW_FRAMES = 30;
const BUDGET_MS = 1000 / 60;
/** Mean interval above which a window is slow (about 57 i/s): a missed vsync in ten frames. */
const SLOW_MS = BUDGET_MS * 1.05;
/** A healthy window: at most one late frame, and a mean that leaves no doubt. */
const LATE_MS = BUDGET_MS * 1.25;
const HEALTHY_MS = BUDGET_MS * 1.02;
const RAISE_AFTER_WINDOWS = 4;
const PROBATION_WINDOWS = 3;
const MAX_HOLD_WINDOWS = 60;
/** Slow windows in a row at the floor, each no better than the ceiling's average, before the pixels are cleared. */
const STUCK_WINDOWS = 6;
/** Intervals beyond this are a hidden tab, a pause of the main thread or a resize: the window starts over. */
const GAP_MS = 250;

export class DynamicRenderScale {
  private value: number;
  private frames: number[] = [];
  private healthyWindows = 0;
  private holdWindows = 0;
  private raiseHold = RAISE_AFTER_WINDOWS;
  private raisedFrom: number | null = null;
  private probation = 0;
  /** Sum and count of the slow windows seen at the ceiling: one barely slow window is no reference. */
  private ceilingSlow = { ms: 0, windows: 0 };
  private stuck = 0;
  /** Windows to skip after a change: the frames already queued were traced at the previous scale. */
  private settle = 0;

  constructor(private ceiling: number) {
    this.value = ceiling;
  }

  get scale(): number {
    return this.value;
  }
  get floor(): number {
    return Math.min(DYNAMIC_SCALE_FLOOR, this.ceiling);
  }

  /** A new ceiling (resize, DPR change) starts over at it. */
  reset(ceiling = this.ceiling): void {
    this.ceiling = ceiling;
    this.value = ceiling;
    this.frames = [];
    this.healthyWindows = this.holdWindows = this.stuck = this.settle = this.probation = 0;
    this.raiseHold = RAISE_AFTER_WINDOWS;
    this.raisedFrom = null;
    this.ceilingSlow = { ms: 0, windows: 0 };
  }

  /** One display interval in milliseconds; returns the scale for the next frame. */
  sample(intervalMs: number): number {
    if (!(intervalMs > 0) || intervalMs > GAP_MS) {
      this.frames = [];
      return this.value;
    }
    this.frames.push(intervalMs);
    if (this.frames.length < WINDOW_FRAMES) return this.value;
    const mean = this.frames.reduce((sum, ms) => sum + ms, 0) / this.frames.length;
    const late = this.frames.filter((ms) => ms > LATE_MS).length;
    this.frames = [];
    if (this.settle > 0) {
      this.settle--;
      return this.value;
    }
    if (this.holdWindows > 0) {
      this.holdWindows--;
      return this.value;
    }
    const before = this.value;
    if (mean > SLOW_MS) this.slow(mean);
    else if (mean <= HEALTHY_MS && late <= 1) this.healthy();
    else this.healthyWindows = this.stuck = 0;
    if (this.value !== before) this.settle = 1;
    return this.value;
  }

  private slow(mean: number): void {
    this.healthyWindows = 0;
    if (this.raisedFrom !== null) {
      // The last raise cost the budget: back down, and wait twice as long before trying again.
      this.value = this.raisedFrom;
      this.raisedFrom = null;
      this.raiseHold = Math.min(2 * this.raiseHold, MAX_HOLD_WINDOWS);
      return;
    }
    if (this.value >= this.ceiling) {
      this.ceilingSlow.ms += mean;
      this.ceilingSlow.windows++;
    }
    if (this.value > this.floor + 1e-9) {
      this.value = round(Math.max(this.floor, this.value - DYNAMIC_SCALE_STEP));
      return;
    }
    // At the floor and still slow, window after window, no faster than at the ceiling: the pixels were not the cost.
    const reference = this.ceilingSlow.windows ? this.ceilingSlow.ms / this.ceilingSlow.windows : Infinity;
    this.stuck = mean >= 0.95 * reference ? this.stuck + 1 : 0;
    if (this.stuck >= STUCK_WINDOWS) {
      this.value = this.ceiling;
      this.stuck = 0;
      this.ceilingSlow = { ms: 0, windows: 0 };
      this.holdWindows = MAX_HOLD_WINDOWS;
    }
  }

  private healthy(): void {
    this.stuck = 0;
    // A raise is confirmed by PROBATION_WINDOWS healthy windows; only then does the hold go back to its shortest.
    if (this.raisedFrom !== null && --this.probation <= 0) {
      this.raisedFrom = null;
      this.raiseHold = RAISE_AFTER_WINDOWS;
    }
    if (this.value >= this.ceiling || ++this.healthyWindows < this.raiseHold) return;
    this.healthyWindows = 0;
    this.raisedFrom = this.value;
    this.probation = PROBATION_WINDOWS;
    this.value = round(Math.min(this.ceiling, this.value + DYNAMIC_SCALE_STEP));
  }
}

const round = (scale: number) => Math.round(scale * 1000) / 1000;
