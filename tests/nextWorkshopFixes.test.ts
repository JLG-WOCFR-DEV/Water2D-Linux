import { describe, expect, it } from 'vitest';
import liquidsCatalog from '../src/next/content/liquids.json';
import {
  GRAPHICS_STORAGE_KEY,
  readGraphicsPreference,
  saveGraphicsPreference,
} from '../src/next/liquid/graphicsPrefs';
import { computeBodyForceLengths } from '../src/next/liquid/runtime';
import { createActiveDose, resumeDose, stepActiveDose } from '../src/next/ui/doseControl';
import { FLUID_CARDS } from '../src/next/ui/FluidsMenu';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('doseControl (simulated-time dose pour)', () => {
  it('stops after the exact simulated duration for normal speed', () => {
    // 200 mL at 0.08 L/s -> 2.5 s simulated
    let dose = createActiveDose('tap-1', 10.0, 200, 0.08);
    expect(dose.targetDurationSeconds).toBeCloseTo(2.5, 4);

    // Still pouring at +1.0 s
    let step = stepActiveDose(dose, 11.0, 'tap-1', 5000);
    expect(step.stopEmitterId).toBeNull();
    expect(step.next?.seenActive).toBe(true);
    dose = step.next!;

    // Reaches 2.5 s simulated -> stops tap-1
    step = stepActiveDose(dose, 12.5, 'tap-1', 4700);
    expect(step.stopEmitterId).toBe('tap-1');
    expect(step.next).toBeNull();
  });

  it('waits indefinitely while paused and finishes once resumed', () => {
    let dose = createActiveDose('tap-2', 5.0, 200, 0.08);
    // Simulation is paused: simSeconds stays at 5.0 across many renders
    for (let i = 0; i < 10; i++) {
      const step = stepActiveDose(dose, 5.0, 'tap-2', 5000);
      expect(step.stopEmitterId).toBeNull();
      expect(step.next).not.toBeNull();
      dose = step.next!;
    }
    // Resumed and advances 2.5 s -> stops
    const done = stepActiveDose(dose, 7.51, 'tap-2', 4700);
    expect(done.stopEmitterId).toBe('tap-2');
    expect(done.next).toBeNull();
  });

  it('pours the rest of the dose when the tap is moved or its flow changed on the way', () => {
    const dose = stepActiveDose(createActiveDose('tap-4', 1, 200, 0.08), 2, 'tap-4', 500).next!; // 80 mL poured
    const rest = resumeDose(dose, 'tap-5', 2, 0.08, 0.2); // 120 mL left at 200 mL/s
    expect(rest.targetDurationSeconds).toBeCloseTo(0.6);
    expect(stepActiveDose(rest, 2.5, 'tap-5', 400).stopEmitterId).toBeNull();
    expect(stepActiveDose(rest, 2.61, 'tap-5', 400).stopEmitterId).toBe('tap-5');
  });

  it('clears cleanly when stopped manually or when reservoir empties', () => {
    const started = createActiveDose('tap-3', 1.0, 200, 0.08);
    const active = stepActiveDose(started, 1.2, 'tap-3', 500).next!;
    // Manual stop -> activeEmitterId becomes null
    const manual = stepActiveDose(active, 1.3, null, 450);
    expect(manual.next).toBeNull();
    expect(manual.stopEmitterId).toBeNull();

    // Reservoir empty -> forces stop
    const empty = stepActiveDose(active, 1.3, 'tap-3', 0);
    expect(empty.next).toBeNull();
    expect(empty.stopEmitterId).toBe('tap-3');
  });
});

describe('graphicsPrefs (localStorage persistence)', () => {
  it('persists and merges graphics flags without clobbering unrelated fields', () => {
    const store = memoryStorage();
    expect(readGraphicsPreference(store)).toBeNull();

    expect(saveGraphicsPreference({ bloom: false, renderScale: 0.65 }, store)).toBe(true);
    expect(readGraphicsPreference(store)).toEqual({ bloom: false, renderScale: 0.65 });

    expect(saveGraphicsPreference({ taa: false }, store)).toBe(true);
    expect(readGraphicsPreference(store)).toEqual({ bloom: false, renderScale: 0.65, taa: false });
  });

  it('ignores malformed JSON and clamps out-of-range renderScale', () => {
    const store = memoryStorage();
    store.setItem(GRAPHICS_STORAGE_KEY, '{invalid');
    expect(readGraphicsPreference(store)).toBeNull();

    saveGraphicsPreference({ renderScale: 0.1 }, store);
    expect(readGraphicsPreference(store)?.renderScale).toBe(0.4);
  });
});

describe('FluidsMenu densities match sourced liquids.json catalog', () => {
  it('displays exact catalog densities for eau, eau-salee, huile-tournesol, and miel', () => {
    const byId = new Map(
      (liquidsCatalog.liquids as readonly { id: string; densityKgPerM3: { value: number } }[]).map((l) => [
        l.id,
        l.densityKgPerM3.value,
      ]),
    );
    const salt = FLUID_CARDS.find((c) => c.id === 'eau-salee')!;
    const honey = FLUID_CARDS.find((c) => c.id === 'miel')!;
    const oil = FLUID_CARDS.find((c) => c.id === 'huile-tournesol')!;

    expect(byId.get('eau-salee')).toBeCloseTo(1024.9, 1);
    expect(salt.hintFr).toContain('1,025');
    expect(salt.hintEn).toContain('1.025');

    expect(byId.get('miel')).toBeCloseTo(1496, 0);
    expect(honey.hintFr).toContain('1,50');
    expect(honey.hintEn).toContain('1.50');

    expect(byId.get('huile-tournesol')).toBeCloseTo(920, 0);
    expect(oil.hintFr).toContain('0,92');
  });
});

describe('computeBodyForceLengths (mass-proportional weight & buoyancy)', () => {
  it('scales weight P with body density so stone is much longer than cork of the same size', () => {
    const cork = computeBodyForceLengths(0.035, 240, 1.0, 9.81);
    const stone = computeBodyForceLengths(0.035, 2600, 1.0, 9.81);
    expect(stone.weightLen).toBeGreaterThan(cork.weightLen * 4);
  });

  it('shows buoyancy > weight for submerged cork and weight > buoyancy for submerged stone', () => {
    const corkSubmerged = computeBodyForceLengths(0.035, 240, 1.0, 9.81);
    expect(corkSubmerged.buoyancyLen).toBeGreaterThan(corkSubmerged.weightLen * 2);

    const stoneSubmerged = computeBodyForceLengths(0.035, 2600, 1.0, 9.81);
    expect(stoneSubmerged.weightLen).toBeGreaterThan(stoneSubmerged.buoyancyLen * 1.8);
  });

  it('balances weight and buoyancy for floating wood at equilibrium (sub ≈ 0.6)', () => {
    const woodFloating = computeBodyForceLengths(0.035, 600, 600 / 998.2, 9.81);
    expect(woodFloating.buoyancyLen).toBeCloseTo(woodFloating.weightLen, 3);
  });
});
