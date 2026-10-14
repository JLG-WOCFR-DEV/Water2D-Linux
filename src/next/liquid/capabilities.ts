import type { LiquidCapability } from './api';
import { APIC_RUNTIME_CAPABILITIES } from './runtime';

/** The historical PBF preview of `#/water`: bodies, piston waves, radial gravity fields. Retired after V2-12. */
export const LEGACY_PREVIEW_CAPABILITIES: readonly LiquidCapability[] = ['bodies', 'waves', 'gravity-fields'];

/** Everything some runtime can play today; used to tell playable experiences from upcoming ones. */
export const PREVIEW_CAPABILITIES: readonly LiquidCapability[] = [...new Set([...LEGACY_PREVIEW_CAPABILITIES, ...APIC_RUNTIME_CAPABILITIES])];

export function supports(available: readonly LiquidCapability[], required: readonly LiquidCapability[]): boolean {
  return required.every(capability => available.includes(capability));
}

/** The APIC runtime wins whenever it supports the experience; otherwise the legacy preview, if it can. */
export function runtimeFor(required: readonly LiquidCapability[]): 'apic' | 'legacy' | null {
  if (supports(APIC_RUNTIME_CAPABILITIES, required)) return 'apic';
  if (supports(LEGACY_PREVIEW_CAPABILITIES, required)) return 'legacy';
  return null;
}
