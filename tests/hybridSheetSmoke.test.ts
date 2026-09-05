import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('smoke hybride nappe/splash', () => {
  it('compare SSFR, hybride, masque, heightfield et robinet hors 4179', () => {
    const src = readFileSync(new URL('../scripts/hybrid-sheet-smoke.mjs', import.meta.url), 'utf8');
    expect(src).toContain('127.0.0.1:4188');
    expect(src).toContain('renderer=hybrid');
    expect(src).toContain('ssfrview=hybridMask');
    expect(src).toContain('ssfrview=foamMeniscus');
    expect(src).toContain('cameraangle=front');
    expect(src).toContain('cameraangle=close');
    expect(src).toContain('cameraangle=far');
    expect(src).toContain('duck');
    expect(src).toContain('default-outside');
    expect(src).toContain('défaut produit n’est pas hybride');
    expect(src).toContain('renderer=ssfr');
    expect(src).toContain('renderer=heightfield');
    expect(src).toContain('tap');
    expect(src).toContain('hybrid-outside-t1');
    expect(src).not.toContain('4179');
  });
});
