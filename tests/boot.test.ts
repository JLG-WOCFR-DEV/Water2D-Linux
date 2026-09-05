import { describe, expect, it } from 'vitest';
import { shouldSkipBootMenu } from '../src/boot';

describe('menu de démarrage', () => {
  it('affiche le menu sur une URL nue', () => {
    expect(shouldSkipBootMenu('')).toBeNull();
    expect(shouldSkipBootMenu('?force')).toBeNull();
    expect(shouldSkipBootMenu('?pcount=800')).toBeNull();
  });

  it('saute le menu pour les flags d auto-test et de mode', () => {
    expect(shouldSkipBootMenu('?mode=3d')).toBe('pbf');
    expect(shouldSkipBootMenu('?mode=pbf')).toBe('pbf');
    expect(shouldSkipBootMenu('?mode=flex')).toBe('flex');
    expect(shouldSkipBootMenu('?mode=2d')).toBe('2d');
    expect(shouldSkipBootMenu('?selftest=60')).toBe('2d');
    expect(shouldSkipBootMenu('?mode=3d&selftest=90')).toBe('pbf');
    expect(shouldSkipBootMenu('?bisect')).toBe('pbf');
    expect(shouldSkipBootMenu('?cpu')).toBe('2d');
  });
});
