import type { HeightfieldSurface3D } from '../../heightfieldSurface3d';
import type { WaterPiston, PistonBounds } from '../../waterPiston';

/** One physical substep of the preview wall; no wall-clock input. */
export function stepWavePiston(piston: Pick<WaterPiston, 'request' | 'advance'>, bounds: PistonBounds, percent: number, dt: number,
  surface: Pick<HeightfieldSurface3D, 'minZ' | 'maxZ' | 'disturbWorld'>): number {
  piston.request(percent, bounds);
  const right = piston.advance(dt, bounds), travel = bounds.right - right;
  // Signed velocity increments integrate wall travel, rather than frame count.
  // Overlapping footprints cover the wall instead of making a central splash.
  if (Math.abs(travel) > 1e-6) for (let index = 0; index < 7; index++) {
    surface.disturbWorld({ x: right - 32, z: surface.minZ + (index + 0.5) * (surface.maxZ - surface.minZ) / 7,
      radius: 45, strength: travel * 1.2, source: 'scripted' });
  }
  return right;
}
