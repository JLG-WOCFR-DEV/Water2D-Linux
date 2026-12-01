import type { LiquidCapability } from './api';

/**
 * Qualified APIC paths; per-instance rewind admission can still refuse its memory budget. Kept apart from `runtime.ts`
 * (which re-exports it) so that the home page and the drawer can tell playable experiences without loading the solver
 * and the renderer: those arrive with the workshop chunk (P15, bundle split).
 */
export const APIC_RUNTIME_CAPABILITIES: readonly LiquidCapability[] = [
  'bodies',
  'waves',
  'wave-maker',
  'gravity-vector',
  'gravity-fields',
  'shake',
  'rotation',
  'caustics',
  'underwater',
  'dye',
  'salinity',
  'diffuse',
  'audio-events',
  'viscosity',
  'oil',
  'overflow',
  'rewind',
  'surface-tension',
  'objectives',
];
