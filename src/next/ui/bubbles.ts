/**
 * A3: the workshop shows one message bubble at a time above the bar, the most urgent first: the first-launch tour
 * (the visitor asked for nothing else yet), then an empty reservoir (the jets stopped, B6), then the light-quality offer
 * (advice, never during the tour: C11), then what to do with a body held from the start (E1b, until the first gesture),
 * then an experience's own invitation (K7, play/invitations.ts), then the gesture hint of a second visit.
 */
export type Bubble = 'tour' | 'reserve' | 'pace' | 'release' | 'invite' | 'hint';

export function bubbleFor(state: {
  readonly ready: boolean;
  readonly tour: boolean;
  readonly reserveDry: boolean;
  readonly paceOffer: boolean;
  readonly hintPending: boolean;
  readonly releasePending?: boolean;
  readonly invitePending?: boolean;
}): Bubble | null {
  if (!state.ready) return null;
  if (state.tour) return 'tour';
  if (state.reserveDry) return 'reserve';
  if (state.paceOffer) return 'pace';
  if (state.releasePending) return 'release';
  if (state.invitePending) return 'invite';
  return state.hintPending ? 'hint' : null;
}
