import { describe, expect, it } from 'vitest';
import { bubbleFor } from '../src/next/ui/bubbles';

const base = { ready: true, tour: false, reserveDry: false, paceOffer: false, hintPending: false };

describe('A3 one bubble at a time', () => {
  it('shows nothing before the water is ready', () => {
    expect(bubbleFor({ ...base, ready: false, tour: true, paceOffer: true, hintPending: true })).toBeNull();
  });
  it('keeps the tour alone on a first launch, even when the quality offer is due (C11)', () => {
    expect(bubbleFor({ ...base, tour: true, paceOffer: true, hintPending: true, reserveDry: true })).toBe(
      'tour',
    );
  });
  it('puts an empty reservoir before the quality offer, and the offer before the gesture hint', () => {
    expect(bubbleFor({ ...base, reserveDry: true, paceOffer: true, hintPending: true })).toBe('reserve');
    expect(bubbleFor({ ...base, paceOffer: true, hintPending: true })).toBe('pace');
    expect(bubbleFor({ ...base, releasePending: true, hintPending: true })).toBe('release'); // E1b pebble
    expect(bubbleFor({ ...base, paceOffer: true, releasePending: true })).toBe('pace');
    expect(bubbleFor({ ...base, hintPending: true })).toBe('hint');
    expect(bubbleFor(base)).toBeNull();
  });
});
