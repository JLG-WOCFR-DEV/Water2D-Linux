/** Bounded geometric CCD oracle for a zero-thickness, open-top tank. It finds
 * crossings of finite solid face rectangles over a whole particle segment,
 * including a crossing when just one endpoint is above the rim. */
import type { TankWallBox3d } from './mpmSharedFreeSpace3d';

export interface TankSweepHit3d {
  readonly axis: 0 | 1 | 2;
  readonly side: 'min' | 'max';
  readonly fraction: number;
  readonly point: readonly [number, number, number];
}

export function traceTankWallSegment3d(start: readonly number[],
  end: readonly number[], walls: TankWallBox3d): TankSweepHit3d[] {
  if (start.length !== 3 || end.length !== 3
    || [...start, ...end].some(value => !Number.isFinite(value))
    || !walls.openTop || [0, 1, 2].some(axis =>
      !Number.isFinite(walls.min[axis]) || !Number.isFinite(walls.max[axis])
      || walls.min[axis] >= walls.max[axis])) {
    throw new RangeError('Invalid open tank sweep geometry');
  }
  const hits: TankSweepHit3d[] = [];
  for (let axis = 0 as 0 | 1 | 2; axis < 3; axis = (axis + 1) as 0 | 1 | 2) {
    for (const side of ['min', 'max'] as const) {
      if (axis === 1 && side === 'max') continue;
      const face = walls[side][axis];
      const from = start[axis] - face, to = end[axis] - face;
      const withinFace = (point: readonly number[]) => [0, 1, 2].every(other =>
        other === axis || point[other] >= walls.min[other] - 1e-12
          && point[other] <= walls.max[other] + 1e-12);
      if (from === 0 && to !== 0 && withinFace(start))
        throw new RangeError('Tank sweep starts on an unresolved solid face');
      if (from === 0 || from * to > 0) continue;
      const fraction = (face - start[axis]) / (end[axis] - start[axis]);
      if (!(fraction > 0 && fraction <= 1)) continue;
      const point = start.map((value, index) =>
        value + fraction * (end[index] - value)) as [number, number, number];
      point[axis] = face;
      if (!withinFace(point)) continue;
      hits.push({ axis, side, fraction, point });
    }
  }
  return hits.sort((left, right) => left.fraction - right.fraction
    || left.axis - right.axis);
}

/** One-contact frictionless stop. A second face in the swept remainder is
 * rejected; a full contact solver must handle such corner configurations. */
export function stopAtFirstTankWall3d(input: {
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly dt: number;
  readonly mass: number;
  readonly walls: TankWallBox3d;
}): { readonly position: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly impulseOnFluid: readonly [number, number, number];
  readonly impulseOnWall: readonly [number, number, number];
  readonly hit: TankSweepHit3d | null } {
  const { start, end, dt, mass, walls } = input;
  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(mass) || mass <= 0)
    throw new RangeError('Invalid tank sweep time or mass');
  const before = start.map((value, axis) => (end[axis] - value) / dt) as
    [number, number, number];
  const hits = traceTankWallSegment3d(start, end, walls);
  if (!hits.length) return { position: [...end] as [number, number, number],
    velocity: before,
    impulseOnFluid: [0, 0, 0], impulseOnWall: [0, 0, 0], hit: null };
  if (hits.length > 1 && hits[1].fraction - hits[0].fraction < 1e-12)
    throw new RangeError('Simultaneous tank corner contact needs a contact solver');
  const hit = hits[0];
  const velocity = [...before] as [number, number, number];
  velocity[hit.axis] = 0;
  const position = hit.point.map((value, axis) => value
    + (1 - hit.fraction) * dt * velocity[axis]) as [number, number, number];
  // Keep the final position on the approach side of the idealized thin face.
  position[hit.axis] = hit.point[hit.axis] + Math.sign(start[hit.axis]
    - hit.point[hit.axis]) * 1e-9;
  const remainingStart = [...hit.point] as [number, number, number];
  remainingStart[hit.axis] = position[hit.axis];
  if (traceTankWallSegment3d(remainingStart, position, walls).length)
    throw new RangeError('Second tank contact needs a contact solver');
  const impulseOnFluid: [number, number, number] = [0, 0, 0];
  const impulseOnWall: [number, number, number] = [0, 0, 0];
  impulseOnFluid[hit.axis] = -mass * before[hit.axis];
  impulseOnWall[hit.axis] = -impulseOnFluid[hit.axis];
  return { position, velocity, impulseOnFluid, impulseOnWall, hit };
}
