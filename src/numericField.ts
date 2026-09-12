/** Validation des saisies numériques associées aux curseurs (G3 / C1). */

export function numericBounds(minRaw: string, maxRaw: string, stepRaw: string): {
  min: number;
  max: number;
  step: number;
} {
  const min = Number(minRaw);
  const max = Number(maxRaw);
  const step = stepRaw === '' || stepRaw === 'any' ? 1 : Number(stepRaw);
  return {
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : min,
    step: Number.isFinite(step) && step > 0 ? step : 1,
  };
}

export function formatNumeric(value: number, step: number): string {
  if (!Number.isFinite(value)) return '';
  const text = String(step);
  const dot = text.indexOf('.');
  const digits = dot === -1 ? 0 : text.length - dot - 1;
  return digits > 0 ? value.toFixed(digits) : String(Math.round(value));
}

export function parseNumericCommit(raw: string, min: number, max: number):
  | { status: 'empty' }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; value: number } {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return { status: 'empty' };
  const value = Number(trimmed);
  const message = `Saisissez une valeur entre ${min} et ${max}`;
  if (!Number.isFinite(value) || value < min || value > max) {
    return { status: 'invalid', message };
  }
  return { status: 'ok', value };
}

/** Aligne sur le pas du curseur, origine = min, sans changer le domaine physique. */
export function alignNumeric(value: number, min: number, max: number, step: number): number {
  const size = Number.isFinite(step) && step > 0 ? step : 1;
  if (!Number.isFinite(value)) return min;
  const steps = Math.round((value - min) / size);
  const maxSteps = Math.max(0, Math.floor((max - min) / size + 1e-9));
  const n = Math.min(maxSteps, Math.max(0, steps));
  return Number(formatNumeric(min + n * size, size));
}
