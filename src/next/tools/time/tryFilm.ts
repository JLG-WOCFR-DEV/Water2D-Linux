// Lot 7: the film of the last two tries, on the simulated clock. Time going back (a rewind, « Recommencer ») starts a new
// try: the film made until then is the previous one, to be watched beside what is played now, at the same instants.
export interface FilmFrame<T> {
  readonly seconds: number;
  /** Null while it is being compressed. */
  image: T | null;
}
/** Ten pictures per simulated second, two minutes at most (about ten kilobytes each). */
export const FILM_STEP_SECONDS = 0.1;
const FILM_MAX_FRAMES = 1200;
/** Shorter, what was played since the last return is the hand looking for its place, not a try. */
const TRY_SECONDS = 0.5;

export class TryFilm<T> {
  private frames: FilmFrame<T>[] = [];
  private before: FilmFrame<T>[] = [];
  private from = 0;
  private last = -Infinity;
  /** A frame to fill for this instant, or null when none is wanted. */
  record(seconds: number): FilmFrame<T> | null {
    if (seconds < this.last - 1e-6) this.branch(seconds);
    if (!this.frames.length) this.from = seconds;
    this.last = seconds;
    const latest = this.frames.at(-1);
    if (latest && seconds - latest.seconds < FILM_STEP_SECONDS - 1e-6) return null;
    if (this.frames.length >= FILM_MAX_FRAMES) return null;
    const frame: FilmFrame<T> = { seconds, image: null };
    this.frames.push(frame);
    return frame;
  }
  private branch(seconds: number): void {
    if (this.last - this.from >= TRY_SECONDS) this.before = this.frames;
    this.frames = this.frames.filter((frame) => frame.seconds < seconds - 1e-6);
    this.from = seconds;
  }
  get hasPrevious(): boolean {
    return this.before.length > 0;
  }
  /** The previous try at this instant, and whether the instant is before its first picture or after its last one. */
  previousAt(seconds: number): { frame: FilmFrame<T>; place: 'before' | 'during' | 'after' } | null {
    const { before } = this;
    if (!before.length) return null;
    if (seconds < before[0].seconds - 1e-6) return { frame: before[0], place: 'before' };
    let low = 0,
      high = before.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (before[middle].seconds <= seconds + 1e-6) low = middle;
      else high = middle - 1;
    }
    return {
      frame: before[low],
      place: seconds > before[before.length - 1].seconds + 2 * FILM_STEP_SECONDS ? 'after' : 'during',
    };
  }
}
