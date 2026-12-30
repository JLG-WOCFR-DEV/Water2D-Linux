import { admitGpuTier, type GpuCapabilities, type GpuTierPolicy } from '../runtime/GpuContext';
import type { GpuCalibration } from '../runtime/GpuCalibration';

/** Creation-time capacity choice. Structural inputs also accept fake hardware without WebGPU or a clock. */
export type LiquidTier = 'low' | 'default' | 'high';
export interface TierAdapterInfo {
  readonly isFallbackAdapter: boolean;
  readonly vendor?: string;
  readonly architecture?: string;
  readonly device?: string;
  readonly description?: string;
}
export interface TierLimits {
  readonly maxStorageBufferBindingSize: number;
}
export interface TierGpuAdmission {
  readonly capabilities: GpuCapabilities;
  readonly calibration: GpuCalibration | null;
  readonly policy?: GpuTierPolicy;
}
export interface TierEnvironment {
  readonly deviceMemoryGiB?: number | null;
  readonly coarsePointer?: boolean;
  readonly mobile?: boolean;
  readonly gpuAdmission?: TierGpuAdmission | null;
}
export const TIER_STORAGE_THRESHOLD_BYTES = 128 * 1024 * 1024;
export const TIER_LOW_MEMORY_GIB = 4;
export const TIER_STORAGE_KEY = 'water2d.tier';

/** Non-blocking policy used when a prior GpuCalibration observation is already available. */
export const DEFAULT_LIQUID_GPU_POLICY: GpuTierPolicy = Object.freeze({
  id: 'liquid-apic-v1',
  profiles: Object.freeze([
    Object.freeze({
      tier: 'A' as const,
      minIterationsPerMs: 20_000,
      limits: Object.freeze({ maxStorageBufferBindingSize: TIER_STORAGE_THRESHOLD_BYTES }),
    }),
    Object.freeze({
      tier: 'B' as const,
      minIterationsPerMs: 5_000,
      limits: Object.freeze({ maxStorageBufferBindingSize: 64 * 1024 * 1024 }),
    }),
    Object.freeze({
      tier: 'C' as const,
      minIterationsPerMs: 0,
    }),
  ]),
});

const SOFTWARE_ADAPTER_RE =
  /\b(swiftshader|llvmpipe|lavapipe|softpipe|software|warp|microsoft basic render|basic render driver|virgl|svga3d)\b/i;
const MOBILE_GPU_RE = /\b(mali|adreno|powervr|xclipse|immortalis)\b/i;
const INTEL_IGPU_RE =
  /\b(uhd\s*graphics|hd\s*graphics|iris(?:\(r\))?(?:\s+(?:plus|pro|xe))?\s*graphics|intel\(r\)\s*(?:uhd|hd|iris)|gma\b|gen-?(?:7|8|9|11|12lp))\b/i;
const INTEL_DISCRETE_RE = /\barc\b.*\b[ab]\d{3}\b/i;
const AMD_DISCRETE_RE =
  /\b(rx\s*\d|radeon\s+pro|radeon\s+vii|vega\s*(?:56|64)|r9\b|firepro|instinct|wx\s*\d)/i;
const AMD_IGPU_RE =
  /\b(radeon(?:\(tm\))?\s+graphics|radeon(?:\(tm\))?\s+vega\s*(?:3|6|7|8|10|11)\b|vega\s*(?:3|6|7|8|10|11)\s+graphics|radeon(?:\(tm\))?\s*[678]\d{2}m\b|renoir|cezanne|barcelo|rembrandt|phoenix|picasso|raven|mendocino|lucienne|van\s*gogh)\b/i;

export function isLiquidTier(value: unknown): value is LiquidTier {
  return value === 'low' || value === 'default' || value === 'high';
}

export function isLowEndAdapter(adapterInfo: TierAdapterInfo): boolean {
  if (adapterInfo.isFallbackAdapter) return true;
  const fields = [adapterInfo.vendor, adapterInfo.architecture, adapterInfo.device, adapterInfo.description]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join(' ');
  if (!fields) return false;
  if (SOFTWARE_ADAPTER_RE.test(fields) || MOBILE_GPU_RE.test(fields)) return true;
  if (
    !INTEL_DISCRETE_RE.test(fields) &&
    (INTEL_IGPU_RE.test(fields) || (/\bintel\b/i.test(fields) && /\b(uhd|iris|hd graphics)\b/i.test(fields)))
  ) {
    return true;
  }
  if (!AMD_DISCRETE_RE.test(fields) && AMD_IGPU_RE.test(fields)) return true;
  return false;
}

export function isConstrainedEnvironment(environment?: TierEnvironment | null): boolean {
  if (!environment) return false;
  if (
    typeof environment.deviceMemoryGiB === 'number' &&
    Number.isFinite(environment.deviceMemoryGiB) &&
    environment.deviceMemoryGiB <= TIER_LOW_MEMORY_GIB
  ) {
    return true;
  }
  return environment.coarsePointer === true || environment.mobile === true;
}

/** Reads browser-level device hints without allocating GPU resources or running a benchmark. */
export function readTierEnvironment(): TierEnvironment {
  const nav =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & {
          deviceMemory?: number;
          userAgentData?: { mobile?: boolean };
        });
  const deviceMemoryGiB =
    typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null;
  let coarsePointer = false;
  if (typeof matchMedia === 'function') {
    try {
      coarsePointer = matchMedia('(pointer: coarse)').matches;
    } catch {
      coarsePointer = false;
    }
  }
  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  const mobile = nav?.userAgentData?.mobile === true || /android|iphone|ipad|ipod|mobile/i.test(ua);
  return { deviceMemoryGiB, coarsePointer, mobile };
}

/** Maps an already-collected GpuCalibration through admitGpuTier without triggering a blocking benchmark. */
export function liquidTierFromAdmittedGpu(admission: TierGpuAdmission | null | undefined): LiquidTier | null {
  if (!admission?.calibration) return null;
  const result = admitGpuTier(
    admission.capabilities,
    admission.calibration,
    admission.policy ?? DEFAULT_LIQUID_GPU_POLICY,
  );
  if (!result.ok || !result.value) return null;
  return result.value === 'S' || result.value === 'A' ? 'default' : 'low';
}

/** Storage is optional (private browsing, blocked storage, server-side tests). Never write a suggestion automatically. */
export function readTierPreference(storage?: Pick<Storage, 'getItem'>): LiquidTier | null {
  try {
    const value = (storage ?? localStorage).getItem(TIER_STORAGE_KEY);
    return isLiquidTier(value) ? value : null;
  } catch {
    return null;
  }
}
/** Call only on explicit acceptance, before recreating the runtime. False means persistence was unavailable. */
export function saveTierPreference(tier: LiquidTier, storage?: Pick<Storage, 'setItem'>): boolean {
  if (!isLiquidTier(tier)) return false;
  try {
    (storage ?? localStorage).setItem(TIER_STORAGE_KEY, tier);
    return true;
  } catch {
    return false;
  }
}

const TIER_RANK: Record<LiquidTier, number> = { low: 0, default: 1, high: 2 };
/**
 * P15: an experience may require a minimum tier (its physics or its challenge is not qualified below). The chosen
 * tier is raised to it, except when the URL forces a tier, or when the hardware itself is the reason for the lower
 * tier (a small storage limit, fallback adapter, iGPU or constrained device cannot hold the larger one).
 */
export function raiseToMinimum(
  chosen: LiquidTier,
  minimum: LiquidTier | null,
  override: string | null | undefined,
  hardware: LiquidTier,
): LiquidTier {
  if (!minimum || isLiquidTier(override) || TIER_RANK[chosen] >= TIER_RANK[minimum]) return chosen;
  return TIER_RANK[hardware] >= TIER_RANK[minimum] ? minimum : chosen;
}

/** A valid URL choice wins; otherwise use the accepted preference, then hardware and environment selection. */
export function chooseTier(
  adapterInfo: TierAdapterInfo,
  limits: TierLimits,
  override?: string | null,
  preference?: string | null,
  environment?: TierEnvironment | null,
): LiquidTier {
  if (isLiquidTier(override)) return override;
  if (isLiquidTier(preference)) return preference;
  if (
    adapterInfo.isFallbackAdapter ||
    !Number.isFinite(limits.maxStorageBufferBindingSize) ||
    limits.maxStorageBufferBindingSize < TIER_STORAGE_THRESHOLD_BYTES
  ) {
    return 'low';
  }
  const admitted = liquidTierFromAdmittedGpu(environment?.gpuAdmission);
  if (admitted) return admitted;
  if (isLowEndAdapter(adapterInfo) || isConstrainedEnvironment(environment)) return 'low';
  return 'default';
}
