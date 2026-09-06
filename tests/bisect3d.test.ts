import { describe, expect, it } from 'vitest';
import { runBisect3D } from '../src/bisect3d';

describe('bisect 3D', () => {
  it('signale la première passe compute qui lève', async () => {
    const log: string[] = [];
    const result = await runBisect3D({
      computePasses: 4,
      renderPasses: 2,
      clearErrors() {},
      lastError() { return null; },
      frameOnce(maxPass) { if (maxPass === 3) throw new Error('boom compute'); },
      async runFrameAndWait(run) { await run(); },
      pauseMs: 0,
      dbg: t => { log.push(t); },
      setHud() {},
    });
    expect(result.ok).toBe(false);
    expect(result.culprit).toMatchObject({ phase: 'compute #3', err: 'boom compute' });
    expect(log.some(l => l.includes('CULPRIT'))).toBe(true);
  });

  it('passe au rendu si le compute est propre, puis clean', async () => {
    const result = await runBisect3D({
      computePasses: 2,
      renderPasses: 2,
      clearErrors() {},
      lastError() { return null; },
      frameOnce() {},
      async runFrameAndWait(run) { await run(); },
      pauseMs: 0,
      dbg() {},
      setHud() {},
    });
    expect(result.ok).toBe(true);
    expect(result.culprit).toBeNull();
  });
});
