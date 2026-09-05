export function duckSurfaceDistance(point: readonly number[], radius: number): number;
/** La direction doit être normalisée, comme dans le shader. */
export function traceDuckSurface(
  origin: readonly number[], direction: readonly number[], radius: number, maxSteps: number,
): { distance: number; steps: number } | null;
