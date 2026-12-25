/**
 * A fluid view over heavy water. Where the card cannot simulate and draw within a refresh, a picture used to wait for up
 * to four quanta: the camera moved at 20 pictures a second. Here the water pays: it is drawn after fewer quanta, and
 * while the camera moves a batch is worked in pieces over several pictures, each drawn at once from the last finished
 * water. The scene plays slower than the clock; what it computes is unchanged (apic/stepQueue.ts). It plays at one speed,
 * the one the card can keep while the camera moves too: water that slows down when one starts to turn is noticed.
 *
 * This class holds the decisions, from measured durations only; the runtime encodes and submits.
 */
export const REFRESH_MS = 1000 / 60;
/** Given to the card in one refresh; the rest is the page's own drawing and a late start. */
export const FRAME_BUDGET_MS = 15.8;
/**
 * What waits for the card when a picture has been sent: a refresh, and a little more. Without that lead it ran dry before
 * the next picture came: a fifth of its time was lost under a moving camera.
 */
export const QUEUE_MS = REFRESH_MS + 5;
/** Of a refresh, what the card really works on the scene. */
const USABLE_MS = 0.96 * REFRESH_MS;
/** Under a moving camera the pixels are traced this much larger: the eye forgives it, the water gets the time. */
export const MOVING_SCALE = 0.8;
/** Shares of a sharp picture's cost, for a view and a picture of a moving camera never measured yet. */
const HELD_SHARE = 0.55;
const TURNED_SHARE = 0.9;
/** The speed follows what it should be this slowly: no change of it is seen. */
const SPEED_SETTLES_MS = 1500;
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
/** And only if fewer pixels would not be enough: with a view at this share of its cost, the scene still misses the refresh. */
const COARSE_SHARE = 0.6;
const COARSE_PIECES_MS = 18;
const COARSE_WHOLE_MS = 17;
/** Longer: a hidden tab or a stopped page, not a slow picture. */
const GAP_MS = 250;
const LEARN = 0.2;
/**
 * Work that reaches an idle card lasts up to this much longer: it starts while its commands are still being read. Taken
 * for its cost, it would slow the water, which leaves the card more idle, and so on.
 */
const COLD_START = 1.35;
/** What the pixels may cost: a still picture is looked at, a moving one gives way to the water. */
const STILL_VIEW_MS = 11;
const MOVING_VIEW_MS = 6.5;

/** New water under a still camera, under a moving one, a view of the last water, an ordinary picture with its simulation. */
export type ViewKind = 'full' | 'turned' | 'held' | 'whole';

/** K7: whether a card that takes `quantumMs` for a quantum keeps the water on the clock and draws it under a moving camera. */
export const playsInRealTime = (quantumMs: number, quantumSeconds: number): boolean =>
  (quantumMs * REFRESH_MS) / 1000 / quantumSeconds + MOVING_VIEW_MS <= USABLE_MS;

/**
 * Whole quanta for a picture owed `due` of them: as many as the last one while that leaves less than a quarter of a
 * quantum of advance or a quarter of delay. Refreshes a hair short or long then do not draw 0 quanta, and 2 the next time.
 */
export function steadyQuanta(due: number, last: number): number {
  return last > 0 && due > last - 0.25 && due < last + 1.25 ? last : Math.max(0, Math.floor(due + 1e-9));
}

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
  private pace = 1;
  private quantaPerRefresh = 2;

  get active(): boolean {
    return this.on;
  }
  /** Whether a moving camera is worth cutting the batches: not when a refresh nearly holds the whole scene. */
  get cuts(): boolean {
    return this.inPieces;
  }
  /** Of the clock's speed, what heavy water is played at, the camera moving or not. */
  get speed(): number {
    return this.inPieces ? this.pace : 1;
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
    if (this.inPieces) {
      this.quantaPerRefresh = quantaPerRefresh;
      this.pace += (this.sustained() - this.pace) * (1 - Math.exp(-intervalMs / SPEED_SETTLES_MS));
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
    // Only one of the two pictures is being drawn, and measured: the other's cost may be of a busier moment.
    const view = Math.min(this.viewMs('full'), this.viewMs('turned') / TURNED_SHARE),
      water = this.quantumMs * quantaPerRefresh,
      load = water + view,
      coarse = water + COARSE_SHARE * view;
    this.inPieces = this.inPieces
      ? load > WHOLE_LOAD_MS && coarse > COARSE_WHOLE_MS
      : load > PIECES_LOAD_MS && coarse > COARSE_PIECES_MS;
    this.easy = load < EASY_LOAD_MS ? this.easy + 1 : 0;
    if (this.easy >= EASY_WINDOWS) {
      this.on = this.inPieces = false;
      this.pace = 1;
      this.busy = [];
    }
  }

  /** The card's time for a run of pieces and views; its error is shared between them, in proportion. `cold`: it was idle. */
  observe(kinds: readonly string[], ms: number, cold = false): void {
    const whole = kinds.filter((kind) => kind === 'whole').length;
    if (whole || !kinds.length) {
      if (whole === kinds.length) this.busy.push(...kinds.map(() => ms / whole));
      while (this.busy.length > WINDOW) this.busy.shift();
      return;
    }
    const fresh = kinds.some((kind) => !this.costs.has(kind)),
      measured = ms / Math.max(0.01, this.cost(kinds)),
      ratio = cold && !fresh && measured > 1 ? Math.max(1, measured / COLD_START) : measured,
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
    const share = kind === 'held' ? HELD_SHARE : kind === 'turned' ? TURNED_SHARE : 1;
    return this.costs.get(kind) ?? share * (this.costs.get('full') ?? VIEW_GUESS_MS);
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
  /** The speed a moving camera leaves to the water. */
  private sustained(): number {
    if (!this.quantumMs || !(this.quantaPerRefresh > 0)) return 1;
    const full = this.viewMs('turned'),
      held = this.viewMs('held'),
      water = MOVING_PICTURES * USABLE_MS - (MOVING_PICTURES - 1) * held - full;
    return Math.min(1, Math.max(0.05, water / this.quantumMs / (MOVING_PICTURES * this.quantaPerRefresh)));
  }
  /** Quanta of the next batch, of the `owed` ones; none while too few are owed for a picture of their own. */
  batch(owed: number, moving: boolean): number {
    if (owed < 1) return 0;
    if (!this.quantumMs) return 1; // to be measured
    const full = this.viewMs(moving ? 'turned' : 'full'),
      held = this.viewMs('held'),
      room = moving ? MOVING_PICTURES * (FRAME_BUDGET_MS - held) - (full - held) : STILL_PICTURE_MS - full;
    // A still picture holds what its two refreshes owe at the common speed, which the card can: no fewer, or it falls behind.
    const due = moving || !this.inPieces ? 1 : Math.ceil(2 * this.quantaPerRefresh * this.pace),
      most = Math.max(due, Math.floor(room / this.quantumMs));
    return this.inPieces && owed < Math.min(2, most) ? 0 : Math.min(owed, most);
  }

  private pieceMs(kind: string): number {
    return this.costs.get(kind) ?? (isView(kind) ? this.viewMs(kind) : this.pieceGuess);
  }
}
const VIEW_GUESS_MS = 7;
const isView = (kind: string): kind is ViewKind => kind === 'full' || kind === 'turned' || kind === 'held';

const average = (values: readonly number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

/** Closer than this, two ends were seen by the browser in one look: their durations are only known together. */
const SAME_LOOK_MS = 0.3;

/** The card's time for each submission, from the moments they are reported done: it works on one at a time, in order. */
export class SubmissionClock {
  private lastDone = -Infinity;
  private seen: { kinds: string[]; ms: number; cold: boolean } | null = null;
  private outstanding: { readonly kinds: readonly string[]; readonly submitted: number }[] = [];
  constructor(
    private readonly done: () => Promise<unknown>,
    private readonly report: (kinds: readonly string[], ms: number, cold: boolean) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}
  /** How long the card still has to work on what was sent, from what each part is known to cost. */
  waitingMs(cost: (kinds: readonly string[]) => number): number {
    const [first, ...others] = this.outstanding;
    if (!first) return 0;
    const begun = this.now() - Math.max(first.submitted, this.lastDone);
    return others.reduce((sum, { kinds }) => sum + cost(kinds), Math.max(0, cost(first.kinds) - begun));
  }
  /** Call right after a submission, with what it holds. */
  measure(kinds: readonly string[]): void {
    const submitted = this.now(),
      cold = !this.outstanding.length,
      sent = { kinds, submitted };
    this.outstanding.push(sent);
    const over = () => void (this.outstanding = this.outstanding.filter((other) => other !== sent));
    void this.done().then(
      () => {
        over();
        const at = this.now(),
          ms = at - Math.max(submitted, this.lastDone),
          together = at - this.lastDone < SAME_LOOK_MS;
        this.lastDone = at;
        if (this.seen && together) {
          this.seen.kinds.push(...kinds);
          this.seen.ms += ms;
          this.seen.cold ||= cold;
          return;
        }
        if (this.seen) this.report(this.seen.kinds, this.seen.ms, this.seen.cold);
        this.seen = { kinds: [...kinds], ms, cold };
      },
      over,
    );
  }
}
