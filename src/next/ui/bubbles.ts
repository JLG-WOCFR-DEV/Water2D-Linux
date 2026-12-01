/**
 * A3: the workshop shows one message bubble at a time above the bar, the most urgent first: the first-launch tour
 * (the visitor asked for nothing else yet), then an empty reservoir (the jets stopped, B6), then the light-quality offer
 * (advice, never during the tour: C11), then the gesture hint of a second visit.
 */
export type Bubble = 'tour' | 'reserve' | 'pace' | 'hint';

export function bubbleFor(state: {
  readonly ready: boolean;
  readonly tour: boolean;
  readonly reserveDry: boolean;
  readonly paceOffer: boolean;
  readonly hintPending: boolean;
}): Bubble | null {
  if (!state.ready) return null;
  if (state.tour) return 'tour';
  if (state.reserveDry) return 'reserve';
  if (state.paceOffer) return 'pace';
  return state.hintPending ? 'hint' : null;
}
