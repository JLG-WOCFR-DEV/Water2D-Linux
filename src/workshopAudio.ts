/** Son d’atelier G12 : synthèse locale, aucun fichier, aucun autoplay. */

export const WORKSHOP_AUDIO_KEY = 'water2d.audio.v1';
export const WORKSHOP_AUDIO_FADE_SEC = 0.08;
export const WORKSHOP_AUDIO_SPLASH_COOLDOWN_MS = 280;
export const WORKSHOP_AUDIO_SPLASH_THRESHOLD = 18;
export const WORKSHOP_AUDIO_DEFAULT_VOLUME = 0.35;
export const WORKSHOP_AUDIO_MAX_NODES = 12;
export const WORKSHOP_AUDIO_HOLE_MAX = 260;

export type WorkshopAudioPrefs = {
  enabled: boolean;
  volume: number;
};

export type WorkshopAudioWorld = {
  tapOn: boolean;
  holeW: number;
  splashImpulse: number;
  paused: boolean;
  hidden: boolean;
};

export type WorkshopAudioCost = {
  context: boolean;
  nodes: number;
  state: string;
  enabled: boolean;
};

export const WORKSHOP_AUDIO_DEFAULTS: WorkshopAudioPrefs = Object.freeze({
  enabled: false,
  volume: WORKSHOP_AUDIO_DEFAULT_VOLUME,
});

export function clampAudioVolume(value: number): number {
  if (!Number.isFinite(value)) return WORKSHOP_AUDIO_DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, value));
}

export function parseWorkshopAudioPrefs(raw: unknown): WorkshopAudioPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...WORKSHOP_AUDIO_DEFAULTS };
  const rec = raw as Record<string, unknown>;
  return {
    enabled: rec.enabled === true,
    volume: clampAudioVolume(typeof rec.volume === 'number' ? rec.volume : WORKSHOP_AUDIO_DEFAULT_VOLUME),
  };
}

export function loadWorkshopAudioPrefs(): WorkshopAudioPrefs {
  if (typeof localStorage === 'undefined') return { ...WORKSHOP_AUDIO_DEFAULTS };
  try {
    const raw = localStorage.getItem(WORKSHOP_AUDIO_KEY);
    return parseWorkshopAudioPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...WORKSHOP_AUDIO_DEFAULTS };
  }
}

export function saveWorkshopAudioPrefs(prefs: WorkshopAudioPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WORKSHOP_AUDIO_KEY, JSON.stringify({
      enabled: prefs.enabled === true,
      volume: clampAudioVolume(prefs.volume),
    }));
  } catch { /* quota */ }
}

export function drainLevel(holeW: number, maxHole = WORKSHOP_AUDIO_HOLE_MAX): number {
  if (!Number.isFinite(holeW) || holeW <= 0 || maxHole <= 0) return 0;
  return Math.min(1, holeW / maxHole);
}

export function shouldSplash(impulse: number, lastAt: number, now: number): boolean {
  if (!Number.isFinite(impulse) || impulse < WORKSHOP_AUDIO_SPLASH_THRESHOLD) return false;
  if (!Number.isFinite(now) || now - lastAt < WORKSHOP_AUDIO_SPLASH_COOLDOWN_MS) return false;
  return true;
}

type AudioGraph = {
  ctx: AudioContext;
  master: GainNode;
  tap: GainNode;
  drain: GainNode;
  splash: GainNode;
  nodes: number;
};

function fillBrown(data: Float32Array): void {
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2;
  }
}

function buildGraph(ctx: AudioContext): AudioGraph {
  const seconds = 1.6;
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
  fillBrown(buffer.getChannelData(0));

  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  const tapFilter = ctx.createBiquadFilter();
  tapFilter.type = 'lowpass';
  tapFilter.frequency.value = 980;
  const tap = ctx.createGain();
  tap.gain.value = 0;
  const tapSrc = ctx.createBufferSource();
  tapSrc.buffer = buffer;
  tapSrc.loop = true;
  tapSrc.connect(tapFilter);
  tapFilter.connect(tap);
  tap.connect(master);
  tapSrc.start();

  const drainFilter = ctx.createBiquadFilter();
  drainFilter.type = 'lowpass';
  drainFilter.frequency.value = 420;
  const drain = ctx.createGain();
  drain.gain.value = 0;
  const drainSrc = ctx.createBufferSource();
  drainSrc.buffer = buffer;
  drainSrc.loop = true;
  drainSrc.connect(drainFilter);
  drainFilter.connect(drain);
  drain.connect(master);
  drainSrc.start();

  const splash = ctx.createGain();
  splash.gain.value = 0;
  const splashSrc = ctx.createBufferSource();
  splashSrc.buffer = buffer;
  splashSrc.loop = true;
  splashSrc.connect(splash);
  splash.connect(master);
  splashSrc.start();

  return { ctx, master, tap, drain, splash, nodes: 9 };
}

function nowOf(ctx: AudioContext): number {
  return ctx.currentTime;
}

function ramp(gain: GainNode, ctx: AudioContext, value: number, sec: number): void {
  const t = nowOf(ctx);
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(gain.gain.value, t);
  gain.gain.linearRampToValueAtTime(value, t + Math.max(0.001, sec));
}

function snap(gain: GainNode, ctx: AudioContext, value: number): void {
  const t = nowOf(ctx);
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(value, t);
}

export type WorkshopAudioHandle = {
  prefs: () => WorkshopAudioPrefs;
  setEnabled: (enabled: boolean) => void;
  setVolume: (volume: number) => void;
  sync: (world: WorkshopAudioWorld) => void;
  cost: () => WorkshopAudioCost;
  dispose: () => void;
};

export function createWorkshopAudio(opts?: { contextFactory?: () => AudioContext }): WorkshopAudioHandle {
  let prefs = loadWorkshopAudioPrefs();
  let graph: AudioGraph | null = null;
  let lastSplashAt = -WORKSHOP_AUDIO_SPLASH_COOLDOWN_MS;
  let lastWorld: WorkshopAudioWorld = {
    tapOn: false, holeW: 0, splashImpulse: 0, paused: false, hidden: false,
  };

  const factory = opts?.contextFactory ?? (() => new AudioContext());

  const audible = () => prefs.enabled && !lastWorld.paused && !lastWorld.hidden;

  const ensureGraph = (): AudioGraph | null => {
    if (!prefs.enabled) return null;
    if (graph) return graph;
    if (typeof AudioContext === 'undefined' && !opts?.contextFactory) return null;
    try {
      graph = buildGraph(factory());
    } catch {
      graph = null;
      return null;
    }
    return graph;
  };

  const applyGains = (immediateMute: boolean) => {
    const g = graph;
    if (!g) return;
    const live = audible();
    const vol = clampAudioVolume(prefs.volume);
    if (immediateMute || !live) {
      snap(g.master, g.ctx, 0);
      snap(g.tap, g.ctx, 0);
      snap(g.drain, g.ctx, 0);
      return;
    }
    ramp(g.master, g.ctx, vol, WORKSHOP_AUDIO_FADE_SEC);
    ramp(g.tap, g.ctx, lastWorld.tapOn ? 0.22 : 0, WORKSHOP_AUDIO_FADE_SEC);
    ramp(g.drain, g.ctx, drainLevel(lastWorld.holeW) * 0.16, WORKSHOP_AUDIO_FADE_SEC);
  };

  const suspendIfSilent = () => {
    const g = graph;
    if (!g) return;
    if (!audible() && g.ctx.state === 'running') void g.ctx.suspend();
  };

  const resumeIfNeeded = () => {
    const g = ensureGraph();
    if (!g || !audible()) return;
    if (g.ctx.state === 'suspended') void g.ctx.resume();
  };

  const handle: WorkshopAudioHandle = {
    prefs: () => ({ enabled: prefs.enabled, volume: clampAudioVolume(prefs.volume) }),
    setEnabled: enabled => {
      prefs = { ...prefs, enabled: enabled === true };
      saveWorkshopAudioPrefs(prefs);
      if (!prefs.enabled) {
        applyGains(true);
        suspendIfSilent();
        return;
      }
      resumeIfNeeded();
      applyGains(false);
    },
    setVolume: volume => {
      prefs = { ...prefs, volume: clampAudioVolume(volume) };
      saveWorkshopAudioPrefs(prefs);
      applyGains(false);
    },
    sync: world => {
      lastWorld = world;
      if (!prefs.enabled) return;
      resumeIfNeeded();
      applyGains(false);
      const g = graph;
      if (g && audible() && shouldSplash(world.splashImpulse, lastSplashAt, performance.now())) {
        lastSplashAt = performance.now();
        const peak = Math.min(0.28, 0.08 + world.splashImpulse / 400);
        const t = nowOf(g.ctx);
        g.splash.gain.cancelScheduledValues(t);
        g.splash.gain.setValueAtTime(peak, t);
        g.splash.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      }
      if (!audible()) suspendIfSilent();
    },
    cost: () => ({
      context: !!graph,
      nodes: graph?.nodes ?? 0,
      state: graph?.ctx.state ?? 'closed',
      enabled: prefs.enabled,
    }),
    dispose: () => {
      if (!graph) return;
      try {
        snap(graph.master, graph.ctx, 0);
        void graph.ctx.close();
      } catch { /* already closed */ }
      graph = null;
    },
  };
  return handle;
}
