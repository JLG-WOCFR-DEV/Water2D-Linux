import type { GraphicsSpec, WaterLookId } from './api';

export const GRAPHICS_STORAGE_KEY = 'water2d.graphics';

export interface StoredGraphicsPreference {
  readonly caustics?: boolean;
  readonly splashes?: boolean;
  readonly ripples?: boolean;
  readonly taa?: boolean;
  readonly bloom?: boolean;
  readonly renderScale?: 'auto' | number;
  readonly waterLook?: WaterLookId;
  readonly fineSurface?: boolean;
}

const WATER_LOOKS: ReadonlySet<string> = new Set(['clear', 'aquarium', 'pool', 'sea']);

function sanitize(raw: unknown): StoredGraphicsPreference | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: {
    caustics?: boolean;
    splashes?: boolean;
    ripples?: boolean;
    taa?: boolean;
    bloom?: boolean;
    renderScale?: 'auto' | number;
    waterLook?: WaterLookId;
    fineSurface?: boolean;
  } = {};
  if (typeof obj.caustics === 'boolean') out.caustics = obj.caustics;
  if (typeof obj.splashes === 'boolean') out.splashes = obj.splashes;
  if (typeof obj.ripples === 'boolean') out.ripples = obj.ripples;
  if (typeof obj.taa === 'boolean') out.taa = obj.taa;
  if (typeof obj.bloom === 'boolean') out.bloom = obj.bloom;
  if (typeof obj.fineSurface === 'boolean') out.fineSurface = obj.fineSurface;
  if (obj.renderScale === 'auto') out.renderScale = 'auto';
  else if (typeof obj.renderScale === 'number' && Number.isFinite(obj.renderScale))
    out.renderScale = Math.max(0.4, Math.min(1, obj.renderScale));
  if (typeof obj.waterLook === 'string' && WATER_LOOKS.has(obj.waterLook))
    out.waterLook = obj.waterLook as WaterLookId;
  return Object.keys(out).length > 0 ? out : null;
}

/** Reads saved graphics preferences; optional storage for private browsing or tests. */
export function readGraphicsPreference(storage?: Pick<Storage, 'getItem'>): StoredGraphicsPreference | null {
  try {
    const raw = (storage ?? localStorage).getItem(GRAPHICS_STORAGE_KEY);
    if (!raw) return null;
    return sanitize(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Persists global graphics settings (excludes per-scene waterLook unless explicitly provided). */
export function saveGraphicsPreference(
  spec: GraphicsSpec,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  try {
    const store = storage ?? localStorage;
    const prev = readGraphicsPreference(store) ?? {};
    const merged: StoredGraphicsPreference = {
      ...prev,
      ...(spec.caustics !== undefined ? { caustics: spec.caustics } : {}),
      ...(spec.splashes !== undefined ? { splashes: spec.splashes } : {}),
      ...(spec.ripples !== undefined ? { ripples: spec.ripples } : {}),
      ...(spec.taa !== undefined ? { taa: spec.taa } : {}),
      ...(spec.bloom !== undefined ? { bloom: spec.bloom } : {}),
      ...(spec.renderScale !== undefined ? { renderScale: spec.renderScale } : {}),
      ...(spec.fineSurface !== undefined ? { fineSurface: spec.fineSurface } : {}),
    };
    store.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(merged));
    return true;
  } catch {
    return false;
  }
}
