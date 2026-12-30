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
import type { GpuCapabilities } from '../src/next/runtime/GpuContext';
import type { GpuCalibration } from '../src/next/runtime/GpuCalibration';

const nativeFake: TierAdapterInfo = Object.freeze({ isFallbackAdapter: false });
const fallbackFake: TierAdapterInfo = Object.freeze({ isFallbackAdapter: true });
const largeFake: TierLimits = Object.freeze({ maxStorageBufferBindingSize: 256 * 1024 * 1024 });
const smallFake: TierLimits = Object.freeze({ maxStorageBufferBindingSize: 64 * 1024 * 1024 });

function makeCapabilities(maxStorageBufferBindingSize = 256 * 1024 * 1024): GpuCapabilities {
  return {
    deviceGeneration: 1,
    adapterFeatures: [],
    deviceFeatures: [],
    adapterLimits: { maxStorageBufferBindingSize },
    deviceLimits: { maxStorageBufferBindingSize },
    info: { vendor: '', architecture: '', device: '', description: '', fallback: false },
    family: null,
    trackedFeatures: {
      subgroups: { advertised: false, enabled: false },
      'shader-f16': { advertised: false, enabled: false },
      'timestamp-query': { advertised: false, enabled: false },
      immediates: { advertised: false, enabled: false },
    },
    qualification: 'unqualified',
  };
}

function makeCalibration(samples: number, elapsedMs = 200): GpuCalibration {
  const iterations = samples * 16384 * 64;
  return {
    deviceGeneration: 1,
    workload: 'u32-mix-v1',
    metric: 'submission-fence-wall',
    samples,
    targetMs: 200,
    elapsedMs,
    iterations,
    iterationsPerMs: iterations / elapsedMs,
    nominalBufferBytes: 65536,
  };
}

it('publishes three particle budgets with a lighter low solver and unchanged default/high physics', () => {
  expect(Object.keys(TIERS)).toEqual(['low', 'default', 'high']);
  expect(Object.values(TIERS).map((tier) => tier.targetParticles)).toEqual([32768, 65536, 262144]);
  for (const tier of Object.values(TIERS)) expect(Object.isFrozen(tier)).toBe(true);
  expect(TIERS.low).toEqual({
    ...DEFAULT_TIER,
    targetParticles: 32768,
    substepsPerQuantum: 1,
    multigridCycles: 2,
  });
  expect(TIERS.default).toEqual(DEFAULT_TIER);
  expect(TIERS.high).toEqual({ ...DEFAULT_TIER, targetParticles: 262144 });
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
it('uses fallback status and the exact 128 MiB boundary when adapter metadata is generic', () => {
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
it('selects low tier for Intel/AMD iGPUs, software renderers, mobile GPUs and constrained devices', () => {
  const lowAdapters: TierAdapterInfo[] = [
    { isFallbackAdapter: false, vendor: 'intel', description: 'Intel(R) UHD Graphics 620' },
    { isFallbackAdapter: false, vendor: 'intel', description: 'Intel(R) Iris(R) Xe Graphics' },
    { isFallbackAdapter: false, vendor: 'intel', description: 'Intel(R) Iris(R) Plus Graphics 655' },
    { isFallbackAdapter: false, vendor: 'intel', architecture: 'gen-12lp' },
    { isFallbackAdapter: false, vendor: 'amd', description: 'AMD Radeon(TM) Graphics' },
    { isFallbackAdapter: false, vendor: 'amd', description: 'AMD Radeon(TM) Vega 8 Graphics' },
    { isFallbackAdapter: false, vendor: 'amd', description: 'AMD Radeon 780M' },
    { isFallbackAdapter: false, vendor: 'amd', architecture: 'renoir' },
    { isFallbackAdapter: false, vendor: 'google', description: 'Google SwiftShader' },
    { isFallbackAdapter: false, vendor: 'mesa', description: 'llvmpipe (LLVM 17.0.6, 256 bits)' },
    { isFallbackAdapter: false, vendor: 'microsoft', description: 'Microsoft Basic Render Driver' },
    { isFallbackAdapter: false, vendor: 'arm', description: 'Mali-G78' },
    { isFallbackAdapter: false, vendor: 'qualcomm', description: 'Adreno (TM) 740' },
  ];
  for (const adapter of lowAdapters) {
    expect(chooseTier(adapter, largeFake)).toBe('low');
    expect(chooseTier(adapter, largeFake, 'default')).toBe('default');
  }
  const defaultAdapters: TierAdapterInfo[] = [
    { isFallbackAdapter: false, vendor: 'apple', architecture: 'metal-3', description: 'Apple M4' },
    { isFallbackAdapter: false, vendor: 'nvidia', description: 'NVIDIA GeForce RTX 4080' },
    { isFallbackAdapter: false, vendor: 'amd', description: 'AMD Radeon RX 7800 XT' },
    { isFallbackAdapter: false, vendor: 'intel', description: 'Intel(R) Arc(TM) A770 Graphics' },
  ];
  for (const adapter of defaultAdapters) {
    expect(chooseTier(adapter, largeFake)).toBe('default');
  }
  expect(chooseTier(nativeFake, largeFake, null, null, { deviceMemoryGiB: 4 })).toBe('low');
  expect(chooseTier(nativeFake, largeFake, null, null, { deviceMemoryGiB: 2 })).toBe('low');
  expect(chooseTier(nativeFake, largeFake, null, null, { deviceMemoryGiB: 8 })).toBe('default');
  expect(chooseTier(nativeFake, largeFake, null, null, { deviceMemoryGiB: null })).toBe('default');
  expect(chooseTier(nativeFake, largeFake, null, null, { coarsePointer: true })).toBe('low');
  expect(chooseTier(nativeFake, largeFake, null, null, { mobile: true })).toBe('low');
});
it('uses admitGpuTier when a prior calibration is supplied without blocking', () => {
  const caps = makeCapabilities();
  expect(
    chooseTier(nativeFake, largeFake, null, null, {
      gpuAdmission: { capabilities: caps, calibration: makeCalibration(1, 200) },
    }),
  ).toBe('low');
  expect(
    chooseTier(nativeFake, largeFake, null, null, {
      gpuAdmission: { capabilities: caps, calibration: makeCalibration(10, 200) },
    }),
  ).toBe('default');
  expect(
    chooseTier(
      { isFallbackAdapter: false, vendor: 'intel', description: 'Intel(R) UHD Graphics 630' },
      largeFake,
      null,
      null,
      { gpuAdmission: { capabilities: caps, calibration: null } },
    ),
  ).toBe('low');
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
