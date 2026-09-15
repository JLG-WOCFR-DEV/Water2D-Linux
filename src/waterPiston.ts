export interface PistonBounds { left: number; right: number }

/** A target, advanced by physical time only. Never spawns or translates fluid. */
export class WaterPiston {
  private left = NaN;
  private originRight = NaN;
  private right = NaN;
  private target = NaN;
  readonly speed = 60;

  reconcile(bounds: PistonBounds): void {
    if (!Number.isFinite(bounds.left) || !Number.isFinite(bounds.right) || bounds.right <= bounds.left) throw new Error('Bac invalide pour le piston');
    // A resize, import or scene reset establishes a new resting width.
    if (Math.abs(bounds.left - this.left) < 1e-6 && Math.abs(bounds.right - this.right) < 1e-6) return;
    this.left = bounds.left; this.originRight = this.right = this.target = bounds.right;
  }
  request(percent: number, bounds: PistonBounds): void {
    this.reconcile(bounds);
    if (!Number.isFinite(percent)) return;
    const width = this.originRight - this.left;
    this.target = this.originRight - Math.min(Math.max(percent, 0), this.maxPercent) * width / 100;
  }
  advance(dt: number, bounds: PistonBounds): number {
    this.reconcile(bounds);
    if (!Number.isFinite(dt) || dt < 0 || dt > 1 / 30) throw new Error('Pas de piston invalide');
    const delta = this.target - this.right;
    this.right += Math.sign(delta) * Math.min(Math.abs(delta), this.speed * dt);
    return this.right;
  }
  stop(): void { this.target = this.right; }
  get maxPercent(): number { return Math.max(0, Math.min(30, 100 * (1 - 140 / (this.originRight - this.left)))); }
  get percent(): number { return 100 * (this.originRight - this.right) / (this.originRight - this.left); }
  get targetPercent(): number { return 100 * (this.originRight - this.target) / (this.originRight - this.left); }
}

export function installPistonControls(options: {
  piston: WaterPiston;
  bounds: () => PistonBounds;
  paused: () => boolean;
  signal?: AbortSignal;
}): { sync: () => void } {
  const range = document.getElementById('fluidPiston') as HTMLInputElement;
  const output = document.getElementById('fluidPistonValue')!;
  const so = options.signal ? { signal: options.signal } : undefined;
  const sync = () => {
    options.piston.reconcile(options.bounds());
    if (options.paused()) options.piston.stop();
    range.disabled = options.paused();
    range.max = String(options.piston.maxPercent);
    range.value = String(options.piston.targetPercent);
    const actual = Math.round(options.piston.percent);
    const target = Math.round(options.piston.targetPercent);
    const text = actual === target ? `${actual} %` : `${actual} → ${target} %`;
    if (output.textContent !== text) output.textContent = text;
    range.setAttribute('aria-valuetext', `${target} % de compression${options.paused() ? ', en pause' : ''}`);
  };
  range.addEventListener('input', () => {
    if (!options.paused()) options.piston.request(Number(range.value), options.bounds());
    sync();
  }, so);
  const stop = () => { options.piston.stop(); sync(); };
  range.addEventListener('keydown', event => { if (event.key === 'Escape') stop(); }, so);
  range.addEventListener('pointercancel', stop, so);
  window.addEventListener('blur', stop, so);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, so);
  options.signal?.addEventListener('abort', () => { options.piston.stop(); range.disabled = true; }, { once: true });
  sync(); return { sync };
}
