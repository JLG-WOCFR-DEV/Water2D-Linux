import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('smoke navigation 3D', () => {
  it('couvre SSFR, heightfield et solides, sans saut ni pas physique en pause', () => {
    const src = readFileSync(new URL('../scripts/navigation-smoke.mjs', import.meta.url), 'utf8');
    expect(src).toContain('cameraangle=outside');
    expect(src).toContain('renderer=ssfr');
    expect(src).toContain('renderer=heightfield');
    expect(src).toContain('mode=flex');
    expect(src).toContain('#camSwim');
    expect(src).toContain('#camRecenter');
    expect(src).toContain('for (let i = 0; i < 20; i++)');
    expect(src).toContain('simulationElapsedTime');
    expect(src).toContain('la pause a avancé le temps physique');
  });
});
