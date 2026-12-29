import type { LiquidEvent } from '../liquid/api';
import type { RoomBed, RoomSound } from './roomSound';

/**
 * Simulation-driven physical water synthesis (Web Audio API, zero external samples):
 *  - `bubble`: Minnaert resonance f = (1 / 2πr) √(3γp₀/ρ) ≈ 3.26 / r (Minnaert 1933; Leighton 1994 §3.4), upward
 *    chirp decaying in ~10 ms/mm, stereo-panned from world X.
 *  - `impact`: plunging object cavity-collapse plop (fundamental inversely related to impact energy) + bandpass
 *    splash noise burst + delayed secondary splash droplets.
 *  - `pour`: continuous dual-band filtered rushing water stream driven by flow rate (L/s) plus subtle sparkling
 *    micro-bubbles, fading cleanly to silence when pouring stops or the simulation is paused.
 */
export const MINNAERT_METRES_PER_SECOND = 3.26;
export function minnaertHz(radiusMetres: number): number {
  return MINNAERT_METRES_PER_SECOND / Math.max(radiusMetres, 2e-4);
}

/** Fundamental frequency (Hz) of the air-cavity plop on object entry: heavier/faster strikes ring deeper. */
export function impactPlopHz(energyJoules: number): number {
  const e = Math.max(0, Number.isFinite(energyJoules) ? energyJoules : 0);
  return Math.max(115, Math.min(380, 115 + 265 / (1 + Math.sqrt(e * 18))));
}

/** Continuous stream gain [0 .. 0.24] from instantaneous pour/overflow rate in L/s. */
export function pourStreamGain(rateLitresPerSecond: number): number {
  if (!(rateLitresPerSecond > 0) || !Number.isFinite(rateLitresPerSecond)) return 0;
  return Math.min(0.24, 0.055 * Math.log1p(rateLitresPerSecond * 8));
}

/** Stereo pan [-0.85 .. +0.85] from tank-frame X position (m). */
export function panFromMetres(xMetres: number, halfSpanMetres = 0.25): number {
  if (!Number.isFinite(xMetres) || !(halfSpanMetres > 0)) return 0;
  return Math.max(-0.85, Math.min(0.85, xMetres / halfSpanMetres));
}

/** The echo beside the sound itself. */
const ECHO_LEVEL = 0.35;

interface PourBed {
  readonly source: AudioBufferSourceNode;
  readonly bodyFilter: BiquadFilterNode;
  readonly sprayFilter: BiquadFilterNode;
  readonly bodyGain: GainNode;
  readonly sprayGain: GainNode;
  readonly panner: StereoPannerNode | null;
}

export class BubbleSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ear: BiquadFilterNode | null = null;
  private submerged = false;
  private noiseBuffer: AudioBuffer | null = null;
  private pourBed: PourBed | null = null;
  private lastPlayed = 0;
  private lastPourSparkle = 0;
  private paused = false;
  private masterVolume = 0.5;
  private detach: (() => void) | null = null;
  private room: { readonly sound: RoomSound; readonly echo: GainNode } | null = null;
  private beds: readonly RoomBed[] = [];

  get enabled(): boolean {
    return this.context !== null && this.context.state === 'running';
  }

  /** Starts (from a user gesture) and listens to this runtime, in place of the one before it. */
  async enable(
    subscribe: (listener: (events: readonly LiquidEvent[]) => void) => () => void,
    createContext: () => AudioContext = () => new AudioContext(),
  ): Promise<boolean> {
    if (!this.context && typeof AudioContext === 'undefined' && createContext.length === 0) {
      try {
        this.context = createContext();
      } catch {
        return false;
      }
    }
    this.context ??= createContext();
    if (this.context.state !== 'running') await this.context.resume().catch(() => undefined);
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = this.masterVolume;
      this.ear = this.context.createBiquadFilter();
      this.ear.type = 'lowpass';
      this.ear.Q.value = -3;
      this.ear.frequency.value = this.context.sampleRate / 2;
      this.master.connect(this.ear).connect(this.context.destination);
    }
    this.ensureNoise();
    this.detach?.();
    this.detach = subscribe((events) => this.play(events));
    return this.enabled;
  }

  /** Camera only. The first reading sets the listener silently, including when sound is enabled mid-dive. */
  setImmersed(wet: boolean, silent = false): void {
    const ctx = this.context,
      ear = this.ear;
    if (!ctx || !ear || !this.master || (wet === this.submerged && !silent)) return;
    this.submerged = wet;
    const t = ctx.currentTime,
      cutoff = wet ? 820 : ctx.sampleRate / 2;
    ear.frequency.cancelScheduledValues(t);
    if (silent) ear.frequency.setValueAtTime(cutoff, t);
    else ear.frequency.setTargetAtTime(cutoff, t, wet ? 0.035 : 0.06);
    if (silent || this.paused || !this.enabled || !this.noiseBuffer) return;

    // A broad rush on the way down, a shorter, brighter trickle on the way out.
    const src = ctx.createBufferSource(),
      band = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    src.buffer = this.noiseBuffer;
    band.type = 'bandpass';
    band.frequency.setValueAtTime(wet ? 1800 : 470, t);
    band.frequency.exponentialRampToValueAtTime(wet ? 300 : 2600, t + 0.19);
    band.Q.value = 0.85;
    const life = wet ? 0.38 : 0.26;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(wet ? 0.32 : 0.18, t + 0.032);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + life);
    src.connect(band).connect(gain).connect(this.master);
    src.start(t);
    src.stop(t + life + 0.01);
  }

  /** Lot 5: the sounds round the tank, and the room's echo on the water's, which goes with them. They go on in pause. */
  async setRoom(beds: readonly RoomBed[]): Promise<void> {
    if (beds.join() === this.beds.join()) return;
    this.beds = beds;
    if (!this.room && beds.length) {
      const { RoomSound, roomEcho } = await import('./roomSound');
      const { context, master, ear } = this;
      if (!context || !master || !ear) return;
      if (!this.room) {
        const walls = context.createConvolver(),
          echo = context.createGain();
        walls.buffer = roomEcho(context);
        echo.gain.value = 0;
        master.connect(walls).connect(echo).connect(ear);
        this.room = { sound: new RoomSound(context, master), echo };
      }
    }
    if (!this.room || !this.context) return;
    this.room.echo.gain.setTargetAtTime(this.beds.length ? ECHO_LEVEL : 0, this.context.currentTime, 0.2);
    this.room.sound.play(this.beds);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.silencePour(0.04);
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.5));
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.masterVolume, this.context.currentTime, 0.02);
    }
  }

  async disable(): Promise<void> {
    this.detach?.();
    this.detach = null;
    this.silencePour(0.02);
    if (this.context && this.context.state === 'running') await this.context.suspend().catch(() => undefined);
  }

  dispose(): void {
    this.room?.sound.stop();
    this.room = null;
    this.beds = [];
    this.detach?.();
    this.detach = null;
    if (this.pourBed) {
      try {
        this.pourBed.source.stop();
      } catch {
        /* already stopped */
      }
      this.pourBed = null;
    }
    this.noiseBuffer = null;
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.ear = null;
    this.submerged = false;
  }

  private ensureNoise(): AudioBuffer | null {
    if (this.noiseBuffer || !this.context) return this.noiseBuffer;
    const sampleRate = this.context.sampleRate || 44100;
    const length = Math.max(1024, Math.round(sampleRate * 2));
    const buffer = this.context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic xorshift white noise (reproducible, no allocations during playback).
    let state = 0x12345678;
    for (let i = 0; i < length; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      data[i] = ((state >>> 0) / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private ensurePourBed(): PourBed | null {
    if (this.pourBed) return this.pourBed;
    const context = this.context,
      master = this.master,
      noise = this.ensureNoise();
    if (!context || !master || !noise) return null;

    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;

    const bodyFilter = context.createBiquadFilter();
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.value = 560;
    bodyFilter.Q.value = 1.1;

    const sprayFilter = context.createBiquadFilter();
    sprayFilter.type = 'highpass';
    sprayFilter.frequency.value = 2300;
    sprayFilter.Q.value = 0.7;

    const bodyGain = context.createGain();
    bodyGain.gain.value = 0;

    const sprayGain = context.createGain();
    sprayGain.gain.value = 0;

    const panner = typeof context.createStereoPanner === 'function' ? context.createStereoPanner() : null;
    const sink: AudioNode = panner ?? master;
    if (panner) panner.connect(master);

    source.connect(bodyFilter).connect(bodyGain).connect(sink);
    source.connect(sprayFilter).connect(sprayGain).connect(sink);
    source.start();

    this.pourBed = { source, bodyFilter, sprayFilter, bodyGain, sprayGain, panner };
    return this.pourBed;
  }

  private silencePour(tauSeconds: number): void {
    const bed = this.pourBed,
      context = this.context;
    if (!bed || !context) return;
    const now = context.currentTime;
    bed.bodyGain.gain.cancelScheduledValues(now);
    bed.sprayGain.gain.cancelScheduledValues(now);
    bed.bodyGain.gain.setTargetAtTime(0, now, tauSeconds);
    bed.sprayGain.gain.setTargetAtTime(0, now, tauSeconds);
  }

  private panNode(xMetres: number): AudioNode {
    const context = this.context!,
      master = this.master!;
    if (typeof context.createStereoPanner !== 'function') return master;
    const pan = context.createStereoPanner();
    pan.pan.value = panFromMetres(xMetres);
    pan.connect(master);
    return pan;
  }

  /** Synthesizes bubbles, body plunge impacts, and continuous pouring/overflow streams from simulation events. */
  private play(events: readonly LiquidEvent[]): void {
    const context = this.context,
      master = this.master;
    if (!context || !master || context.state !== 'running' || this.paused) return;

    const bubbles: Extract<LiquidEvent, { kind: 'bubble' }>[] = [];
    const impacts: Extract<LiquidEvent, { kind: 'impact' }>[] = [];
    let pourRate = 0;
    let pourPanWeighted = 0;

    for (const event of events) {
      if (event.kind === 'bubble') {
        if (bubbles.length < 12) bubbles.push(event);
      } else if (event.kind === 'impact') {
        if (impacts.length < 4) impacts.push(event);
      } else if (event.kind === 'pour' && event.rateLitresPerSecond > 0) {
        pourRate += event.rateLitresPerSecond;
        pourPanWeighted += event.positionMetres[0] * event.rateLitresPerSecond;
      }
    }

    if (bubbles.length) this.playBubbles(bubbles);
    if (impacts.length) this.playImpacts(impacts);
    if (pourRate > 0) this.playPour(pourRate, pourPanWeighted / pourRate);
  }

  private playBubbles(bubbles: readonly Extract<LiquidEvent, { kind: 'bubble' }>[]): void {
    const context = this.context!;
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
      osc.connect(gain).connect(this.panNode(bubble.positionMetres[0]));
      osc.start(start);
      osc.stop(start + life + 0.01);
    });
    this.lastPlayed = now + bubbles.length * 0.012;
  }

  private playImpacts(impacts: readonly Extract<LiquidEvent, { kind: 'impact' }>[]): void {
    const context = this.context!;
    const noise = this.ensureNoise();
    const now = context.currentTime;

    for (const impact of impacts) {
      const energy = Math.max(1e-4, impact.energyJoules);
      const strength = Math.min(1, Math.sqrt(energy * 2.5));
      const dest = this.panNode(impact.positionMetres[0]);

      // 1. Air-cavity collapse "plop" (low resonant sine sweeping upward).
      const f0 = impactPlopHz(energy);
      const plopLife = 0.045 + 0.065 * strength;
      const osc = context.createOscillator();
      const plopGain = context.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.85, now + plopLife);
      plopGain.gain.setValueAtTime(0.0001, now);
      plopGain.gain.exponentialRampToValueAtTime(0.12 + 0.24 * strength, now + 0.004);
      plopGain.gain.exponentialRampToValueAtTime(0.0001, now + plopLife);
      osc.connect(plopGain).connect(dest);
      osc.start(now);
      osc.stop(now + plopLife + 0.01);

      // 2. Broadband filtered splash noise burst.
      if (noise) {
        const src = context.createBufferSource();
        src.buffer = noise;
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1600 - 550 * strength, now);
        filter.frequency.exponentialRampToValueAtTime(650, now + 0.14 + 0.18 * strength);
        filter.Q.value = 1.1;
        const splashGain = context.createGain();
        const burstLife = 0.11 + 0.22 * strength;
        splashGain.gain.setValueAtTime(0.0001, now);
        splashGain.gain.exponentialRampToValueAtTime(0.08 + 0.26 * strength, now + 0.006);
        splashGain.gain.exponentialRampToValueAtTime(0.0001, now + burstLife);
        src.connect(filter).connect(splashGain).connect(dest);
        src.start(now);
        src.stop(now + burstLife + 0.02);
      }

      // 3. Secondary splash droplets falling back into the tank.
      const drops = Math.min(5, 2 + Math.floor(strength * 3.5));
      for (let k = 0; k < drops; k++) {
        const at = now + 0.045 + k * 0.028 + ((k * 17) % 7) * 0.004;
        const r = 0.0014 + ((k * 31) % 11) * 0.00018;
        const dropF = minnaertHz(r);
        const dropLife = 0.005 + 8 * r;
        const dOsc = context.createOscillator();
        const dGain = context.createGain();
        dOsc.type = 'sine';
        dOsc.frequency.setValueAtTime(dropF, at);
        dOsc.frequency.exponentialRampToValueAtTime(dropF * 1.28, at + dropLife);
        dGain.gain.setValueAtTime(0.0001, at);
        dGain.gain.exponentialRampToValueAtTime((0.04 + 0.07 * strength) / Math.sqrt(drops), at + 0.002);
        dGain.gain.exponentialRampToValueAtTime(0.0001, at + dropLife);
        dOsc.connect(dGain).connect(dest);
        dOsc.start(at);
        dOsc.stop(at + dropLife + 0.01);
      }
    }
  }

  private playPour(rateLitresPerSecond: number, xMetres: number): void {
    const context = this.context!;
    const bed = this.ensurePourBed();
    if (!bed) return;
    const now = context.currentTime;
    const target = pourStreamGain(rateLitresPerSecond);
    const bodyFreq = Math.min(950, 380 + rateLitresPerSecond * 420);

    bed.bodyFilter.frequency.setTargetAtTime(bodyFreq, now, 0.05);
    if (bed.panner) bed.panner.pan.setTargetAtTime(panFromMetres(xMetres), now, 0.05);

    // Ramp toward stream level, then schedule an automatic fade to silence if no further pour event arrives.
    bed.bodyGain.gain.cancelScheduledValues(now);
    bed.sprayGain.gain.cancelScheduledValues(now);
    bed.bodyGain.gain.setTargetAtTime(target, now, 0.035);
    bed.sprayGain.gain.setTargetAtTime(target * 0.35, now, 0.035);
    bed.bodyGain.gain.setTargetAtTime(0, now + 0.16, 0.07);
    bed.sprayGain.gain.setTargetAtTime(0, now + 0.16, 0.07);

    // Subtle micro-bubble sparkle every ~45 ms while pouring so a tap sounds liquid, not flat noise.
    if (now - this.lastPourSparkle >= 0.045) {
      this.lastPourSparkle = now;
      const frac = Math.sin(now * 97.3) * 0.5 + 0.5;
      const f = 1350 + frac * 2200;
      const osc = context.createOscillator();
      const g = context.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.22, now + 0.014);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(target * 0.16, now + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
      osc.connect(g).connect(bed.panner ?? this.master!);
      osc.start(now);
      osc.stop(now + 0.02);
    }
  }
}
