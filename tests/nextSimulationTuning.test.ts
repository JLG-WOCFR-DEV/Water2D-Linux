import { describe, expect, it } from 'vitest';
import { calmFactors } from '../src/next/liquid/apic/calm';
import { TIERS } from '../src/next/liquid/apic/layout';
import {
  applyStructure,
  patchTuning,
  sanitizeStructure,
  structureFromTier,
  tuningFromTier,
} from '../src/next/liquid/apic/tuning';
import {
  hasOverrides,
  mergeTuningPatch,
  NO_OVERRIDES,
  readExpertMode,
  readSimulationOverrides,
  saveSimulationOverrides,
} from '../src/next/liquid/simulationPrefs';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('O3 expert mode: live solver settings', () => {
  it('starts from the tier, so that the product runs the same bits', () => {
    const t = tuningFromTier(TIERS.default);
    expect(t).toMatchObject({
      flipRatio: 0.7,
      surfaceFlipRatio: 0.5,
      vorticity: 1,
      densityCorrection: true,
      pressureIterations: 4,
      pressureTolerance: 1e-3,
      maxSpeed: 4,
      surfaceRadiusCells: 0.55,
      bodyForces: 'surface',
    });
    expect(t.calm.enabled).toBe(false);
    expect(tuningFromTier(TIERS.high)).toMatchObject({ flipRatio: 0.2, surfaceFlipRatio: 0.15 });
  });

  it('patches one field at a time and the calm field by field', () => {
    const base = tuningFromTier(TIERS.default);
    const next = patchTuning(base, { flipRatio: 0.3, calm: { afterSeconds: 4 } });
    expect(next.ok && next.value.flipRatio).toBe(0.3);
    expect(next.ok && next.value.calm).toMatchObject({ enabled: false, afterSeconds: 4, rampSeconds: 8 });
    expect(next.ok && next.value.surfaceFlipRatio).toBe(0.5);
  });

  it('refuses values out of bounds instead of clamping them', () => {
    const base = tuningFromTier(TIERS.default);
    expect(patchTuning(base, { flipRatio: 1 }).ok).toBe(false);
    expect(patchTuning(base, { pressureIterations: 2.5 }).ok).toBe(false);
    expect(patchTuning(base, { pressureTolerance: 0 }).ok).toBe(false);
    expect(patchTuning(base, { calm: { ratePerSecond: Number.NaN } }).ok).toBe(false);
    expect(patchTuning(base, { bodyForces: 'volume' as never }).ok).toBe(false);
  });

  it('feeds its calm constants to the calm ramp', () => {
    const quick = { afterSeconds: 2, rampSeconds: 1, ratePerSecond: 5 };
    expect(calmFactors(120 * 2, 1 / 120, 1 / 240, quick).amount).toBe(0);
    const full = calmFactors(120 * 3, 1 / 120, 1 / 240, quick);
    expect(full.amount).toBe(1);
    expect(full.keep).toBeCloseTo(Math.exp(-5 / 240), 12);
    // The defaults are those of calm.ts.
    expect(calmFactors(120 * 20, 1 / 120, 1 / 240).keep).toBeCloseTo(Math.exp(-2 / 240), 12);
  });
});

describe('O3 expert mode: creation-time settings', () => {
  it('keeps only allowed choices', () => {
    expect(
      sanitizeStructure({
        targetParticles: 131_072,
        substepsPerQuantum: 5,
        quantumSeconds: 1 / 240,
        pressureSolver: 'jacobi',
        other: 1,
      }),
    ).toEqual({ targetParticles: 131_072, quantumSeconds: 1 / 240 });
  });

  it('overrides the tier and reads back what it runs', () => {
    const tier = applyStructure(TIERS.default, { pressureSolver: 'sor', pressureSweeps: 80 });
    expect(structureFromTier(tier)).toMatchObject({
      targetParticles: 65_536,
      substepsPerQuantum: 2,
      quantumSeconds: 1 / 120,
      pressureSolver: 'sor',
      pressureSweeps: 80,
      multigridCoarsening: 'fraction',
    });
    expect(tier.flipRatio).toBe(0.7); // live settings untouched
  });
});

describe('O3 expert mode: preferences', () => {
  it('reads the mode from the URL first, then the remembered choice', () => {
    const store = memoryStorage();
    expect(readExpertMode('', store)).toBe(false);
    store.setItem('water2d.expert', '1');
    expect(readExpertMode('', store)).toBe(true);
    expect(readExpertMode('?expert=0', store)).toBe(false);
    expect(readExpertMode('?expert=1', memoryStorage())).toBe(true);
  });

  it('keeps the settings for the tab, and forgets them when nothing is changed', () => {
    const store = memoryStorage();
    expect(readSimulationOverrides(store)).toEqual(NO_OVERRIDES);
    const overrides = {
      structure: { targetParticles: 131_072 },
      tuning: mergeTuningPatch({ calm: { enabled: false } }, { flipRatio: 0.4, calm: { afterSeconds: 5 } }),
    };
    saveSimulationOverrides(overrides, store);
    expect(readSimulationOverrides(store)).toEqual({
      structure: { targetParticles: 131_072 },
      tuning: { flipRatio: 0.4, calm: { enabled: false, afterSeconds: 5 } },
    });
    expect(hasOverrides(readSimulationOverrides(store))).toBe(true);
    saveSimulationOverrides(NO_OVERRIDES, store);
    expect(store.getItem('water2d.simulation')).toBeNull();
    expect(hasOverrides({ structure: {}, tuning: { calm: {} } })).toBe(false);
  });

  it('drops unknown or mistyped stored values', () => {
    const store = memoryStorage();
    store.setItem(
      'water2d.simulation',
      JSON.stringify({
        structure: { targetParticles: 'many', substepsPerQuantum: 4 },
        tuning: {
          flipRatio: '0.5',
          maxSpeed: 6,
          bodyForces: 'volume',
          calm: { enabled: 'yes', rampSeconds: 3 },
        },
      }),
    );
    expect(readSimulationOverrides(store)).toEqual({
      structure: { substepsPerQuantum: 4 },
      tuning: { maxSpeed: 6, calm: { rampSeconds: 3 } },
    });
    store.setItem('water2d.simulation', '{not json');
    expect(readSimulationOverrides(store)).toEqual(NO_OVERRIDES);
  });
});
