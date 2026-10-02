export const PHYSICS_TICK_SECONDS = 1 / 60;
export const MAX_CATCH_UP_TICKS = 4;
const EPSILON = 1e-9;

/** Temps simulé, indépendant de la cadence d’affichage. Échelle 1 : temps mural. */
export class FixedStepClock {
  private lastTime: number | null = null;
  private running = true;
  private pending = 0;
  private active = 0;
  private scheduled = 0;
  private overload = 0;
  private suspended = 0;

  update(nowMs: number, running: boolean, timeScale = 1): void {
    if (!Number.isFinite(timeScale) || timeScale <= 0 || timeScale > 1) throw new Error('échelle de temps invalide');
    if (!Number.isFinite(nowMs) || (this.lastTime !== null && nowMs < this.lastTime)) throw new Error('horodatage physique invalide');
    const dt = this.lastTime === null ? 0 : (nowMs - this.lastTime) / 1000;
    this.lastTime = nowMs;
    const simulated = dt * timeScale;
    if (this.running) {
      this.active += simulated;
      this.pending += simulated;
      const excess = Math.max(0, this.pending - MAX_CATCH_UP_TICKS * PHYSICS_TICK_SECONDS);
      this.overload += excess;
      this.pending -= excess;
    }
    this.running = running;
    if (!running) { this.suspended += this.pending; this.pending = 0; }
  }

  /** Hold an unadmitted batch without consuming ticks or accumulating its wall time. */
  hold(nowMs: number): void {
    if (!Number.isFinite(nowMs) || (this.lastTime !== null && nowMs < this.lastTime)) throw new Error('horodatage physique invalide');
    this.lastTime = nowMs;
    this.running = false;
  }

  /** Un pas demandé à la main, pendant la pause. Le pas reste PHYSICS_TICK_SECONDS. */
  commitTick(): void {
    this.active += PHYSICS_TICK_SECONDS;
    this.scheduled += PHYSICS_TICK_SECONDS;
  }

  take(nowMs: number, running: boolean, ready: boolean, maxTicks = MAX_CATCH_UP_TICKS, timeScale = 1): number {
    if (!Number.isInteger(maxTicks) || maxTicks < 1 || maxTicks > MAX_CATCH_UP_TICKS) {
      throw new Error('plafond de ticks invalide');
    }
    this.update(nowMs, running, timeScale);
    if (!running || !ready) return 0;
    const ticks = Math.min(maxTicks, Math.floor((this.pending + EPSILON) / PHYSICS_TICK_SECONDS));
    this.pending = Math.max(0, this.pending - ticks * PHYSICS_TICK_SECONDS);
    this.scheduled += ticks * PHYSICS_TICK_SECONDS;
    return ticks;
  }

  snapshot() {
    return { tickSeconds: PHYSICS_TICK_SECONDS, maxTicksPerBatch: MAX_CATCH_UP_TICKS,
      activeSeconds: this.active, scheduledSeconds: this.scheduled, pendingSeconds: this.pending,
      droppedSeconds: this.overload + this.suspended, overloadSeconds: this.overload, suspensionSeconds: this.suspended };
  }
}

export interface PhysicsTickHost {
  solve(dt: number, prepareRender: boolean): void;
  syncTelemetry(): Promise<void>;
  guide(dt: number): void;
  checkAlive(): void;
}

/** Fixed physical order, including feedback publication before the next tick. */
export class PhysicsTicks {
  completedTicks = 0;
  async advance(ticks: number, substeps: number, host: PhysicsTickHost): Promise<void> {
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > MAX_CATCH_UP_TICKS
        || !Number.isInteger(substeps) || substeps < 1 || substeps > 8) throw new Error('lot physique invalide');
    for (let i = 0; i < ticks; i++) {
      host.checkAlive();
      for (let s = 0; s < substeps; s++) host.solve(PHYSICS_TICK_SECONDS / substeps, s === substeps - 1);
      host.guide(PHYSICS_TICK_SECONDS);
      this.completedTicks++;
      if (this.completedTicks % 4 === 0) {
        await host.syncTelemetry();
        host.checkAlive();
      }
    }
  }
  get elapsedSeconds() { return this.completedTicks * PHYSICS_TICK_SECONDS; }
}
