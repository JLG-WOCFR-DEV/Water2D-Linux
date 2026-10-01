import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredResize3D } from '../src/deferredResize3d';
import { withGpuFrameLock } from '../src/gpuFrameGrab';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

afterEach(() => vi.useRealTimers());

describe('resize différé pendant readback', () => {
  for (const result of ['success', 'failure'] as const) {
    it(`relance une seule fois le dernier resize après ${result}`, async () => {
      vi.useFakeTimers();
      let gpuPending = false;
      let latestWidth = 0;
      const widths: number[] = [];
      const resize = new DeferredResize3D({
        alive: () => true,
        canRun: () => !gpuPending,
        run: () => { widths.push(latestWidth); },
      });
      const readback = deferred<number>();
      const capture = withGpuFrameLock({
        pending: () => gpuPending,
        setPending: value => {
          gpuPending = value;
          if (!value) resize.flush();
        },
        capture: () => readback.promise,
      });
      await Promise.resolve();
      expect(gpuPending).toBe(true);
      latestWidth = 640;
      resize.schedule();
      vi.advanceTimersByTime(100);
      expect(resize.waitingForGpu).toBe(true);
      latestWidth = 800;
      resize.schedule();
      latestWidth = 1024;
      resize.schedule();
      vi.advanceTimersByTime(100);
      expect(widths).toEqual([]);
      if (result === 'success') {
        readback.resolve(1);
        await expect(capture).resolves.toBe(1);
      } else {
        readback.reject(new Error('readback failed'));
        await expect(capture).rejects.toThrow('readback failed');
      }
      expect(gpuPending).toBe(false);
      vi.advanceTimersByTime(100);
      expect(widths).toEqual([1024]);
      expect(resize.pending).toBe(false);
    });
  }

  it('ne reprend pas après abort ou erreur fatale, même si le readback termine', async () => {
    vi.useFakeTimers();
    for (const reason of ['abort', 'fatal'] as const) {
      const abort = new AbortController();
      let fatal = false;
      let gpuPending = false;
      let runs = 0;
      const resize = new DeferredResize3D({
        alive: () => !abort.signal.aborted && !fatal,
        canRun: () => !gpuPending,
        run: () => { runs += 1; },
      });
      const readback = deferred<number>();
      const capture = withGpuFrameLock({
        pending: () => gpuPending,
        setPending: value => { gpuPending = value; if (!value) resize.flush(); },
        capture: () => readback.promise,
      });
      await Promise.resolve();
      resize.schedule();
      vi.advanceTimersByTime(100);
      expect(resize.waitingForGpu).toBe(true);
      if (reason === 'abort') { abort.abort(); resize.dispose(); }
      else fatal = true;
      readback.resolve(1);
      await capture;
      vi.advanceTimersByTime(500);
      expect(runs).toBe(0);
    }
  });

  it('vérifie la vie de la session avant de programmer et avant d’exécuter', () => {
    vi.useFakeTimers();
    let alive = true;
    let runs = 0;
    const resize = new DeferredResize3D({
      alive: () => alive,
      canRun: () => true,
      run: () => { runs += 1; },
    });
    resize.schedule();
    alive = false;
    vi.advanceTimersByTime(100);
    expect(runs).toBe(0);
    resize.schedule();
    expect(resize.pending).toBe(false);
    alive = true;
    resize.schedule();
    resize.dispose();
    vi.advanceTimersByTime(100);
    expect(runs).toBe(0);
  });
});
