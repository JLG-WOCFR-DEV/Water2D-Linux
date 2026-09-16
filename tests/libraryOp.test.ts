import { describe, expect, it } from 'vitest';
import {
  freezeLibraryCopy, grabOptionalThumb, grabRequiredFrame, isAbortError,
  libraryOpAbandoned, throwIfLibraryAbandoned,
} from '../src/libraryOp';

describe('abandon bibliothèque / capture', () => {
  it('reconnaît AbortError et un signal aborté', () => {
    expect(isAbortError(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('GPU occupé'))).toBe(false);
    const ac = new AbortController();
    expect(libraryOpAbandoned(ac.signal)).toBe(false);
    ac.abort();
    expect(libraryOpAbandoned(ac.signal)).toBe(true);
    expect(() => throwIfLibraryAbandoned(ac.signal)).toThrowError(DOMException);
  });

  it('fige le titre au clic, pas après l’attente', () => {
    const doc = { title: 'Bac' };
    expect(freezeLibraryCopy(doc, '  Midi  ').title).toBe('Midi');
    expect(freezeLibraryCopy(doc, '  Midi  ').doc).toBe(doc);
    expect(freezeLibraryCopy(doc, '   ').title).toBe('Scène sans nom');
  });

  it('ignore une miniature qui arrive après abort', async () => {
    const ac = new AbortController();
    let finish!: (value: number) => void;
    const pending = grabOptionalThumb(
      () => new Promise<number>(resolve => { finish = resolve; }),
      value => `thumb-${value}`,
      ac.signal,
    );
    ac.abort();
    finish(3);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ignore un rejet GPU qui arrive après abort', async () => {
    const ac = new AbortController();
    let fail!: (error: Error) => void;
    const pending = grabOptionalThumb(
      () => new Promise<number>((_, reject) => { fail = reject; }),
      value => `thumb-${value}`,
      ac.signal,
    );
    ac.abort();
    fail(new Error('GPU occupé'));
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('tolère l’échec de miniature tant que l’opération vit', async () => {
    await expect(grabOptionalThumb(
      async () => { throw new Error('aucune image à capturer'); },
      () => 'thumb',
    )).resolves.toBeNull();
  });

  it('n’encode pas une capture résolue après abort', async () => {
    const ac = new AbortController();
    let finish!: (value: string) => void;
    const pending = grabRequiredFrame(
      () => new Promise<string>(resolve => { finish = resolve; }),
      ac.signal,
    );
    ac.abort();
    finish('pixels');
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
