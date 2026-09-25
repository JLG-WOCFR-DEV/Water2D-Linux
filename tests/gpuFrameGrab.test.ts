import { describe, expect, it } from 'vitest';
import {
  GPU_GRAB_BUSY_MESSAGE,
  GPU_GRAB_BUSY_MS,
  waitWhileGpuFramePending,
  withGpuFrameLock,
} from '../src/gpuFrameGrab';

function clock(start = 0) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => { t += ms; },
  };
}

describe('attente / verrou de readback A17-9', () => {
  it('sort dès que le GPU n’est plus occupé', async () => {
    let pending = true;
    let idles = 0;
    const time = clock();
    const waiting = waitWhileGpuFramePending({
      pending: () => pending,
      now: time.now,
      idle: async () => {
        idles += 1;
        time.advance(16);
        if (idles >= 2) pending = false;
      },
    });
    await waiting;
    expect(idles).toBe(2);
  });

  it('lève AbortError pendant l’attente et n’appelle pas capture', async () => {
    const ac = new AbortController();
    let captureCalls = 0;
    let pending = true;
    const run = withGpuFrameLock({
      pending: () => pending,
      setPending: value => { pending = value; },
      signal: ac.signal,
      now: () => 0,
      idle: async () => { ac.abort(); },
      capture: async () => {
        captureCalls += 1;
        return 1;
      },
    });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(captureCalls).toBe(0);
    expect(pending).toBe(true);
  });

  it('lève GPU occupé après 4000 ms d’attente', async () => {
    const time = clock();
    await expect(waitWhileGpuFramePending({
      pending: () => true,
      now: time.now,
      timeoutMs: GPU_GRAB_BUSY_MS,
      idle: async () => { time.advance(GPU_GRAB_BUSY_MS + 1); },
    })).rejects.toThrow(GPU_GRAB_BUSY_MESSAGE);
  });

  it('un échec de capture signale l’erreur et libère le verrou', async () => {
    let pending = false;
    let recorded = '';
    await expect(withGpuFrameLock({
      pending: () => pending,
      setPending: value => { pending = value; },
      onError: error => { recorded = error instanceof Error ? error.message : String(error); },
      idle: async () => {},
      capture: async () => { throw new Error('aucune image à capturer'); },
    })).rejects.toThrow('aucune image à capturer');
    expect(recorded).toBe('aucune image à capturer');
    expect(pending).toBe(false);
  });

  it('réussit une capture et libère le verrou', async () => {
    let pending = false;
    const pixels = await withGpuFrameLock({
      pending: () => pending,
      setPending: value => { pending = value; },
      idle: async () => {},
      capture: async () => ({ width: 2, height: 2 }),
    });
    expect(pixels).toEqual({ width: 2, height: 2 });
    expect(pending).toBe(false);
  });
});
