import type { LiquidCapability } from './api';

/**
 * Capabilities of the runtime that `#/water` opens today. The PBF preview supports bodies, piston
 * waves and radial gravity fields; V2-14 replaces this list with the APIC runtime's own report.
 * UI code reads this list only to tell playable experiences from upcoming ones.
 */
export const PREVIEW_CAPABILITIES: readonly LiquidCapability[] = ['bodies', 'waves', 'gravity-fields'];

export function supports(available: readonly LiquidCapability[], required: readonly LiquidCapability[]): boolean {
  return required.every(capability => available.includes(capability));
}
