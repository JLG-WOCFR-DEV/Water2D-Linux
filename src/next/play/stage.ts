import type { WaterRenderer } from '../render/core/WaterRenderer';

/**
 * Experiences shown alone against a studio backdrop instead of in the tank on the workshop table (the tank still holds
 * the water; it is not drawn). Orb: a light at the attractor's heart, pink as in its reference video (visual choices,
 * checked on screen on 2026-10-26).
 */
const STUDIO_STAGES: Readonly<Record<string, NonNullable<WaterRenderer['studio']>>> = {
  orbe: { coreRadiusMetres: 0.008, coreLinear: [0.14, 0.08, 0.13] },
};
/** The studio staging of an experience; null for the workshop. */
export const studioFor = (experienceId: string): WaterRenderer['studio'] => STUDIO_STAGES[experienceId] ?? null;
