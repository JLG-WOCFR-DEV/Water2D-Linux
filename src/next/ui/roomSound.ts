/**
 * What is heard of the world round the tank, for the atmospheres (`atmosphere.ts`): synthesised, no recording. Two kinds
 * of matter only: noise through a filter, whose level swells (wind, surf, rain, thunder), and short notes that slide
 * (birds, crickets, drops on the sill). Written ahead on the audio clock, from a seeded draw.
 */
export type RoomBed = 'birds' | 'crickets' | 'rain' | 'thunder' | 'sea' | 'breeze';

export interface Note {
  /** Seconds after its phrase begins. */
  readonly after: number;
  readonly fromHz: number;
  readonly toHz: number;
  readonly seconds: number;
  readonly level: number;
}
interface Swell {
  readonly riseSeconds: number;
  readonly fallSeconds: number;
  readonly peak: number;
  /** Quiet before the next one. */
  readonly restSeconds: number;
}
interface Layer {
  readonly type: BiquadFilterType;
  readonly hz: number;
  readonly q: number;
  readonly steady: number;
  readonly pan?: number;
  readonly swell?: (random: () => number) => Swell;
  /** The filter opens this far at the top of a swell. */
  readonly peakHz?: number;
}
interface Singer {
  readonly pan: number;
  readonly sing: (random: () => number) => { readonly notes: readonly Note[]; readonly restSeconds: number };
}

const between = (random: () => number, low: number, high: number) => low + (high - low) * random();
const times = (count: number, make: (index: number) => Note) => Array.from({ length: count }, (_, i) => make(i));

/** A tit: two notes in turn. */
const tit = (random: () => number) => ({
  notes: times(2 * Math.round(between(random, 2, 4)), (i) => ({
    after: 0.17 * i,
    fromHz: i % 2 ? 3350 : 4300,
    toHz: i % 2 ? 3250 : 4150,
    seconds: 0.11,
    level: 0.03,
  })),
  restSeconds: between(random, 3, 9),
});
/** A sparrow: quick chirps that go up and come down. */
const sparrow = (random: () => number) => {
  const high = between(random, 4300, 5200);
  return {
    notes: Array.from({ length: Math.round(between(random, 1, 4)) }, (_, i) => [
      { after: 0.21 * i, fromHz: 2900, toHz: high, seconds: 0.045, level: 0.022 },
      { after: 0.21 * i + 0.04, fromHz: high, toHz: 3100, seconds: 0.06, level: 0.022 },
    ]).flat(),
    restSeconds: between(random, 1.2, 5),
  };
};
/** A blackbird: a few slow whistles, no two alike. */
const blackbird = (random: () => number) => {
  let after = 0;
  return {
    notes: times(Math.round(between(random, 3, 6)), () => {
      const hz = between(random, 1700, 2700),
        seconds = between(random, 0.12, 0.3),
        at = after;
      after += seconds + between(random, 0.03, 0.12);
      return { after: at, fromHz: hz, toHz: hz * between(random, 0.82, 1.2), seconds, level: 0.026 };
    }),
    restSeconds: between(random, 4, 11),
  };
};
/** A field cricket: three or four pulses to a chirp, two chirps a second, and now and then a silence. */
const cricket =
  (hz: number, period: number, level: number) =>
  (random: () => number) => ({
    notes: times(period < 0.5 ? 3 : 4, (i) => ({ after: 0.031 * i, fromHz: hz, toHz: hz * 0.985, seconds: 0.02, level })),
    restSeconds: random() < 0.04 ? between(random, 1.5, 5) : period - 0.12 + between(random, -0.015, 0.015),
  });
/** A drop on the sill. */
const sill = (random: () => number) => {
  const hz = between(random, 750, 2300);
  return {
    notes: [{ after: 0, fromHz: hz, toHz: hz * 1.12, seconds: 0.022, level: between(random, 0.004, 0.018) }],
    restSeconds: between(random, 0.04, 0.42),
  };
};

const BREEZE: Layer = {
  type: 'lowpass',
  hz: 420,
  q: -3,
  steady: 0.018,
  swell: (random) => ({
    riseSeconds: between(random, 2, 4),
    fallSeconds: between(random, 3, 6),
    peak: between(random, 0.03, 0.055),
    restSeconds: between(random, 1, 5),
  }),
};
/** Two waves out of step, one to each side: the shore is not a point. */
const surf = (pan: number, seconds: number): Layer => ({
  type: 'lowpass',
  hz: 380,
  peakHz: 1900,
  q: -3,
  steady: 0.016,
  pan,
  swell: (random) => ({
    riseSeconds: between(random, 1.6, 2.6),
    fallSeconds: between(random, 0.55, 0.75) * seconds,
    peak: between(random, 0.07, 0.12),
    restSeconds: between(random, 0, 0.25) * seconds,
  }),
});

export const ROOM_BEDS: Readonly<Record<RoomBed, { readonly layers: readonly Layer[]; readonly singers: readonly Singer[] }>> = {
  breeze: { layers: [BREEZE], singers: [] },
  birds: {
    layers: [],
    singers: [
      { pan: -0.6, sing: tit },
      { pan: 0.7, sing: sparrow },
      { pan: 0.2, sing: blackbird },
    ],
  },
  crickets: {
    layers: [],
    singers: [
      { pan: -0.7, sing: cricket(4350, 0.47, 0.016) },
      { pan: 0.55, sing: cricket(4720, 0.54, 0.012) },
      { pan: 0.05, sing: cricket(4100, 0.61, 0.008) },
    ],
  },
  rain: {
    layers: [
      { type: 'bandpass', hz: 950, q: 0.35, steady: 0.03 },
      {
        type: 'highpass',
        hz: 3600,
        q: -3,
        steady: 0.007,
        swell: (random) => ({
          riseSeconds: between(random, 2, 5),
          fallSeconds: between(random, 3, 7),
          peak: between(random, 0.009, 0.015),
          restSeconds: between(random, 0, 4),
        }),
      },
    ],
    singers: [
      { pan: -0.4, sing: sill },
      { pan: 0.5, sing: sill },
    ],
  },
  thunder: {
    layers: [
      {
        type: 'lowpass',
        hz: 95,
        peakHz: 230,
        q: -3,
        steady: 0,
        swell: (random) => ({
          riseSeconds: between(random, 0.25, 0.9),
          fallSeconds: between(random, 4, 8),
          peak: between(random, 0.22, 0.42),
          restSeconds: between(random, 9, 22),
        }),
      },
    ],
    singers: [],
  },
  sea: { layers: [surf(-0.45, 9), surf(0.45, 11.5)], singers: [] },
};

const FADE_SECONDS = 0.7;
/** The beds against the water's own sounds: behind a tap that runs, before silence. */
const BED_LEVEL = 3;
const AHEAD_SECONDS = 1.6;
const NOISE_SECONDS = 7; // long enough for its return not to be heard

/** xorshift32, 0 to 1. */
export function seededDraw(seed: number): () => number {
  let state = seed | 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

export class RoomSound {
  private readonly noise: AudioBuffer;
  private playing: {
    readonly level: GainNode;
    readonly sources: AudioBufferSourceNode[];
    readonly layers: { readonly layer: Layer; readonly gain: AudioParam; readonly hz: AudioParam; next: number }[];
    readonly singers: { readonly singer: Singer; readonly out: AudioNode; next: number }[];
    readonly random: () => number;
  } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly out: AudioNode,
  ) {
    const length = Math.round(NOISE_SECONDS * context.sampleRate),
      random = seededDraw(0x2f6b1d);
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = 2 * random() - 1;
  }

  /** Fades to these beds; none: to silence. `live: false` leaves the writing to the caller (offline rendering). */
  play(beds: readonly RoomBed[], live = true): void {
    this.stop();
    if (!beds.length) return;
    const { context } = this,
      now = context.currentTime,
      random = seededDraw(0x51ed27),
      level = context.createGain(),
      sources: AudioBufferSourceNode[] = [];
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(BED_LEVEL, now + 2 * FADE_SECONDS);
    level.connect(this.out);
    const placed = (pan: number): AudioNode => {
      const node = context.createStereoPanner();
      node.pan.value = pan;
      node.connect(level);
      return node;
    };
    this.playing = {
      level,
      sources,
      random,
      layers: beds
        .flatMap((bed) => ROOM_BEDS[bed].layers)
        .map((layer, i) => {
          const source = context.createBufferSource(),
            filter = context.createBiquadFilter(),
            gain = context.createGain();
          source.buffer = this.noise;
          source.loop = true;
          filter.type = layer.type;
          filter.frequency.value = layer.hz;
          filter.Q.value = layer.q;
          gain.gain.value = layer.steady;
          source.connect(filter).connect(gain).connect(placed(layer.pan ?? 0));
          source.start(now, (1.7 * i) % NOISE_SECONDS); // two layers never carry the same noise together
          sources.push(source);
          return { layer, gain: gain.gain, hz: filter.frequency, next: now + 0.5 + 2.5 * random() };
        }),
      singers: beds
        .flatMap((bed) => ROOM_BEDS[bed].singers)
        .map((singer) => ({ singer, out: placed(singer.pan), next: now + 0.4 + 2 * random() })),
    };
    this.write(now + AHEAD_SECONDS);
    if (live) this.timer = setInterval(() => this.write(context.currentTime + AHEAD_SECONDS), 500);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const { playing, context } = this;
    this.playing = null;
    if (!playing) return;
    const now = context.currentTime;
    playing.level.gain.cancelScheduledValues(now);
    playing.level.gain.setTargetAtTime(0, now, FADE_SECONDS / 3);
    for (const source of playing.sources) source.stop(now + 2 * FADE_SECONDS);
  }

  /** Puts everything that begins before `until` on the clock. */
  write(until: number): void {
    const { playing, context } = this;
    if (!playing) return;
    const now = context.currentTime;
    for (const voice of playing.layers) {
      const { layer, gain, hz } = voice;
      if (!layer.swell) continue;
      for (voice.next = Math.max(voice.next, now); voice.next < until; ) {
        const { riseSeconds, fallSeconds, peak, restSeconds } = layer.swell(playing.random),
          start = voice.next,
          top = start + riseSeconds,
          shoulder = layer.steady + 0.35 * (peak - layer.steady);
        gain.setValueAtTime(layer.steady, start);
        gain.linearRampToValueAtTime(peak, top);
        gain.linearRampToValueAtTime(shoulder, top + 0.35 * fallSeconds);
        gain.linearRampToValueAtTime(layer.steady, top + fallSeconds);
        if (layer.peakHz) {
          hz.setValueAtTime(layer.hz, start);
          hz.exponentialRampToValueAtTime(layer.peakHz, top);
          hz.exponentialRampToValueAtTime(layer.hz, top + 0.8 * fallSeconds);
        }
        voice.next = top + fallSeconds + restSeconds;
      }
    }
    for (const voice of playing.singers) {
      for (voice.next = Math.max(voice.next, now); voice.next < until; ) {
        const { notes, restSeconds } = voice.singer.sing(playing.random);
        let end = 0;
        for (const note of notes) {
          this.sing(note, voice.next + note.after, voice.out);
          end = Math.max(end, note.after + note.seconds);
        }
        voice.next += end + restSeconds;
      }
    }
  }

  private sing({ fromHz, toHz, seconds, level }: Note, at: number, out: AudioNode): void {
    const voice = this.context.createOscillator(),
      gain = this.context.createGain();
    voice.frequency.setValueAtTime(fromHz, at);
    voice.frequency.exponentialRampToValueAtTime(toHz, at + seconds);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.22 * seconds);
    gain.gain.linearRampToValueAtTime(0, at + seconds);
    voice.connect(gain).connect(out);
    voice.start(at);
    voice.stop(at + seconds + 0.01);
  }
}

/** The room's own echo, a third of a second, duller as it dies: what the water sounds like between walls. */
export function roomEcho(context: BaseAudioContext, seconds = 0.55): AudioBuffer {
  const length = Math.round(seconds * context.sampleRate),
    impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel),
      random = seededDraw(0x7a31 + 977 * channel);
    let smoothed = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      smoothed += (2 * random() - 1 - smoothed) * (0.75 - 0.6 * t);
      data[i] = smoothed * 10 ** (-3 * t) * Math.min(1, i / (0.004 * context.sampleRate));
    }
  }
  return impulse;
}
