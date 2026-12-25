/** Creation-time capacity choice. Structural inputs also accept fake hardware without WebGPU or a clock. */
export type LiquidTier = 'low' | 'default' | 'high' | 'ultra';
export interface TierAdapterInfo {
  readonly isFallbackAdapter: boolean;
}
export interface TierLimits {
  readonly maxStorageBufferBindingSize: number;
}
export const TIER_STORAGE_THRESHOLD_BYTES = 128 * 1024 * 1024;
export const TIER_STORAGE_KEY = 'water2d.tier';
export function isLiquidTier(value: unknown): value is LiquidTier {
  return value === 'low' || value === 'default' || value === 'high' || value === 'ultra';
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

/** Back to the automatic choice: the hardware's, then the pace's where an experience allows it. */
export function clearTierPreference(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    (storage ?? localStorage).removeItem(TIER_STORAGE_KEY);
  } catch {
    /* blocked storage: nothing was kept */
  }
}

const TIER_RANK: Record<LiquidTier, number> = { low: 0, default: 1, high: 2, ultra: 3 };
/**
 * P15: an experience may require a minimum tier (its physics is not qualified below). The chosen
 * tier is raised to it, except when the URL forces a tier, or when the hardware itself is the reason for the lower
 * tier (a small storage limit or a fallback adapter cannot hold the larger one).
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

/** A valid URL choice wins; otherwise use the accepted preference, then hardware selection. */
export function chooseTier(
  adapterInfo: TierAdapterInfo,
  limits: TierLimits,
  override?: string | null,
  preference?: string | null,
): LiquidTier {
  if (isLiquidTier(override)) return override;
  if (isLiquidTier(preference)) return preference;
  return adapterInfo.isFallbackAdapter ||
    !Number.isFinite(limits.maxStorageBufferBindingSize) ||
    limits.maxStorageBufferBindingSize < TIER_STORAGE_THRESHOLD_BYTES
    ? 'low'
    : 'default';
}
