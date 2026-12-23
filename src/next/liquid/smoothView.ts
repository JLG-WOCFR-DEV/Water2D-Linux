/**
 * A fluid view over heavy water. Where the card cannot simulate and draw within a refresh, a picture used to wait for up
 * to four quanta: the camera moved at 20 pictures a second. Here the water pays: it is drawn after fewer quanta, and
 * while the camera moves a batch is worked in pieces over several pictures, each drawn at once from the last finished
 * water. The scene plays slower than the clock; what it computes is unchanged (apic/stepQueue.ts).
 *
 * This class holds the decisions, from measured durations only; the runtime encodes and submits.
 */
const REFRESH_MS = 1000 / 60;
/** Given to the card in one refresh; the rest is the page's own drawing and a late start. */
export const FRAME_BUDGET_MS = 15.8;
/** With a still camera the water is drawn at least this often, if the card can: about 30 pictures a second. */
const STILL_PICTURE_MS = 2 * REFRESH_MS;
/** With a moving one, a batch is spread over at most this many pictures, if the card can. */
const MOVING_PICTURES = 3;
/** Refreshes seen before deciding: half a second. */
const WINDOW = 30;
/** Mean interval of a window that fails 60 pictures a second. */
const SLOW_INTERVAL_MS = 1.12 * REFRESH_MS;
/** The whole scene in real time costs less than this per refresh: back to the ordinary loop. */
const EASY_LOAD_MS = 14;
const EASY_WINDOWS = 4;
/** Above the first, a moving camera takes the batches in pieces; below the second, whole again: it would gain nothing. */
const PIECES_LOAD_MS = 21;
const WHOLE_LOAD_MS = 18.5;
/** Longer: a hidden tab or a stopped page, not a slow picture. */
const GAP_MS = 250;
const LEARN = 0.2;
/** What the pixels may cost: a still picture is looked at, a moving one gives way to the water. */
const STILL_VIEW_MS = 11;
const MOVING_VIEW_MS = 6.5;

/** A picture with new water, a view of the last one, and an ordinary picture with its simulation. */
export type ViewKind = 'full' | 'held' | 'whole';

export class SmoothView {
  private on = false;
  private inPieces = false;
  private costs = new Map<string, number>();
  /** For a piece never measured: its share of a quantum, first guessed from the whole pictures. */
  private pieceGuess = 1;
  private quantumMs = 0;
  private intervals: number[] = [];
  private busy: number[] = [];
  private easy = 0;

  get active(): boolean {
    return this.on;
  }
  /** Whether a moving camera is worth cutting the batches: not when a refresh nearly holds the whole scene. */
  get cuts(): boolean {
    return this.inPieces;
  }
  get measured(): { quantumMs: number; fullMs: number; heldMs: number } {
    return { quantumMs: this.quantumMs, fullMs: this.viewMs('full'), heldMs: this.viewMs('held') };
  }

  /** One picture's interval on the display, with the simulated quanta owed per refresh; may switch the mode. */
  sample(intervalMs: number, quantaPerRefresh: number): void {
    if (!(intervalMs > 0) || intervalMs > GAP_MS) {
      this.intervals = [];
      return;
    }
    this.intervals.push(intervalMs);
    if (this.intervals.length < WINDOW) return;
    const mean = average(this.intervals);
    this.intervals = [];
    if (!this.on) {
      // A slow page over an idle card (the interface, another tab) is not the water's fault.
      this.on = mean > SLOW_INTERVAL_MS && average(this.busy) > FRAME_BUDGET_MS;
      this.easy = 0;
      if (this.on) this.pieceGuess = Math.max(0.1, average(this.busy) / 60);
      return;
    }
    if (!this.quantumMs) return;
    const load = this.quantumMs * quantaPerRefresh + this.viewMs('full');
    this.inPieces = load > (this.inPieces ? WHOLE_LOAD_MS : PIECES_LOAD_MS);
    this.easy = load < EASY_LOAD_MS ? this.easy + 1 : 0;
    if (this.easy >= EASY_WINDOWS) {
      this.on = this.inPieces = false;
      this.busy = [];
    }
  }

  /** The card's time for a run of pieces and views; its error is shared between them, in proportion. */
  observe(kinds: readonly string[], ms: number): void {
    const whole = kinds.filter((kind) => kind === 'whole').length;
    if (whole || !kinds.length) {
      if (whole === kinds.length) this.busy.push(...kinds.map(() => ms / whole));
      while (this.busy.length > WINDOW) this.busy.shift();
      return;
    }
    const fresh = kinds.some((kind) => !this.costs.has(kind)),
      ratio = ms / Math.max(0.01, this.cost(kinds)),
      // Another program on the card doubles a duration now and then: it moves what is known by a fifth at most.
      change = fresh
        ? Math.min(4, Math.max(0.25, ratio))
        : 1 + LEARN * (Math.min(2, Math.max(0.25, ratio)) - 1);
    for (const kind of new Set(kinds)) this.costs.set(kind, this.pieceMs(kind) * change);
  }
  /** Called with all the pieces of a batch, before they are sent. */
  noteBatch(kinds: readonly string[], quanta: number): void {
    if (quanta > 0) this.quantumMs = this.cost(kinds) / quanta;
  }

  cost(kinds: readonly string[]): number {
    return kinds.reduce((sum, kind) => sum + this.pieceMs(kind), 0);
  }
  viewMs(kind: ViewKind): number {
    // Until a held view is measured, it is taken for a full one: dearer.
    return this.costs.get(kind) ?? this.costs.get('full') ?? VIEW_GUESS_MS;
  }
  /**
   * The interval to give the adaptive resolution (dynamicScale.ts) in place of the display's: heavy water is late
   * whatever the pixels, and would be drawn at the lowest scale for nothing. A refresh here is a view that costs its share.
   */
  pixelIntervalMs(moving: boolean): number {
    return moving
      ? (REFRESH_MS * this.viewMs('held')) / MOVING_VIEW_MS
      : (REFRESH_MS * this.viewMs('full')) / STILL_VIEW_MS;
  }
  /** How many of the waiting pieces fit in `budgetMs`; one at least, or a long piece would never be sent. */
  fit(kinds: readonly string[], budgetMs: number): number {
    let sum = 0,
      count = 0;
    for (const kind of kinds) {
      sum += this.pieceMs(kind);
      if (sum > budgetMs && count > 0) break;
      count++;
      if (sum > budgetMs) break;
    }
    return count;
  }
  /** Quanta of the next batch, of the `owed` ones. */
  batch(owed: number, moving: boolean): number {
    if (owed < 1) return 0;
    if (!this.quantumMs) return 1; // to be measured
    const full = this.viewMs('full'),
      held = this.viewMs('held'),
      room = moving ? MOVING_PICTURES * (FRAME_BUDGET_MS - held) - (full - held) : STILL_PICTURE_MS - full;
    return Math.min(owed, Math.max(1, Math.floor(room / this.quantumMs)));
  }

  private pieceMs(kind: string): number {
    return this.costs.get(kind) ?? (kind === 'full' || kind === 'held' ? this.viewMs(kind) : this.pieceGuess);
  }
}
const VIEW_GUESS_MS = 7;

const average = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

/** Closer than this, two ends were seen by the browser in one look: their durations are only known together. */
const SAME_LOOK_MS = 0.3;

/** The card's time for each submission, from the moments they are reported done: it works on one at a time, in order. */
export class SubmissionClock {
  private lastDone = -Infinity;
  private seen: { kinds: string[]; ms: number } | null = null;
  constructor(
    private readonly done: () => Promise<unknown>,
    private readonly report: (kinds: readonly string[], ms: number) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}
  /** Call right after a submission, with what it holds. */
  measure(kinds: readonly string[]): void {
    const submitted = this.now();
    void this.done().then(
      () => {
        const at = this.now(),
          ms = at - Math.max(submitted, this.lastDone),
          together = at - this.lastDone < SAME_LOOK_MS;
        this.lastDone = at;
        if (this.seen && together) {
          this.seen.kinds.push(...kinds);
          this.seen.ms += ms;
          return;
        }
        if (this.seen) this.report(this.seen.kinds, this.seen.ms);
        this.seen = { kinds: [...kinds], ms };
      },
      () => {},
    );
  }
}
