import type { Locale, ParamDef, ParamValue } from './types';

function numberValue(def: Extract<ParamDef, { kind: 'number' | 'vec' }>, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid number: ${def.id}`);
  const ticks = Math.floor((def.max - def.min) / def.step + 1e-9);
  const tick = Math.min(
    ticks,
    Math.max(0, Math.round((Math.min(def.max, Math.max(def.min, value)) - def.min) / def.step)),
  );
  return Number((def.min + tick * def.step).toPrecision(15));
}

/** Clamping and step snapping happen before a value is published, never in the view. */
export function normalizeValue(def: ParamDef, value: unknown): ParamValue {
  switch (def.kind) {
    case 'number':
      return numberValue(def, value);
    case 'vec':
      if (!Array.isArray(value) || value.length !== def.components)
        throw new Error(`Invalid vector: ${def.id}`);
      return Object.freeze(Array.from(value, (component) => numberValue(def, component)));
    case 'bool':
      if (typeof value !== 'boolean') throw new Error(`Invalid boolean: ${def.id}`);
      return value;
    case 'enum':
      if (typeof value !== 'string' || !def.options.some((option) => option.value === value))
        throw new Error(`Invalid option: ${def.id}`);
      return value;
    case 'color':
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))
        throw new Error(`Invalid color: ${def.id}`);
      return value.toLowerCase();
  }
}

export const valuesEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function formatValue(def: ParamDef, value: ParamValue, locale: Locale): string {
  if (def.kind === 'enum') return def.options.find((option) => option.value === value)!.label[locale];
  if (typeof value === 'boolean') return locale === 'fr' ? (value ? 'Oui' : 'Non') : value ? 'Yes' : 'No';
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 12 });
  const text =
    typeof value === 'number'
      ? formatter.format(value)
      : Array.isArray(value)
        ? value.map((component) => formatter.format(component)).join(', ')
        : String(value);
  return def.unit ? `${text} ${def.unit}` : text;
}
