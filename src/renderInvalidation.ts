/** A completed frame acknowledges only the edits it could have observed. */
export class RenderInvalidation {
  private requested = 0;
  private rendered = 0;

  invalidate = (): void => { this.requested++; };
  get pending(): boolean { return this.requested !== this.rendered; }
  capture(): number { return this.requested; }
  complete(revision: number): void { this.rendered = Math.max(this.rendered, revision); }
}

/** Capture also observes non-bubbling input/change events from presets and restores. */
export function watchRenderControls(
  roots: readonly EventTarget[], invalidate: () => void, signal?: AbortSignal,
): void {
  for (const root of roots) {
    root.addEventListener('input', invalidate, { capture: true, signal });
    root.addEventListener('change', invalidate, { capture: true, signal });
  }
}

export function shouldRenderWhilePaused(
  paused: boolean,
  renderDirty: boolean,
  gpuBusy: boolean,
  hidden: boolean,
): boolean {
  return paused && renderDirty && !gpuBusy && !hidden;
}
