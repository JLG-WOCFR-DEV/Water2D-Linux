import { computed, signal, batch } from '@preact/signals';
import type { Locale, ParamValue, ParamValues } from './types';
import type { ParamRegistry } from './registry';
import { formatValue, normalizeValue, valuesEqual } from './validation';

export interface AppliedValue {
  readonly id: string;
  readonly requested: unknown;
  readonly applied: ParamValue;
  readonly adjusted: boolean;
}
export function createParamStore(registry: ParamRegistry, capabilities: ReadonlySet<string> = new Set()) {
  const state = signal<ParamValues>(registry.defaults),
    lastApplied = signal<readonly AppliedValue[]>([]),
    locale = signal<Locale>('fr');
  const values = computed(() => state.value);
  const applied = computed(() => lastApplied.value);
  const notice = computed(() =>
    lastApplied.value
      .map((result) => {
        const def = registry.get(result.id),
          value = formatValue(def, result.applied, locale.value);
        return locale.value === 'fr'
          ? `${def.label.fr} : valeur appliquée ${value}${result.adjusted ? ' (ajustée)' : ''}.`
          : `${def.label.en}: applied value ${value}${result.adjusted ? ' (adjusted)' : ''}.`;
      })
      .join('\n'),
  );
  const apply = (patch: Readonly<Record<string, unknown>>): readonly AppliedValue[] => {
    const results = Object.entries(patch).map(([id, requested]) => {
      const def = registry.get(id);
      const applied = normalizeValue(def, requested);
      if (def.requires && !capabilities.has(def.requires) && !valuesEqual(applied, state.peek()[id]))
        throw new Error(`Unavailable capability: ${def.requires}`);
      return Object.freeze({
        id,
        requested: structuredClone(requested),
        applied,
        adjusted: !valuesEqual(requested, applied),
      });
    });
    // Entire patches (including URL/migrations) validate before any signal changes.
    const next = Object.freeze({
      ...state.peek(),
      ...Object.fromEntries(results.map((result) => [result.id, result.applied])),
    });
    batch(() => {
      state.value = next;
      lastApplied.value = Object.freeze(results);
    });
    return lastApplied.peek();
  };
  return Object.freeze({ values, applied, locale, notice, apply });
}
export type ParamStore = ReturnType<typeof createParamStore>;
