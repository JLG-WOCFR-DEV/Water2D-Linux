/**
 * P15 first launch: a three-gesture tour of the free workshop, each step done by doing it (stir the water, add an
 * object, change a force), then one line that points to the experiments. Once finished or skipped, never again on
 * this browser (`localStorage`; a private window simply shows it again).
 */
export const TOUR_STEPS = ['stir', 'object', 'force'] as const;
export type TourStep = (typeof TOUR_STEPS)[number];
export const TOUR_STORAGE_KEY = 'water2d.tour';

export interface TourFacts {
  /** The water has been stirred by hand at least once. */
  readonly stirred: boolean;
  /** At least one object is in the tank. */
  readonly objects: number;
  /** A force of the Forces menu is on (gravity, waves or a nozzle). */
  readonly forceOn: boolean;
}
/** The first step not yet done, or 'end' once the three are. Steps are taken in order: a later fact waits its turn. */
export function tourStep(facts: TourFacts, done: readonly TourStep[]): TourStep | 'end' {
  for (const step of TOUR_STEPS) {
    if (done.includes(step)) continue;
    const fulfilled = step === 'stir' ? facts.stirred : step === 'object' ? facts.objects > 0 : facts.forceOn;
    if (!fulfilled) return step;
  }
  return 'end';
}
/** Steps done so far, kept in order, the new ones appended when their fact appears. */
export function advanceTour(facts: TourFacts, done: readonly TourStep[]): TourStep[] {
  const next = [...done];
  for (const step of TOUR_STEPS) {
    if (next.includes(step)) continue;
    const fulfilled = step === 'stir' ? facts.stirred : step === 'object' ? facts.objects > 0 : facts.forceOn;
    if (!fulfilled) break;
    next.push(step);
  }
  return next;
}
export function readTourDone(): boolean {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}
export function writeTourDone(): void {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, 'done');
  } catch {
    /* private mode: the tour returns next time */
  }
}
