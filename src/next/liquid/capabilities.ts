import type { LiquidCapability } from './api';
import { APIC_RUNTIME_CAPABILITIES } from './apicCapabilities';

/** Everything the product runtime can play today; used to tell playable experiences from upcoming ones. */
export const PREVIEW_CAPABILITIES: readonly LiquidCapability[] = APIC_RUNTIME_CAPABILITIES;

export function supports(
  available: readonly LiquidCapability[],
  required: readonly LiquidCapability[],
): boolean {
  return required.every((capability) => available.includes(capability));
}

/** The APIC runtime plays an experience when it supports every requirement; otherwise the experience is upcoming. */
export function runtimeFor(required: readonly LiquidCapability[]): 'apic' | null {
  return supports(APIC_RUNTIME_CAPABILITIES, required) ? 'apic' : null;
}
