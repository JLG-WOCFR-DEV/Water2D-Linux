import { MAX_CATCH_UP_TICKS, PHYSICS_TICK_SECONDS } from './fixedStepClock';
import type { PointerGestureReason3D } from './cameraInput3d';

export function finishStirGesture3D(command: StirCommand3D, reason: PointerGestureReason3D): void {
  if (reason === 'pointerup') command.release();
  else command.abort();
}

export const STIR_PIXEL_GAIN_3D = 8;
export const STIR_SHADER_GAIN_PBF = 14;
export const STIR_IMPULSE_TOLERANCE = 0.02;
export const STIR_POSITION_TOLERANCE = 0.08;

export interface StirPose3D {
  ro: [number, number, number];
  rd: [number, number, number];
  force: number;
}

export interface StirMouse3D {
  on: boolean;
  force: number;
  ro: [number, number, number];
  rd: [number, number, number];
  mv: [number, number, number];
}

export interface StirTick3D {
  mv: [number, number, number];
  force: number;
  impulse: [number, number, number];
  pixelDelta: number;
  pose: StirPose3D;
  active: boolean;
}

export type TimedStirKind3D = 'begin' | 'move' | 'release' | 'abort';

export interface TimedStirEvent3D {
  timeMs: number;
  dx: number;
  dy: number;
  type: TimedStirKind3D;
}

function copy3(v: readonly number[]): [number, number, number] {
  return [v[0], v[1], v[2]];
}

function hypot3(v: readonly number[]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function stirWorldDelta3D(
  dx: number,
  dy: number,
  right: readonly number[],
  up: readonly number[],
): [number, number, number] {
  if (![dx, dy, ...right, ...up].every(Number.isFinite)) throw new Error('déplacement d’agitation invalide');
  const k = STIR_PIXEL_GAIN_3D;
  return [
    right[0] * dx * k + up[0] * -dy * k,
    right[1] * dx * k + up[1] * -dy * k,
    right[2] * dx * k + up[2] * -dy * k,
  ];
}

export function applyStirCommand3D(mouse: StirMouse3D, sample: StirTick3D, strength = 1): void {
  mouse.mv = copy3(sample.mv);
  mouse.force = sample.force * Math.min(2, Math.max(0, Number.isFinite(strength) ? strength : 1));
  mouse.on = mouse.force > 0.01;
  mouse.ro = copy3(sample.pose.ro);
  mouse.rd = copy3(sample.pose.rd);
}

export function heightfieldStirFromTick3D(sample: StirTick3D, strength = 1, radius?: number): { radius: number; strength: number } | null {
  if (sample.force < 1 || sample.pixelDelta <= 1e-6) return null;
  return {
    radius: radius ?? 14 + Math.min(18, sample.pixelDelta * 0.5),
    strength: Math.min(55, sample.pixelDelta * 1.8) * Math.min(2, Math.max(0, Number.isFinite(strength) ? strength : 1)),
  };
}

/** Accumulateur de geste : les événements ajoutent, le tick R7a consomme. */
export class StirCommand3D {
  private pending: [number, number, number] = [0, 0, 0];
  private pendingPixels = 0;
  private live = false;
  private releasePending = false;
  private pose: StirPose3D = { ro: [0, 0, 0], rd: [0, 1, 0], force: 0 };
  private cachedTickId: number | null = null;
  private cached: StirTick3D | null = null;
  integratedImpulse: [number, number, number] = [0, 0, 0];
  integratedPixels = 0;

  resetIntegrals(): void {
    this.integratedImpulse = [0, 0, 0];
    this.integratedPixels = 0;
  }

  get isLive(): boolean { return this.live; }

  poseSnapshot(): StirPose3D {
    return { ro: copy3(this.pose.ro), rd: copy3(this.pose.rd), force: this.pose.force };
  }

  setPose(pose: StirPose3D): void {
    if (![...pose.ro, ...pose.rd, pose.force].every(Number.isFinite)) throw new Error('pose d’agitation invalide');
    this.pose = { ro: copy3(pose.ro), rd: copy3(pose.rd), force: pose.force };
  }

  begin(): void {
    this.live = true;
    this.releasePending = false;
    this.pose = { ...this.pose, force: 1 };
  }

  addWorldDelta(delta: readonly number[], pixels: number): void {
    if (!this.live) return;
    if (![...delta, pixels].every(Number.isFinite) || pixels < 0) throw new Error('delta d’agitation invalide');
    this.pending[0] += delta[0];
    this.pending[1] += delta[1];
    this.pending[2] += delta[2];
    this.pendingPixels += pixels;
    this.cachedTickId = null;
  }

  addPixelDelta(dx: number, dy: number, right: readonly number[], up: readonly number[]): void {
    this.addWorldDelta(stirWorldDelta3D(dx, dy, right, up), Math.hypot(dx, dy));
  }

  /** Reliquat autorisé au tick suivant, puis arrêt. */
  release(): void {
    this.live = false;
    this.releasePending = this.hasPending();
    this.pose = { ...this.pose, force: 0 };
    this.cachedTickId = null;
  }

  /** Perte de focus, masquage, pause : rien n’est dumpé à la reprise. */
  abort(): void {
    this.live = false;
    this.releasePending = false;
    this.pending = [0, 0, 0];
    this.pendingPixels = 0;
    this.pose = { ...this.pose, force: 0 };
    this.cachedTickId = null;
  }

  consume(dt: number, tickId: number): StirTick3D {
    if (!Number.isFinite(dt) || dt <= 0 || dt > MAX_CATCH_UP_TICKS * PHYSICS_TICK_SECONDS + 1e-9) {
      throw new Error('pas d’agitation invalide');
    }
    if (!Number.isInteger(tickId) || tickId < 0) throw new Error('tick d’agitation invalide');
    if (this.cachedTickId === tickId && this.cached) return this.cached;
    const leftover = this.releasePending && this.hasPending();
    const applying = this.live || leftover;
    const force = applying ? 1 : this.pose.force;
    const mv: [number, number, number] = [this.pending[0] / dt, this.pending[1] / dt, this.pending[2] / dt];
    const impulse: [number, number, number] = [
      this.pending[0] * force,
      this.pending[1] * force,
      this.pending[2] * force,
    ];
    const sample: StirTick3D = {
      mv,
      force,
      impulse,
      pixelDelta: this.pendingPixels,
      pose: { ro: copy3(this.pose.ro), rd: copy3(this.pose.rd), force },
      active: applying,
    };
    this.integratedImpulse[0] += impulse[0];
    this.integratedImpulse[1] += impulse[1];
    this.integratedImpulse[2] += impulse[2];
    this.integratedPixels += this.pendingPixels;
    this.pending = [0, 0, 0];
    this.pendingPixels = 0;
    if (this.releasePending) this.releasePending = false;
    this.cachedTickId = tickId;
    this.cached = sample;
    return sample;
  }

  private hasPending(): boolean {
    return hypot3(this.pending) > 1e-12 || this.pendingPixels > 1e-12;
  }
}

export function linearStirEvents3D(durationS: number, pixels: number, eventHz: number): TimedStirEvent3D[] {
  if (!(durationS > 0) || !(pixels >= 0) || !(eventHz > 0)) throw new Error('trajet d’agitation invalide');
  const n = Math.max(1, Math.round(durationS * eventHz));
  const events: TimedStirEvent3D[] = [{ timeMs: 0, dx: 0, dy: 0, type: 'begin' }];
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const x = pixels * (i / n);
    events.push({ timeMs: (i / n) * durationS * 1000, dx: x - prev, dy: 0, type: 'move' });
    prev = x;
  }
  events.push({ timeMs: durationS * 1000, dx: 0, dy: 0, type: 'release' });
  return events;
}

export function bunchedStirEvents3D(durationS: number, pixels: number, eventHz: number): TimedStirEvent3D[] {
  const even = linearStirEvents3D(durationS, pixels, eventHz);
  const period = 1000 / eventHz;
  return even.map((event, index) => {
    if (event.type !== 'move') return event;
    const window = Math.floor((index - 1) / 2);
    const bunched = window * period * 2 + period * 1.8;
    return { ...event, timeMs: Math.min(durationS * 1000, bunched) };
  });
}

export function integrateFreeParticle3D(samples: StirTick3D[], dt: number): { vel: [number, number, number]; pos: [number, number, number] } {
  const vel: [number, number, number] = [0, 0, 0];
  const pos: [number, number, number] = [0, 0, 0];
  const k = STIR_SHADER_GAIN_PBF;
  for (const sample of samples) {
    vel[0] += sample.mv[0] * dt * k * sample.force;
    vel[1] += sample.mv[1] * dt * k * sample.force;
    vel[2] += sample.mv[2] * dt * k * sample.force;
    pos[0] += vel[0] * dt;
    pos[1] += vel[1] * dt;
    pos[2] += vel[2] * dt;
  }
  return { vel, pos };
}

export function driveStirCommand3D(
  events: TimedStirEvent3D[],
  options: {
    tickSeconds?: number;
    right?: readonly number[];
    up?: readonly number[];
    paused?: (timeMs: number) => boolean;
  } = {},
): { samples: StirTick3D[]; impulse: [number, number, number]; pixels: number; particle: ReturnType<typeof integrateFreeParticle3D> } {
  const dt = options.tickSeconds ?? PHYSICS_TICK_SECONDS;
  const right = options.right ?? [1, 0, 0];
  const up = options.up ?? [0, 1, 0];
  const paused = options.paused ?? (() => false);
  const stir = new StirCommand3D();
  stir.setPose({ ro: [0, 220, 420], rd: [0, -0.4, -1], force: 0 });
  const ordered = [...events].sort((a, b) => a.timeMs - b.timeMs);
  const lastEvent = ordered[ordered.length - 1]?.timeMs ?? 0;
  const until = lastEvent + dt * 1000 * 2;
  const samples: StirTick3D[] = [];
  let index = 0;
  let tickId = 0;
  for (let timeMs = dt * 1000; timeMs <= until + 1e-9; timeMs += dt * 1000) {
    while (index < ordered.length && ordered[index].timeMs <= timeMs + 1e-9) {
      const event = ordered[index++];
      if (paused(event.timeMs) && event.type !== 'abort') continue;
      if (event.type === 'begin') stir.begin();
      else if (event.type === 'abort') stir.abort();
      else if (event.type === 'release') stir.release();
      else if (!paused(event.timeMs)) stir.addPixelDelta(event.dx, event.dy, right, up);
    }
    if (paused(timeMs)) continue;
    samples.push(stir.consume(dt, tickId++));
  }
  return {
    samples,
    impulse: copy3(stir.integratedImpulse),
    pixels: stir.integratedPixels,
    particle: integrateFreeParticle3D(samples, dt),
  };
}
