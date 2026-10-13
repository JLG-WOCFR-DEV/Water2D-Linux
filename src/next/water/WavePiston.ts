import type { PistonBounds } from '../../waterPiston';

/** Preview drive: the full 20% / 1 Hz range needs at most 277 world units/s. */
export class WavePiston {
  private left = NaN;
  private origin = NaN;
  private right = NaN;
  private target = NaN;
  readonly speed = 300;
  reconcile(bounds: PistonBounds): void {
    if (!Number.isFinite(bounds.left) || !Number.isFinite(bounds.right) || bounds.right <= bounds.left) throw Error('Invalid wave vessel');
    if (Math.abs(bounds.left - this.left) < 1e-6 && Math.abs(bounds.right - this.right) < 1e-6) return;
    this.left = bounds.left; this.origin = this.right = this.target = bounds.right;
  }
  request(percent: number, bounds: PistonBounds): void {
    this.reconcile(bounds);
    if (!Number.isFinite(percent)) return;
    const cap = Math.max(0, Math.min(20, 100 * (1 - 140 / (this.origin - this.left))));
    this.target = this.origin - Math.min(Math.max(percent, 0), cap) * (this.origin - this.left) / 100;
  }
  advance(dt: number, bounds: PistonBounds): number {
    this.reconcile(bounds);
    if (!Number.isFinite(dt) || dt < 0 || dt > 1 / 30) throw Error('Invalid wave step');
    const delta = this.target - this.right;
    this.right += Math.sign(delta) * Math.min(Math.abs(delta), this.speed * dt);
    return this.right;
  }
  get percent(): number { return 100 * (this.origin - this.right) / (this.origin - this.left); }
}
