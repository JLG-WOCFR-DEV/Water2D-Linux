/** Creation-time capacity choice. Structural inputs also accept fake hardware without WebGPU or a clock. */
export type LiquidTier = 'low' | 'default' | 'high';
export interface TierAdapterInfo { readonly isFallbackAdapter: boolean }
export interface TierLimits { readonly maxStorageBufferBindingSize: number }
export const TIER_STORAGE_THRESHOLD_BYTES = 128 * 1024 * 1024;

/** Invalid URL values use automatic selection; a valid explicit choice always wins. */
export function chooseTier(adapterInfo: TierAdapterInfo, limits: TierLimits, override?: string | null): LiquidTier {
  if (override === 'low' || override === 'default' || override === 'high') return override;
  return adapterInfo.isFallbackAdapter || !Number.isFinite(limits.maxStorageBufferBindingSize)
    || limits.maxStorageBufferBindingSize < TIER_STORAGE_THRESHOLD_BYTES ? 'low' : 'default';
}
