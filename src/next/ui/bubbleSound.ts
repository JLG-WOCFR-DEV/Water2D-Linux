import type { LiquidEvent } from '../liquid/api';

/**
 * P7 « Écume et bulles » : each bubble reaching the surface rings at its Minnaert frequency, f = (1 / 2πr) √(3γp₀/ρ)
 * ≈ 3.26 / r for air in water at 1 atm (Minnaert, "On musical air-bubbles and the sounds of running water",
 * Philosophical Magazine 16, 1933, doi:10.1080/14786443309462277, consulted 2026-10-19). The pitch rises slightly as the
 * bubble nears the surface (Leighton, The Acoustic Bubble, 1994, §3.4): a short upward chirp, decaying in about 10 ms
 * per millimetre of radius. Pure synthesis, no sample, no dependency; the AudioContext needs a user gesture to start.
 */
export const MINNAERT_METRES_PER_SECOND = 3.26;
export function minnaertHz(radiusMetres: number): number {
  return MINNAERT_METRES_PER_SECOND / Math.max(radiusMetres, 2e-4);
}

export class BubbleSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private lastPlayed = 0;
  private detach: (() => void) | null = null;

  get enabled(): boolean {
    return this.context !== null && this.context.state === 'running';
  }

  /** Starts (from a user gesture) and listens to this runtime, in place of the one before it. */
  async enable(
    subscribe: (listener: (events: readonly LiquidEvent[]) => void) => () => void,
  ): Promise<boolean> {
    if (typeof AudioContext === 'undefined') return false;
    this.context ??= new AudioContext();
    if (this.context.state !== 'running') await this.context.resume().catch(() => undefined);
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.context.destination);
    }
    this.detach?.();
    this.detach = subscribe((events) => this.play(events));
    return this.enabled;
  }
  async disable(): Promise<void> {
    this.detach?.();
    this.detach = null;
    if (this.context && this.context.state === 'running') await this.context.suspend().catch(() => undefined);
  }
  dispose(): void {
    this.detach?.();
    this.detach = null;
    void this.context?.close();
    this.context = null;
    this.master = null;
  }

  /** At most 12 voices per batch, spread over the frame so a burst of foam reads as a crackle, not a chord. */
  private play(events: readonly LiquidEvent[]): void {
    const context = this.context,
      master = this.master;
    if (!context || !master || context.state !== 'running') return;
    const bubbles = events
      .filter((event): event is Extract<LiquidEvent, { kind: 'bubble' }> => event.kind === 'bubble')
      .slice(0, 12);
    const now = Math.max(context.currentTime, this.lastPlayed);
    bubbles.forEach((bubble, i) => {
      const start = now + i * 0.012,
        f0 = minnaertHz(bubble.radiusMetres),
        life = 0.004 + 10 * bubble.radiusMetres;
      const osc = context.createOscillator(),
        gain = context.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, start);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.25, start + life); // the chirp
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18 / Math.sqrt(bubbles.length), start + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + life);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + life + 0.01);
    });
    this.lastPlayed = now + bubbles.length * 0.012;
  }
}
