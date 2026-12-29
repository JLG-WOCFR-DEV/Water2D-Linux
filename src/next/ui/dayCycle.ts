import type { LightSpec } from '../liquid/api';

/** One day of the moving sun lasts this long (s of the page's clock, stopped with the water). */
export const DAY_SECONDS = 80;
const SUNRISE = 110;
const SUNSET = -110; // degrees, the way of the presets: morning at 110, evening at 250
const LOWEST = 5; // LIQUID_LIMITS.light.elevationDeg.min
const NOON = 60;

const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/**
 * The sun at an hour of its day, 0 at sunrise and 1 at sunset (after Intertidal's day cycle, jeantimex, MIT). It comes up
 * and goes down in the light of the room alone, so the day starts again without a jump.
 */
export function sunAt(hour: number): LightSpec['sun'] {
  const t = hour - Math.floor(hour),
    height = Math.sin(Math.PI * t);
  return {
    azimuthDeg: (SUNRISE + (SUNSET - SUNRISE) * t + 360) % 360,
    elevationDeg: LOWEST + (NOON - LOWEST) * height,
    colorTemperatureK: Math.round(2600 + 3200 * Math.sqrt(height)),
    intensity: smooth(0, 0.08, t) * (1 - smooth(0.92, 1, t)),
  };
}

/** The hour that fits where the sun stands, so that its walk starts from there. */
export function hourOf(sun: LightSpec['sun']): number {
  const azimuth = sun.azimuthDeg > 180 ? sun.azimuthDeg - 360 : sun.azimuthDeg;
  return Math.min(0.9, Math.max(0.1, (azimuth - SUNRISE) / (SUNSET - SUNRISE)));
}
