import { describe, expect, it } from 'vitest';
import { evaluateHeightfieldGate } from '../scripts/heightfieldGateCore.mjs';

const validReport = () => ({
  schemaVersion: 2,
  environment: {
    software: false, headed: true, executable: '/usr/bin/chromium', adapter: { vendor: 'nvidia' },
  },
  scenes: [{ id: 'heightfield-calm-3d-pbf', runs: [{
    ok: true,
    rendererKind: 'heightfield',
    heightfield: {
      initial: { finite: true },
      final: { finite: true, resolution: 256, objectDisturbanceCount: 2 },
      waveObserved: true,
      objectDisplacementObserved: true,
      persistentStateBuffer: true,
    },
    gpuPassTiming: {
      'heightfield.waveStep': { count: 120, p95: 0.02 },
      'render.heightfieldRender': { count: 120, p95: 0.2 },
    },
  }] }],
});

const validVisual = () => ({
  renderer: 'heightfield',
  environmentCompatible: true,
  decision: { passed: true },
  scenes: ['heightfield-calm-3d-pbf', 'heightfield-optics-3d-pbf'].map(id => ({
    id, passed: true,
    runs: Array.from({ length: 3 }, () => ({
      passed: true, result: { rendererKind: 'heightfield' },
    })),
  })),
});

describe('heightfield qualification gate', () => {
  it('qualifie une grille 256² matérielle sous 4 ms avec capture et objet', () => {
    const result = evaluateHeightfieldGate(validReport(), {
      capturePath: '/tmp/proof.png', capturePresent: true, visualReport: validVisual(),
    });
    expect(result.passed).toBe(true);
    expect(result.evidence.maximumCombinedGpuP95Ms).toBeCloseTo(0.22);
  });

  it('refuse une preuve logicielle, saturée ou sans déplacement objet', () => {
    const report = validReport();
    report.environment.software = true;
    report.scenes[0].runs[0].heightfield.objectDisplacementObserved = false;
    report.scenes[0].runs[0].gpuPassTiming['render.heightfieldRender'].p95 = 4.1;
    const result = evaluateHeightfieldGate(report, { capturePresent: false, visualReport: null });
    expect(result.passed).toBe(false);
    expect(result.failures).toEqual(expect.arrayContaining([
      expect.stringContaining('GPU matériel'),
      expect.stringContaining('capture'),
      expect.stringContaining('objet'),
      expect.stringContaining('budget'),
    ]));
  });
});
