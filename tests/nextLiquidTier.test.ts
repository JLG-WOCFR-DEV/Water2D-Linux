import { expect, it } from 'vitest';
import { TIERS, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import {
  chooseTier,
  readTierPreference,
  saveTierPreference,
  TIER_STORAGE_KEY,
  TIER_STORAGE_THRESHOLD_BYTES,
  type TierAdapterInfo,
  type TierLimits,
} from '../src/next/liquid/tier';

const nativeFake: TierAdapterInfo = Object.freeze({ isFallbackAdapter: false });
const fallbackFake: TierAdapterInfo = Object.freeze({ isFallbackAdapter: true });
const largeFake: TierLimits = Object.freeze({ maxStorageBufferBindingSize: 256 * 1024 * 1024 });
const smallFake: TierLimits = Object.freeze({ maxStorageBufferBindingSize: 64 * 1024 * 1024 });

it('publishes four particle budgets with the same pressure and transport settings (high, ultra: 1/60 s, FLIP 0.2 / 0.15)', () => {
  expect(Object.keys(TIERS)).toEqual(['low', 'default', 'high', 'ultra']);
  expect(Object.values(TIERS).map((tier) => tier.targetParticles)).toEqual([32768, 65536, 262144, 524288]);
  for (const [name, tier] of Object.entries(TIERS)) {
    const { quantumSeconds, flipRatio, surfaceFlipRatio, livelyFlipGain, surfaceDensityShare, ...rest } = tier;
    const high = name === 'high' || name === 'ultra';
    expect({
      ...rest,
      targetParticles: 65536,
      flipRatio: high ? DEFAULT_TIER.flipRatio : flipRatio,
      surfaceFlipRatio: high ? DEFAULT_TIER.surfaceFlipRatio : surfaceFlipRatio,
      livelyFlipGain: high ? DEFAULT_TIER.livelyFlipGain : livelyFlipGain,
      surfaceDensityShare: high ? DEFAULT_TIER.surfaceDensityShare : surfaceDensityShare,
    }).toEqual(DEFAULT_TIER);
    expect(quantumSeconds).toBe(high ? 1 / 60 : undefined);
    expect([flipRatio, surfaceFlipRatio]).toEqual(high ? [0.2, 0.15] : [0.7, 0.5]);
    // High and Ultra already keep their waves (95.5 % over 3 s): the Standard remedy of 24 December is off there.
    expect([livelyFlipGain, surfaceDensityShare]).toEqual(high ? [1, 1] : [1.25, 0.6]);
    expect(Object.isFrozen(tier)).toBe(true);
  }
  expect(TIERS.default).toEqual(DEFAULT_TIER);
});
it('loads only an accepted preference, with the valid query always taking priority', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  expect(readTierPreference(storage)).toBeNull();
  expect(saveTierPreference('low', storage)).toBe(true);
  expect(values.get(TIER_STORAGE_KEY)).toBe('low');
  expect(chooseTier(nativeFake, largeFake, null, readTierPreference(storage))).toBe('low');
  expect(chooseTier(nativeFake, largeFake, 'high', readTierPreference(storage))).toBe('high');
  expect(chooseTier(nativeFake, largeFake, 'invalid', readTierPreference(storage))).toBe('low');
  values.set(TIER_STORAGE_KEY, 'invalid');
  expect(readTierPreference(storage)).toBeNull();
  expect(chooseTier(nativeFake, largeFake, null, readTierPreference(storage))).toBe('default');
});
it('continues without persistence when the browser denies storage', () => {
  expect(
    readTierPreference({
      getItem() {
        throw new Error('SecurityError');
      },
    }),
  ).toBeNull();
  expect(
    saveTierPreference('low', {
      setItem() {
        throw new Error('QuotaExceededError');
      },
    }),
  ).toBe(false);
});
it('uses fallback status and the exact 128 MiB boundary, never vendor names or timings', () => {
  expect(chooseTier(nativeFake, smallFake)).toBe('low');
  expect(chooseTier(fallbackFake, largeFake)).toBe('low');
  expect(chooseTier(nativeFake, { maxStorageBufferBindingSize: TIER_STORAGE_THRESHOLD_BYTES - 1 })).toBe(
    'low',
  );
  expect(chooseTier(nativeFake, { maxStorageBufferBindingSize: TIER_STORAGE_THRESHOLD_BYTES })).toBe(
    'default',
  );
  expect(chooseTier(nativeFake, largeFake)).toBe('default');
});
it('gives every valid URL override priority, even on fake fallback or limited hardware', () => {
  for (const override of ['low', 'default', 'high'] as const) {
    expect(chooseTier(fallbackFake, smallFake, override)).toBe(override);
    expect(chooseTier(nativeFake, largeFake, override)).toBe(override);
  }
});
it('handles invalid overrides and malformed limits conservatively and without mutating inputs', () => {
  for (const override of [undefined, null, '', 'HIGH', 'other'])
    expect(chooseTier(nativeFake, smallFake, override)).toBe('low');
  for (const bytes of [NaN, Infinity, -1])
    expect(chooseTier(nativeFake, { maxStorageBufferBindingSize: bytes })).toBe('low');
  expect(Array.from({ length: 10 }, () => chooseTier(nativeFake, largeFake))).toEqual(
    Array(10).fill('default'),
  );
  expect(nativeFake).toEqual({ isFallbackAdapter: false });
  expect(largeFake.maxStorageBufferBindingSize).toBe(268435456);
});
it('steps a scene with fixed boxes no longer, in cells crossed, than Standard (1/240 s)', async () => {
  const { fixedBoxSubsteps } = await import('../src/next/liquid/apic/ApicSim3d');
  const steps = (name: keyof typeof TIERS) =>
    fixedBoxSubsteps(TIERS[name], TIERS[name].quantumSeconds ?? 1 / 120);
  expect([steps('low'), steps('default'), steps('high'), steps('ultra')]).toEqual([2, 2, 7, 8]);
  expect(fixedBoxSubsteps({ ...TIERS.high, substepsPerQuantum: 12 }, 1 / 60)).toBe(12);
});
