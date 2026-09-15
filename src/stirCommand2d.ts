import { MAX_CATCH_UP_TICKS, PHYSICS_TICK_SECONDS } from './fixedStepClock';

/** Gain CPU/GPU 2D : `vx += mouse.vx * fall * dt * 10` (sim.ts / wgslComp). */
export const STIR_SHADER_GAIN_2D = 10;
export const STIR_IMPULSE_TOLERANCE = 0.02;
export const STIR_POSITION_TOLERANCE = 0.08;

export interface StirPose2D {
  x: number;
  y: number;
  radius: number;
  force: number;
}

export interface StirMouse2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
}

export interface StirTick2D {
  vx: number;
  vy: number;
  force: number;
  impulse: [number, number];
  worldDelta: [number, number];
  pathLength: number;
  pose: StirPose2D;
  active: boolean;
}

export type TimedStirKind2D = 'begin' | 'move' | 'release' | 'abort';

export interface TimedStirEvent2D {
  timeMs: number;
  dx: number;
  dy: number;
  type: TimedStirKind2D;
}

function copyPose(pose: StirPose2D): StirPose2D {
  return { x: pose.x, y: pose.y, radius: pose.radius, force: pose.force };
}

export function applyStirCommand2D(mouse: StirMouse2D, sample: StirTick2D, strength = 1): void {
  const gain = Math.min(2, Math.max(0, Number.isFinite(strength) ? strength : 1));
  mouse.x = sample.pose.x;
  mouse.y = sample.pose.y;
  mouse.vx = sample.vx * gain;
  mouse.vy = sample.vy * gain;
  mouse.active = sample.active && gain > 0;
}

/** Accumulateur 2D : les événements ajoutent un delta monde, le tick consomme une fois. */
export class StirCommand2D {
  private pending: [number, number] = [0, 0];
  private pendingPath = 0;
  private live = false;
  private releasePending = false;
  private pose: StirPose2D = { x: 0, y: 0, radius: 62, force: 0 };
  private cachedTickId: number | null = null;
  private cached: StirTick2D | null = null;
  integratedImpulse: [number, number] = [0, 0];
  integratedPath = 0;

  resetIntegrals(): void {
    this.integratedImpulse = [0, 0];
    this.integratedPath = 0;
  }

  get isLive(): boolean { return this.live; }

  poseSnapshot(): StirPose2D {
    return copyPose(this.pose);
  }

  setPose(pose: StirPose2D): void {
    if (![pose.x, pose.y, pose.radius, pose.force].every(Number.isFinite) || pose.radius <= 0) {
      throw new Error('pose d’agitation 2D invalide');
    }
    this.pose = copyPose(pose);
  }

  begin(): void {
    this.live = true;
    this.releasePending = false;
    this.pose = { ...this.pose, force: 1 };
  }

  addWorldDelta(delta: readonly number[], path = Math.hypot(delta[0], delta[1])): void {
    if (!this.live) return;
    if (![...delta, path].every(Number.isFinite) || delta.length < 2 || path < 0) {
      throw new Error('delta d’agitation 2D invalide');
    }
    this.pending[0] += delta[0];
    this.pending[1] += delta[1];
    this.pendingPath += path;
    this.cachedTickId = null;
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
    this.pending = [0, 0];
    this.pendingPath = 0;
    this.pose = { ...this.pose, force: 0 };
    this.cachedTickId = null;
  }

  consume(dt: number, tickId: number): StirTick2D {
    if (!Number.isFinite(dt) || dt <= 0 || dt > MAX_CATCH_UP_TICKS * PHYSICS_TICK_SECONDS + 1e-9) {
      throw new Error('pas d’agitation 2D invalide');
    }
    if (!Number.isInteger(tickId) || tickId < 0) throw new Error('tick d’agitation 2D invalide');
    if (this.cachedTickId === tickId && this.cached) return this.cached;
    const leftover = this.releasePending && this.hasPending();
    const applying = this.live || leftover;
    const force = applying ? 1 : this.pose.force;
    const vx = this.pending[0] / dt;
    const vy = this.pending[1] / dt;
    const impulse: [number, number] = [this.pending[0] * force, this.pending[1] * force];
    const sample: StirTick2D = {
      vx,
      vy,
      force,
      impulse,
      worldDelta: [this.pending[0], this.pending[1]],
      pathLength: this.pendingPath,
      pose: { ...copyPose(this.pose), force },
      active: applying,
    };
    this.integratedImpulse[0] += impulse[0];
    this.integratedImpulse[1] += impulse[1];
    this.integratedPath += this.pendingPath;
    this.pending = [0, 0];
    this.pendingPath = 0;
    if (this.releasePending) this.releasePending = false;
    this.cachedTickId = tickId;
    this.cached = sample;
    return sample;
  }

  private hasPending(): boolean {
    return Math.hypot(this.pending[0], this.pending[1]) > 1e-12 || this.pendingPath > 1e-12;
  }
}

export function linearStirEvents2D(durationS: number, world: number, eventHz: number): TimedStirEvent2D[] {
  if (!(durationS > 0) || !(world >= 0) || !(eventHz > 0)) throw new Error('trajet d’agitation 2D invalide');
  const n = Math.max(1, Math.round(durationS * eventHz));
  const events: TimedStirEvent2D[] = [{ timeMs: 0, dx: 0, dy: 0, type: 'begin' }];
  let prev = 0;
  for (let i = 1; i <= n; i++) {
    const x = world * (i / n);
    events.push({ timeMs: (i / n) * durationS * 1000, dx: x - prev, dy: 0, type: 'move' });
    prev = x;
  }
  events.push({ timeMs: durationS * 1000, dx: 0, dy: 0, type: 'release' });
  return events;
}

export function bunchedStirEvents2D(durationS: number, world: number, eventHz: number): TimedStirEvent2D[] {
  const even = linearStirEvents2D(durationS, world, eventHz);
  const period = 1000 / eventHz;
  return even.map((event, index) => {
    if (event.type !== 'move') return event;
    const window = Math.floor((index - 1) / 2);
    const bunched = window * period * 2 + period * 1.8;
    return { ...event, timeMs: Math.min(durationS * 1000, bunched) };
  });
}

export function integrateFreeParticle2D(
  samples: StirTick2D[],
  dt: number,
): { vel: [number, number]; pos: [number, number] } {
  const vel: [number, number] = [0, 0];
  const pos: [number, number] = [0, 0];
  const k = STIR_SHADER_GAIN_2D;
  for (const sample of samples) {
    vel[0] += sample.vx * dt * k * sample.force;
    vel[1] += sample.vy * dt * k * sample.force;
    pos[0] += vel[0] * dt;
    pos[1] += vel[1] * dt;
  }
  return { vel, pos };
}

export function driveStirCommand2D(
  events: TimedStirEvent2D[],
  options: {
    tickSeconds?: number;
    paused?: (timeMs: number) => boolean;
  } = {},
): {
  samples: StirTick2D[];
  impulse: [number, number];
  path: number;
  particle: ReturnType<typeof integrateFreeParticle2D>;
} {
  const dt = options.tickSeconds ?? PHYSICS_TICK_SECONDS;
  const paused = options.paused ?? (() => false);
  const stir = new StirCommand2D();
  stir.setPose({ x: 400, y: 240, radius: 62, force: 0 });
  const ordered = [...events].sort((a, b) => a.timeMs - b.timeMs);
  const lastEvent = ordered[ordered.length - 1]?.timeMs ?? 0;
  const until = lastEvent + dt * 1000 * 2;
  const samples: StirTick2D[] = [];
  let index = 0;
  let tickId = 0;
  for (let timeMs = dt * 1000; timeMs <= until + 1e-9; timeMs += dt * 1000) {
    while (index < ordered.length && ordered[index].timeMs <= timeMs + 1e-9) {
      const event = ordered[index++];
      if (paused(event.timeMs) && event.type !== 'abort') continue;
      if (event.type === 'begin') stir.begin();
      else if (event.type === 'abort') stir.abort();
      else if (event.type === 'release') stir.release();
      else if (!paused(event.timeMs)) stir.addWorldDelta([event.dx, event.dy]);
    }
    if (paused(timeMs)) continue;
    samples.push(stir.consume(dt, tickId++));
  }
  return {
    samples,
    impulse: [stir.integratedImpulse[0], stir.integratedImpulse[1]],
    path: stir.integratedPath,
    particle: integrateFreeParticle2D(samples, dt),
  };
}
