import { describe, expect, it } from 'vitest';
import { RenderInvalidation, shouldRenderWhilePaused, watchRenderControls } from '../src/renderInvalidation';

describe('paused render invalidation', () => {
  it('renders a lamp input with a stationary camera, coalesces edits and returns to idle', () => {
    const lamp = new EventTarget(), settings = new EventTarget();
    const edits = new RenderInvalidation();
    watchRenderControls([lamp, settings], edits.invalidate);
    expect(edits.pending).toBe(false);
    lamp.dispatchEvent(new Event('input'));
    settings.dispatchEvent(new Event('change'));
    expect(shouldRenderWhilePaused(true, edits.pending, false, false)).toBe(true);
    const revision = edits.capture();
    expect(edits.pending).toBe(true); // submission is not completion
    edits.complete(revision);
    expect(shouldRenderWhilePaused(true, edits.pending, false, false)).toBe(false);
  });

  it('preserves the last edit received while a frame is awaiting its GPU fence', async () => {
    const edits = new RenderInvalidation();
    edits.invalidate();
    const inFlight = edits.capture();
    const completion = Promise.resolve().then(() => edits.complete(inFlight));
    edits.invalidate();
    expect(shouldRenderWhilePaused(true, edits.pending, true, false)).toBe(false);
    await completion;
    expect(edits.pending).toBe(true);
    edits.complete(edits.capture());
    expect(edits.pending).toBe(false);
  });

  it('retains dirty work through hidden tabs and failed frames; abort detaches old controls', () => {
    const edits = new RenderInvalidation(), control = new EventTarget();
    const session = new AbortController();
    watchRenderControls([control], edits.invalidate, session.signal);
    control.dispatchEvent(new Event('change'));
    edits.capture(); // a failed frame never acknowledges its revision
    expect(shouldRenderWhilePaused(true, edits.pending, false, true)).toBe(false);
    expect(shouldRenderWhilePaused(true, edits.pending, false, false)).toBe(true);
    edits.complete(edits.capture());
    session.abort();
    control.dispatchEvent(new Event('input'));
    expect(edits.pending).toBe(false);
  });
});
