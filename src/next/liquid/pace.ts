import type { LiquidTier } from './tier';

export interface LiquidPace {
  /** Actual simulated seconds / visible, unpaused wall seconds; null until a full window is available. */
  readonly realTimeRatio: number | null;
  readonly framesPerSecond: number | null;
  readonly tier: LiquidTier;
  readonly suggestedTier: LiquidTier | null;
}
export interface PaceSample {
  readonly nowMs: number;
  readonly simSeconds: number;
  readonly paused: boolean;
  readonly rate: number;
  readonly visible: boolean;
}
export const PACE_WINDOW_MS = 2000;
export const PACE_SUSTAIN_MS = 5000;
const LOWER_TIER = { ultra: 'high', high: 'default', default: 'low', low: null } as const;

/** Observation only. No callback, clock, simulation command, storage write or capacity change. */
export class PaceGovernor {
  private previous: PaceSample | null = null;
  private segments: { from: number; to: number; simulated: number; frames: number }[] = [];
  private slowSince: number | null = null;
  private recoveredSince: number | null = null;
  private value: LiquidPace;

  constructor(tier: LiquidTier) {
    this.value = { tier, realTimeRatio: null, framesPerSecond: null, suggestedTier: null };
  }
  status(): LiquidPace {
    return this.value;
  }

  /** Reset a measurement epoch on visibility/time controls/rewind; an existing offer survives a pause. */
  reset(): LiquidPace {
    this.previous = null;
    this.segments = [];
    this.slowSince = this.recoveredSince = null;
    if (this.value.realTimeRatio !== null || this.value.framesPerSecond !== null)
      this.value = { ...this.value, realTimeRatio: null, framesPerSecond: null };
    return this.value;
  }

  sample(input: PaceSample): LiquidPace {
    const previous = this.previous;
    if (!input.visible || input.paused || !Number.isFinite(input.nowMs) || !Number.isFinite(input.simSeconds))
      return this.reset();
    if (
      !previous ||
      previous.rate !== input.rate ||
      input.nowMs <= previous.nowMs ||
      input.simSeconds < previous.simSeconds
    ) {
      this.reset();
      this.previous = input;
      return this.value;
    }
    this.previous = input;
    this.segments.push({
      from: previous.nowMs,
      to: input.nowMs,
      simulated: input.simSeconds - previous.simSeconds,
      frames: 1,
    });
    const cutoff = input.nowMs - PACE_WINDOW_MS;
    while (this.segments.length && this.segments[0].to <= cutoff) this.segments.shift();
    const first = this.segments[0];
    if (first.from < cutoff) {
      const fraction = (first.to - cutoff) / (first.to - first.from);
      first.simulated *= fraction;
      first.frames *= fraction;
      first.from = cutoff;
    }
    const wallMs = input.nowMs - first.from;
    if (wallMs < PACE_WINDOW_MS) return this.value;
    const ratio = (this.segments.reduce((sum, s) => sum + s.simulated, 0) * 1000) / wallMs;
    const fps = (this.segments.reduce((sum, s) => sum + s.frames, 0) * 1000) / wallMs;
    let suggested = this.value.suggestedTier;
    // Chosen slow motion is reported truthfully, but cannot raise or withdraw an offer.
    if (input.rate !== 1) this.slowSince = this.recoveredSince = null;
    else if (suggested) {
      // Hysteresis: only five healthy seconds at >= 0.9 withdraw an existing offer.
      this.recoveredSince = ratio >= 0.9 - 1e-9 ? (this.recoveredSince ?? input.nowMs) : null;
      if (this.recoveredSince !== null && input.nowMs - this.recoveredSince >= PACE_SUSTAIN_MS) {
        suggested = null;
        this.recoveredSince = this.slowSince = null;
      }
    } else {
      this.slowSince = ratio < 0.8 - 1e-9 ? (this.slowSince ?? input.nowMs) : null;
      if (this.slowSince !== null && input.nowMs - this.slowSince >= PACE_SUSTAIN_MS)
        suggested = LOWER_TIER[this.value.tier];
    }
    this.value = { ...this.value, realTimeRatio: ratio, framesPerSecond: fps, suggestedTier: suggested };
    return this.value;
  }
}
