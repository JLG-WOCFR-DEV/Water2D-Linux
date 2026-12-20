/**
 * Where every unit of water is at the end of a tick. The places are disjoint: `active` counts the solver's particles
 * wherever they stand, `flight` only drops already taken out of the solver. The pour reserve counts once refilled by a
 * drain (`recycled`), never while it is still blank. A body dipped in the water displaces it and adds nothing.
 */
export interface SpillLedger {
  initial: number;
  emitted: number;
  active: number;
  pending: number;
  flight: number;
  table: number;
  films: number;
  beads: number;
  recycled: number;
  wiped: number;
  /** Gone past an open edge, for good. */
  exited: number;
}
export type SpillPlace = 'active' | 'pending' | 'flight' | 'table' | 'films' | 'beads' | 'recycled';

export const createLedger = (initial: number): SpillLedger => ({
  initial,
  emitted: 0,
  active: initial,
  pending: 0,
  flight: 0,
  table: 0,
  films: 0,
  beads: 0,
  recycled: 0,
  wiped: 0,
  exited: 0,
});

export const stockOf = (l: SpillLedger): number =>
  l.active + l.pending + l.flight + l.table + l.films + l.beads + l.recycled;
/** Source less everything accounted for. Anything but 0 is a fault: units lost if positive, made up if negative. */
export const residualOf = (l: SpillLedger): number => l.initial + l.emitted - stockOf(l) - l.wiped - l.exited;

/** Whole units from one place to another; refuses to overdraw, and then changes nothing. */
export function move(
  l: SpillLedger,
  from: SpillPlace,
  to: SpillPlace | 'wiped' | 'exited',
  units: number,
): boolean {
  if (!Number.isSafeInteger(units) || units < 0 || l[from] < units) return false;
  l[from] -= units;
  l[to] += units;
  return true;
}
