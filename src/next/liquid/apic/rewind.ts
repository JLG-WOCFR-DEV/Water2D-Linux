import { refusal, success, type Result } from '../../contracts/common';

export const REWIND_SECONDS = 10;
/** The window at 1/120 s a tick; High and Ultra keep the same ten seconds in half as many. */
export const REWIND_TICKS = 1200;
export const REWIND_GPU_BUDGET = 256 * 1024 ** 2;
export const REWIND_JOURNAL_BUDGET = 4 * 1024 ** 2;
/** One extra checkpoint retains the predecessor of the ten-second window for uneven frame batches. */
export function rewindPlan(
  snapshotBytes: number,
  budget = REWIND_GPU_BUDGET,
  windowTicks = REWIND_TICKS,
): Result<{ intervalTicks: number; slots: number; bytes: number }> {
  if (
    !Number.isSafeInteger(snapshotBytes) ||
    snapshotBytes <= 0 ||
    !Number.isSafeInteger(budget) ||
    budget <= 0
  )
    return refusal('invalid-input', 'Invalid rewind budget');
  for (const intervalTicks of [60, 120, 240, 600, 1200]) {
    if (intervalTicks > windowTicks) break;
    const slots = Math.ceil(windowTicks / intervalTicks) + 2,
      bytes = slots * snapshotBytes;
    if (bytes <= budget) return success({ intervalTicks, slots, bytes });
  }
  return refusal('budget', `Rewind requires at least ${snapshotBytes * 3} GPU bytes (budget ${budget})`);
}
export interface TimelineCursor {
  readonly tick: number;
  /** Exclusive upper bound on command sequence at `tick`: entry `(tick, s)` is included iff `s < nextSequence`. */
  readonly nextSequence: number;
}
export function compareCursors(a: TimelineCursor, b: TimelineCursor): number {
  return a.tick !== b.tick ? a.tick - b.tick : a.nextSequence - b.nextSequence;
}
export function cursorIncludesEntry(
  cursor: TimelineCursor,
  entry: { readonly tick: number; readonly sequence: number },
): boolean {
  return entry.tick < cursor.tick || (entry.tick === cursor.tick && entry.sequence < cursor.nextSequence);
}
export function checkpointAdmissible(
  point: { readonly tick: number; readonly sequence: number },
  cursor: TimelineCursor,
): boolean {
  return point.tick < cursor.tick || (point.tick === cursor.tick && point.sequence <= cursor.nextSequence);
}
export function checkpointBefore<T extends { tick: number }>(
  points: readonly T[],
  tick: number,
): T | undefined {
  return points.reduce<T | undefined>(
    (best, point) => (point.tick <= tick && (!best || point.tick > best.tick) ? point : best),
    undefined,
  );
}
export function checkpointBeforeCursor<T extends { readonly tick: number; readonly sequence: number }>(
  points: readonly T[],
  cursor: TimelineCursor,
): T | undefined {
  return points.reduce<T | undefined>((best, point) => {
    if (!checkpointAdmissible(point, cursor)) return best;
    if (!best) return point;
    if (point.tick !== best.tick) return point.tick > best.tick ? point : best;
    return point.sequence > best.sequence ? point : best;
  }, undefined);
}
export interface TickCommand<C> {
  readonly tick: number;
  readonly sequence: number;
  readonly value: C;
  readonly bytes: number;
}
/** Commands at tick t run before integration t→t+1, in acceptance order. Payloads never retain caller memory. */
export class TickJournal<C> {
  entries: TickCommand<C>[] = [];
  private serial = 0;
  bytes = 0;
  constructor(readonly budget = REWIND_JOURNAL_BUDGET) {}
  get sequence(): number {
    return this.serial;
  }
  canAppend(value: C, throughTick = Infinity): boolean {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength + 24;
    return this.entries.reduce((sum, e) => sum + (e.tick <= throughTick ? e.bytes : 0), bytes) <= this.budget;
  }
  canAppendBefore(value: C, cursor: TimelineCursor): boolean {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength + 24;
    return (
      this.entries.reduce((sum, e) => sum + (cursorIncludesEntry(cursor, e) ? e.bytes : 0), bytes) <=
      this.budget
    );
  }
  append(tick: number, value: C): Result<void> {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength + 24;
    if (this.bytes + bytes > this.budget) return refusal('budget', 'Rewind command journal is full');
    this.entries.push({ tick, sequence: this.serial++, value: structuredClone(value), bytes });
    this.bytes += bytes;
    return success(undefined);
  }
  after(sequence: number, throughTick: number): TickCommand<C>[] {
    return this.entries.filter((e) => e.sequence >= sequence && e.tick <= throughTick);
  }
  between(fromSequence: number, untilCursor: TimelineCursor): TickCommand<C>[] {
    return this.entries.filter((e) => e.sequence >= fromSequence && cursorIncludesEntry(untilCursor, e));
  }
  prune(sequence: number): void {
    this.entries = this.entries.filter((e) => e.sequence >= sequence);
    this.recount();
  }
  branch(tick: number): void {
    this.entries = this.entries.filter((e) => e.tick <= tick);
    this.recount();
  }
  branchCursor(cursor: TimelineCursor): void {
    this.entries = this.entries.filter((e) => cursorIncludesEntry(cursor, e));
    this.recount();
  }
  private recount(): void {
    this.bytes = this.entries.reduce((sum, e) => sum + e.bytes, 0);
  }
}
