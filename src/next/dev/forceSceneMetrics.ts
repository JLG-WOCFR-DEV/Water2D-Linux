/** Unwrap successive angles; samples must be less than half a turn apart. Signed accumulated revolutions. */
export function accumulatedRevolutions(angles: readonly number[]): number {
  let radians = 0;
  for (let i = 1; i < angles.length; i++)
    radians += Math.atan2(Math.sin(angles[i] - angles[i - 1]), Math.cos(angles[i] - angles[i - 1]));
  return radians / (2 * Math.PI);
}
