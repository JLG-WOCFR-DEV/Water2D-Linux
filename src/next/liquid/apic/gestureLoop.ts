// Lot 7 (ROADMAP.md, 25 December): a gesture of the brush made again and again. What the hand asked of the water is kept
// with its times (a tape, in seconds: it outlives a change of quality, whose quanta differ), and the solver plays it from
// its own ticks. The start and the end of a repetition are journaled and its state goes through the checkpoints, so that
// a rewind gives back the same water whatever the frame rate and the size of the batches.
import type { Vec3 } from '../../contracts/common';
import { refusal, success, type Result } from '../../contracts/common';
import { BrushClock, checkBrush, type BrushSpec, type BrushState } from './brush';

export interface GestureImpulse {
  readonly center: Vec3;
  readonly radius: number;
  readonly delta: Vec3;
}
export type GestureAct =
  | { readonly at: number; readonly kind: 'brush'; readonly value: BrushSpec }
  | { readonly at: number; readonly kind: 'impulse'; readonly value: GestureImpulse };
export interface GestureTape {
  /** From the press to the release, simulated seconds; `at` is counted from the press too. */
  readonly seconds: number;
  readonly acts: readonly GestureAct[];
}

/** A longer gesture keeps its first ten seconds (the rewind's own window). */
export const TAPE_MAX_SECONDS = 10;
/** The hand lifts between two gestures: the water of a spout falls back, a whirl hardly slows down. */
const REST_SECONDS = 0.35;
/** A tap repeated faster than this would be a held gesture. */
const PERIOD_MIN_SECONDS = 0.8;

export const tapePeriodSeconds = (tape: GestureTape): number =>
  Math.max(PERIOD_MIN_SECONDS, tape.seconds + REST_SECONDS);

/** What the hand asks between the press and the release, on the simulated clock. */
export class GestureRecorder {
  private readonly acts: GestureAct[] = [];
  constructor(private readonly startSeconds: number) {}
  add(
    seconds: number,
    act: { kind: 'brush'; value: BrushSpec } | { kind: 'impulse'; value: GestureImpulse },
  ): void {
    const at = Math.max(0, seconds - this.startSeconds);
    if (at > TAPE_MAX_SECONDS) return;
    // Several moves within one quantum: the water only knew the last place of a held gesture.
    const last = this.acts.at(-1);
    if (act.kind === 'brush' && last?.kind === 'brush' && last.at === at) this.acts.pop();
    this.acts.push({ at, ...act } as GestureAct);
  }
  /** Null when nothing touched the water. */
  finish(seconds: number): GestureTape | null {
    if (!this.acts.length) return null;
    return {
      seconds: Math.min(TAPE_MAX_SECONDS, Math.max(0, seconds - this.startSeconds)),
      acts: this.acts,
    };
  }
}

export function checkTape(tape: GestureTape): Result<GestureTape> {
  if (!(tape.seconds >= 0 && tape.seconds <= TAPE_MAX_SECONDS) || !tape.acts.length)
    return refusal('invalid-input', 'A repeated gesture needs a tape of ten seconds at most');
  for (const act of tape.acts) {
    if (!(act.at >= 0 && act.at <= tape.seconds + 1e-9))
      return refusal('invalid-input', 'Gesture times must fall within the tape');
    if (act.kind === 'brush') {
      const checked = checkBrush(act.value);
      if (!checked.ok) return checked;
    } else if (
      ![...act.value.center, act.value.radius, ...act.value.delta].every(Number.isFinite) ||
      act.value.radius <= 0
    )
      return refusal('invalid-input', 'Impulse must be finite with a positive radius');
  }
  return success(tape);
}

export interface GestureLoopState {
  readonly tape: GestureTape;
  readonly sinceTick: number;
  readonly brush: BrushState | null;
}
/** What the repeated gesture does during one quantum. */
export interface LoopStep {
  readonly brush: BrushSpec | null;
  readonly impulses: readonly GestureImpulse[];
}

export class GestureLoop {
  private tape: GestureTape | null = null;
  private sinceTick = 0;
  private period = 1;
  private byTick = new Map<number, GestureAct[]>();
  private letGoAt = 0;
  private readonly clock: BrushClock;
  constructor(readonly quantumSeconds: number) {
    this.clock = new BrushClock(quantumSeconds);
  }
  get active(): boolean {
    return this.tape !== null;
  }
  set(tape: GestureTape | null, tick: number): void {
    this.tape = tape;
    this.sinceTick = tick;
    this.clock.restore(null);
    this.byTick = new Map();
    if (!tape) return;
    const ticks = (seconds: number) => Math.round(seconds / this.quantumSeconds);
    this.period = Math.max(1, ticks(tapePeriodSeconds(tape)));
    this.letGoAt = ticks(tape.seconds);
    for (const act of tape.acts) {
      const at = ticks(act.at),
        list = this.byTick.get(at);
      if (list) list.push(act);
      else this.byTick.set(at, [act]);
    }
  }
  /** One quantum; to be called once for each, in order. */
  advance(tick: number): LoopStep {
    if (!this.tape) return { brush: null, impulses: [] };
    const into = (tick - this.sinceTick) % this.period,
      acts = this.byTick.get(into) ?? [];
    for (const act of acts) if (act.kind === 'brush') this.clock.set(act.value, tick);
    if (into === this.letGoAt) this.clock.set(null, tick);
    this.clock.settle(tick);
    return {
      brush: this.clock.spec(tick),
      impulses: acts.flatMap((act) => (act.kind === 'impulse' ? [act.value] : [])),
    };
  }
  save(): GestureLoopState | null {
    return this.tape && { tape: this.tape, sinceTick: this.sinceTick, brush: this.clock.save() };
  }
  restore(state: GestureLoopState | null): void {
    this.set(state?.tape ?? null, state?.sinceTick ?? 0);
    this.clock.restore(state?.brush ?? null);
  }
}
