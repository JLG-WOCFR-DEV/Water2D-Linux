import { describe, expect, it } from 'vitest';
import {
  APIC_SCENE_CONTRACTS,
  APIC_SCENE_IDS,
  createApicSceneCase,
  isQualifiedApicScene,
} from '../scripts/apicSceneMatrixCore.mjs';
import { summarizeCommonSceneState } from '../scripts/crossProjectBenchmarkCore.mjs';

describe('matrice de scènes APIC/PIC/FLIP 2D', () => {
  it('verrouille les identifiants et les enveloppes d’éjection par scénario', () => {
    expect(APIC_SCENE_CONTRACTS).toMatchObject({
      rest: { id: 'rest-open-top-v1', maximumEscapedOpenTopRatio: 0 },
      'dam-break': { id: 'dam-break-open-top-v1', maximumEscapedOpenTopRatio: 0.2 },
      rotation: { id: 'rigid-rotation-open-top-v1', maximumEscapedOpenTopRatio: 0 },
      impact: { id: 'slug-impact-open-top-v1', maximumEscapedOpenTopRatio: 0.02 },
    });
    for (const sceneId of APIC_SCENE_IDS) {
      expect(isQualifiedApicScene(createApicSceneCase(sceneId).scene)).toBe(true);
    }
    expect(isQualifiedApicScene({ scenario: 'rest', id: 'rest-open-top-v2', particleCount: 2860 })).toBe(false);
  });

  it.each(APIC_SCENE_IDS)('génère %s de façon déterministe, finie et dans le domaine', sceneId => {
    const first = createApicSceneCase(sceneId);
    const second = createApicSceneCase(sceneId);
    const summary = summarizeCommonSceneState(first.state, first.scene);

    expect(first.state.particleCount).toBe(2860);
    expect(Array.from(first.state.positions)).toEqual(Array.from(second.state.positions));
    expect(Array.from(first.state.velocities)).toEqual(Array.from(second.state.velocities));
    expect(summary).toMatchObject({ particleCount: 2860, finite: true, outsideDomain: 0, escapedOpenTop: 0 });
    expect(summary.densityRelativeError.core.particleCount).toBeGreaterThan(100);
  });

  it('distingue les quatre états et encode une vraie rotation sans translation nette', () => {
    const fingerprints = APIC_SCENE_IDS.map(sceneId => {
      const { state } = createApicSceneCase(sceneId);
      return Array.from(state.positions.slice(0, 32)).join(',')
        + Array.from(state.velocities.slice(0, 32)).join(',');
    });
    expect(new Set(fingerprints).size).toBe(APIC_SCENE_IDS.length);

    const { state } = createApicSceneCase('rotation');
    let momentumX = 0, momentumY = 0, angular = 0;
    for (let particle = 0; particle < state.particleCount; particle++) {
      const x = state.positions[particle * 2], y = state.positions[particle * 2 + 1];
      const vx = state.velocities[particle * 2], vy = state.velocities[particle * 2 + 1];
      momentumX += vx;
      momentumY += vy;
      angular += x * vy - y * vx;
    }
    expect(Math.hypot(momentumX, momentumY)).toBeLessThan(1e-4);
    expect(angular).toBeGreaterThan(1_000);
  });

  it('sépare un bassin au repos d’un slug d’impact descendant', () => {
    const rest = createApicSceneCase('rest').state;
    const impact = createApicSceneCase('impact').state;
    expect(Math.max(...rest.positions.filter((_, index) => index % 2 === 1))).toBeLessThan(0);
    expect(Math.max(...impact.positions.filter((_, index) => index % 2 === 1))).toBeGreaterThan(3);
    expect(Math.min(...impact.velocities.filter((_, index) => index % 2 === 1))).toBe(-3.5);
  });

  it('rejette un identifiant inconnu', () => {
    expect(() => createApicSceneCase('unknown')).toThrow(/inconnue/);
  });
});
