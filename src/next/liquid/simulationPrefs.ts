import { sanitizeStructure, type SolverStructure, type SolverTuningPatch } from './apic/tuning';

// O3 expert mode. The mode itself is remembered on this browser; the settings changed in it last for the tab only
// (session storage), so a fresh visit always starts from the measured product settings. Out of the expert mode they
// are ignored, not erased.

export const EXPERT_STORAGE_KEY = 'water2d.expert';
export const SIMULATION_STORAGE_KEY = 'water2d.simulation';

export interface SimulationOverrides {
  /** Settings applied when the runtime is created (a reload of the experience). */
  readonly structure: Partial<SolverStructure>;
  /** Live settings, applied again after each reload. */
  readonly tuning: SolverTuningPatch;
}

export const NO_OVERRIDES: SimulationOverrides = Object.freeze({ structure: {}, tuning: {} });

/** `?expert=1` turns the mode on for the page, `?expert=0` off; otherwise the remembered choice. */
export function readExpertMode(search = location.search, storage?: Pick<Storage, 'getItem'>): boolean {
  const query = new URLSearchParams(search).get('expert');
  if (query === '1') return true;
  if (query === '0') return false;
  try {
    return (storage ?? localStorage).getItem(EXPERT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveExpertMode(on: boolean, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    (storage ?? localStorage).setItem(EXPERT_STORAGE_KEY, on ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

const NUMBER_KEYS = [
  'flipRatio',
  'surfaceFlipRatio',
  'vorticity',
  'pressureIterations',
  'pressureTolerance',
  'maxSpeed',
  'surfaceRadiusCells',
] as const;
const CALM_NUMBER_KEYS = ['afterSeconds', 'rampSeconds', 'ratePerSecond'] as const;

/** Keeps the known keys of the right type; the solver still checks the bounds when it applies them. */
function sanitizeTuning(raw: unknown): SolverTuningPatch {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>,
    out: Record<string, unknown> = {};
  for (const key of NUMBER_KEYS)
    if (typeof obj[key] === 'number' && Number.isFinite(obj[key])) out[key] = obj[key];
  if (typeof obj.densityCorrection === 'boolean') out.densityCorrection = obj.densityCorrection;
  if (obj.bodyForces === 'surface' || obj.bodyForces === 'faces') out.bodyForces = obj.bodyForces;
  if (obj.calm && typeof obj.calm === 'object') {
    const calm = obj.calm as Record<string, unknown>,
      kept: Record<string, unknown> = {};
    for (const key of CALM_NUMBER_KEYS)
      if (typeof calm[key] === 'number' && Number.isFinite(calm[key])) kept[key] = calm[key];
    if (typeof calm.enabled === 'boolean') kept.enabled = calm.enabled;
    if (Object.keys(kept).length) out.calm = kept;
  }
  return out as SolverTuningPatch;
}

export function readSimulationOverrides(storage?: Pick<Storage, 'getItem'>): SimulationOverrides {
  try {
    const raw = (storage ?? sessionStorage).getItem(SIMULATION_STORAGE_KEY);
    if (!raw) return NO_OVERRIDES;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return { structure: sanitizeStructure(parsed.structure), tuning: sanitizeTuning(parsed.tuning) };
  } catch {
    return NO_OVERRIDES;
  }
}

export function saveSimulationOverrides(
  overrides: SimulationOverrides,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
): boolean {
  try {
    const store = storage ?? sessionStorage;
    if (hasOverrides(overrides)) store.setItem(SIMULATION_STORAGE_KEY, JSON.stringify(overrides));
    else store.removeItem(SIMULATION_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function hasOverrides(overrides: SimulationOverrides): boolean {
  return (
    Object.keys(overrides.structure).length > 0 ||
    Object.keys(overrides.tuning).some((key) =>
      key === 'calm' ? Object.keys(overrides.tuning.calm ?? {}).length > 0 : true,
    )
  );
}

/** Merges a live patch into the stored one (the calm's fields one by one). */
export function mergeTuningPatch(base: SolverTuningPatch, patch: SolverTuningPatch): SolverTuningPatch {
  return {
    ...base,
    ...patch,
    ...(base.calm || patch.calm ? { calm: { ...base.calm, ...patch.calm } } : {}),
  };
}
