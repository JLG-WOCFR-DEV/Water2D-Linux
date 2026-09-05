import { describe, expect, it } from 'vitest';
import { createLongrunReport, LONGRUN_SCENE_IDS } from '../scripts/physicsLongrunCore';

describe('campagne physique longue', () => {
  it('couvre les quatre scènes canoniques', () => {
    expect(LONGRUN_SCENE_IDS).toEqual(['rest', 'dam-break', 'rotation', 'impact']);
  });

  it('produit un rapport déterministe fini sans perte de volume', () => {
    const report = createLongrunReport({ steps: 10, particles: 64, seed: 42, sampleEvery: 5 });
    expect(report.totals).toMatchObject({ scenes: 4, steps: 40, succeeded: 4, failed: 0 });
    for (const scene of report.scenes){
      expect(scene.finite).toBe(true);
      expect(scene.drift.particleCount.delta).toBe(0);
      expect(scene.drift.totalVolume?.relativeDelta).toBe(0);
      expect(Number.isFinite(scene.densityRelativeError.p95)).toBe(true);
    }
  });
});
